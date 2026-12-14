'use strict';
const fs=require('node:fs');
const old=require('./paddle-baseline.cjs'), current=require('../src/hardware/paddle-orientation');
const xyz=([x,y,z])=>({x,y,z});
function streams(d){
 if(d.trials)return d.trials.map(t=>[t.direction,t.samples,t.result?.valid,t.options]);
 const groups=new Map();
 function add(id,t,a,g,e){
  if(!e)return;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push({t,accelerationG:xyz(a),angularVelocityDps:xyz(g),eulerDeg:xyz(e)});
 }
 if(d.chunks){
  for(const c of d.chunks)for(const [t,k,r] of c.rows)
   if(k==='motion')add(c.session,t,r.accelG,r.gyroDps,r.eulerDeg);
 }else{
  const batches=Array.isArray(d)?d:d.batches??[d];
  for(const item of batches){
   const b=item.batch??item;
   for(const r of b.rows)add(b.session,r.t,r.a,r.g,r.e);
  }
 }
 return [...groups];
}
function run(samples,model,options){
 const pose=model.trackPose(options);
 let peak=[0,0,0],end,still=0,rail=0;
 for(const m of samples){
  if(m.vision)pose.observe?.(m.vision);
  const {offset,diagnostic}=pose.sample(m,m.t);
  end=offset.map(v=>+(v*32).toFixed(2));
  peak=peak.map((x,i)=>Math.max(x,Math.abs(end[i])));
  if(diagnostic.still)still++;
  if(offset.some(x=>Math.abs(x)>.98))rail++;
 }
 return {end,peak,still,rail};
}
function replay(data){
 return streams(data).filter(([,s])=>s.length).map(([label,s,valid,options])=>{
  s.sort((a,b)=>a.t-b.t);
  const span=s.at(-1).t-s[0].t;
  return {label,valid,n:s.length,hz:span?+((s.length-1)*1000/span).toFixed(1):null,
   v1:run(s,old),v2:run(s,current,options)};
 });
}
module.exports={run,replay};
if(require.main===module)for(const file of process.argv.slice(2)){
 const bytes=fs.readFileSync(file);
 const data=JSON.parse(file.endsWith('.gz')?require('node:zlib').gunzipSync(bytes):bytes);
 console.log(JSON.stringify({file,results:replay(data)}));
}
