(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./paddle-orientation'));
  else root.PingpongSensor = make(root.PingpongOrientation);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (orientation) {
  'use strict';

  const DEFAULT_MODE = 'accel-gyro-angle';
  const MOTION_TIMEOUT_MS = 3000;
  const BLE_SERVICE = '0000ffe5-0000-1000-8000-00805f9a34fb';
  const BLE_NOTIFY = '0000ffe4-0000-1000-8000-00805f9a34fb';
  const BLE_WRITE = '0000ffe9-0000-1000-8000-00805f9a34fb';
  const FRAME_SIZE = 20;
  const QUATERNION_REGISTER = 0x51;
  const QUATERNION_POLL_MS = 200;
  const MAX_QUATERNION_AGE_MS = 100;
  const MAX_QUATERNION_TRAVEL_DEG = 5;
  const REST_DPS = 25;
  const ACTIVE_DPS = 50;
  const MAX_FRAME_GAP_MS = 190;
  const MAX_GESTURE_MS = 650;
  const MAX_STROKE_AGE_MS = 180;
  const SWING_COOLDOWN_MS = 350;
  const CENTER_PADDLE_HINT = '拍面正对屏幕，拍柄朝下，持稳半秒';
  const CALIBRATION_HINT = '拍面正对屏幕，保持同一方向慢慢转 10 圈';
  const FULL_TURN = 2 * Math.PI;
  const CALIBRATION_TURNS = 10;
  const STROKE_ACTIONS = Object.freeze(['正手挥拍', '反手挥拍', '正手削球', '反手削球']);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const heading = (delta, range) => Math.sign(delta) * clamp((Math.abs(delta) - 3) / (range - 3), 0, 1);

  function packetView(packet) {
    if (ArrayBuffer.isView(packet)) return new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    return packet instanceof ArrayBuffer ? new DataView(packet) : null;
  }

  // Acceleration, angular velocity and angles require AGPVSEL=0.
  function decodeMotion(packet, mode) {
    if (mode !== DEFAULT_MODE) throw new Error('WT9011DCL motion mode must be confirmed');
    const view = packetView(packet);
    if (!view || view.byteLength !== FRAME_SIZE || view.getUint8(0) !== 0x55 || view.getUint8(1) !== 0x61) return null;
    function axes(offset, scale) {
      return {
        x: view.getInt16(offset, true) * scale / 32768,
        y: view.getInt16(offset + 2, true) * scale / 32768,
        z: view.getInt16(offset + 4, true) * scale / 32768,
      };
    }
    return { accelerationG: axes(2, 16), angularVelocityDps: axes(8, 2000), eulerDeg: axes(14, 180) };
  }

  function decodeQuaternion(packet) {
    const view = packetView(packet);
    if (!view || view.byteLength !== FRAME_SIZE || view.getUint8(0) !== 0x55 || view.getUint8(1) !== 0x71 ||
        view.getUint16(2, true) !== QUATERNION_REGISTER) return null;
    const values = [4, 6, 8, 10].map(offset => view.getInt16(offset, true) / 32768);
    const norm = Math.hypot(...values);
    if (norm < 0.85 || norm > 1.15) return null;
    const [w, x, y, z] = values.map(value => value / norm);
    return {w, x, y, z};
  }

  function createNotificationReader(onFrame, onQuaternion) {
    const frame = new Uint8Array(FRAME_SIZE);
    let used = 0, latest = null, previousSpeed = 0;
    return function read(notification, time) {
      const view = packetView(notification);
      if (!view?.byteLength) {
        onFrame(null, time, notification);
        return;
      }
      let skipped = false;
      for (let i = 0; i < view.byteLength; i++) {
        const byte = view.getUint8(i);
        if (used === 0 && byte !== 0x55) { skipped = true; continue; }
        if (used === 1 && byte !== 0x61 && byte !== 0x71) {
          skipped = true;
          used = byte === 0x55 ? 1 : 0;
          continue;
        }
        frame[used++] = byte;
        if (used !== FRAME_SIZE) continue;
        used = 0;
        if (frame[1] === 0x71) {
          const quaternion = decodeQuaternion(frame);
          if (quaternion) {
            latest = {quaternion, time, packet: frame.slice()};
            onQuaternion?.();
          } else onFrame(null, time, frame.slice());
          continue;
        }

        const motion = decodeMotion(frame, DEFAULT_MODE);
        const {x, y, z} = motion.angularVelocityDps;
        const speed = Math.hypot(x, y, z);
        const age = latest ? time - latest.time : Infinity;
        const travelDeg = Math.max(speed, previousSpeed) * age / 1000;
        // Prefer the motion frame's own attitude if the asynchronous reply is stale
        // or the paddle could have rotated appreciably since the reply.
        if (age >= 0 && age <= MAX_QUATERNION_AGE_MS && travelDeg <= MAX_QUATERNION_TRAVEL_DEG) {
          motion.quaternion = latest.quaternion;
          motion.attitudeReply = {packet: latest.packet, ageMs: age};
        }
        previousSpeed = speed;
        onFrame(motion, time, frame.slice());
      }
      if (skipped) onFrame(null, time, notification);
    };
  }

  function pollQuaternion(write) {
    let stopped = false, timer = null, failures = 0;
    async function request() {
      try {
        await write(Uint8Array.of(0xff, 0xaa, 0x27, QUATERNION_REGISTER, 0));
        failures = 0;
      } catch (_) { failures++; }
      if (!stopped && failures < 2) timer = setTimeout(request, failures ? 600 : QUATERNION_POLL_MS);
    }
    // Give the BLE stack time to settle after enabling notifications.
    timer = setTimeout(request, QUATERNION_POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }

  function paddleAim(reference, turn) {
    const [x, y, z] = reference.inView(orientation.bladeNormal(turn));
    // Either face can return the ball. Fade the direction near edge-on, where neither
    // face points clearly toward the court.
    const towardsCourt = z < 0 ? 1 : -1;
    const faceOn = Math.min(1, Math.abs(z) / 0.25);
    const degrees = 180 / Math.PI;
    return {
      x: heading(Math.atan2(towardsCourt * x, Math.abs(z)) * degrees, 55) * faceOn,
      lift: heading(Math.atan2(towardsCourt * y, Math.hypot(x, z)) * degrees, 42) * faceOn,
      rotation: reference.rotation(turn)
    };
  }

  function isCalibration(record) {
    return record?.version === 2 && record.turns === CALIBRATION_TURNS;
  }

  function isLegacyCalibration(record) {
    return !!record && record.version === 1 && Array.isArray(record.samples) &&
      record.samples.length === STROKE_ACTIONS.length && record.samples.every((sample, index) => {
        if (!sample || sample.action !== STROKE_ACTIONS[index]) return false;
        const axes = [sample.x, sample.y, sample.z];
        return axes.every(n => Number.isFinite(n) && Math.abs(n) <= 2000) &&
          Math.hypot(...axes) >= 75 && Number.isFinite(sample.sweep) && sample.sweep >= 9 && sample.sweep <= 2500;
      });
  }

  function profileFor(sample) {
    const speed = Math.hypot(sample.x, sample.y, sample.z);
    return {sample, speed, minSpeed: clamp(speed * 0.66, 72, 440), minSweep: clamp(sample.sweep * 0.48, 7, 24)};
  }

  function closestProfile(profiles, gesture) {
    let best = null;
    let bestAlignment = -Infinity;
    for (const profile of profiles) {
      if (gesture.peak.speed < profile.minSpeed || gesture.sweep < profile.minSweep) continue;
      const alignment = dot(profile.sample, gesture.peak) / (profile.speed * gesture.peak.speed);
      if (alignment >= 0.55 && alignment > bestAlignment) {
        best = profile;
        bestAlignment = alignment;
      }
    }
    return best;
  }

  function createPaddleControl(calibration) {
    let center = null;
    let stillSince = null;
    let previous = null;
    let candidate = null;
    let armed = true;
    let lastSwing = -Infinity;
    const profiles = isLegacyCalibration(calibration) ? calibration.samples.map(profileFor) : null;
    let calibrating = !profiles && !isCalibration(calibration);
    let lastAngle = null;
    let rotation = 0;

    function countTurns(turn, interval) {
      const normal = orientation.bladeNormal(turn);
      if (!center && Math.abs(normal[2]) <= 0.35) center = orientation.referenceFor(turn);
      const facing = center && center.inView(normal)[2] >= 0.9;
      let angle = null;
      if (facing) {
        // The module's X axis traces the turn in the screen plane even across Euler wraparound.
        const [x, y] = center.inView(turn.map(row => row[0]));
        angle = Math.atan2(y, x);
        if (lastAngle !== null && interval > 0 && interval <= 350) {
          const delta = angle - lastAngle;
          const step = Math.atan2(Math.sin(delta), Math.cos(delta));
          if (Math.abs(step) <= Math.PI / 2) rotation += step;
        }
      }
      lastAngle = angle;
      const turns = Math.floor((Math.abs(rotation) + 0.01) / FULL_TURN);
      if (turns >= CALIBRATION_TURNS) {
        calibrating = false;
        armed = false;
        return {aim: paddleAim(center, turn), calibration: {version: 2, turns: CALIBRATION_TURNS}};
      }
      return {warmup: {title: '球拍校准 · ' + turns + ' / ' + CALIBRATION_TURNS + ' 圈',
        detail: CALIBRATION_HINT, hint: facing ? '像转方向盘一样转，不要翻面' : '请把拍面转回正对屏幕的位置'}};
    }

    return function track(motion, now) {
      const {accelerationG, angularVelocityDps: {x, y, z}} = motion;
      const speed = Math.hypot(x, y, z);
      const turn = orientation.fromMotion(motion);
      const interval = previous ? now - previous.time : 0;
      if (interval > MAX_FRAME_GAP_MS || interval < 0) {
        stillSince = null;
        candidate = null;
      }
      const sample = {x, y, z, speed, time: now};
      if (calibrating) {
        previous = sample;
        return countTurns(turn, interval);
      }
      if (!center) {
        const gravity = Math.hypot(accelerationG.x, accelerationG.y, accelerationG.z);
        if (speed > REST_DPS || gravity < 0.8 || gravity > 1.2) stillSince = null;
        else if (stillSince === null) stillSince = now;
        else if (now - stillSince >= 450) center = orientation.referenceFor(turn);
        previous = sample;
        if (!center) return {warmup: {title: '球拍归中', detail: CENTER_PADDLE_HINT}};
      }

      const aim = paddleAim(center, turn);
      sample.aim = aim;
      const aligned = previous && interval > 0 && interval <= MAX_FRAME_GAP_MS &&
        dot(previous, sample) >= 0.55 * previous.speed * speed;
      let stroke = null;
      if (speed <= REST_DPS) armed = true;
      if (!armed || now - lastSwing < SWING_COOLDOWN_MS) {
        candidate = null;
      } else {
        if (candidate && (speed < ACTIVE_DPS || !aligned || now - candidate.start > MAX_GESTURE_MS)) candidate = null;
        if (speed >= ACTIVE_DPS) {
          if (!candidate) candidate = {start: now, sweep: 0, peak: sample};
          else {
            candidate.sweep += (previous.speed + speed) * interval / 2000;
            if (speed > candidate.peak.speed) candidate.peak = sample;
          }
        }
        if (candidate) {
          const peak = candidate.peak;
          const profile = profiles && closestProfile(profiles, candidate);
          const detected = profiles ? !!profile : peak.speed >= 75 && candidate.sweep >= 9;
          if (detected && now - peak.time <= MAX_STROKE_AGE_MS) {
            stroke = {...peak.aim, action: profile?.sample.action || '挥拍', ageMs: now - peak.time,
              power: clamp((peak.speed / (profile?.speed || 240) - 0.6) / 0.8, 0, 1)};
            armed = false;
            lastSwing = now;
            candidate = null;
          }
        }
      }
      previous = sample;
      return {aim, stroke};
    };
  }

  return {decodeMotion, decodeQuaternion, createNotificationReader, pollQuaternion, createPaddleControl, isCalibration,
    isLegacyCalibration, STROKE_ACTIONS, CALIBRATION_HINT, CENTER_PADDLE_HINT,
    DEFAULT_MODE, MOTION_TIMEOUT_MS, MAX_STROKE_AGE_MS, BLE_SERVICE, BLE_NOTIFY, BLE_WRITE};
});
