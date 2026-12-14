import createPaddleUploader from './telemetry-uploader.js';

// Isolated playtest instrumentation: no samples, storage or requests until an
// operator enables the same-origin private deployment and this player clicks.
let recorder=null, lastFrame=-Infinity, lastState='', queued=false, pendingFrame=null;
const unit=v=>Math.min(1,Math.max(0,v));
const vector=v=>v&&[v.x,v.y,v.z??0].every(Number.isFinite)?[v.x,v.y,v.z??0]:undefined;
export const matchTelemetry={
 get active(){return recorder?.active===true;},
 mount(view,footer){
  const config=document.querySelector('meta[name="paddle-telemetry"]');
  const endpoint=config?.dataset?.endpoint;
  // Use only a local, absolute-path route supplied by the private reverse proxy.
  // Refuse protocol-relative, traversal and mistaken external endpoints.
  if(recorder||!footer||config?.content!=='enabled'||typeof endpoint!=='string'||
    !/^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]+$/.test(endpoint)||
    endpoint.split('/').some(part=>part==='.'||part==='..'))return;
  const button=document.createElement('button'),status=document.createElement('span');
  button.type='button';button.textContent='开始上传试打数据';
  button.title='只上传本次球拍运动与游戏事件；每 5 秒一次';
  status.setAttribute('role','status');footer.append(button,status);
  recorder=createPaddleUploader({view,version:2,endpoint,status:text=>{
   status.textContent=text;button.textContent=recorder.active?'停止上传试打数据':'开始上传试打数据';
  }});
  button.addEventListener('click',()=>{
   pendingFrame=null;
   if(recorder.active)recorder.stop();
   else{lastFrame=-Infinity;lastState='';recorder.start();}
  });
  window.addEventListener('pagehide',()=>recorder.stop());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)recorder.stop();});
 },
 motion(frame,sampled,received,position,power){if(this.active)recorder.push(frame,sampled,position,power,received);},
 event(kind,fields={},time=performance.now()){
  if(!this.active)return;
  const {phase,ball,paddle,paddleKind,leg,landed,actor,reason,power,age}=fields;
  const b=vector(ball),p=vector(paddle),meta={};
  if(phase)meta.phase=phase;if(b)meta.b=b;if(p)meta.p=p;
  if(p&&kind==='draw'&&paddleKind==='cosmetic_handle')meta.pKind=paddleKind;
  if(Number.isSafeInteger(leg))meta.leg=leg;
  if(typeof landed==='boolean')meta.landed=landed;
  if(actor)meta.actor=actor;if(reason)meta.reason=reason;
  if(Number.isFinite(power))meta.s=unit(power);
  if(Number.isFinite(age)&&age>=-1000&&age<=10000)meta.age=age;
  recorder.event(kind,time,meta);
 },
 frame(kind,meta,time=performance.now()){
  if(!this.active||!meta.ball)return;
  const state=[meta.phase,meta.leg,meta.landed].join('/');
  if(state===lastState&&time-lastFrame<32)return;
  lastState=state;lastFrame=time;this.event(kind,meta,time);
 },
 beforePaint(meta){
  if(!this.active||!meta.ball)return;
  pendingFrame=meta;
  if(queued)return;
  queued=true;
  requestAnimationFrame(()=>{
   queued=false;const frame=pendingFrame;pendingFrame=null;
   if(frame)this.frame('render_sample',frame,performance.now());
  });
 },
};
