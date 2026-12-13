const assert=require('node:assert/strict');
const {game,swingDetector,parseWit,FLIGHT}=require('./core');
function run(g,from,to){for(let x=from;x<=to;x+=10)g.advance(x)}
let g=game();g.start(0);run(g,0,1820);g.swing(1820);run(g,1830,2100);assert.equal(g.view(2100).hit,0);
g.swing(2100);run(g,2110,2120);assert.equal(g.view(2120).hit,1);
g.swing(2120);assert.equal(g.view(2120).hit,1);
g=game();g.start(0);run(g,0,2390);assert.equal(g.view(2390).miss,1);assert.equal(g.view(2390).feedback,'未检测到挥拍');g.swing(2390);assert.equal(g.view(2390).hit,0);assert.equal(g.view(2390).feedback,'挥晚了');run(g,2400,2850);assert.equal(g.view(2850).state,'incoming');
g=game();g.start(0);run(g,0,2170);g.swing(2150,2180);assert.equal(g.view(2180).hit,1);
const got=[];const d=swingDetector(t=>got.push(t));
[10,20,170,205,20,25,240].forEach((n,i)=>d.push(i*100,n));
assert.equal(got.length,2);assert(got[0]>100&&got[0]<200);
d.reset();d.push(0,10);d.push(100,15);d.push(800,230);assert.equal(got.length,2);
const m=[];const p=parseWit(v=>m.push(v));
let frame=new Uint8Array(20); frame.set([0x55,0x71,0x96,0,0,0]);
p(frame.subarray(0,7));p(frame.subarray(7));assert.deepEqual(m,[{mode:0}]);
frame=new Uint8Array(20);frame.set([0x55,0x61]);new DataView(frame.buffer).setInt16(8,3277,true);p(frame);
assert(Math.abs(m[1].gyro-200)<.1);
console.log('Projection timing, autoplay negative, continuous feed, swing debounce, and WT packet fixtures passed');
const {returnDuration}=require('./core');
function impact(strength){
 const gameState=game();gameState.start(0);run(gameState,0,2090);
 gameState.swing(2090,2090,strength);run(gameState,2100,2110);
 return gameState;
}
const light=impact(.15), hard=impact(.9);
assert(hard.view(2110).returnMs<light.view(2110).returnMs-350);
for(let strength=0;strength<1;strength+=.1)assert(returnDuration(strength+.08)<returnDuration(strength));
const t=2100+hard.view(2110).returnMs;
run(hard,2120,Math.floor(t/10)*10);
hard.advance(t);
assert.equal(hard.view(t).state,'incoming');
assert.equal(hard.view(t).ready,false);
assert.equal(hard.view(t).age,0);
const t2=t+FLIGHT/.93;
run(hard,t+10,t2-20);
hard.swing(t2-10,t2-10,.4);hard.advance(t2+1);
assert.equal(hard.view(t2+1).hit,2);assert.equal(hard.view(t2+1).streak,2);
const powers=[];
for(const accel of [.14,1.0]){
 const d=swingDetector((_,p)=>powers.push(p));
 d.push(0,10,0);d.push(100,12,0);d.push(200,140,accel);
}
assert(powers[1]>powers[0]+.5);
console.log('Continuous two-hit rally with no respawn gap and acceleration-driven return speed passed');
for(const time of [1880,2340]){
 const g=game();g.start(0);run(g,0,time);g.swing(time);
 if(time<2100)run(g,time+10,2100);
 assert.equal(g.view(Math.max(time,2100)).hit,1);
 if(time>2100)assert.equal(g.view(time).elapsed,0);
}
console.log('Early and late tolerance widened; accepted late return starts moving at actual input');
function detected(speed,g){
 const got=[]; const d=swingDetector((t,p)=>got.push([t,p]));
 d.push(0,8,.02);d.push(100,13,.025);d.push(200,speed,g);return got;
}
assert.equal(detected(29,.12).length,1);
assert.equal(detected(14,.21).length,1);
assert.equal(detected(29,.065).length,0);
assert(detected(90,1)[0][1]>detected(29,.12)[0][1]);
console.log('Light gyro + acceleration and acceleration-only gestures trigger; low noise stays quiet.');
const {strongest}=require('./core');
const streamHits=[];
const normalMoves=swingDetector((...v)=>streamHits.push(v));
for(const [t,s,a] of [[0,40,.08],[100,46,.08],[200,84,.14],[300,44,.08],[400,45,.08],[500,82,.14],[600,84,.14]])
 normalMoves.push(t,s,a);
assert.equal(streamHits.length,2);
const mixed=strongest([{gyro:42,force:.20},{gyro:52,force:.06}]);
assert.deepEqual(mixed,{gyro:42,force:.2,power:.2});
const mixedPower=strongest([{gyro:71,force:.01},{gyro:10,force:.17}]);
assert.deepEqual(mixedPower,{gyro:71,force:.01,power:.17});
const instant=game();instant.start(0);run(instant,0,1950);instant.swing(1950);
assert.equal(instant.view(1966).swingAge,16);assert.equal(instant.view(1966).hit,0);
run(instant,1960,2100);assert.equal(instant.view(2100).hit,1);
console.log('Two moving swings, sustained-peak debounce, packet maxima and immediate animation verified.');
