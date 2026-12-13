(function(root){
'use strict';
const FLIGHT=1650, BOUNCE=1020, MIN_RETURN=680, MAX_RETURN=930, POINT_PAUSE=460;
const SWING_ON=68, SUPER_SWING=.59, COUNTER_SWING=.78, NPC_SUPER_SPEED=1.67;
const gate=(speed,accel)=>Math.max(speed/SWING_ON,accel/.18,speed>=21?accel/.105:0);
const SPEEDS=[1,.93,1.09,1.01,1.14,.97];
const unit=n=>Math.max(0,Math.min(1,n));
const returnDuration=strength=>MAX_RETURN-(MAX_RETURN-MIN_RETURN)*unit(strength);
function strongest(samples) {
 let frame=null,best=-1,power=0;
 for(const p of samples){
  if(!Number.isFinite(p.gyro)||!Number.isFinite(p.force))continue;
  const signal=gate(p.gyro,p.force);
  if(signal>best){frame=p;best=signal}
  power=Math.max(power,p.force);
 }
 return frame ? {gyro:frame.gyro,force:frame.force,power} : null;
}
function swingDetector(onSwing) {
 let last=null,armed=false,until=0;
 return {reset(){last=null;armed=false;until=0},push(t,speed,force=0,batchPower=force){
  if(!Number.isFinite(t)||!Number.isFinite(speed))return;
  let prev=last;
  if(prev&&t<=prev.t)return;
  if(!prev||t-prev.t>450){armed=false;prev=null}
  const strength=Number.isFinite(force)?Math.abs(force):0;
  const signal=gate(speed,strength);
  last={t,signal,strength};
  // A drop in swing effort is enough. A person does not have to stop their hand.
  if(signal<.82){armed=true;return}
  if(signal<1||!armed)return;
  armed=false; // A sustained peak is a single swing even across the cooldown.
  if(t<until)return;
  until=t+180;
  let peak=t;
  if(prev&&t-prev.t<=190&&prev.signal<1)
   peak=prev.t+(1-prev.signal)/(signal-prev.signal)*(t-prev.t);
  const measured=Math.max(strength,Number.isFinite(batchPower)?batchPower:0,prev&&t-prev.t<=155?prev.strength:0);
  onSwing(peak,unit((measured-.10)/1.10));
 }};
}
function game(){
 let start=0,state='idle',last=null,swingCue=-Infinity,queued=null,returnedAt=0,scoredAt=0;
 let hit=0,points=0,npcPoints=0,npcReturns=0,age=0,speed=1,returnMs=MAX_RETURN,serial=0,pressure=0,winning=false,strength=0,npcSuper=false,playerSuper=false;
 function feed(t,fromRally=false){
  start=t;state='incoming';age=0;winning=false;playerSuper=false;
  npcSuper=fromRally && ++npcReturns%5===0;
  const pace=SPEEDS[serial++%SPEEDS.length];
  speed=npcSuper?NPC_SUPER_SPEED:pace;
 }
 function advance(t){
  if(last!==null)t=Math.max(last,t);
  last=t;
  if(state==='return'&&t-returnedAt>=returnMs){
   const end=returnedAt+returnMs;
   if(winning){state='point';scoredAt=end;points++;pressure=0}
   else feed(end,true);
  }
  if((state==='point'||state==='lost')&&t-scoredAt>=POINT_PAUSE)feed(scoredAt+POINT_PAUSE);
  if(state!=='incoming'&&state!=='waiting')return;
  age=Math.max(0,t-start)*speed;
  if(age<FLIGHT)return;
  age=FLIGHT;
  if(queued===null){state='waiting';return}
  strength=queued;queued=null;
  if(npcSuper&&strength<COUNTER_SWING){
   state='lost';scoredAt=t;npcPoints++;pressure=0;return;
  }
  playerSuper=strength>=SUPER_SWING;
  pressure=playerSuper?pressure+1:Math.max(0,pressure-1);
  winning=playerSuper&&(strength>=.85||pressure>=2);
  state='return';returnedAt=t;returnMs=playerSuper?Math.round(565-120*strength):returnDuration(strength);hit++;
 }
 return {
  start(t){hit=points=npcPoints=npcReturns=serial=pressure=0;queued=null;last=t;swingCue=-Infinity;feed(t+450)},
  stop(){state='idle';last=null;age=0;swingCue=-Infinity;queued=null},
  advance,
  swing(_t,arrival=_t,power=.5){
   if(state==='idle'||!Number.isFinite(arrival))return;
   swingCue=arrival;
   const force=Number.isFinite(power)?unit(power):.5;
   queued=Math.max(queued??0,force); // at most one pending return
   advance(arrival);
  },
  view(t){
   const elapsed=state==='return'?Math.max(0,t-returnedAt):(state==='point'||state==='lost')?Math.max(0,t-scoredAt):0;
   return {state,age,elapsed,swingAge:t-swingCue,hit,points,npcPoints,npcSuper,playerSuper,queued:queued!==null,winning,strength,
    ready:state==='incoming'&&t<start,bounce:BOUNCE,flight:FLIGHT,returnMs};
  }
 };
}
function parseWit(emit){
 let bytes=[];
 return function(chunk){
  bytes.push(...new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength));
  while(bytes.length>=2){
   if(bytes[0]!==0x55||![0x61,0x71].includes(bytes[1])){bytes.shift();continue}
   if(bytes.length<20)return;
   const p=Uint8Array.from(bytes.splice(0,20)), v=new DataView(p.buffer);
   if(p[1]===0x71){if(v.getUint16(2,true)===0x96)emit({mode:v.getInt16(4,true)});continue}
   const gyro=Math.hypot(v.getInt16(8,true),v.getInt16(10,true),v.getInt16(12,true))*2000/32768;
   const g=Math.hypot(v.getInt16(2,true),v.getInt16(4,true),v.getInt16(6,true))*16/32768;
   emit({gyro,force:Math.abs(g-1)});
  }
 };
}
const api={game,swingDetector,parseWit,strongest,FLIGHT,BOUNCE,returnDuration,SUPER_SWING,COUNTER_SWING};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.Projection=api;
})(globalThis);

