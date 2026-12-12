const test=require('node:test');
const assert=require('node:assert/strict');
const create=require('../src/hardware/paddle-session');
const {createGame}=require('../src/engine');
const {createPaddleControl,validCenter}=require('../src/hardware/wt9011dcl');
const {createCapture}=require('../src/hardware/paddle-capture');

const upright=(z=0, speed=0)=>({eulerDeg:{x:90,y:0,z},
  angularVelocityDps:{x:0,y:0,z:speed}, accelerationG:{x:0,y:1,z:0}});
const identity=r=>r.forEach((row,i)=>row.forEach((v,j)=>assert(Math.abs(v-(i===j?1:0))<1e-8)));

test('center while connected: ignores moving / same-callback frames; persists per device',()=>{
  const data=new Map(), storage={get:k=>data.get(k),set:(k,v)=>data.set(k,v)};
  const s=create(storage);
  assert.equal(s.actions().center,'');
  s.select('A','A'); s.receive(upright(),0);
  s.act('center'); assert.equal(s.panel.title,'校正拍面');
  s.receive(upright(33,100),40);
  s.receive(upright(43),80); s.receive(upright(43),80); s.receive(upright(43),150);
  assert.equal(s.calibration,null);
  assert.equal(s.receive(upright(43),220),null);
  assert.equal(s.panel,null); assert.equal(s.ready,true);
  assert.equal(s.calibration.eulerDeg.z,43);
  assert(validCenter(s.calibration));
  const centered=s.receive(upright(43),280);
  identity(centered.aim.rotation); assert.deepEqual(centered.aim.offset,[0,0,0]); assert.equal(centered.stroke,null);
  assert(Math.abs(s.receive(upright(59),320).aim.rotation[0][2])>.1);
  const again=create(storage);
  again.select('A','A'); identity(again.receive(upright(43),0).aim.rotation);
  const report=createCapture(0,50,{paddleCalibration:again.calibration}).finish(0);
  assert.equal(report.environment.paddleCalibration.eulerDeg.z,43);
  again.select('B','B'); assert.equal(again.calibration,null);
});

test('bad saved reference is ignored; cancel does not replace a good reference',()=>{
  const data=new Map([['pingpong.paddle-center.v1.A',JSON.stringify({version:1,recordedAt:1,eulerDeg:{x:90,y:0,z:7},quaternion:{w:0,x:0,y:0,z:0}})]]);
  const s=create({get:k=>data.get(k),set:(k,v)=>data.set(k,v)});
  s.select('A','A'); assert.equal(s.calibration,null);
  s.receive(upright(),0); s.act('center');
  s.receive(upright(15),100); s.receive(upright(15),170); s.receive(upright(15),250);
  const fixed=s.calibration;
  assert(fixed);
  s.act('center'); s.receive(upright(88),400); s.act('center');
  assert.deepEqual(s.calibration,fixed);
  s.offline(true); assert.deepEqual(s.calibration,fixed);
  identity(s.receive(upright(15),500).aim.rotation);
});

test('a hardware-neutral blade is upright with no synthetic pitch',()=>{
  const t=createPaddleControl(), g=createGame();
  t.center(upright(20)); g.aim(t(upright(20),0).aim);
  for(let i=0;i<20;i++)g.tick(8);
  const {front}=g.view().racket;
  assert(front.every(point=>Math.abs(point[2]-front[0][2])<1e-8));
});
