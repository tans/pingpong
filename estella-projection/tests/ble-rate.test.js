import test from 'node:test';
import assert from 'node:assert/strict';
import {request50Hz,createRateMeter} from '../src/ble-rate.js';
import {parseWit} from '../src/input.js';
test('request 50 Hz without flash SAVE or output mode changes',async()=>{
 let sent=[];
 assert.equal(await request50Hz(b=>sent.push([...b]),()=>true,()=>{}),true);
 assert.deepEqual(sent,[[255,170,105,136,181],[255,170,3,8,0],[255,170,39,3,0]]);
});
test('disconnect while configuring stops later writes',async()=>{
 let live=true,sent=[];
 assert.equal(await request50Hz(b=>{sent.push([...b]);live=false;},()=>live,()=>{}),false);
 assert.equal(sent.length,1);
});
test('counts motion frames separately from ATT notifications and reports long gaps',()=>{
 const m=createRateMeter();let s;
 for(let t=0;t<=1500;t+=100)s=m.push(t,5);
 assert.equal(s.hz,50);assert.equal(s.notificationHz,10);assert.equal(s.longestGapMs,100);
 m.reset();for(let t=0;t<=1100;t+=100)s=m.push(t,1);
 assert.equal(s.hz,10);assert.equal(m.push(3500,1),null);
});
test('reads output-rate register packet without treating it as motion',()=>{
 const seen=[];const parse=parseWit(x=>seen.push(x));const p=new Uint8Array(20);
 p.set([0x55,0x71,0x03,0,8,0]);parse(p);assert.deepEqual(seen,[{rateCode:8}]);
});
