// WT9011DCL BLE: volatile write only; do not issue SAVE or factory restore.
export const FRAME_RATE_TARGET=50;
export const RATE_REGISTER=0x03;
export const RATE_50HZ=0x08;
export const READ_MODE=Uint8Array.of(0xff,0xaa,0x27,0x96,0);
export function writeGatt(writer,bytes){
 const fn=writer.properties?.write?(writer.writeValueWithResponse??writer.writeValue):
  (writer.writeValueWithoutResponse??writer.writeValue);
 if(!fn)throw Error('BLE write unavailable');
 return fn.call(writer,bytes);
}
export async function request50Hz(write,isCurrent=()=>true,delay=ms=>new Promise(r=>setTimeout(r,ms))){
 const sequence=[[0xff,0xaa,0x69,0x88,0xb5],[0xff,0xaa,RATE_REGISTER,RATE_50HZ,0],[0xff,0xaa,0x27,RATE_REGISTER,0]];
 for(const [i,data] of sequence.entries()){
  if(!isCurrent())return false;
  if(i)await delay(i===1?30:130);
  if(!isCurrent())return false;
  await write(Uint8Array.from(data));
 }
 return isCurrent();
}
export function createRateMeter({windowMs=2400,minMs=1000}={}){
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
