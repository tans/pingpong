const SWING_ON=68, SUPER_SWING=.59, COUNTER_SWING=.78, NPC_SUPER_SPEED=1.60;
const gate=(speed,accel)=>Math.max(speed/SWING_ON,accel/.18,speed>=21?accel/.105:0);
const unit=n=>Math.max(0,Math.min(1,n));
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
function parseWit(emit,includeAxes=()=>false){
 let bytes=[];
 return function(chunk){
  bytes.push(...new Uint8Array(chunk.buffer,chunk.byteOffset,chunk.byteLength));
  while(bytes.length>=2){
   if(bytes[0]!==0x55||![0x61,0x71].includes(bytes[1])){bytes.shift();continue}
   if(bytes.length<20)return;
   const p=Uint8Array.from(bytes.splice(0,20)), v=new DataView(p.buffer);
   if(p[1]===0x71){if(v.getUint16(2,true)===0x96)emit({mode:v.getInt16(4,true)});else if(v.getUint16(2,true)===0x03)emit({rateCode:v.getUint16(4,true)});continue}
   const gyro=Math.hypot(v.getInt16(8,true),v.getInt16(10,true),v.getInt16(12,true))*2000/32768;
   const g=Math.hypot(v.getInt16(2,true),v.getInt16(4,true),v.getInt16(6,true))*16/32768;
   const sample={gyro,force:Math.abs(g-1)};
   if(includeAxes()){
    const vec=(offset,scale)=>({x:v.getInt16(offset,true)*scale/32768,y:v.getInt16(offset+2,true)*scale/32768,z:v.getInt16(offset+4,true)*scale/32768});
    sample.motion={accelerationG:vec(2,16),angularVelocityDps:vec(8,2000),eulerDeg:vec(14,180)};
   }
   emit(sample);
  }
 };
}

export {parseWit,swingDetector,strongest};
