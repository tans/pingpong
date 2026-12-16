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
  const FUSION_REGISTER = 0x24;
  const MAGNETIC_REGISTER = 0x3a;
  const MAGNETIC_POLL_MS = 500;
  const QUATERNION_POLL_MS = 200;
  const MAX_QUATERNION_AGE_MS = 100;
  const MAX_QUATERNION_TRAVEL_DEG = 5;
  const REST_DPS = 42;
  const ACTIVE_DPS = 50;
  const MAX_FRAME_GAP_MS = 190;
  const MAX_GESTURE_MS = 650;
  const MAX_STROKE_AGE_MS = 180;
  const SWING_COOLDOWN_MS = 275;
  const STROKE_ACTIONS = Object.freeze(['正手挥拍', '反手挥拍', '正手削球', '反手削球']);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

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

  function createNotificationReader(onFrame, onQuaternion, onFusionMode, onMagnetic, onRegister) {
    const frame = new Uint8Array(FRAME_SIZE);
    let used = 0, latest = null, previousSpeed = 0;
    return function read(notification, time) {
      const view = packetView(notification);
      let motionFrames = 0, quaternionFrames = 0, invalidFrames = 0;
      if (!view?.byteLength) {
        onFrame(null, time, notification);
        return [0, 0, 1];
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
          const view = packetView(frame);
          if (onRegister?.(view.getUint16(2,true),view.getUint16(4,true))) continue;
          if (onFusionMode && view.getUint16(2,true) === FUSION_REGISTER) {
            const flag = view.getUint16(4,true);
            onFusionMode(flag === 0 ? 9 : flag === 1 ? 6 : null);
            continue;
          }
          if (onMagnetic && view.getUint16(2,true) === MAGNETIC_REGISTER) {
            const raw = [4,6,8].map(i => view.getInt16(i,true));
            onMagnetic({raw, microtesla:raw.map(n => n/150)},time);
            continue;
          }
          const quaternion = decodeQuaternion(frame);
          if (quaternion) {
            latest = {quaternion, time, packet: frame.slice()};
            quaternionFrames++;
            onQuaternion?.();
          } else {
            invalidFrames++;
            onFrame(null, time, frame.slice());
          }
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
        motionFrames++;
        onFrame(motion, time, frame.slice());
      }
      if (skipped) {
        invalidFrames++;
        onFrame(null, time, notification);
      }
      return [motionFrames, quaternionFrames, invalidFrames];
    };
  }

  function pollQuaternion(write, {probeFusion = false, recordMagnetic} = {}) {
    let stopped = false, timer = null, failures = 0, nextMagnetic = 0;
    async function request() {
      if (probeFusion) {
        probeFusion = false;
        // 0x27 is a register read, not a firmware setting change.
        try { await write(Uint8Array.of(0xff,0xaa,0x27,FUSION_REGISTER,0)); } catch (_) {}
        if (!stopped) timer = setTimeout(request, QUATERNION_POLL_MS);
        return;
      }
      try {
        await write(Uint8Array.of(0xff, 0xaa, 0x27, QUATERNION_REGISTER, 0));
        failures = 0;
      } catch (_) { failures++; }
      if (stopped || failures >= 2) return;
      let magneticElapsed = 0;
      if (!failures && recordMagnetic?.() && Date.now() >= nextMagnetic) {
        const start = Date.now();
        nextMagnetic = start + MAGNETIC_POLL_MS;
        // Keep writes serialized on GATT; optional telemetry cannot fail a motion poll.
        try { await write(Uint8Array.of(0xff,0xaa,0x27,MAGNETIC_REGISTER,0)); } catch (_) {}
        magneticElapsed = Date.now() - start;
      }
      if (!stopped) timer = setTimeout(request, failures ? 600 : Math.max(0,QUATERNION_POLL_MS-magneticElapsed));
    }
    // Give the BLE stack time to settle after enabling notifications.
    timer = setTimeout(request, QUATERNION_POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }

  function validCenter(c) {
    if (c?.version !== 1 || !Number.isFinite(c.recordedAt) || !c.eulerDeg ||
        !['x','y','z'].every(k => Number.isFinite(c.eulerDeg[k]) && Math.abs(c.eulerDeg[k]) <= 180)) return false;
    if (!c.quaternion) return true;
    const q = c.quaternion;
    return ['w','x','y','z'].every(k => Number.isFinite(q[k])) &&
      Math.abs(Math.hypot(q.w,q.x,q.y,q.z)-1) < .025;
  }

  function canCenter(motion) {
    const a = motion.accelerationG, g = motion.angularVelocityDps;
    return Math.hypot(g.x, g.y, g.z) <= 18 &&
      Math.abs(Math.hypot(a.x, a.y, a.z) - 1) <= .15 &&
      Math.abs(orientation.bladeNormal(orientation.fromMotion(motion))[2]) < .42;
  }

  function createPaddleControl() {
    const pose = orientation.trackPose(orientation.savedMount());
    let previous = null;
    let candidate = null;
    let armed = true;
    let lastSwing = -Infinity, lastPeak = null;

    function track(motion, now) {
      const {x, y, z} = motion.angularVelocityDps;
      const speed = Math.hypot(x, y, z);
      const interval = previous ? now - previous.time : 0;
      if (interval > MAX_FRAME_GAP_MS || interval < 0) candidate = null;
      const {rotation, offset, predict, linearG, diagnostic} = pose.sample(motion, now);
      const aim = {rotation, offset};
      const sample = {x, y, z, speed, time: now, aim};
      const aligned = previous && interval > 0 && interval <= MAX_FRAME_GAP_MS &&
        dot(previous, sample) >= 0.55 * previous.speed * speed;
      let stroke = null;
      // The hand need not stop between backswing and drive. A sustained
      // reversal must still pass the same translation and sweep gates.
      if (speed <= REST_DPS || (lastPeak && speed >= 100 &&
          dot(lastPeak,sample) < -.35 * lastPeak.speed * speed)) armed = true;
      if (!armed || now - lastSwing < SWING_COOLDOWN_MS) {
        candidate = null;
      } else {
        if (candidate && (speed < ACTIVE_DPS || !aligned || now - candidate.start > MAX_GESTURE_MS)) candidate = null;
        if (speed >= ACTIVE_DPS) {
          if (!candidate) candidate = {start: now, sweep: 0, peak: sample, translated: false, accelerationG: 0, lastG: null};
          else {
            candidate.sweep += (previous.speed + speed) * interval / 2000;
            if (speed > candidate.peak.speed) candidate.peak = sample;
          }
          // Debiasing and gravity removal happen in pose.sample. Average adjacent
          // samples before taking the peak so one noisy frame has less influence.
          if (!diagnostic.uncertain && Number.isFinite(linearG)) {
            candidate.translated ||= linearG >= 0.14;
            const g = Math.min(linearG, 3);
            if (candidate.lastG !== null) {
              candidate.accelerationG = Math.max(candidate.accelerationG, (candidate.lastG + g) / 2);
            }
            candidate.lastG = g;
          } else candidate.lastG = null;
        }
        if (candidate) {
          const peak = candidate.peak;
          if (candidate.translated && peak.speed >= 70 && candidate.sweep >= 8 && now - peak.time <= MAX_STROKE_AGE_MS) {
            stroke = {...peak.aim, action: '挥拍', ageMs: now - peak.time,
              power: clamp((peak.speed / 240 - 0.6) / 0.8, 0, 1),
              accelerationG: candidate.accelerationG || candidate.lastG};
            armed = false;
            lastSwing = now;
            lastPeak = peak;
            candidate = null;
          }
        }
      }
      previous = sample;
      return {aim, stroke, diagnostic, predict};
    }
    track.alignOpening = function (samples) {
      const {base,heading}=orientation.recordingReference(samples);
      if(base)track.center(base,[],heading);
    };
    track.center = function (motion, rest=[], heading) {
      pose.center(motion,heading);
      // Recover gravity bias without emitting gestures from the calibration window.
      for(const {motion:held,now} of rest)pose.sample(held,now);
      previous = candidate = null;
      armed = true;
      lastSwing = -Infinity;
      lastPeak = null;
    };
    return track;
  }

  return {decodeMotion, decodeQuaternion, createNotificationReader, pollQuaternion, createPaddleControl, canCenter, validCenter,
    STROKE_ACTIONS,
    DEFAULT_MODE, MOTION_TIMEOUT_MS, MAX_STROKE_AGE_MS, BLE_SERVICE, BLE_NOTIFY, BLE_WRITE};
});
