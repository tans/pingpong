import assert from 'node:assert/strict';
import test from 'node:test';
import createPaddleSession from '../../src/hardware/paddle-session.js';
import { storageForPaddle } from '../src/paddle-storage.mjs';
test('Estella reads an existing same-origin legacy calibration for the same device',()=>{
 const old={version:1,recordedAt:42,eulerDeg:{x:0,y:2,z:0}};
 const map=new Map([['pingpong.paddle-center.v1.paddle%2Fone',JSON.stringify(old)]]);
 const s=storageForPaddle({getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)});
 const session=createPaddleSession(s);
 session.select('paddle/one','WT901');
 assert.deepEqual(session.calibration,old);
 session.select('paddle/two','WT901');
 assert.equal(session.calibration,null);
 s.set('pingpong.paddle-center.v1.paddle%2Ftwo',JSON.stringify(old));
 assert.deepEqual(JSON.parse(map.get('pingpong.paddle-center.v1.paddle%2Ftwo')),old);
});
