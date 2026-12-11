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
  const SWING_DPS = 180;
  const REARM_DPS = 90;
  const SWING_COOLDOWN_MS = 350;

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

  function createSwingDetector() {
    let armed = false;
    let lastSwing = -Infinity;
    return function detectsSwing({angularVelocityDps: {x, y, z}}, now) {
      const speed = Math.hypot(x, y, z);
      if (speed <= REARM_DPS) armed = true;
      if (!armed || speed < SWING_DPS) return false;
      armed = false;
      if (now - lastSwing < SWING_COOLDOWN_MS) return false;
      lastSwing = now;
      return true;
    };
  }

  return {decodeMotion, createSwingDetector, DEFAULT_MODE, MOTION_TIMEOUT_MS, BLE_SERVICE, BLE_NOTIFY};
});
