'use strict';
(() => {
  const $=id=>document.getElementById(id);
  const {analyze,startIsStable,STILL_END,MOVE_END,END_MS}=PingpongDisplacement;
  const KEY='pingpong.displacement-trials.v1', labels={left:'向左',right:'向右',up:'向上',down:'向下',forward:'向屏幕',back:'远离屏幕'};
  const go=$('start-test'), dir=$('direction-test'), meter=$('progress-test'), report=$('result-test'), exportBtn=$('export-test');
  const status=$('connection-test'), cue=$('cue-test'), sub=$('sub-test'), count=$('count-test'), list=$('trials-test');
  let job=null, online=false, previous=null, trials=[], pending=false;
  try {const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(Array.isArray(saved))trials=saved.slice(-12);}catch(_){}
  const f=(v,d=1)=>Number.isFinite(v)?v.toFixed(d):'—';
  function text(el,s){if(el.textContent!==s)el.textContent=s;}
  function controls(){go.disabled=!online||!!job;dir.disabled=!!job;exportBtn.disabled=!trials.length;}
  function summary(result){
    if(!result.valid)return (result.observedDirection?'起步信号：'+labels[result.observedDirection]+' · ':'')+result.reason;
    return (result.directionOK?'方向正确':'方向不符')+' · 沿目标方向 '+f(result.signedCm)+' cm（估算）';
  }
  function renderList(){
    const entries=trials.slice(-6).reverse().map(({direction,result})=>{const li=document.createElement('li');li.textContent=(labels[direction]||'—')+'：'+summary(result);return li;});
    list.replaceChildren(...entries);controls();
  }
  function record(reason){
    if(!job)return;
    const {samples,direction}=job;job=null;
    const result=analyze(samples,direction,15);
    if(reason){result.valid=false;result.reason=reason;delete result.observedDirection;}
    const entry={at:Date.now(),direction,expectedCm:15,frameClock:'host Bluetooth receive time',samples,result};
    trials.push(entry);trials=trials.slice(-12);
    let warning='';
    try{localStorage.setItem(KEY,JSON.stringify(trials));}catch(_){warning=' · 当前试验只在内存，建议先导出';}
    report.hidden=false;
    const rows=[summary(result),'有效帧 '+result.sampleCount+' · '+f(result.spanHz)+' Hz · 最长间隔 '+f(result.maxGapMs,0)+' ms'];
    if(result.valid)rows.push('X / Y / Z 位移：'+result.axesCm.map(v=>f(v)).join(' / ')+' cm',
      '末段静止输入的漂移估计 '+f(result.holdCm)+' cm（实际 '+f(result.holdSeconds)+' 秒）',
      '偏到其他轴 '+f(result.otherAxesCm)+' cm');
    report.replaceChildren(...rows.map(s=>{const p=document.createElement('p');p.textContent=s;return p;}));
    text(cue,result.valid||result.observedDirection?'这一轮完成':'未取得有效结果');text(sub,'选下一方向，或重复同一个动作'+warning);text(count,'测试结果');
    renderList();
  }
  go.onclick=()=>{
    if(!online||job)return;
    const t0=performance.now();
    job={t0,startedAt:t0,direction:dir.value,samples:[],armed:false};
    pending=true;meter.value=0;report.hidden=true;controls();
  };
  exportBtn.onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({format:'pingpong-displacement-test',version:1,trials},null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='pingpong-displacement-test.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  bindBrowserPaddle($('connect-test'),{
    onStatus(message,phase){text(status,message);if(phase==='unsupported')text(sub,'请在桌面 Chrome 里打开这个独立页面。');},
    onDevice(){},
    onFrame(motion,t){
      if(!motion)return;
      if(!online){online=true;controls();if(!job&&!trials.length){text(count,'第一轮');text(sub,'选好方向后，点击开始。');}}
      if(!job)return;
      const ms=t-job.t0;
      if(ms>=0&&ms<=END_MS&&job.samples.length<2000)job.samples.push({t:ms,
        accelerationG:motion.accelerationG,angularVelocityDps:motion.angularVelocityDps,eulerDeg:motion.eulerDeg});
    },
    onOffline(){online=false;record('蓝牙断开，保留中断前的样本');controls();}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)record('页面切到后台，请重测');});
  function frame(now){
    if(job){
      if(!job.armed && now-job.t0>=STILL_END){
        if(startIsStable(job.samples.filter(s=>s.t>=250&&s.t<STILL_END))){
          job.armed=true;
        }else if(now-job.startedAt>12000){
          record('没有检测到稳定起点，保持拍柄朝下后再试');requestAnimationFrame(frame);return;
        }else{
          job.t0=now;job.samples=[];meter.value=0;
          text(count,'1 / 3 · 起点');text(cue,'等球拍停稳');text(sub,'看到「开始移动」再挪动');pending=false;previous='baseline';
        }
      }
      const elapsed=Math.min(END_MS,now-job.t0), stage=elapsed<STILL_END?'baseline':elapsed<MOVE_END?'move':'hold';
      meter.value=Math.max(0,elapsed);
      if(previous!==stage||pending){
        previous=stage;pending=false;
        text(count,stage==='baseline'?'1 / 3 · 起点':stage==='move'?'2 / 3 · 移动':'3 / 3 · 终点');
        text(cue,stage==='baseline'?'先保持静止':stage==='move'?'开始移动 · '+labels[job.direction]:'停住，不要回中');
        text(sub,stage==='move'?'沿直线移动一小段，拍面尽量不转':'拍柄朝下，保持原方向');
      }
      if(now-job.t0>END_MS+45)record();
    }
    requestAnimationFrame(frame);
  }
  renderList();requestAnimationFrame(frame);
})();
