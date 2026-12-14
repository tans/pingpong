import assert from 'node:assert/strict';
import test from 'node:test';
import {makeRally,serveVelocity,COURT} from '../src/rally.js';
import {parseWit,swingDetector,strongest} from '../src/input.js';
function sandbox(){
 const shots=[]; let now=0;
 const g=makeRally({park(){},launch(p,v){shots.push({...p,...v})}});
 const view=()=>g.view();
 const step=(p=null,c=[])=>g.step(now+=50,p,c);
 const hit=(p=.32)=>g.swing(now,now,p);
 const setup=()=>{g.start(now);g.step(now+=400,null,[])};
 const toPlayer=()=>step({x:805,y:245},[{kind:'table',x:675,y:332}]);
 const toSmile=()=>step({x:134,y:246},[{kind:'table',x:265,y:332}]);
 return {view,step,hit,setup,toPlayer,toSmile,shots,g};
}
test('no cutoff: early swing is queued, and a late swing returns a parked ball once',()=>{
 const a=sandbox();a.setup();a.hit();a.toPlayer();assert.equal(a.view().state,'return');assert.equal(a.view().hit,1);
 const b=sandbox();b.setup();b.toPlayer();
 for(let i=0;i<45;i++)b.step();
 assert.equal(b.view().state,'waiting');assert.equal(b.view().hit,0);
 b.hit();b.step();assert.equal(b.view().hit,1);assert.equal(b.view().state,'return');
 assert.deepEqual(b.view().strike,{x:805,y:245,t:b.view().strike.t,age:0});
});
test('an extra dead-ball swing does not win the following serve',()=>{
 const a=sandbox();a.setup();a.hit(.95);a.toPlayer();a.toSmile();assert.equal(a.view().points,1);
 a.hit(.95);for(let i=0;i<50;i++)a.step({x:20,y:446});while(a.view().state==='ready')a.step();
 a.toPlayer();assert.equal(a.view().state,'waiting');assert.equal(a.view().points,1);assert.equal(a.view().hit,1);
 a.hit();a.step();assert.equal(a.view().hit,2);
});
test('light volleys cannot score, fifth Smile return is super and a strong counter resumes ordinary play',()=>{
 const a=sandbox();a.setup();
 for(let i=1;i<=5;i++){a.toPlayer();a.hit();a.step();a.toSmile();assert.equal(a.view().npcSuper,i===5);assert.equal(a.view().points,0)}
 a.toPlayer();a.hit(.95);a.step();assert.equal(a.view().playerSuper,true);a.toSmile();
 assert.equal(a.view().npcSuper,false);assert.equal(a.view().points,0);
});
test('weak swing loses against Smile super and regular rally resumes after the dead ball',()=>{
 const a=sandbox();a.setup();
 for(let i=1;i<=5;i++){a.toPlayer();a.hit();a.step();a.toSmile();}
 a.toPlayer();a.hit(.5);a.step();assert.equal(a.view().state,'lost');assert.equal(a.view().npcPoints,1);
});
test('net and floor are physical contact inputs; launch estimate clears net and bounces on opposite half',()=>{
 for(const [x,y,target,ms,f] of [[134,250,805,1470,.70],[134,250,805,980,.83],[805,245,134,1108,.72],[805,245,134,772,.82]]){
  const {vx,vy}=serveVelocity({x,y},target,ms,f),tNet=(480-x)/vx;
  assert(y+vy*tNet+.5*COURT.g*tNet*tNet<COURT.net-COURT.radius);
  const tBounce=(-vy+Math.sqrt(vy*vy+2*COURT.g*(COURT.table-COURT.radius-y)))/COURT.g;
  const bounce=x+vx*tBounce;assert(x<target?bounce>480&&bounce<805:bounce>134&&bounce<480);
 }
 const a=sandbox();a.setup();a.step({x:477,y:275},[{kind:'net',x:480,y:275}]);assert.equal(a.view().state,'point');
 a.step({x:480,y:445},[{kind:'floor',x:480,y:456}]);assert.equal(a.view().bounce.kind,'floor');
});
test('WitMotion split packet, batched peak and continuous swing rearm',()=>{
 const frames=[];const parse=parseWit(f=>frames.push(f));const mode=Uint8Array.of(85,113,150,...new Array(17).fill(0));
 parse(mode.subarray(0,7));parse(mode.subarray(7));assert.deepEqual(frames,[{mode:0}]);
 assert.deepEqual(strongest([{gyro:21,force:.12},{gyro:92,force:.15},{gyro:28,force:.14}]),{gyro:92,force:.15,power:.15});
 const hits=[];const d=swingDetector((...v)=>hits.push(v));
 for(const f of [[0,41,.08],[100,85,.4],[200,40,.07],[400,83,.8]])d.push(...f);
 assert.equal(hits.length,2);assert(hits[1][1]>hits[0][1]);
});
