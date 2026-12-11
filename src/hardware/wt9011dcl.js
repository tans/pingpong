'use strict';

// This decoder is only for a device whose packet mode has already been
// established as acceleration + angular velocity + angles (AGPVSEL=0).
function decodeMotion(packet, mode) {
  if (mode !== 'accel-gyro-angle') throw new Error('WT9011DCL motion mode must be confirmed');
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

module.exports = { decodeMotion };
