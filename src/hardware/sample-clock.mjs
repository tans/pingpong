// Preserve delivery timestamps; reconstruct only the chronology of samples
// already decoded from a notification. WT901 frames do not carry a clock.
export function createSampleClock(){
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
