(function(root,make){
 if(typeof module!=='undefined'&&module.exports)module.exports=make();
 else root.PingpongStream=make();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
// WT9011DCL BLE: volatile write only; do not issue SAVE or factory restore.
const FRAME_RATE_TARGET=50;
const RATE_REGISTER=0x03;
const RATE_50HZ=0x08;
const READ_MODE=Uint8Array.of(0xff,0xaa,0x27,0x96,0);
function writeGatt(writer,bytes){
 const fn=writer.properties?.write?(writer.writeValueWithResponse??writer.writeValue):
  (writer.writeValueWithoutResponse??writer.writeValue);
 if(!fn)throw Error('BLE write unavailable');
 return fn.call(writer,bytes);
}
async function request50Hz(write,isCurrent=()=>true,delay=ms=>new Promise(r=>setTimeout(r,ms))){
 const sequence=[[0xff,0xaa,0x69,0x88,0xb5],[0xff,0xaa,RATE_REGISTER,RATE_50HZ,0],[0xff,0xaa,0x27,RATE_REGISTER,0]];
 for(const [i,data] of sequence.entries()){
  if(!isCurrent())return false;
  if(i)await delay(i===1?30:130);
  if(!isCurrent())return false;
  await write(Uint8Array.from(data));
 }
 return isCurrent();
}
function createRateMeter({windowMs=2400,minMs=1000}={}){
 let rows=[],last=null;
 return {
  reset(){rows=[];last=null;},
  push(t,count){
   if(!Number.isFinite(t)||!Number.isSafeInteger(count)||count<1||(last!==null&&t<last))return null;
   if(last!==null&&t-last>1500)rows=[];
   last=t;
   if(rows.at(-1)?.t===t)rows.at(-1).n+=count;
   else rows.push({t,n:count});
   while(rows.length>1&&t-rows[0].t>windowMs)rows.shift();
   const span=t-rows[0].t;if(span<minMs)return null;
   let total=0,longestGapMs=0;
   for(let i=1;i<rows.length;i++){total+=rows[i].n;longestGapMs=Math.max(longestGapMs,rows[i].t-rows[i-1].t);}
   return {hz:1000*total/span,notificationHz:1000*(rows.length-1)/span,longestGapMs};
  }
 };
}

function createPaddleRate(render, {waitMs=400, delay=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const meter=createRateMeter();
 let phase='未连接', measured=null, mode=null, modeReply=null, epoch=0, reported=false, confirmedHz=null;
 const show=()=>render((measured?`实收 ${measured.hz.toFixed(1)} Hz · 通知 ${measured.notificationHz.toFixed(1)}/s · 到包最长间隔 ${Math.round(measured.longestGapMs)} ms`:'实收 — Hz')+' · '+phase);
 return {
  get confirmedHz(){return confirmedHz;},
  reset(connected=false){
   epoch++; mode=null; modeReply?.(); modeReply=null; reported=false; confirmedHz=null; meter.reset();
   measured=null; phase=connected?'等待确认模式':'未连接'; show();
  },
  unavailable(){phase='无法设置 50 Hz · 按当前速率继续';show();},
  packet(t,n){const next=meter.push(t,n);if(next){measured=next;show();}},
  register(reg,value){
   if(reg===0x96){mode=value;modeReply?.();return true;}
   if(reg===RATE_REGISTER){reported=true;confirmedHz=value===RATE_50HZ?FRAME_RATE_TARGET:null;phase=value===RATE_50HZ?'目标 50 Hz · 已读回':'未读回 50 Hz';show();return true;}
   return false;
  },
  async prepare(write,current){
   const stamp=epoch; const alive=()=>epoch===stamp&&current();
   const ready=new Promise(resolve=>{modeReply=resolve;});
   try{
    await write(READ_MODE);
    await Promise.race([ready,delay(waitMs)]);
    if(!alive())return;
    if(mode!==0){phase=mode===null?'模式未确认 · 按当前速率继续':'非游戏模式 · 未改频率';show();return;}
    phase='尝试 50 Hz';show();
    await request50Hz(write,alive,delay);
    if(!alive()||reported)return;
    phase='目标 50 Hz · 等待读回';show();
    await delay(waitMs);
    if(alive()&&!reported){phase='50 Hz 未读回 · 以实收为准';show();}
   }catch(_){
    if(alive()){phase='未设定 50 Hz · 按当前速率继续';show();}
   }finally{if(epoch===stamp)modeReply=null;}
  }
 };
}

// Preserve delivery timestamps; reconstruct only the chronology of samples
// already decoded from a notification. WT901 frames do not carry a clock.
function createSampleClock(){
 let last=null, nominal=null;
 return {
  reset(){last=null;nominal=null;},
  confirmRate(hz){nominal=Number.isFinite(hz)&&hz>=5&&hz<=200?1000/hz:null;},
  assign(receivedAt,count){
   if(!Number.isFinite(receivedAt)||!Number.isSafeInteger(count)||count<1)return [];
   const prev=last, t=prev===null?receivedAt:Math.max(receivedAt,prev);
   last=t;
   if(count===1)return [t]; // Never upscale one packet to several samples.
   const gap=prev===null?null:t-prev;
   // With no evidence from a prior notification use the confirmed period, if
   // available, else the 50-Hz target as an explicitly estimated starting point.
   const observed=gap===null?null:gap/count;
   let step=nominal??20;
   if(gap!==null&&gap<=180&&observed>=5&&observed<=100&&
      (nominal===null||observed>=nominal*.65&&observed<=nominal*1.5))step=observed;
   // Never stamp a new batch before the previous delivery or in the future.
   if(gap!==null)step=Math.min(step,observed);
   return Array.from({length:count},(_,i)=>t-(count-i-1)*step);
  }
 };
}

return {FRAME_RATE_TARGET,RATE_REGISTER,RATE_50HZ,READ_MODE,writeGatt,request50Hz,createRateMeter,createPaddleRate,createSampleClock};
});
