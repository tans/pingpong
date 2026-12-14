(()=>{
'use strict';
const {createSampleClock,createPaddleRate}=PingpongStream;
const $=id=>document.getElementById(id);
const names={still:'静止 10 秒',left:'左移 15 cm',right:'右移 15 cm',up:'上移 15 cm',down:'下移 15 cm',
 forward:'向屏幕 15 cm',back:'远离屏幕 15 cm',turn:'原地转腕',forehand:'正手空挥',backhand:'反手空挥',home:'移动后回到原点'};
const plan=['still',...Array.from({length:5},()=>Object.keys(names).slice(1)).flat()];
const saved=PingpongOrientation.savedMount();
if(saved.sensorArm){
 $('sensor').value=String(saved.sensorArm[1]*100);
 $('blade').value=String(saved.bladeArm[1]*100);
}
$('apply').onclick=()=>{
 if(['sensor','blade'].some(k=>!$(k).checkValidity()||!$(k).value))return;
 try{
  localStorage.setItem('pingpong.mount.cm',JSON.stringify([+$('sensor').value,+$('blade').value]));
  $('mount').textContent='已保存，重新打开对打页面后生效。两项填 0 可恢复。';
 }catch{$('mount').textContent='浏览器不允许保存。';}
};
const trials=[];
let job=null,online=false,pose,marker=null,stream=null;
function controls(){
 $('start').disabled=!online||!!job||trials.length>=plan.length;
 $('stop').disabled=!job;$('save').disabled=!trials.length;
 for(const key of ['sensor','blade','camera','scale','apply'])$(key).disabled=!!job;
 if(!job)$('cue').textContent=trials.length===plan.length?'测试完成':(trials.length+1)+' / '+plan.length+'　'+names[plan[trials.length]];
}
function cancel(){job=null;$('progress').value=0;controls();}
$('stop').onclick=cancel;
$('start').onclick=()=>{
 if(['sensor','blade','scale'].some(k=>!$(k).checkValidity()||!$(k).value))return;
 const direction=plan[trials.length];
 const options={sensorArm:[0,+$('sensor').value/100,0],bladeArm:[0,+$('blade').value/100,0]};
 pose=PingpongOrientation.trackPose(options);
 job={direction,options,samples:[],start:performance.now(),duration:direction==='still'?10000:5000,
  expectedCm:['left','right','up','down','forward','back'].includes(direction)?15:null};
 if(marker&&job.start-marker.time<120)job.origin=marker;
 controls();
};
const fmt=v=>v.map(n=>(n*100).toFixed(1)).join(' / ')+' cm';
window.bindBrowserPaddle($('connect'),{
 rate:createPaddleRate(s=>$('rate').textContent=s),sampleClock:createSampleClock(),
 onDevice(){},onOffline(){online=false;cancel();},
 onStatus(s){$('status').textContent=s;},
 onFrame(m,now,packet,received){
  if(!m)return;
  if(!online){online=true;controls();}
  if(!job||now<job.start)return;
  const t=now-job.start;
  $('progress').value=t/job.duration;
  $('cue').textContent=job.direction==='still'?names.still:t<1500?'起点停稳':t<3500?names[job.direction]:'保持终点';
  const {accelerationG,angularVelocityDps,eulerDeg}=m;
  const row={t,received:received-job.start,accelerationG,angularVelocityDps,eulerDeg};
  if(job.origin&&marker&&marker.time<=now&&now-marker.time<100&&marker.time!==job.last){
   job.last=marker.time;
   const scale=.15/Number($('scale').value);
   row.vision=[(marker.x-job.origin.x)*scale,(job.origin.y-marker.y)*scale,null];
   pose.observe(row.vision);
  }
  const {diagnostic:d}=pose.sample(row,t);
  row.diagnostic=d;job.samples.push(row);
  $('reading').textContent='拍心 '+fmt(d.beforeLimit)+'　握柄 '+fmt(d.gripM);
  if(t>=job.duration){
   const s=job.samples,hz=(s.length-1)*1000/(t-s[0].t);
   const stable=(a,b)=>s.some(r=>r.t>=a&&r.t<=b&&r.diagnostic.still);
   const valid=Number.isFinite(hz)&&hz>=8&&stable(300,1400)&&stable(t-800,t)&&s.every(r=>!r.diagnostic.uncertain);
   job.result={valid,hz,position:d.beforeLimit};
   $('result').textContent=names[job.direction]+' · '+(valid?'已记录':'停稳或采样不足，已标记')+' · '+fmt(d.beforeLimit);
   trials.push(job);cancel();
  }
 }
});
$('save').onclick=()=>{
 const url=URL.createObjectURL(new Blob([JSON.stringify({format:'paddle-lab',version:2,trials})],{type:'application/json'}));
 const a=document.createElement('a');a.href=url;a.download='paddle-lab.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
const video=document.createElement('video'),canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
video.muted=true;video.playsInline=true;
function scan(){
 if(!stream)return;
 ctx.setTransform(-1,0,0,1,320,0);ctx.drawImage(video,0,0,320,240);ctx.resetTransform();
 const data=ctx.getImageData(0,0,320,240).data;
 let x=0,y=0,n=0,xx=0,yy=0;
 for(let i=0;i<data.length;i+=4){
  const g=data[i+1];
  if(g<90||g<1.55*data[i]||g<1.55*data[i+2])continue;
  const u=(i/4)%320,v=Math.floor(i/1280);
  x+=u;y+=v;xx+=u*u;yy+=v*v;n++;
 }
 marker=null;
 if(n>=12&&n<=2000&&(xx+yy)/n-(x*x+y*y)/(n*n)<400){
  marker={x:x/n,y:y/n,time:performance.now()};
  ctx.strokeStyle='#fff';ctx.strokeRect(marker.x-9,marker.y-9,18,18);
 }
 $('vision').textContent=marker?'标记坐标 '+Math.round(marker.x)+' / '+Math.round(marker.y)+' px':'未检测到单一绿色标记';
 if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(scan);
 else requestAnimationFrame(scan);
}
function close(){
 stream?.getTracks().forEach(t=>t.stop());stream=marker=video.srcObject=null;
 canvas.hidden=true;$('vision').textContent='';$('camera').textContent='开启本地相机';
}
$('camera').onclick=async()=>{
 if(stream)return close();
 try{
  stream=await navigator.mediaDevices.getUserMedia({video:{aspectRatio:4/3},audio:false});
  video.srcObject=stream;await video.play();canvas.hidden=false;$('camera').textContent='关闭相机';scan();
 }catch{close();$('vision').textContent='无法打开相机，可继续使用 IMU。';}
};
window.addEventListener('pagehide',close);
controls();
})();
