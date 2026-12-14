import test from 'node:test';
import assert from 'node:assert/strict';
import {createSampleClock} from '../src/hardware/sample-clock.mjs';
import orientation from '../src/hardware/paddle-orientation.js';
import {createSwingStates} from '../estella-projection/src/swing-states.js';
function replay(group){
 const clock=createSampleClock(),pose=orientation.trackPose(),shots=[];
 clock.confirmRate(50);
 const swing=createSwingStates({onCommit:(t,p)=>shots.push([t,p])});
 const samples=Array.from({length:30},(_,i)=>i>=7&&i<15?[84, .31+Math.sin((i-7)*Math.PI/8)*.75]:[0,0]);
 let trajectory=[];
 for(let i=0;i<samples.length;i+=group){
  const batch=samples.slice(i,i+group),receipt=(i+batch.length-1)*20;
  for(const [j,t] of clock.assign(receipt,batch.length).entries()){
   const [gyro,force]=batch[j];
   swing.push(t,gyro,force);
   const p=pose.sample({accelerationG:{x:force,y:0,z:1},angularVelocityDps:{x:0,y:gyro,z:0},eulerDeg:{x:0,y:0,z:0}},t);
   trajectory.push(p.offset);
  }
 }
 return {shots,trajectory};
}
test('the same samples sent individually or five at a time give the same swing and displacement',()=>{
 const a=replay(1),b=replay(5);
 assert.equal(a.shots.length,1);assert.ok(a.trajectory.some(p=>p.some(x=>Math.abs(x)>.01)));
 assert.deepEqual(a,b);
});
test('one 10 Hz sample stays one; burst chronology cannot cross the last receipt or extend into the future',()=>{
 const c=createSampleClock();
 for(let t=0;t<500;t+=100)assert.deepEqual(c.assign(t,1),[t]);
 assert.deepEqual(c.assign(500,5),[420,440,460,480,500]);
 c.confirmRate(50);
 assert.deepEqual(c.assign(1250,5),[1170,1190,1210,1230,1250]);
 const jitter=c.assign(1260,5);assert.ok(jitter[0]>1250);assert.equal(jitter[4],1260);
 c.reset();assert.deepEqual(c.assign(20,1),[20]);
});

test('the optional batch clock does not change the classic BLE callback contract',async()=>{
 const {readFileSync}=await import('node:fs');
 const vm=await import('node:vm');
 const source=readFileSync(new URL('../src/hardware/browser-ble.js',import.meta.url),'utf8');
 const sandbox={window:{addEventListener(){}},navigator:{bluetooth:{requestDevice:async()=>device}},
  setTimeout:()=>1,clearTimeout(){},performance:{now:()=>100},
  localStorage:{getItem(){return null},setItem(){},removeItem(){}},
  PingpongSensor:{MOTION_TIMEOUT_MS:3000,createNotificationReader(onFrame){
   return (p,t)=>{for(let i=0;i<5;i++)onFrame({i},t,p);return [5,0,0];};
  }}};
 let deliver,click;
 const stream={addEventListener(_n,f){deliver=f;},async startNotifications(){}};
 const device={id:'test',gatt:{async connect(){return this;},async getPrimaryService(){return {getCharacteristic:async()=>stream};}},addEventListener(){}};
 vm.runInNewContext(source,sandbox);
 for(const clock of [undefined,createSampleClock()]){
  const seen=[];sandbox.window.bindBrowserPaddle({addEventListener(_n,f){click=f;}},{sampleClock:clock,onStatus(){},onDevice(){},onOffline(){},onFrame(...args){seen.push(args);}});
  click();await new Promise(setImmediate);deliver({target:{value:new DataView(new ArrayBuffer(100))}});
  assert.equal(seen.length,5);
  assert.deepEqual(seen.map(row=>row[1]),clock?[20,40,60,80,100]:[100,100,100,100,100]);
  assert.ok(seen.every(row=>row.length===(clock?4:3)));
 }
});
