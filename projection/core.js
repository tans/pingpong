(function(root){
'use strict';
const WINDOW=150, FLIGHT=1650, BOUNCE=1020, RETURN=680, PAUSE=590;
function swingDetector(onSwing) {
 let last=null, quiet=0, armed=false, until=0;
 return {reset(){last=null;quiet=0;armed=false;until=0},push(t,speed){
  if(!Number.isFinite(t)||!Number.isFinite(speed))return;
  const prev=last;
  if(prev && t<=prev.t)return;
  if(!prev || t-prev.t>450){armed=false;quiet=0}
  last={t,speed};
  if(speed<=44){if(++quiet>=2&&t>=until)armed=true;return}
  if(speed<96){quiet=0;return}
  if(!armed||t<until)return;
  let peak=t;
  if(prev && t-prev.t<=190 && prev.speed<96)
    peak=prev.t+(96-prev.speed)/(speed-prev.speed)*(t-prev.t);
  quiet=0;armed=false;until=t+290;onSwing(peak);
 }};
}
function game(){
 let start=null, state='idle', last=null, swingAt=null, returnedAt=null, feedback='', feedbackUntil=0;
 let hit=0, miss=0, streak=0, best=0, age=0, speed=1;
 const note=(s,t)=>{feedback=s;feedbackUntil=t+650};
 function serve(t){start=t;state='incoming';swingAt=returnedAt=null;speed=Math.min(1.30,1+Math.floor(streak/4)*.045)}
 function advance(t){
  if(last!==null && t-last>500 && (state==='incoming'||state==='return'||state==='miss'))serve(t+330);
  last=t;age=Math.max(0,t-start)*speed;
  if(state==='incoming'){
   const impact=start+FLIGHT/speed;
   if(t>=impact && swingAt!==null){state='return';returnedAt=impact;hit++;streak++;best=Math.max(streak,best);note('好球',t)}
   else if(t>impact+WINDOW){state='miss';returnedAt=impact;miss++;streak=0;note('漏球',t)}
  }
  if(state==='return'&&t-returnedAt>RETURN+PAUSE || state==='miss'&&t-returnedAt>PAUSE)serve(t);
 }
 return {start(t){hit=miss=streak=best=0;feedback='';last=t;serve(t+450)},stop(){state='idle';feedback='';last=null;age=0},
  advance,swing(t,arrival=t){
   if(state!=='incoming'||swingAt!==null||t<start)return;
   const delta=t-(start+FLIGHT/speed);
   if(delta< -WINDOW)return note('早了',arrival);
   if(delta>WINDOW)return note('晚了',arrival);
   swingAt=t;advance(arrival);
  },
  view(t){
   const elapsed=state==='return'||state==='miss'?Math.max(0,t-returnedAt):0;
   return {state,age,elapsed,hit,miss,streak,best,armed:state==='incoming'&&Math.abs(t-(start+FLIGHT/speed))<=WINDOW,
     ready:state==='incoming'&&t<start,feedback:t<feedbackUntil?feedback:'',bounce:BOUNCE,flight:FLIGHT,returnMs:RETURN};
  }};
}
function parseWit(buffer, emit){
 let bytes=[];
 return function(chunk){
  bytes.push(...new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength));
  while(bytes.length>=2){
   if(bytes[0]!==0x55||![0x61,0x71].includes(bytes[1])){bytes.shift();continue}
   if(bytes.length<20)return;
   const p=Uint8Array.from(bytes.splice(0,20)), v=new DataView(p.buffer);
   if(p[1]===0x71){if(v.getUint16(2,true)===0x96)emit({mode:v.getInt16(4,true)});continue}
   const gyro=Math.hypot(v.getInt16(8,true),v.getInt16(10,true),v.getInt16(12,true))*2000/32768;
   emit({gyro});
  }
 };
}
const api={game,swingDetector,parseWit,WINDOW,FLIGHT,BOUNCE};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.Projection=api;
})(globalThis);
