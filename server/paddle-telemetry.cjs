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
function validDiagnostic(d){
 return keys(d,['v','l','b','u','x','m','state','c','source'])&&d.v===2&&
  vec(d.l,64)&&vec(d.b,1)&&vec(d.u,4)&&vec(d.x,3)&&vec(d.m,1)&&unit(d.c,0,1)&&
  ['still','micro','moving','swing','uncertain'].includes(d.state)&&['euler','quaternion'].includes(d.source);
}
function valid(b){
 const timeline=b?.v===2;
 return (timeline?keys(b,['v','session','seq','view','rows','events']):keys(b,['v','session','seq','view','rows'])&&b.v===1)&&
 typeof b.session==='string'&&/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(b.session)&&
 Number.isSafeInteger(b.seq)&&unit(b.seq,0,1000000)&&['classic','first-person','side'].includes(b.view)&&
 (!timeline||(['first-person','side'].includes(b.view)&&Array.isArray(b.events)&&b.events.length<=320&&b.events.every(validEvent)))&&
 Array.isArray(b.rows)&&(b.rows.length>0||timeline&&b.events.length>0)&&b.rows.length<=MAX_ROWS&&b.rows.every((r,i)=>
  keys(r,['t','a','g'],['e','p','s','r','d'])&&optional(r.d,validDiagnostic)&&unit(r.t,0,86400000)&&(!i||r.t>=b.rows[i-1].t)&&
  vec(r.a,32)&&vec(r.g,4000)&&(r.e===undefined||vec(r.e,360))&&
  (r.r===undefined||(timeline||r.d!==undefined)&&unit(r.r,r.t,86400000))&&(r.p===undefined||vec(r.p,1000))&&(r.s===undefined||unit(r.s,0,1)));
}
function makeServer({dir,origin,readToken,maxBytes=512*1024*1024,now=Date.now}){
 if(!origin||new URL(origin).origin!==origin)throw Error('Configure the exact TELEMETRY_ORIGIN (no trailing slash).');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 let used=0, buckets=new Map(), windowAt=now(), total=0;
 const reply=(res,code,message)=>{res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({status:message}));};
 const sessions=new Map();
 function index(session,seq,mtime){
  let entry=sessions.get(session);
  if(!entry){entry={session,updated:0,seqs:new Set()};sessions.set(session,entry);}
  entry.updated=Math.max(entry.updated,mtime);
  entry.seqs.add(seq);
 }
 for(const f of fs.readdirSync(dir,{withFileTypes:true})){
  const m=/^([a-f0-9-]{36})\.(0|[1-9]\d{0,6})\.json\.gz$/.exec(f.name);
  if(!f.isFile()||!f.name.endsWith('.json.gz'))continue;
  const stat=fs.statSync(path.join(dir,f.name));
  used+=stat.size;
  if(m)index(m[1],Number(m[2]),stat.mtimeMs);
 }
 const digest=s=>require('node:crypto').createHash('sha256').update(s).digest();
 const secret=typeof readToken==='string'&&/^\S{32,256}$/.test(readToken)?digest('Bearer '+readToken):null;
 function read(req,res){
  if(!secret)return reply(res,404,'not_found');
  if(!require('node:crypto').timingSafeEqual(secret,digest(req.headers.authorization||'')))
   return reply(res,401,'unauthorized');
  const q=new URL(req.url,origin).searchParams;
  const id=q.get('session'), cursor=q.get('after')??'-1';
  if([...q.keys()].some(k=>!['session','after'].includes(k)||q.getAll(k).length!==1)||
     !/^(?:-1|\d{1,7})$/.test(cursor))return reply(res,400,'query');
  const ok=data=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
  if(id===null){
   const all=[...sessions.values()].sort((a,b)=>b.updated-a.updated||a.session.localeCompare(b.session));
   const start=Number(cursor)+1;
   return ok({sessions:all.slice(start,start+50).map(({session,updated,seqs})=>({session,updated,batches:seqs.size})),
    next:start+50<all.length?start+49:null});
  }
  const entry=sessions.get(id);
  if(!entry)return reply(res,404,'unknown_session');
  const seqs=[...entry.seqs].filter(n=>n>Number(cursor)).sort((a,b)=>a-b);
  try{
   const batches=seqs.slice(0,4).map(n=>{
    const file=path.join(dir,id+'.'+n+'.json.gz');
    const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
    try{
     const stat=fs.fstatSync(fd);
     if(!stat.isFile()||stat.size>MAX_BODY+1024)throw Error();
     const record=JSON.parse(gunzipSync(fs.readFileSync(fd),{maxOutputLength:MAX_BODY+1024}));
     if(!valid(record.batch)||record.batch.session!==id||record.batch.seq!==n)throw Error();
     return {receivedAt:record.receivedAt,batch:record.batch};
    }finally{fs.closeSync(fd);}
   });
   return ok({batches,next:seqs.length>4?seqs[3]:null});
  }catch{return reply(res,503,'storage_unavailable');}
 }
 const server=http.createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
  if(req.method==='GET'&&req.url.split('?')[0]==='/api/paddle-telemetry/v1/sessions')return read(req,res);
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
   used+=data.length;index(batch.session,batch.seq,now());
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
 makeServer({dir:resolved,readToken:process.env.TELEMETRY_READ_TOKEN,origin:process.env.TELEMETRY_ORIGIN,maxBytes})
 .listen(port,'127.0.0.1',()=>console.log(`Paddle telemetry on 127.0.0.1:${port}`));
}
