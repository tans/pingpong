const assert=require('node:assert/strict');
const {game,parseWit,swingDetector,strongest,returnDuration}=require('./core');
const tick=(state,s,e)=>{for(let t=s;t<=e;t+=10)state.advance(t)};
const flight=2100;
function hitAt(strength,when=1600){
 const g=game();g.start(0);tick(g,0,when);g.swing(when,when,strength);
 if(when<flight){tick(g,when+10,flight);g.advance(flight);}
 return g;
}
for(const when of [25,700,1300,2080,2300,4900,9500]){
 const g=hitAt(.4,when);
 assert.equal(g.view(Math.max(flight,when)).hit,1,`swing at ${when}`);
}
const idle=game();idle.start(0);tick(idle,0,20000);
assert.equal(idle.view(20000).state,'waiting');assert.equal(idle.view(20000).hit,0);
idle.swing(20010,20010,.3);assert.equal(idle.view(20010).hit,1);
assert(returnDuration(.2)-returnDuration(.8)<200);assert(returnDuration(.2)>returnDuration(.8));
const g=hitAt(.4);const far=flight+g.view(flight).returnMs;
g.swing(2220,2220,.68);g.swing(2310,2310,.71);
tick(g,2320,far+1900);
assert.equal(g.view(far+1900).hit,2);assert.equal(g.view(far+1900).points,0);
tick(g,far+1910,far+4200);assert.equal(g.view(far+4200).points,0);
const h=hitAt(.92);assert.equal(h.view(flight).winning,true);
tick(h,2110,3000);assert.equal(h.view(3000).points,1);
const two=hitAt(.67);assert.equal(two.view(flight).winning,false);
two.swing(2240,2240,.67);tick(two,2250,5700);
assert.equal(two.view(5700).points,1);assert.equal(two.view(5700).hit,2);
assert.deepEqual(strongest([{gyro:42,force:.2},{gyro:52,force:.06}]),{gyro:42,force:.2,power:.2});
const recognized=[];const d=swingDetector((...x)=>recognized.push(x));
for(const x of [[0,40,.08],[100,46,.08],[200,84,.14],[300,44,.08],[400,45,.08],[500,82,.14],[600,84,.14]])
 d.push(...x);
assert.equal(recognized.length,2);
const frames=[];const p=parseWit(v=>frames.push(v));const frame=new Uint8Array(20);frame.set([0x55,0x71,0x96]);
p(frame.subarray(0,8));p(frame.subarray(8));assert.deepEqual(frames,[{mode:0}]);
console.log('No early/late cutoff, wait without autoplay, one queued return, close power speeds and heavy-only wins verified.');
function fifth(){
 const g=game();g.start(0);
 let t=0,npc=0,lastState='';
 for(;t<30000;t+=10){
  g.advance(t);const v=g.view(t);
  if(v.state==='incoming'&&lastState==='return'){
   npc++;
   assert.equal(v.npcSuper,npc%5===0);
   if(npc===5)break;
  }
  if(v.state==='waiting'&&!v.npcSuper)g.swing(t,t,.31);
  lastState=g.view(t).state;
 }
 assert.equal(npc,5);
 return {g,t};
}
const a=fifth(),b=fifth(),c=fifth();
const count=a.g.view(a.t).hit;
a.g.swing(a.t,a.t,.7);tick(a.g,a.t+10,a.t+1250);
assert.equal(a.g.view(a.t+1250).npcPoints,1);
assert.equal(a.g.view(a.t+1250).hit,count);
b.g.swing(b.t+2300,b.t+2300,.92);
assert(b.g.view(b.t+2300).state==='return');
assert(b.g.view(b.t+2300).playerSuper);
assert.equal(b.g.view(b.t+2300).hit,count+1);
tick(c.g,c.t+10,c.t+4200);
assert.equal(c.g.view(c.t+4200).state,'waiting');
assert.equal(c.g.view(c.t+4200).npcPoints,0);
assert(hitAt(.67).view(flight).returnMs<hitAt(.40).view(flight).returnMs-220);
console.log('Every fifth Smile return is super; weak fails, extra-hard counters even well after arrival.');
