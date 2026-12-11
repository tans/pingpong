'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { decodeMotion } = require('../src/hardware/wt9011dcl.js');
const mode = 'accel-gyro-angle';

test('decodes signed little-endian values at a nonzero byte offset', () => {
  const bytes = Buffer.alloc(23);
  const packet = bytes.subarray(2, 22);
  packet.set([0x55, 0x61]);
  packet.writeInt16LE(2048, 6);
  packet.writeInt16LE(-16384, 8);
  packet.writeInt16LE(16384, 18);
  assert.deepEqual(decodeMotion(packet, mode), {
    accelerationG: { x: 0, y: 0, z: 1 },
    angularVelocityDps: { x: -1000, y: 0, z: 0 },
    eulerDeg: { x: 0, y: 0, z: 90 },
  });
});

test('rejects register response, malformed packets and unconfirmed mode', () => {
  const packet = new Uint8Array(20);
  packet.set([0x55, 0x71]);
  assert.equal(decodeMotion(packet, mode), null);
  assert.equal(decodeMotion(packet.subarray(0, 19), mode), null);
  packet[1] = 0x61;
  assert.throws(() => decodeMotion(packet), /mode must be confirmed/);
});
