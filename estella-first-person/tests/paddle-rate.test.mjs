import test from 'node:test';
import assert from 'node:assert/strict';
import {createPaddleRate} from '../src/paddle-rate.mjs';
const immediate=async()=>{};
test('only sets a volatile rate after reading game mode',async()=>{
  const log=[], out=[];
  const r=createPaddleRate(s=>out.push(s),{delay:immediate});r.reset(true);
  await r.prepare(async a=>{log.push([...a]);if(a[3]===0x96)r.register(0x96,0);if(a[3]===0x03&&a[2]===0x27)r.register(3,8);},()=>true);
  assert.deepEqual(log,[[255,170,39,150,0],[255,170,105,136,181],[255,170,3,8,0],[255,170,39,3,0]]);
  assert.match(out.at(-1),/已读回/);
});
test('unsupported mode, timeout, or stale connection never writes the rate',async()=>{
  for(const mode of [null,1,0]){
    const commands=[];const r=createPaddleRate(()=>{},{delay:immediate});r.reset(true);
    await r.prepare(async a=>{commands.push([...a]);if(mode!==null)r.register(0x96,mode);if(mode===0)r.reset();},()=>true);
    assert.equal(commands.length,1);
  }
});
test('batched notifications count real frames and show worst arrival gap',()=>{
  const out=[];const r=createPaddleRate(s=>out.push(s));r.reset(true);
  for(let t=0;t<=2000;t+=100)r.packet(t,5);
  assert.match(out.at(-1),/50.0 Hz.*10.0\/s.*100 ms/);
});
