const assert=require('node:assert/strict');
const P=require('./physics'),{game,parseWit,swingDetector,strongest,returnDuration}=require('./core');
const tick=(state,s,e,dt=10)=>{for(let t=s;t<=e;t+=dt)state.advance(t);state.advance(e)};
function contactProbe(start,seconds){
 const b={...start},contacts=[];
 for(let i=0;i<seconds*240;i++)P.move(b,P.STEP_MS/1000,e=>contacts.push(e));
 assert(b.y<=P.FLOOR_Y-P.R+.001);
 return {b,contacts};
}
const floor=contactProbe({x:80,y:225,vx:33,vy:40},2.5).contacts.filter(x=>x.kind==='floor');
assert(floor.length>=3);assert(floor[0].outgoingY<0);
assert(Math.abs(floor[1].outgoingY)<Math.abs(floor[0].outgoingY));
const net=contactProbe({x:400,y:278,vx:600,vy:-75},.15).contacts;
assert(net.some(e=>e.kind==='net'));
for(const t of [780,1060]){
 const b={x:805,y:257,vx:0,vy:0};
 P.launch(b,134,250,t);
 const p=contactProbe(b,t/1000).contacts;
 const bounced=p.find(e=>e.kind==='table');
 assert(bounced&&bounced.x>139&&bounced.x<480&&bounced.outgoingY<0);
 assert(!p.some(e=>e.kind==='net'));
}
function waitUntil(g,start,end,cond,dt=10){
 for(let t=start;t<=end;t+=dt){g.advance(t);if(cond(g.view(t)))return t}
 throw Error('state not reached');
}
for(const when of [25,730,1800,2400,6200]){
 const g=game();g.start(0);tick(g,0,when);g.swing(when,when,.3);
 waitUntil(g,when,when+2300,v=>v.hit===1);
 assert.equal(g.view(when).points,0);
}
const heavy=game();heavy.start(0);heavy.swing(0,0,.93);
let impacts=[],lastBounce=null;
for(let t=10;t<4100;t+=10){
 heavy.advance(t);const v=heavy.view(t);
 if(v.bounce&&v.bounce.time!==lastBounce){lastBounce=v.bounce.time;impacts.push([v.state,v.bounce.kind])}
}
assert.equal(heavy.view(4100).points,1);
assert(impacts.some(([state,k])=>state==='return'&&k==='table'));
assert(impacts.filter(([state,k])=>state==='point'&&k==='floor').length>=2);
function npcCase(){
 const g=game();g.start(0);let n=0,prev='';
 for(let t=10;t<22000;t+=10){
  g.advance(t);const v=g.view(t);
  if(v.state==='incoming'&&prev==='return'){n++;assert.equal(v.npcSuper,n%5===0)}
  if(v.state==='waiting'){if(v.npcSuper){assert.equal(n,5);return [g,t]}g.swing(t,t,.32)}
  prev=g.view(t).state;
 }
 throw Error('no NPC super');
}
const [a,ta]=npcCase(),[b,tb]=npcCase();const before=a.view(ta).hit;
tick(a,ta,ta+1500);a.swing(ta+1500,ta+1500,.94);
assert.equal(a.view(ta+1500).state,'return');assert.equal(a.view(ta+1500).hit,before+1);
const back=waitUntil(a,ta+1510,ta+3600,v=>v.state==='incoming');
assert.equal(a.view(back).npcSuper,false);assert.equal(a.view(back).points,0);
b.swing(tb,tb,.4);assert.equal(b.view(tb).npcPoints,1);assert.equal(b.view(tb).state,'lost');
const dtRun=(dt)=>{const g=game();g.start(0);g.swing(0,0,.33);tick(g,0,2500,dt);return g.view(2500)};
assert(Math.abs(dtRun(8).ball.x-dtRun(32).ball.x)<.01);
assert(Math.abs(dtRun(8).ball.y-dtRun(32).ball.y)<.01);
assert(returnDuration(.2)>returnDuration(.58));
assert.equal(strongest([{gyro:41,force:.2},{gyro:54,force:.06}]).force,.2);
const pulses=[];const d=swingDetector((...a)=>pulses.push(a));
for(const row of [[0,40,.08],[100,46,.08],[200,84,.14],[300,44,.08],[400,45,.08],[500,82,.14]])d.push(...row);
assert.equal(pulses.length,2);
const frames=[];const parser=parseWit(v=>frames.push(v));const frame=new Uint8Array(20);frame.set([0x55,0x71,0x96]);
parser(frame.subarray(0,8));parser(frame.subarray(8));assert.deepEqual(frames,[{mode:0}]);
console.log('Physics: real table bounce, net hit, diminishing floor bounces, deterministic frame pacing, no timing gate, 5th NPC super and ordinary counter-return.');
