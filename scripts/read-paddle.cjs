'use strict';
// Read only from an explicitly chosen origin. Never forward a bearer on redirect.
async function read(base,id,token){
 const url=new URL(base);
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('HTTPS required');
 if(!token||token.length<32)throw Error('Set TELEMETRY_READ_TOKEN');
 if(id)url.searchParams.set('session',id);
 let next=null;
 const items=[];
 do{
  if(next!==null)url.searchParams.set('after',next);
  const r=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('Read failed: HTTP '+r.status);
  const page=await r.json();
  items.push(...(id?page.batches:page.sessions));
  if(page.next!==null&&(!Number.isSafeInteger(page.next)||page.next<=(next??-1)))throw Error('Invalid pagination');
  next=page.next;
  if(next!==null)await new Promise(r=>setTimeout(r,1050));
 }while(next!==null);
 return items;
}
module.exports=read;
if(require.main===module)read(process.env.TELEMETRY_READ_URL||'https://pingpong.minapp.xin/paddle-log/api/paddle-telemetry/v1/sessions',process.argv[2],process.env.TELEMETRY_READ_TOKEN)
 .then(rows=>console.log(JSON.stringify(rows))).catch(e=>{console.error(e.message);process.exitCode=1;});
