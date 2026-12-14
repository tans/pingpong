'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {gzipSync,gunzipSync} = require('node:zlib');
const {randomUUID} = require('node:crypto');
const MAX_BODY=384*1024, MAX_ROWS=1250, WINDOW=60000;
const endpoint='/api/paddle-telemetry/v1/batches';
const unit=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const vec=(a,max)=>Array.isArray(a)&&a.length===3&&a.every(n=>unit(n,-max,max));
const keys=(o,required,optional=[])=>o&&typeof o==='object'&&!Array.isArray(o)&&
 required.every(k=>Object.hasOwn(o,k))&&Object.keys(o).every(k=>required.includes(k)||optional.includes(k));
const phases=['ready','flight','point','finished','idle','incoming','waiting','return','lost'];
const reasons=['two_bounces','wrong_table','net_return','miss','out','contact','timeout','no_table_player','no_table_opponent','gate_closed','not_receiver','not_landed','incoming_floor','incoming_net','return_floor','return_net','heavy_winner','weak_counter'];
const eventKinds=['draw','render_sample','swing_start','swing_detected','contact','reject','point','connected','input_ready','disconnected'];
const optional=(v,fn)=>v===undefined||fn(v);
function validEvent(e,i,list){
 return keys(e,['t','k'],['phase','b','p','leg','landed','actor','reason','s','age','pKind'])&&
  unit(e.t,0,86400000)&&(!i||e.t>=list[i-1].t)&&eventKinds.includes(e.k)&&
  optional(e.b,v=>vec(v,4096))&&optional(e.p,v=>vec(v,4096))&&
  optional(e.pKind,v=>v==='cosmetic_handle'&&e.k==='draw'&&e.p!==undefined)&&optional(e.phase,v=>phases.includes(v))&&optional(e.leg,v=>Number.isSafeInteger(v)&&unit(v,0,1000000))&&
  optional(e.landed,v=>typeof v==='boolean')&&optional(e.actor,v=>['player','opponent'].includes(v))&&
  optional(e.reason,v=>reasons.includes(v))&&optional(e.s,v=>unit(v,0,1))&&optional(e.age,v=>unit(v,-1000,10000));
}
function valid(b){
 const timeline=b?.v===2;
 return (timeline?keys(b,['v','session','seq','view','rows','events']):keys(b,['v','session','seq','view','rows'])&&b.v===1)&&
 typeof b.session==='string'&&/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(b.session)&&
 Number.isSafeInteger(b.seq)&&unit(b.seq,0,1000000)&&['classic','first-person','side'].includes(b.view)&&
 (!timeline||(['first-person','side'].includes(b.view)&&Array.isArray(b.events)&&b.events.length<=320&&b.events.every(validEvent)))&&
 Array.isArray(b.rows)&&(b.rows.length>0||timeline&&b.events.length>0)&&b.rows.length<=MAX_ROWS&&b.rows.every((r,i)=>
  keys(r,['t','a','g'],timeline?['e','p','s','r']:['e','p','s'])&&unit(r.t,0,86400000)&&(!i||r.t>=b.rows[i-1].t)&&
  vec(r.a,32)&&vec(r.g,4000)&&(r.e===undefined||vec(r.e,360))&&
  (r.r===undefined||unit(r.r,r.t,86400000))&&(r.p===undefined||vec(r.p,1000))&&(r.s===undefined||unit(r.s,0,1)));
}
function makeServer({dir,origin,maxBytes=512*1024*1024,now=Date.now}){
 if(!origin||new URL(origin).origin!==origin)throw Error('Configure the exact TELEMETRY_ORIGIN (no trailing slash).');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 let used=0, buckets=new Map(), windowAt=now(), total=0;
 for(const f of fs.readdirSync(dir,{withFileTypes:true}))if(f.isFile()&&f.name.endsWith('.json.gz'))used+=fs.statSync(path.join(dir,f.name)).size;
 const reply=(res,code,message)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:message}));};
 const server=http.createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
  if(req.url!==endpoint)return reply(res,404,'not_found');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,'method');}
  const requestOrigin = req.headers.origin;
  if (requestOrigin !== undefined && requestOrigin !== origin) return reply(res, 403, 'origin');
  if(req.headers['content-type']?.split(';')[0]?.trim()!=='application/json')return reply(res,415,'json_required');
  const encoding=req.headers['content-encoding']??'identity';
  if(!['identity','gzip'].includes(encoding))return reply(res,415,'encoding');
  if(Number(req.headers['content-length'])>MAX_BODY)return reply(res,413,'body_too_large');
  if(now()-windowAt>=WINDOW){windowAt=now();total=0;buckets.clear();}
  if(++total>600){res.setHeader('Retry-After','60');return reply(res,429,'busy');}
  const chunks=[];let size=0,over=false;
  try{
   for await(const chunk of req.iterator({destroyOnReturn:false})){
    size+=chunk.length;
    if(size>MAX_BODY){over=true;break;}
    chunks.push(chunk);
   }
  }catch{if(!over&&!res.destroyed)return reply(res,400,'incomplete');}
  if(over){if(!res.destroyed){res.setHeader('Connection','close');reply(res,413,'body_too_large');}return;}
  let dataIn=Buffer.concat(chunks);
  if(encoding==='gzip'){
   try{dataIn=gunzipSync(dataIn,{maxOutputLength:MAX_BODY});}
   catch(e){return e.code==='ERR_BUFFER_TOO_LARGE'?reply(res,413,'expanded_body_too_large'):reply(res,400,'gzip');}
  }
  let batch;
  try{batch=JSON.parse(dataIn.toString('utf8'));}catch{return reply(res,400,'json');}
  if(!valid(batch))return reply(res,422,'schema');
  const target=path.join(dir,`${batch.session}.${batch.seq}.json.gz`);
  const encoded=JSON.stringify(batch);
  try{
   if(fs.existsSync(target)){
    const prior=JSON.parse(gunzipSync(fs.readFileSync(target),{maxOutputLength:MAX_BODY+1024}).toString('utf8'));
    return JSON.stringify(prior.batch)===encoded?reply(res,200,'duplicate'):reply(res,409,'sequence_conflict');
   }
   const count=(buckets.get(batch.session)??0)+1;buckets.set(batch.session,count);
   if(count>18){res.setHeader('Retry-After','60');return reply(res,429,'session_rate');}
   const data=gzipSync(Buffer.from(JSON.stringify({receivedAt:new Date(now()).toISOString(),batch})+'\n'));
   if(used+data.length>maxBytes)return reply(res,507,'storage_full');
   const temp=path.join(dir,'.'+randomUUID()+'.part');
   try{fs.writeFileSync(temp,data,{flag:'wx',mode:0o600});fs.linkSync(temp,target);}
   finally{fs.rmSync(temp,{force:true});}
   used+=data.length;
   return reply(res,201,'stored');
  }catch{return reply(res,503,'storage_unavailable');}
 });
 return server;
}
module.exports={endpoint,makeServer,valid};
if(require.main===module){
 const port=Number(process.env.TELEMETRY_PORT||8788);
 const maxBytes=Number(process.env.TELEMETRY_MAX_BYTES||512*1024*1024);
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw Error('Invalid telemetry port or storage cap');
 const dir=process.env.TELEMETRY_DIR;
 if(!dir||!path.isAbsolute(dir)||!fs.existsSync(dir))throw Error('Create a private TELEMETRY_DIR outside the website root and use its absolute path.');
 const resolved=fs.realpathSync(dir), codeRoot=fs.realpathSync(path.join(__dirname,'..'));
 if(resolved===codeRoot||resolved.startsWith(codeRoot+path.sep))throw Error('TELEMETRY_DIR may not be inside the repository.');
 makeServer({dir:resolved,origin:process.env.TELEMETRY_ORIGIN,maxBytes})
 .listen(port,'127.0.0.1',()=>console.log(`Paddle telemetry on 127.0.0.1:${port}`));
}
