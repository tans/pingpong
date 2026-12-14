import {FRAME_RATE_TARGET, READ_MODE, RATE_50HZ, request50Hz, writeGatt, createRateMeter} from './ble-rate.js';
import {createSwingStates} from './swing-states.js';
import {parseWit} from './input.js';
import {createSampleClock} from '../../src/hardware/sample-clock.mjs';
import {matchTelemetry} from '../../src/hardware/match-telemetry.mjs';
export function mountControls(G){
const $=id=>document.getElementById(id), connect=$('connect'),demo=$('demo'), status=$('status');
let input='none', device=null, stream=null, feed=null, timer=null, connecting=false, seenMotion=false;
const history=[];
matchTelemetry.mount('side',document.querySelector('#pingpong-hud footer'));
const detectorNames={idle:'静止',onset:'起手',accelerating:'加速',tracking:'观察中',peak:'力度确认',recovering:'回落'};
let swingClock=null;
const meter=createRateMeter(),sampleClock=createSampleClock();let rateStatus='',rateMeasured=null,rateRequestSent=false;
const showRate=()=>{const el=$('rate-readout');if(!el)return;
 const text=rateMeasured?'实收 '+rateMeasured.hz.toFixed(1)+' Hz · 通知 '+rateMeasured.notificationHz.toFixed(1)+'/s · 到包最长间隔 '+Math.round(rateMeasured.longestGapMs)+' ms':'实收 — Hz';
 const next=text+(rateStatus?' · '+rateStatus:'');if(el.textContent!==next)el.textContent=next;
};
const swing=createSwingStates({
 onCue:t=>{
  matchTelemetry.event('swing_start',{age:performance.now()-t});
  clearTimeout(swingClock);swingClock=setTimeout(()=>swing.advance(t+120),Math.max(0,t+120-performance.now()));
  return input==='ble'?G.cue():null;
 },
 onCommit:(t,strength,token)=>{
  matchTelemetry.event('swing_detected',{power:strength,age:performance.now()-t});
  clearTimeout(swingClock);swingClock=null;
  if(input==='ble'&&token!==null)G.confirm(token,strength);
 },
 onState:event=>{
  history.push({...event,processedAt:performance.now()});if(history.length>480)history.shift();
  const readout=$('swing-readout');
  if(readout)readout.textContent=detectorNames[event.state]+(event.power===undefined?'':' · 力度 '+Math.round(event.power*100)+'%');
 },
});
$('swing-export')?.addEventListener('click',()=>{
 const out=new Blob([JSON.stringify({schema:2,units:{t:'ms, estimated for batched samples',processedAt:'ms on browser clock',gyro:'degrees/sec',force:'g magnitude deviation'},events:history},null,2)],{type:'application/json'});
 const url=URL.createObjectURL(out),a=document.createElement('a');a.href=url;a.download='pingpong-swing-trace.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const setStatus=s=>{if(status.textContent!==s)status.textContent=s};
const uuid=x=>'0000'+x+'-0000-1000-8000-00805f9a34fb', serviceId=uuid('ffe5');
function close(message){
 const d=device;if(seenMotion)matchTelemetry.event('disconnected');seenMotion=false;device=null;clearTimeout(timer);timer=null;
 if(stream&&feed)stream.removeEventListener('characteristicvaluechanged',feed);
 stream=feed=null;if(d){d.removeEventListener('gattserverdisconnected',gone);if(d.gatt.connected)d.gatt.disconnect()}
 input='none';meter.reset();sampleClock.reset();rateStatus='未连接';rateMeasured=null;rateRequestSent=false;showRate();clearTimeout(swingClock);swingClock=null;swing.reset();G.stop();connect.textContent='连接球拍';connect.disabled=false;demo.disabled=false;setStatus(message);
}
function gone(){close('球拍已断开。点「连接球拍」重连。')}
if(!navigator.bluetooth){connect.disabled=true;setStatus('这个浏览器不能连球拍。请用 Mac 或 Windows 的 Chrome；可先空格试玩。')}
else connect.addEventListener('click',async()=>{
 if(device){close('球拍已断开。');return}
 if(connecting)return;
 connecting=true;connect.disabled=demo.disabled=true;
 setStatus('请选择列表里的 WT901BLE 或 WT9011DCL。');
 try{
  const d=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'WT901'},{services:[serviceId]}],optionalServices:[serviceId]});
  device=d;input='none';G.stop();swing.reset();history.length=0;seenMotion=false;
  meter.reset();sampleClock.reset();rateMeasured=null;rateRequestSent=false;rateStatus='等待确认模式';showRate();
  d.addEventListener('gattserverdisconnected',gone);
  setStatus('正在连接 '+(d.name||'WT 球拍')+'…');
  const g=await d.gatt.connect(), service=await g.getPrimaryService(serviceId);
  stream=await service.getCharacteristic(uuid('ffe4'));
  const writer=await service.getCharacteristic(uuid('ffe9'));
  let mode=null, pending=[];
  const parse=parseWit(p=>{
   if(device!==d)return;
   const now=performance.now();
   if('rateCode' in p){sampleClock.confirmRate(p.rateCode===RATE_50HZ?FRAME_RATE_TARGET:null);rateStatus=p.rateCode===RATE_50HZ?'目标 50 Hz · 已读回':'未读回 50 Hz';showRate();return}
   if('mode' in p){
    mode=p.mode;
    if(mode!==0){close('球拍还在位移模式。请先恢复游戏模式，再回来连接。');return}
    setStatus('已识别游戏模式，等待挥拍数据…');
    if(!rateRequestSent){
     rateRequestSent=true;
     rateStatus='尝试 '+FRAME_RATE_TARGET+' Hz';showRate();
     request50Hz(bytes=>writeGatt(writer,bytes),()=>device===d&&mode===0)
      .then(sent=>{if(sent&&device===d&&rateStatus==='尝试 50 Hz'){rateStatus='目标 50 Hz · 等待读回';showRate();}})
      .catch(()=>{if(device===d){rateStatus='50 Hz 未设定 · 按当前速率继续';showRate();}});
    }
    return;
   }
   if(mode!==0)return;
   clearTimeout(timer);
   timer=setTimeout(()=>close('没有再收到球拍数据。关开球拍后重连。'),3100);
   if(!seenMotion){
    seenMotion=true;matchTelemetry.event('connected');input='ble';G.start(now);
    connect.textContent='断开球拍';connect.disabled=false;
    setStatus((d.name||'球拍')+' 已连接 · 随时挥拍，挥得重一点有机会拿分');
   }
   pending.push(p);
  },()=>matchTelemetry.active);
  feed=e=>{
   pending=[];parse(e.target.value);
   if(device!==d||!pending.length)return;
   const now=performance.now(), hz=meter.push(now,pending.length);
   if(hz){rateMeasured=hz;showRate();}
   const times=sampleClock.assign(now,pending.length);
   for(const [i,m] of pending.entries()){
    matchTelemetry.motion(m.motion,times[i],now);
    swing.push(times[i],m.gyro,m.force);
   }
  };
  stream.addEventListener('characteristicvaluechanged',feed);
  await stream.startNotifications();
  timer=setTimeout(()=>close(mode===0?'没收到挥拍数据，请重连球拍。':'没读到球拍模式，无法安全把这一路数据当成挥拍。'),3500);
  await writeGatt(writer,READ_MODE);
 }catch(e){close(e.name==='NotFoundError'&&!device?'没有选择球拍。旧游戏如果还连着，先退出再扫描。':'连接未完成：'+e.message)}
 finally{connecting=false}
});
demo.addEventListener('click',()=>{input='keyboard';G.start(performance.now());setStatus('键盘试玩 · 空格轻挥，Shift + 空格重挥。');demo.blur()});
window.addEventListener('keydown',e=>{if(input==='keyboard'&&e.code==='Space'&&!e.repeat&&!['BUTTON','INPUT'].includes(e.target?.tagName)){e.preventDefault();const now=performance.now();G.swing(now,now,e.shiftKey ? .92 : .35)}});
$('full').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setStatus('这个浏览器没有开启全屏，仍可以直接投屏。')}});
window.addEventListener('pagehide',()=>{if(device)close('球拍已断开。')});

}
