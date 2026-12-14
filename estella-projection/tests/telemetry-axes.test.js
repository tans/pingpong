import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWit} from '../src/input.js';
test('projection retains decoded axes only when telemetry is opted in, with unchanged detector magnitudes',()=>{
 const packet=new DataView(new ArrayBuffer(20));packet.setUint8(0,0x55);packet.setUint8(1,0x61);
 packet.setInt16(6,2048,true);packet.setInt16(8,8192,true);
 const samples=[];let enabled=false;const parse=parseWit(x=>samples.push(x),()=>enabled);
 parse(packet);enabled=true;parse(packet);enabled=false;parse(packet);
 assert.deepEqual(samples[0],{gyro:500,force:0});
 assert.deepEqual(samples[2],samples[0]);
 assert.deepEqual(samples[1],{...samples[0],motion:{accelerationG:{x:0,y:0,z:1},angularVelocityDps:{x:500,y:0,z:0},eulerDeg:{x:0,y:0,z:0}}});
});
