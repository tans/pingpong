const test = require('node:test');
const assert = require('node:assert/strict');
const {trackPose} = require('../src/hardware/paddle-orientation');
const {createGame} = require('../src/engine');
const motion = (x=0, yaw=0, speed=0) => ({eulerDeg:{x:90,y:0,z:yaw},accelerationG:{x,y:1,z:0},angularVelocityDps:{x:0,y:0,z:speed}});
const advance=(g,ms)=>{while(ms>0){const dt=Math.min(8,ms);g.tick(dt);ms-=dt;}};
test('small noise stays centered; a large move stays bounded, a late notification cannot teleport',()=>{
  const p=trackPose();p.center(motion());const initial=p.sample(motion(),0);
  let next;
  for(let at=20;at<=1000;at+=20)next=p.sample(motion(.10*Math.sin(at),1.25*Math.sin(at),2),at);
  assert.deepEqual(next.offset,[0,0,0]); assert.deepEqual(next.rotation,initial.rotation);
  for(let at=1020;at<=1400;at+=20)next=p.sample(motion(6,12,160),at);
  assert(next.offset[0]>0 && next.offset[0]<.54);
  assert.notDeepEqual(next.rotation,initial.rotation);
  assert.deepEqual(p.sample(motion(6,12,160),1750).offset,next.offset);
  for(let at=1770;at<=4550;at+=20)next=p.sample(motion(),at);
  assert.deepEqual(next.offset,[0,0,0]);
});
test('beginner accepts a real stroke near the wider early edge, original timing mode does not',()=>{
  for(const beginner of [false,true]){
    const g=createGame({timingTraining:true,beginner});
    advance(g,3020);
    const start=g.swingWithResult();
    assert.equal(start.outcome,'过早');
    advance(g,-start.timingMs-122);
    const stroke=g.swingWithResult();
    assert.equal(stroke.outcome,beginner?'判定中':'过早');
    advance(g,210);
    assert.equal(g.view().rally,beginner?1:0);
  }
});
test('beginner gives left and right examples; never auto-returns without a stroke',()=>{
  const g=createGame({beginner:true});const cues=new Set();
  for(let i=0;i<3400;i++){
    g.tick(8);const v=g.view();
    if(v.receiveSide)cues.add(v.receiveSide);
    assert.equal(v.rally,0);
    if(cues.has('left')&&cues.has('right'))break;
  }
  assert(cues.has('left')&&cues.has('right'),JSON.stringify([...cues]));
});
