import test from 'node:test';
import assert from 'node:assert/strict';
import {assistedPlayerContact,strokeGate} from '../src/match-motion.mjs';
const p={x:0,y:23.5,z:156};
const sweep=(x,y=23.5)=>assistedPlayerContact({x,y,z:143},{x,y,z:169},p,p);
test('swept assist accepts a nearby legal trajectory even if the tick crosses the paddle',()=>{
 assert.equal(sweep(17).x,17);
 assert.equal(sweep(0,38).y,38);
 assert.ok(sweep(0));
});
test('far away, backwards, sideways and already past the paddle stay misses',()=>{
 assert.equal(sweep(28),null);
 assert.equal(sweep(18,37),null);
 assert.equal(assistedPlayerContact({x:0,y:23,z:156},{x:1,y:23,z:151},p,p),null);
 assert.equal(assistedPlayerContact({x:0,y:23,z:156},{x:1,y:23,z:156},p,p),null);
 assert.equal(assistedPlayerContact({x:0,y:23,z:167},{x:0,y:23,z:171},p,p),null);
});
test('a recent real swing is accepted a little longer, but not absent or stale input',()=>{
 assert.ok(strokeGate(80,280));
 assert.equal(strokeGate(80,316),false);
 assert.equal(strokeGate(-Infinity,280),false);
});
