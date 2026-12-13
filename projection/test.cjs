const assert=require('node:assert/strict');
const {game,swingDetector,parseWit,FLIGHT}=require('./core');
function run(g,from,to){for(let x=from;x<=to;x+=10)g.advance(x)}
let g=game();g.start(0);run(g,0,1900);g.swing(1900);run(g,1910,2100);assert.equal(g.view(2100).hit,0);
g.swing(2100);run(g,2110,2120);assert.equal(g.view(2120).hit,1);
g.swing(2120);assert.equal(g.view(2120).hit,1);
g=game();g.start(0);run(g,0,2300);assert.equal(g.view(2300).miss,1);g.swing(2300);assert.equal(g.view(2300).hit,0);run(g,2310,2800);assert.equal(g.view(2800).state,'incoming');
g=game();g.start(0);run(g,0,2170);g.swing(2150,2180);assert.equal(g.view(2180).hit,1);
const got=[];const d=swingDetector(t=>got.push(t));
[10,20,170,205,20,25,240].forEach((n,i)=>d.push(i*100,n));
assert.equal(got.length,2);assert(got[0]>100&&got[0]<200);
d.reset();d.push(0,10);d.push(100,15);d.push(800,230);assert.equal(got.length,2);
const m=[];const p=parseWit(null,v=>m.push(v));
let frame=new Uint8Array(20); frame.set([0x55,0x71,0x96,0,0,0]);
p(frame.subarray(0,7));p(frame.subarray(7));assert.deepEqual(m,[{mode:0}]);
frame=new Uint8Array(20);frame.set([0x55,0x61]);new DataView(frame.buffer).setInt16(8,3277,true);p(frame);
assert(Math.abs(m[1].gyro-200)<.1);
console.log('Projection timing, autoplay negative, continuous feed, swing debounce, and WT packet fixtures passed');
