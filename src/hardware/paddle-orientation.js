(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make();
  else root.PingpongOrientation = make();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const worldUp = [0, 0, 1];
  const transpose = matrix => [0, 1, 2].map(index => matrix.map(row => row[index]));
  const apply = (matrix, [x, y, z]) => matrix.map(row => row[0] * x + row[1] * y + row[2] * z);
  const cross = ([ax, ay, az], [bx, by, bz]) => [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const bladeNormal = rotation => rotation.map(row => row[2]);

  // The sensor's Euler output spells out the intrinsic Z-Y-X rotation.
  function fromEuler({x: roll, y: pitch, z: yaw}) {
    const [x, y, z] = [roll, pitch, yaw].map(value => value * Math.PI / 180);
    const cx = Math.cos(x), cy = Math.cos(y), cz = Math.cos(z);
    const sx = Math.sin(x), sy = Math.sin(y), sz = Math.sin(z);
    return [
      [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
      [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
      [-sy, cy * sx, cy * cx]
    ];
  }

  function fromMotion({quaternion, eulerDeg}) {
    if (!quaternion) return fromEuler(eulerDeg);
    const {w, x, y, z} = quaternion;
    return [
      [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]
    ];
  }

  function referenceFor(neutral, heading) {
    // The module lies flat against the blade. Use the blade and gravity rather than
    // the module's X/Y mounting angle to set the screen's horizontal and vertical axes.
    const sensorAxes = transpose(neutral);
    const [nx, ny] = heading || sensorAxes[2];
    const side = Math.hypot(nx, ny) > 0.35 ? [-ny, nx, 0] : [...sensorAxes[0].slice(0, 2), 0];
    const right = side.map(axis => axis / Math.hypot(...side));
    const view = [right, worldUp, cross(right, worldUp)];
    // Mount roll follows the handle at calibration. Keep the physical +Z
    // normal even when the starting face is pitched or the heading is inferred.
    const [x,y] = neutral[2];
    const length = Math.hypot(x,y);
    const bladeAxes = length > .35
      ? [[y/length,-x/length,0], [x/length,y/length,0], [0,0,1]]
      : view.map(axis => apply(sensorAxes, axis));
    const inView = world => apply(view, world);
    return {
      inView,
      rotation: turn => transpose(bladeAxes.map(axis => inView(apply(turn, axis))))
    };
  }

  // All internal distances are metres in the neutral view. Geometry vectors
  // are sensor-local metres from the grip pivot, never inferred from handedness.
  function trackPose({sensorArm=[0,0,0], bladeArm=sensorArm, gain=[1,1,1]}={}) {
    const zero=()=>[0,0,0], norm=v=>Math.hypot(...v);
    const clamp=(x,m)=>Math.max(-m,Math.min(m,x));
    const sub=(a,b)=>a.map((x,i)=>x-b[i]);
    let previousGyro, previousStep, previousMapped;
    let reference, firstUpright, previous, window, bias, noise, velocity, position;
    let initial, degraded, prior, elapsed, active, lastRotation, display, originGrip, originArm, lastArm;
    function stop(){
      velocity=zero(); prior=zero(); elapsed=0; active=false; degraded=false;
    }
    function resetMotion(){
      previousGyro=previousStep=previousMapped=null;
      initial=true; previous=null; window=[]; bias=zero(); noise=.003;
      position=zero(); display=zero(); lastRotation=null; originGrip=originArm=lastArm=null;stop();
    }
    function reset(){reference=null;firstUpright=false;resetMotion();}
    function attitude(m){return m.eulerDeg?fromEuler(m.eulerDeg):fromMotion(m);}
    function center(m,heading){reference=referenceFor(attitude(m),heading);firstUpright=true;resetMotion();}
    // Optional independent observation of blade centre, relative to neutral.
    // Null axes (e.g. depth for one camera) do not constrain the estimator.
    function observe(point,weight=.35){
      if(!lastArm||!Array.isArray(point)||!Number.isFinite(weight))return;
      point.slice(0,3).forEach((x,i)=>{
        if(!Number.isFinite(x)||Math.abs(x)>.8)return;
        const step=clamp(x-position[i]-lastArm[i],.08)*Math.max(0,Math.min(1,weight));
        position[i]+=step;
      });
    }
    function sample(m,time){
      const turn=attitude(m), upright=Math.abs(bladeNormal(turn)[2])<.65;
      if(!reference||(!firstUpright&&upright)){
        reference=referenceFor(turn); firstUpright=upright; resetMotion();
      }
      const gap=previous===null?0:time-previous;
      const interrupted=gap<0||gap>180,dt=interrupted?0:gap/1000;
      if(interrupted){stop();window=[];}
      previous=time;
      const view=v=>reference.inView(apply(turn,v));
      const {x,y,z}=m.accelerationG;
      const world=apply(turn,[x,y,z]); world[2]-=1;
      const raw=reference.inView(world);
      const g=m.angularVelocityDps||{x:0,y:0,z:0};
      const rate=Math.hypot(g.x,g.y,g.z);
      // Integrate sensor motion, then subtract the rigid arm displacement.
      // This avoids differentiating the noisy gyro to obtain angular acceleration.
      const arm=view(sub(bladeArm,sensorArm));
      originGrip??=view(sensorArm); originArm??=arm; lastArm=sub(arm,originArm);
      window.push({time,raw,rate});
      while(window.length>1&&time-window[1].time>=160)window.shift();
      const mean=zero().map((_,i)=>window.reduce((s,w)=>s+w.raw[i],0)/window.length);
      const rms=f=>Math.sqrt(window.reduce((s,w)=>s+f(w)**2,0)/window.length);
      const sigma=rms(w=>norm(sub(w.raw,mean)));
      const quiet=time-window[0].time>=140&&rms(w=>w.rate)<9&&sigma<Math.max(.012,noise*3);
      // Estimate startup offset only from the very first quiet window.
      // A tilt error can leave ~0.11 g horizontally at rest. Require a
      // stable one-g window before accepting that residual as a bias.
      const nearGravity=Math.abs(Math.hypot(x,y,z)-1)<.045;
      if(initial&&(rate>=15||!nearGravity||norm(raw)>.18))initial=false;
      if(initial&&time-window[0].time>=140){
        initial=false;
        if(quiet){bias=mean;position=zero();stop();}
      }
      const uncertain=interrupted||(quiet&&sigma<.002&&norm(sub(mean,bias))>.09&&Math.abs(Math.hypot(x,y,z)-1)<.01);
      const still=quiet&&!uncertain&&norm(sub(raw,bias))<.035&&norm(sub(mean,bias))<(active ? .018 : .035);
      const linear=sub(raw,bias),linearG=norm(linear);
      if(uncertain)stop();
      else if(still){
        // Zero-velocity endpoint constraint for a constant acceleration error.
        if(active&&!degraded&&elapsed<=1.6&&norm(velocity)<.8)
          position=position.map((p,i)=>p-clamp(.5*elapsed*velocity[i],.02));
        stop();
        bias=bias.map((v,i)=>clamp(v+.2*(mean[i]-v),.18));
        noise=Math.min(.008,.9*noise+.1*sigma);
      }else if(dt>0){
        if(!initial&&!active&&linearG>Math.max(.022,4*noise)){active=true;}
        if(active){
          elapsed+=dt;
          // Sustained, high-spin or clipped gestures lack a reliable endpoint.
          // Use a short velocity memory until rest instead of resetting position.
          degraded ||= rate>95||linearG>.7||elapsed>1.45;
          const memory=degraded ? Math.exp(-dt/.9) : 1;
          const next=velocity.map((v,i)=>{
            const sum=v+4.905*dt*(prior[i]+linear[i]);
            return clamp(sum*memory,degraded ? 4 : 2);
          });
          position=position.map((p,i)=>{
            const step=.5*dt*(velocity[i]+next[i]);
            const limit=[.32,.32,.24][i];
            // During sustained swings absolute position is unobservable.
            // Forget old drift only while moving, preserve a quiet hold.
            return clamp(p*memory+step,limit);
          });
          velocity=next;
        }
        prior=linear;
      }
      const beforeLimit=position.map((p,i)=>p+lastArm[i]);
      const gripM=sub(position,sub(view(sensorArm),originGrip));
      const mapped=beforeLimit.map((v,i)=>clamp(v*gain[i],[.32,.32,.24][i]));
      // Retain quiet-hand smoothing, but let a fast stroke through in one sample.
      const intensity=Math.min(1,Math.max(0,(rate-25)/175,(linearG-.05)/.35));
      const tau=.035-.028*intensity;
      const step=previousMapped?sub(mapped,previousMapped):zero();
      display=display.map((v,i)=>v+(mapped[i]-v)*(1-Math.exp(-dt/tau)));
      const rotation=reference.rotation(turn);
      const trace=lastRotation&&rotation.reduce((s,row,i)=>s+row.reduce((a,v,j)=>a+v*lastRotation[i][j],0),0);
      if(!still||!lastRotation||(trace-1)/2<Math.cos(.5*Math.PI/180))lastRotation=rotation;
      const state=uncertain?'uncertain':still?'still':rate>90?'swing':active?'moving':'micro';
      // Project only from measured samples. Never feed a prediction back into
      // integration, the peak detector or the next sample's velocity estimate.
      const base=display, face=lastRotation;
      const gyro=view([g.x,g.y,g.z]);
      const reliable=!still&&!uncertain&&gap>=5&&gap<=50;
      const aligned=reliable&&previousGyro&&rate>50&&norm(previousGyro)>50&&
        gyro.reduce((s,x,i)=>s+x*previousGyro[i],0)>.7*rate*norm(previousGyro);
      const speed=reliable&&previousStep&&active?step.map((x,i)=>
        x*previousStep[i]>0 && Math.abs(x)>dt*.05 ? clamp(x/dt,1.2) : 0):zero();
      previousMapped=mapped;
      previousStep=reliable?step:null;
      previousGyro=reliable?gyro:null;
      function predict(now){
        const age=now-time;
        if(!reliable||!(age>0&&age<90))return null;
        // Two samples arrive about every 40 ms. Cap lead at 24 ms and
        // fade it back to the measured pose if the next batch is overdue.
        const lead=Math.min(age,24)*Math.min(1,(90-age)/35)/1000;
        const offset=base.map((x,i)=>clamp(x+speed[i]*lead,i===2 ? .24 : .32)/.32);
        if(!aligned)return {offset,rotation:face};
        const half=Math.min(12,rate*lead)*Math.PI/360;
        const [x,y,z]=gyro.map(w=>w*Math.sin(half)/rate);
        const delta=fromMotion({quaternion:{w:Math.cos(half),x,y,z}});
        return {offset,rotation:transpose(transpose(face).map(axis=>apply(delta,axis)))};
      }
      return {rotation:face,offset:base.map(v=>v/.32),predict,linearG,diagnostic:{
        dtMs:dt*1000,linearG:linear,beforeLimit,still,uncertain,gripM,velocity:velocity.slice(),
        bias:bias.slice(),mappedM:display.slice(),state,confidence:uncertain?0:still?1:degraded ? .15:Math.max(.1,1-elapsed/1.6)*(dt>.06 ? .55 : .9),
        algorithmVersion:3,attitudeSource:m.eulerDeg?'euler':'quaternion'
      }};
    }
    reset();return {sample,reset,center,observe};
  }
  // A recording can start mid-swing. One slow frame at a reversal is
  // not a calibration. Only offline replay can look ahead for a face flip.
  function recordingReference(samples) {
    const upright=[];
    let start=null;
    for(const s of samples){
      const n=bladeNormal(fromEuler(s.eulerDeg));
      const a=s.accelerationG, g=s.angularVelocityDps;
      if(Math.abs(n[2])<.35)upright.push({s,n});
      if(s.t>1000 || Math.abs(n[2])>=.35 || Math.hypot(g.x,g.y,g.z)>12 ||
          Math.abs(Math.hypot(a.x,a.y,a.z)-1)>.05 || (start && s.t-start.last>120)){
        start=null;
      }else{
        start??={s,last:s.t};
        start.last=s.t;
        if(s.t-start.s.t>=160)return {base:start.s,source:'still'};
      }
    }
    if(!upright.length)return {source:'unknown'};
    const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
    const opening=upright.filter(({s})=>s.t<1000);
    if(opening.length<3)return {base:upright[0].s,source:'unknown'};
    const mean=group=>[0,1].map(i=>group.reduce((sum,{n})=>sum+n[i],0)/group.length);
    const red=mean(opening);
    const up=s=>fromEuler(s.eulerDeg)[2][1];
    const base=upright.reduce((a,b)=>up(a.s)>up(b.s)?a:b).s;
    const provisional={base,heading:Math.hypot(...red)>.5?red:undefined,source:'unknown'};
    const far=Math.min(...upright.map(({n})=>dot(red,n)));
    const opposite=upright.filter(({n})=>dot(red,n)<far+.10);
    if(far>-.15 || opposite.length<3)return provisional;
    const black=mean(opposite);
    if(!opening.some(({n})=>dot(n,black)<-.65))
      return provisional;
    // The cue explicitly requests red first. Give that window more weight
    // than the inferred reverse face, which may be only a partial turn.
    // Use the most upright grip for roll when there is no neutral hold.
    const heading=red.map((x,i)=>3*x-black[i]);
    return {base,heading,source:'flip'};
  }
  function savedMount(){
    try{
      const values=JSON.parse(globalThis.localStorage.getItem('pingpong.mount.cm'));
      if(Array.isArray(values)&&values.length===2&&values.every(v=>Number.isFinite(v)&&Math.abs(v)<=30))
        return {sensorArm:[0,values[0]/100,0],bladeArm:[0,values[1]/100,0]};
    }catch{} // No DOM storage on WeChat or offline replay.
    return {};
  }
  return {savedMount,recordingReference,fromEuler, fromMotion, apply, bladeNormal, referenceFor, trackPose};
});
