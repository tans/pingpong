(function(root,make) {
  if(typeof module!=='undefined'&&module.exports)module.exports=make(require('./paddle-orientation'));
  else root.PingpongDisplacement=make(root.PingpongOrientation);
})(typeof globalThis!=='undefined'?globalThis:this,function(o){
  'use strict';
  const STILL_END=1500, MOVE_END=3500, END_MS=5500, G=9.80665;
  const norm=a=>Math.hypot(...a);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const mean=xs=>[0,1,2].map(i=>xs.reduce((s,x)=>s+x[i],0)/xs.length);
  const AXES={left:[0,-1],right:[0,1],up:[1,1],down:[1,-1],forward:[2,-1],back:[2,1]};
  const axis3=v=>[v.x,v.y,v.z];
  const valid=v=>v&&axis3(v).every(Number.isFinite);
  function startIsStable(rows){
    if(rows.length<5)return false;
    const values=rows.map(s=>o.apply(o.fromEuler(s.eulerDeg),axis3(s.accelerationG)));
    const avg=mean(values);
    return Math.sqrt(values.reduce((n,a)=>n+norm(sub(a,avg))**2,0)/values.length)*G<=.42 &&
      rows.every(s=>norm(axis3(s.angularVelocityDps))<=20);
  }
  const DIRECTION_NAMES=[['left','right'],['down','up'],['forward','back']];
  function launchDirection(acceleration, threshold){
    let prior=null;
    for(const v of acceleration){
      const axis=[0,1,2].sort((a,b)=>Math.abs(v[b])-Math.abs(v[a]))[0];
      const side=Math.abs(v[axis])>=threshold && Math.abs(v[axis])>=.70*norm(v)
        ? DIRECTION_NAMES[axis][v[axis]>0?1:0] : null;
      if(side && side===prior)return side;
      prior=side;
    }
    return null;
  }

  function integrate(samples, accel, constrain){
    const times=samples.map(s=>s.t);
    const T=(times[times.length-1]-times[0])/1000;
    const velocities=[[0,0,0]];
    for(let i=1;i<times.length;i++){
      const dt=(times[i]-times[i-1])/1000;
      velocities.push(velocities[i-1].map((v,k)=>v+dt*(accel[i-1][k]+accel[i][k])/2));
    }
    const end=velocities.at(-1);
    const corrected=velocities.map((v,i)=>v.map((x,k)=>x-(constrain&&T>0 ? end[k]*(times[i]-times[0])/1000/T:0)));
    const position=[0,0,0];
    for(let i=1;i<times.length;i++){
      const dt=(times[i]-times[i-1])/1000;
      for(let k=0;k<3;k++)position[k]+=dt*(corrected[i-1][k]+corrected[i][k])/2;
    }
    return {position,end};
  }

  function analyze(input,direction,cm=15){
    const aim=AXES[direction];
    if(!aim||!Number.isFinite(cm)||cm<=0)throw Error('动作或距离无效');
    const unique=new Map();
    let duplicates=0;
    for(const s of input){
      if(!Number.isFinite(s?.t)||s.t<0||s.t>END_MS||!valid(s.accelerationG)||!valid(s.angularVelocityDps)||!valid(s.eulerDeg))continue;
      if(unique.has(s.t))duplicates++;
      unique.set(s.t,s);
    }
    const rows=[...unique.values()].sort((a,b)=>a.t-b.t);
    const start=rows.filter(s=>s.t>=250&&s.t<STILL_END-120);
    const end=rows.filter(s=>s.t>=MOVE_END+200);
    const meta={sampleCount:rows.length,duplicates,
      spanHz:rows.length>1?1000*(rows.length-1)/(rows.at(-1).t-rows[0].t):null,
      holdSeconds:end.length>1?(end.at(-1).t-end[0].t)/1000:0,
      maxGapMs:rows.length>1?Math.max(...rows.slice(1).map((s,i)=>s.t-rows[i].t)):null};
    const invalid=reason=>({...meta,valid:false,reason});
    if(start.length<5||end.length<7||meta.holdSeconds<1.35||rows.at(-1).t<END_MS-260)
      return invalid('有效数据太少；保持连接并录完整');
    if(meta.maxGapMs>250)return invalid('有超过 250 ms 的收包空档；换一轮再测');
    const turn=o.fromEuler(start[Math.floor(start.length/2)].eulerDeg);
    if(Math.abs(o.bladeNormal(turn)[2])>.42)return invalid('起始拍面不够竖直');
    const ref=o.referenceFor(turn);
    const toWorld=s=>o.apply(o.fromEuler(s.eulerDeg),axis3(s.accelerationG));
    const gravity=mean(start.map(toWorld));
    const acc=s=>ref.inView(sub(toWorld(s),gravity)).map(v=>G*v);
    const startNoise=Math.sqrt(start.reduce((v,s)=>v+norm(acc(s))**2,0)/start.length);
    const movingGyro=ss=>Math.max(...ss.map(s=>norm(axis3(s.angularVelocityDps))));
    if(startNoise>.42||movingGyro(start)>20)return invalid('起点没有停稳');
    const finalAcc=end.map(acc);
    if(movingGyro(end)>20||Math.sqrt(finalAcc.reduce((s,v)=>s+norm(v)**2,0)/end.length)>.48)return invalid('终点没有停稳；先检查拍面是否转了');
    const move=rows.filter(s=>s.t>=STILL_END&&s.t<MOVE_END);
    let first=-1,last=-1,active=0;
    const threshold=Math.max(.36,startNoise*3);
    for(let i=0;i<move.length;i++){
      if(norm(acc(move[i]))<threshold)continue;
      if(first<0)first=i;
      last=i;active++;
    }
    if(active<2)return invalid('没有抓到可区分的起步和刹车；试一次清楚的平移');
    const begin=rows.indexOf(move[first]), finish=rows.indexOf(move[last]);
    const section=rows.slice(Math.max(0,begin-1),finish+2);
    if(section.length<3||section.at(-1).t-section[0].t<100)return invalid('移动段采样太短');
    const poseDrift=section.reduce((peak,s)=>{
      const R=ref.rotation(o.fromEuler(s.eulerDeg));
      const angle=Math.acos(Math.min(1,Math.max(-1,(R[0][0]+R[1][1]+R[2][2]-1)/2)))*180/Math.PI;
      return Math.max(peak,angle);
    },0);
    if(poseDrift>12||movingGyro(section)>80){
      const observedDirection=launchDirection(section.map(acc),threshold);
      return {...invalid('拍面转动，无法可靠估算距离'),observedDirection,poseDriftDeg:poseDrift};
    }
    const moveResult=integrate(section,section.map(acc),true);
    const axesCm=moveResult.position.map(v=>v*100);
    const holdCm=100*norm(integrate(end,finalAcc,false).position);
    const [axis,sign]=aim, actual=axesCm[axis], signedCm=sign*actual;
    return {...meta,valid:true,axis,sign,expectedCm:cm,signedCm,axesCm,
      directionOK:signedCm>0&&Math.abs(actual)>=Math.max(...axesCm.map(Math.abs)),
      errorCm:signedCm-cm,otherAxesCm:norm(axesCm.filter((_,i)=>i!==axis)),holdCm,
      moveDurationMs:section.at(-1).t-section[0].t,poseDriftDeg:poseDrift,terminalSpeedBeforeCorrectionMps:norm(moveResult.end)};
  }
  return {analyze,startIsStable,STILL_END,MOVE_END,END_MS};
});
