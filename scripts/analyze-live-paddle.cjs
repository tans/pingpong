'use strict';
const fs=require('node:fs');
const finite=Number.isFinite;
const rounded=x=>finite(x)?Math.round(x*1000)/1000:null;
const magnitude=v=>Array.isArray(v)&&v.length===3&&v.every(finite)?Math.hypot(...v):null;
const distance=(a,b)=>magnitude(a.map((v,i)=>v-b[i]));
const quantile=(xs,p)=>{const s=xs.filter(finite).sort((a,b)=>a-b);return rounded(s[Math.max(0,Math.ceil(p*s.length)-1)]);};
const xyz=v=>Array.isArray(v)&&v.length===3&&v.every(finite);
function analyze(log){
  if(log?.format!=='pingpong-live-paddle'||log.version!==1||!Array.isArray(log.chunks)) throw Error('不是运动记录 JSON');
  return log.chunks.map(c=>{
    const rows=c.rows||[], rx=[], screen=[], latency=[], alerts=[], outcomes={};
    let previousView=null,lastMotion=null,strokeCount=0,impacts=0, priorImpact=false, packets=0;
    for(const [t,kind,v] of rows){
      if(kind==='rx'){packets++;if(finite(v.gapMs)&&v.gapMs>=0)rx.push(v.gapMs);continue}
      if(kind==='motion'){
        if(v.stroke)strokeCount++;
        if(v.decision)outcomes[v.decision]=(outcomes[v.decision]||0)+1;
        lastMotion={t,...v};continue;
      }
      if(kind!=='view')continue;
      if(v.impact&&!priorImpact)impacts++;
      priorImpact=v.impact;
      if(v.mode!=='空间对打'||!v.connected||!xyz(v.positionM)){previousView=null;continue}
      if(previousView){
        const dt=t-previousView.t,d=distance(v.positionM,previousView.positionM);
        if(dt>0&&dt<200)screen.push(d*1000/dt);
        if(dt>0&&dt<200&&d>.075&&lastMotion&&Math.abs(t-lastMotion.t)<140){
          const g=magnitude(lastMotion.accelG), w=magnitude(lastMotion.gyroDps);
          if(g!==null&&w!==null&&Math.abs(g-1)<.12&&w<18&&alerts.length<20)
            alerts.push({atMs:t,moveCm:rounded(d*100),latestGyroDps:rounded(w)});
        }
      }
      if(lastMotion?.offset&&xyz(lastMotion.offset)&&t>=lastMotion.t&&t-lastMotion.t<=150)
        latency.push(t-lastMotion.t);
      previousView={t,positionM:v.positionM};
    }
    return {source:c.meta?.source,seq:c.seq,durationMs:c.durationMs,packets,dropped:c.dropped,
      receiveGapMs:{median:quantile(rx,.5),p95:quantile(rx,.95),max:quantile(rx,1)},
      screenSampleSpeedMps:{p95:quantile(screen,.95),max:quantile(screen,1)},
      lastMotionFrameAgeMs:{p95:quantile(latency,.95)},strokeCount,outcomes,impacts,
      largeScreenMovesWithQuietLatestInput:alerts};
  });
}
if(require.main===module){
  try {
    const file=process.argv[2];
    if(!file)throw Error('用法：node scripts/analyze-live-paddle.cjs pingpong-motion-live.json');
    console.log(JSON.stringify({segments:analyze(JSON.parse(fs.readFileSync(file,'utf8'))),
      note:'时刻是主机收包时刻。低动量提示需要逐帧复核；不是传感器物理延迟或真实位置。'},null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={analyze};
