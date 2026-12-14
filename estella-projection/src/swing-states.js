// Timestamp-driven, one physical pulse -> one committed swing.
const START=1, RELEASE=.82, MAX_OBSERVE=120, REFRACTORY=180, SILENCE=450;
export function swingSignal(gyro,force){
 return Math.max(gyro/68,force/.18,gyro>=21?force/.105:0);
}
const powerOf=force=>Math.max(0,Math.min(1,(force-.1)/1.1));
export function createSwingStates({onCue=()=>null,onCommit=()=>{},onState=()=>{}}={}){
 let candidate=null,armed=false,last=null,nextOnset=0,phase='idle';
 const report=(state,t,extra={})=>{phase=state;onState({state,t,...extra});};
 function finish(t,reason){
  if(!candidate)return;
  const pulse=candidate;candidate=null;
  report('peak',t,{startedAt:pulse.t,peakAt:pulse.peakAt,power:powerOf(pulse.force),reason});
  onCommit(pulse.t,powerOf(pulse.force),pulse.token);
  report('recovering',t,{reason});
 }
 function expire(now){if(candidate&&now>candidate.t+MAX_OBSERVE)finish(candidate.t+MAX_OBSERVE,'window');}
 return {
  get phase(){return phase;},
  reset(){candidate=null;armed=false;last=null;nextOnset=0;phase='idle';},
  advance(now){if(Number.isFinite(now)&&candidate&&now>=candidate.t+MAX_OBSERVE)finish(candidate.t+MAX_OBSERVE,'window');},
  push(t,gyro,force,batchForce=force){
   if(![t,gyro,force,batchForce].every(Number.isFinite)||gyro<0||force<0||batchForce<0||(last&&t<=last.t))return;
   expire(t);
   if(last&&t-last.t>SILENCE){candidate=null;armed=false;phase='idle';}
   const signal=swingSignal(gyro,force),strongest=Math.max(force,batchForce);
   const values={gyro,force,batchForce,signal};
   if(signal<RELEASE){
    if(candidate){
      // A notification can contain several samples: keep its peak before ending the pulse.
      if(strongest>candidate.force){candidate.force=strongest;candidate.peakAt=t;}
      finish(t,'release');
    }
    armed=true;report('idle',t,values);
   }else if(candidate){
    if(strongest>candidate.force){
      candidate.force=strongest;candidate.peakAt=t;
      report('accelerating',t,{...values,peakAt:t,power:powerOf(candidate.force)});
    }else report('tracking',t,{...values,peakAt:candidate.peakAt,power:powerOf(candidate.force)});
    // A clearly strong pulse may commit immediately, without waiting the whole window.
    if(powerOf(candidate.force)>=.92)finish(t,'strong');
   }else if(armed&&signal>=START){
    armed=false;
    if(t>=nextOnset){
     nextOnset=t+REFRACTORY;
     const token=onCue(t);
     candidate={t,force:strongest,peakAt:t,token};
     report('onset',t,{...values,power:powerOf(strongest)});
     if(powerOf(strongest)>=.92)finish(t,'strong');
    }else report('recovering',t,values);
   }else report(phase==='idle'?'idle':'recovering',t,values);
   last={t,signal};
  },
 };
}
