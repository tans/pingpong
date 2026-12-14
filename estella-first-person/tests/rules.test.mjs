import test from 'node:test';
import assert from 'node:assert/strict';
import { firstPersonJudge, MAX_FLIGHT_MS } from '../src/first-person-rules.mjs';
test('legal contact follows a bounce on the receiving half, unlike projection timing-free play',()=>{
 const g=firstPersonJudge();g.serve(0);
 assert.equal(g.contact({kind:'paddle',at:1,side:'player',authorized:true}),null);
 const a=g.view().leg;g.contact({kind:'table',at:2,z:72});
 assert.equal(g.contact({kind:'paddle',at:3,side:'player',authorized:false}),null);
 assert.equal(g.contact({kind:'paddle',at:4,side:'player',authorized:true}).receiver,'opponent');
 assert.equal(g.contact({kind:'floor',at:5,leg:a}),null);
 assert.equal(g.contact({kind:'table',at:6,z:-72}).receiver,'opponent');
 assert.equal(g.contact({kind:'table',at:7,z:-79}).winner,'player');
});
test('11 points, ignored duplicate after dead ball, restart resets score',()=>{
 const g=firstPersonJudge();
 for(let i=0;i<11;i++){
  assert(g.serve(i*10));
  assert.equal(g.contact({kind:'floor',at:i*10+1}).winner,'player');
  assert.equal(g.contact({kind:'floor',at:i*10+2}),null);
 }
 assert.equal(g.view().phase,'finished');
 assert.deepEqual(g.view().score,{player:11,opponent:0});
 assert.equal(g.serve(200),false);
 g.restart();assert(g.serve(0));
 assert.deepEqual(g.view().score,{player:0,opponent:0});
});
test('net alone does not score, edge is not a legal bounce, then out counts as net',()=>{
 const g=firstPersonJudge();g.serve(0);
 assert.equal(g.contact({kind:'table',z:5,top:false,at:10}),null);
 assert.equal(g.contact({kind:'net',at:20}).kind,'net');
 assert.equal(g.view().score.player,0);
 assert.equal(g.contact({kind:'out',at:30}).reason,'回球下网');
});

test('a stalled ball after legal bounce scores once and play continues beyond seven points',()=>{
 const g=firstPersonJudge();
 for(let i=0;i<9;i++){
  const start=i*(MAX_FLIGHT_MS+1000);
  assert(g.serve(start));
  g.contact({kind:'table',at:start+700,z:72});
  assert.equal(g.tick(start+MAX_FLIGHT_MS-1),null);
  assert.deepEqual(g.tick(start+MAX_FLIGHT_MS),{kind:'point',winner:'opponent',reason:'漏接',finished:false});
  assert.equal(g.tick(start+MAX_FLIGHT_MS+1),null);
  assert.equal(g.contact({kind:'floor',at:start+MAX_FLIGHT_MS+1}),null);
 }
 assert.deepEqual(g.view().score,{player:0,opponent:9});
});
test('each valid return renews the dead-ball deadline; stalled net ball resolves normally',()=>{
 const g=firstPersonJudge();g.serve(0);
 const hit=MAX_FLIGHT_MS-15;
 g.contact({kind:'table',at:hit-1,z:70});
 assert.equal(g.contact({kind:'paddle',at:hit,side:'player',authorized:true}).kind,'return');
 g.contact({kind:'net',at:hit+50});
 assert.equal(g.tick(hit+MAX_FLIGHT_MS-1),null);
 assert.deepEqual(g.tick(hit+MAX_FLIGHT_MS),{kind:'point',winner:'opponent',reason:'回球下网',finished:false});
});
