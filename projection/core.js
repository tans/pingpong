(function(root){
'use strict';
const WINDOW=150, FLIGHT=1650, BOUNCE=1020, MIN_RETURN=470, MAX_RETURN=1050, MISS_PAUSE=430;
const SPEEDS=[1,.93,1.09,1.01,1.14,.97];
const unit=n=>Math.max(0,Math.min(1,n));
const returnDuration=strength=>MAX_RETURN-(MAX_RETURN-MIN_RETURN)*unit(strength);
function swingDetector(onSwing) {
 let last=null, quiet=0, armed=false, until=0;
 return {reset(){last=null;quiet=0;armed=false;until=0},push(t,speed,force=0){
  if(!Number.isFinite(t)||!Number.isFinite(speed))return;
  const prev=last;
  if(prev && t<=prev.t)return;
  if(!prev || t-prev.t>450){armed=false;quiet=0}
  const strength=Number.isFinite(force)?Math.abs(force):0;
  last={t,speed,strength};
  if(speed<=44){if(++quiet>=2&&t>=until)armed=true;return}
  if(speed<96){quiet=0;return}
  if(!armed||t<until)return;
  let peak=t;
  if(prev && t-prev.t<=190 && prev.speed<96)
    peak=prev.t+(96-prev.speed)/(speed-prev.speed)*(t-prev.t);
  quiet=0;armed=false;until=t+290;
  // Use the strongest available acceleration around onset, without waiting for another packet.
  const measured=Math.max(strength,prev&&t-prev.t<=155?prev.strength:0);
  onSwing(peak,unit((measured-.10)/1.10));
 }};
}
function game(){
 let start=null, state='idle', last=null, swingAt=null, returnedAt=null, feedback='', feedbackUntil=0;
 let hit=0, miss=0, streak=0, best=0, age=0, speed=1, returnMs=MAX_RETURN, serial=0;
 const note=(s,t)=>{feedback=s;feedbackUntil=t+650};
 function serve(t){
  start=t;state='incoming';age=0;swingAt=returnedAt=null;
  speed=Math.min(1.30,SPEEDS[serial++%SPEEDS.length]+Math.floor(streak/4)*.025);
 }
 function advance(t){
  if(last!==null && t-last>500 && (state==='incoming'||state==='return'||state==='miss'))serve(t+330);
  last=t;age=Math.max(0,t-start)*speed;
  if(state==='incoming'){
   const impact=start+FLIGHT/speed;
   if(t>=impact && swingAt!==null){
    state='return';returnedAt=impact;returnMs=returnDuration(swingAt.strength);
    hit++;streak++;best=Math.max(streak,best);note('好球',t);
   }
   else if(t>impact+WINDOW){state='miss';returnedAt=impact;miss++;streak=0;note('漏球',t)}
  }
  // On contact at the far paddle, the same ball starts the next flight with no serve pause.
  if(state==='return'&&t-returnedAt>=returnMs){serve(returnedAt+returnMs);age=(t-start)*speed}
  else if(state==='miss'&&t-returnedAt>MISS_PAUSE)serve(t);
 }
 return {start(t){hit=miss=streak=best=serial=0;feedback='';last=t;serve(t+450)},stop(){state='idle';feedback='';last=null;age=0},
  advance,swing(t,arrival=t,strength=.5){
   if(state!=='incoming'||swingAt!==null||t<start)return;
   const delta=t-(start+FLIGHT/speed);
   if(delta< -WINDOW)return note('早了',arrival);
   if(delta>WINDOW)return note('晚了',arrival);
   swingAt={strength:Number.isFinite(strength)?unit(strength):.5};advance(arrival);
  },
  view(t){
   const elapsed=state==='return'||state==='miss'?Math.max(0,t-returnedAt):0;
   return {state,age,elapsed,hit,miss,streak,best,armed:state==='incoming'&&Math.abs(t-(start+FLIGHT/speed))<=WINDOW,
     ready:state==='incoming'&&t<start,feedback:t<feedbackUntil?feedback:'',bounce:BOUNCE,flight:FLIGHT,returnMs};
  }};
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
const api={game,swingDetector,parseWit,WINDOW,FLIGHT,BOUNCE,returnDuration};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.Projection=api;
})(globalThis);

