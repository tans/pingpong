(function (root, make) {
  const api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PingpongSensor = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_MODE = 'accel-gyro-angle';
  const MOTION_TIMEOUT_MS = 3000;
  const BLE_SERVICE = '0000ffe5-0000-1000-8000-00805f9a34fb';
  const BLE_NOTIFY = '0000ffe4-0000-1000-8000-00805f9a34fb';
  const REST_DPS = 25;
  const ACTIVE_DPS = 50;
  const MAX_FRAME_GAP_MS = 190;
  const MAX_GESTURE_MS = 650;
  const MAX_STROKE_AGE_MS = 180;
  const SWING_COOLDOWN_MS = 350;
  const WARMUP_ACTIONS = ['正手挥拍', '反手挥拍', '正手削球', '反手削球'];
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const angleDelta = (value, center) => (value - center + 540) % 360 - 180;
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const heading = (delta, range) => Math.sign(delta) * clamp((Math.abs(delta) - 3) / (range - 3), 0, 1);

  // Acceleration, angular velocity and angles require AGPVSEL=0.
  function decodeMotion(packet, mode) {
    if (mode !== DEFAULT_MODE) throw new Error('WT9011DCL motion mode must be confirmed');
    let view;
    if (ArrayBuffer.isView(packet)) view = new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    else if (packet instanceof ArrayBuffer) view = new DataView(packet);
    else return null;
    if (view.byteLength !== 20 || view.getUint8(0) !== 0x55 || view.getUint8(1) !== 0x61) return null;
    function axes(offset, scale) {
      return {
        x: view.getInt16(offset, true) * scale / 32768,
        y: view.getInt16(offset + 2, true) * scale / 32768,
        z: view.getInt16(offset + 4, true) * scale / 32768,
      };
    }
    return { accelerationG: axes(2, 16), angularVelocityDps: axes(8, 2000), eulerDeg: axes(14, 180) };
  }

  function createPaddleControl() {
    let center = null;
    let stillSince = null;
    let previous = null;
    let candidate = null;
    let armed = true;
    let lastSwing = -Infinity;
    let prompt = '做一次完整动作，收拍后停一下';
    const profiles = [];

    function finishWarmupGesture(gesture, now) {
      if (gesture.peak.speed < 75 || gesture.sweep < 9) {
        prompt = '这次动作太轻或太短，请再做一次';
        return;
      }
      profiles.push({
        direction: gesture.peak,
        peak: clamp(gesture.peak.speed * 0.66, 72, 440),
        sweep: clamp(gesture.sweep * 0.48, 7, 24)
      });
      lastSwing = now;
      prompt = '做一次完整动作，收拍后停一下';
    }

    return function track({accelerationG, angularVelocityDps: {x, y, z}, eulerDeg}, now) {
      const speed = Math.hypot(x, y, z);
      const interval = previous ? now - previous.time : 0;
      if (interval > MAX_FRAME_GAP_MS || interval < 0) {
        stillSince = null;
        candidate = null;
      }
      const sample = {x, y, z, speed, time: now};
      if (!center) {
        const gravity = Math.hypot(accelerationG.x, accelerationG.y, accelerationG.z);
        if (speed > REST_DPS || gravity < 0.8 || gravity > 1.2) stillSince = null;
        else if (stillSince === null) stillSince = now;
        else if (now - stillSince >= 450) center = eulerDeg;
        previous = sample;
        if (!center) return {warmup: {title: '球拍归中', detail: '朝向球台中央，持稳片刻'}};
      }

      const aim = {
        x: heading(-angleDelta(eulerDeg.z, center.z), 55),
        lift: heading(angleDelta(eulerDeg.y, center.y), 42)
      };
      sample.aim = aim;
      const aligned = previous && interval > 0 && interval <= MAX_FRAME_GAP_MS &&
        dot(previous, sample) >= 0.55 * previous.speed * speed;
      const calibrating = profiles.length < WARMUP_ACTIONS.length;
      let stroke = null;
      if (speed <= REST_DPS) armed = true;
      if (!armed || now - lastSwing < SWING_COOLDOWN_MS) {
        candidate = null;
      } else {
        if (candidate && (speed < ACTIVE_DPS || !aligned || now - candidate.start > MAX_GESTURE_MS)) {
          if (calibrating) {
            finishWarmupGesture(candidate, now);
            armed = speed <= REST_DPS;
          }
          candidate = null;
        }
        if (speed >= ACTIVE_DPS && now - lastSwing >= SWING_COOLDOWN_MS && armed) {
          if (!candidate) candidate = {start: now, sweep: 0, peak: sample};
          else {
            candidate.sweep += (previous.speed + speed) * interval / 2000;
            if (speed > candidate.peak.speed) candidate.peak = sample;
          }
        }
        if (!calibrating && candidate) {
          const peak = candidate.peak;
          const profile = profiles.find(profile =>
            peak.speed >= profile.peak && candidate.sweep >= profile.sweep &&
            dot(profile.direction, peak) >= 0.55 * profile.direction.speed * peak.speed);
          if (profile && now - peak.time <= MAX_STROKE_AGE_MS) {
            stroke = {...peak.aim, ageMs: now - peak.time, power: clamp((peak.speed / profile.direction.speed - 0.6) / 0.8, 0, 1)};
            armed = false;
            lastSwing = now;
            candidate = null;
          }
        }
      }
      previous = sample;
      if (profiles.length < WARMUP_ACTIONS.length) {
        const index = profiles.length;
        return {aim, warmup: {title: '热身 ' + (index + 1) + ' / ' + WARMUP_ACTIONS.length + '  ·  ' + WARMUP_ACTIONS[index],
          detail: candidate ? '继续完成动作，收拍后停一下' : prompt}};
      }
      return {aim, stroke};
    };
  }

  return {decodeMotion, createPaddleControl, DEFAULT_MODE, MOTION_TIMEOUT_MS, MAX_STROKE_AGE_MS, BLE_SERVICE, BLE_NOTIFY};
});
