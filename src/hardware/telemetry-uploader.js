(function(root,factory){
 if(typeof module!=='undefined'&&module.exports)module.exports=factory;
 else root.createPaddleUploader=factory;
})(globalThis,function({view,version=1,endpoint='/api/paddle-telemetry/v1/batches',
 fetchImpl=globalThis.fetch.bind(globalThis),clock=()=>performance.now(),
 newId=()=>crypto.randomUUID(),schedule=setInterval,cancel=clearInterval,status=()=>{},
 compress=async blob=>{
  if(typeof CompressionStream!=='function')return null;
  return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
 }}){
 const cap=1125, queueCap=6;
 let timer=null, session=null, started=0, seq=0, rows=[], events=[], queue=[], pending=false, active=false,dropped=0;
 const vector=o=>o&&[o.x,o.y,o.z].every(Number.isFinite)?[o.x,o.y,o.z]:null;
 const message=s=>status(s+(dropped?' · 丢弃 '+dropped+' 帧':''));
 function stage(){
  if(!rows.length&&!events.length)return;
  while(queue.length>=queueCap){const i=pending?1:0;dropped+=queue[i].rows.length+(queue[i].events?.length??0);queue.splice(i,1);}
  queue.push({v:version,session,seq:seq++,view,rows,...(version===2?{events}:{})});rows=[];events=[];
 }
 async function flush(){
  stage();
  if(pending||!queue.length)return;
  pending=true;let delivered=false;const batch=queue[0];
  try{
   const plain=new Blob([JSON.stringify(batch)],{type:'application/json'});
   const packed=plain.size>=1024?await compress(plain).catch(()=>null):null;
   const gzip=packed&&packed.size<plain.size;
   const body=gzip?packed:plain,headers={'Content-Type':'application/json'};
   if(gzip)headers['Content-Encoding']='gzip';
   const r=await fetchImpl(endpoint,{method:'POST',headers,credentials:'same-origin',
    body,keepalive:body.size<60000,signal:AbortSignal.timeout(4500)});
   if(r.ok){delivered=true;queue.shift();message(active?'上传中 · 每 5 秒':'已停止上传');}
   else if(r.status===429||r.status>=500){message('服务器暂不可用，将重试');}
   else {dropped+=batch.rows.length+(batch.events?.length??0);queue.shift();message('上传被拒绝 ('+r.status+')');}
  }catch{message('网络未通，将重试');}
  finally{
   pending=false;
   if(!active){
    if(delivered&&queue.length){void flush();return;}
    if(queue.length){for(const batch of queue)dropped+=batch.rows.length+(batch.events?.length??0);queue=[];message('已停止 · 未送达数据已丢弃');}
   }
  }
 }
 return {
  get active(){return active;},
  start(){if(active||pending)return false;session=newId();seq=0;started=clock();dropped=0;rows=[];events=[];queue=[];active=true;
   timer=schedule(()=>void flush(),5000);message('上传中 · 每 5 秒');return true;},
  stop(){if(!active)return;active=false;cancel(timer);timer=null;void flush();},
  push(motion,time,position,power,receivedAt,d){
   if(!active||!motion)return;
   const a=vector(motion.accelerationG),g=vector(motion.angularVelocityDps),e=vector(motion.eulerDeg);
   if(!a||!g||!Number.isFinite(time)||time<started)return;
   const last=rows.at(-1)?.t||0,t=Math.max(last,Math.round(time-started));
   if(t>86400000){this.stop();return;}
   if(rows.length>=cap){dropped++;return;}
   const r={t,a,g};if(e)r.e=e;
   if(Array.isArray(position)&&position.length===3&&position.every(Number.isFinite))r.p=position;
   if(Number.isFinite(power))r.s=Math.max(0,Math.min(1,power));
   if((version===2||d?.algorithmVersion===2)&&Number.isFinite(receivedAt))r.r=Math.max(t,Math.min(86400000,Math.round(receivedAt-started)));
   if(d?.algorithmVersion===2){
    const round=v=>v.map(x=>Math.round(x*1e5)/1e5);
    r.d={v:2,l:round(d.linearG),b:round(d.bias),u:round(d.velocity),x:round(d.beforeLimit),
     m:round(d.mappedM),state:d.state,c:Math.round(d.confidence*100)/100,source:d.attitudeSource};
   }
   rows.push(r);
   if(rows.length===400)void flush();
  },
  event(kind,time,fields={}){
   if(!active||version!==2||!Number.isFinite(time)||time<started)return;
   const t=Math.max(events.at(-1)?.t??0,Math.round(time-started));
   if(t>86400000){this.stop();return;}
   if(events.length>=320){dropped++;return;}
   events.push({...fields,k:kind,t});
  }
 };
});
