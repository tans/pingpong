(function(root){
'use strict';
const P=typeof module==='object'&&module.exports?require('./physics'):root.ProjectionPhysics;
const FLIGHT=1360, BOUNCE=850, MIN_RETURN=965, MAX_RETURN=1175;
const START_X=134, CATCH_X=805, START_Y=250, CATCH_Y=270;
const SWING_ON=68, SUPER_SWING=.59, COUNTER_SWING=.78, NPC_SUPER_SPEED=1.60;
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
 let state='idle',clock=0,last=null,carry=0,due=0,legAt=0,swingCue=-Infinity,queued=null,returnedAt=0;
 let hit=0,points=0,npcPoints=0,npcReturns=0,serial=0,pressure=0,winning=false,strength=0;
 let npcSuper=false,playerSuper=false,counter=false,landings=0,lastBounce=null,firstFloor=0,floorHits=0,fallenAt=0;
 const b={x:START_X,y:START_Y,vx:0,vy:0,rest:false};
 function next(t){
  state='ready';due=t;winning=playerSuper=npcSuper=counter=false;
  Object.assign(b,{x:START_X,y:START_Y,vx:0,vy:0,rest:false});lastBounce=null;
 }
 function npc(fromRally=false,ordinary=false){
  state='incoming';legAt=clock;winning=playerSuper=false;landings=0;
  npcSuper=fromRally && (++npcReturns%5===0) && !ordinary;
  P.launch(b,CATCH_X,CATCH_Y,FLIGHT/(npcSuper?NPC_SUPER_SPEED:SPEEDS[serial++%SPEEDS.length]));
 }
 function drop(won){
  state=won?'point':'lost';fallenAt=clock;floorHits=0;firstFloor=0;pressure=0;
  if(won)points++;else npcPoints++;
 }
 function strike(){
  if(queued===null)return;
  strength=queued;queued=null;
  if(npcSuper&&strength<COUNTER_SWING){drop(false);return}
  counter=npcSuper;
  playerSuper=strength>=SUPER_SWING;
  pressure=playerSuper?pressure+1:Math.max(0,pressure-1);
  // Returning Smile's super always gives Smile the next ordinary return.
  winning=!counter&&playerSuper&&(strength>=.85||pressure>=2);
  state='return';returnedAt=clock;landings=0;hit++;
  P.launch(b,START_X,START_Y,playerSuper?Math.round(795-67*strength):returnDuration(strength));
 }
 function onContact(e){
  if(e.kind==='table'||e.kind==='floor'){
   lastBounce={...e,time:clock};
   if(e.kind==='table')landings++;
   else{
    if(state==='incoming'||state==='return')drop(state==='incoming');
    if(!floorHits)firstFloor=clock;
    floorHits++;
   }
  }
  if(e.kind==='net'&&(state==='incoming'||state==='return'))drop(state==='incoming');
 }
 function step(){
  if(state==='idle')return;
  if(state==='ready'){if(clock>=due)npc();else return}
  if(state==='waiting'){strike();if(state==='waiting')return}
  P.move(b,P.STEP_MS/1000,onContact);
  if(state==='incoming'&&b.x>=CATCH_X){
   if(!landings){drop(true);return}
   state='waiting';strike();
  }else if(state==='return'&&b.x<=START_X){
   if(!landings){drop(false);return}
   if(winning)drop(true);else npc(true,counter);
  }else if(state==='point'||state==='lost'){
   if((floorHits>=2&&clock-lastBounce.time>=150)||clock-fallenAt>2050)next(clock+180);
  }
 }
 function advance(t){
  if(!Number.isFinite(t))return;
  if(last===null){last=t;return}
  if(t<last)return;
  carry+=Math.min(t-last,100);last=t;
  for(;carry+1e-7>=P.STEP_MS;carry-=P.STEP_MS){clock+=P.STEP_MS;step()}
 }
 return {
  start(t){hit=points=npcPoints=npcReturns=serial=pressure=0;queued=null;clock=0;carry=0;last=t;swingCue=-Infinity;next(450)},
  stop(){state='idle';last=null;carry=0;swingCue=-Infinity;queued=null},
  advance,
  swing(_t,arrival=_t,power=.5){
   if(state==='idle'||!Number.isFinite(arrival))return;
   advance(arrival);swingCue=arrival;
   const force=Number.isFinite(power)?unit(power):.5;
   queued=Math.max(queued??0,force); // at most one pending return
   if(state==='waiting')strike();
  },
  view(t){
   const elapsed=state==='return'?Math.max(0,clock-returnedAt):(state==='point'||state==='lost')?Math.max(0,clock-fallenAt):0;
   return {state,age:Math.max(0,clock-legAt),elapsed,swingAge:t-swingCue,hit,points,npcPoints,npcSuper,playerSuper,
    queued:queued!==null,winning,strength,ready:state==='ready',
    ball:state==='idle'?null:{x:b.x,y:b.y},bounce:lastBounce?{...lastBounce,age:clock-lastBounce.time}:null};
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

