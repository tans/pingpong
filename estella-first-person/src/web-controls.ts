import sensor from '../../src/hardware/wt9011dcl.js';
import paddleFactory from '../../src/hardware/paddle-session.js';
import '../../src/hardware/browser-ble.js';
import { storageForPaddle } from './paddle-storage.mjs';
import { createSampleClock } from '../../src/hardware/sample-clock.mjs';
import { createPaddleRate } from './paddle-rate.mjs';
import {matchTelemetry} from '../../src/hardware/match-telemetry.mjs';

let root:HTMLDivElement|null=null, sound:AudioContext|null=null, audioAt=-Infinity;
const pointerStart={x:0,y:0};let keyboard={x:0,y:0};let ble=false;
const field=(id:string)=>root?.querySelector<HTMLElement>('#'+id);
function put(id:string,s:string){const el=field(id);if(el&&el.textContent!==s)el.textContent=s;}
function bootSound(){try{sound??=new AudioContext();if(sound.state==='suspended')void sound.resume().catch(()=>{});}catch{}}
export function mountFirstPerson(api:any){
 if(root)return;
 root=document.createElement('div');root.id='match-ui';
 root.innerHTML=`<style>
#match-ui{position:fixed;inset:0;pointer-events:none;z-index:10;font:600 16px system-ui;color:#252525}
#match-ui header{position:absolute;top:14px;left:18px;right:18px;display:flex;justify-content:space-between;gap:1em}
#match-ui #scoreline{padding:.35em .6em;background:#fafafa;border:1px solid #252525}
#match-ui #game-result{position:absolute;top:21%;left:8%;right:8%;text-align:center;font-size:clamp(23px,5vw,56px);font-weight:800}
#match-ui footer{position:absolute;bottom:12px;left:12px;right:12px;display:flex;justify-content:center;gap:.5em;flex-wrap:wrap}
#match-ui button{pointer-events:auto;background:#fff;border:1px solid #252525;padding:.45em .7em;color:#151515;border-radius:3px;font:inherit}
#match-ui #rate-readout{position:absolute;top:54px;right:18px;padding:.25em .45em;background:#fafafaeb;border:1px solid #252525;font:600 11px system-ui}
#match-ui button:disabled{opacity:.45}
#match-ui #paddle-status{flex-basis:100%;text-align:center;font-size:12px;margin:0}
canvas{touch-action:none}
</style><header><span>PINGPONG · 第一视角</span><span id="scoreline">你 0 : 0 SMILE</span></header>
<div id="rate-readout">实收 — Hz · 未连接</div><div id="game-result"></div><footer><button id="start-match">开始对打</button><button id="connect-paddle">连接蓝牙球拍</button><button id="center-paddle" hidden>校正拍面</button><p id="paddle-status" role="status">鼠标、触屏或方向键移动球拍；先到 11 分获胜。</p></footer>`;
 document.body.append(root);
 matchTelemetry.mount('first-person',root.querySelector('footer'));
 const start=field('start-match') as HTMLButtonElement, connect=field('connect-paddle') as HTMLButtonElement, center=field('center-paddle') as HTMLButtonElement;
 start.addEventListener('click',()=>{bootSound();api.start();start.blur();});
 center.addEventListener('click',()=>{api.cancel();session.act('center');put('paddle-status',session.panel?.detail??'校正已停止');});
 function aim(e:PointerEvent){
   if(ble||e.target instanceof HTMLButtonElement)return;
   const canvas=document.querySelector('canvas');const b=canvas?.getBoundingClientRect();
   if(!b||!b.width||!b.height)return;
   pointerStart.x=2*(e.clientX-b.left)/b.width-1;
   pointerStart.y=1-2*(e.clientY-b.top)/b.height;
   api.target(pointerStart.x,pointerStart.y);
 }
 window.addEventListener('pointerdown',aim);window.addEventListener('pointermove',aim);
 window.addEventListener('keydown',e=>{
   if(ble||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.code))return;
   e.preventDefault();
   keyboard={x:Math.max(-1,Math.min(1,keyboard.x+(e.code==='ArrowRight'?.12:e.code==='ArrowLeft'?-.12:0))),y:Math.max(-1,Math.min(1,keyboard.y+(e.code==='ArrowUp'?.12:e.code==='ArrowDown'?-.12:0)))};
   api.target(keyboard.x,keyboard.y);
 });
 const session=(paddleFactory as any)(storageForPaddle(localStorage));
 (globalThis as any).PingpongSensor=sensor;
 const bind=(window as any).bindBrowserPaddle;
 if(typeof bind==='function')bind(connect,{
   sampleClock:createSampleClock(),
   rate:createPaddleRate((s:string)=>put('rate-readout',s)),
   onManualConnect:bootSound,
   onStatus:(s:string,phase:string)=>{put('paddle-status',s);if(phase==='live')matchTelemetry.event('connected');},
   onDevice:(device:BluetoothDevice)=>session.select(device.id,device.name??'WT 球拍'),
   onOffline:(reconnect:boolean)=>{session.offline(reconnect);matchTelemetry.event('disconnected');ble=false;api.mode(false);api.cancel();center.hidden=true;},
   onFrame:(frame:unknown,now:number,packet:DataView,receivedAt:number=now)=>{
     let offset,power,strokeAge,diagnostic:any;
     session.receive(frame,now,packet,(control:any)=>{
       if(!ble)matchTelemetry.event('input_ready');ble=true;api.mode(true);center.hidden=false;
       diagnostic=control.diagnostic;if(control.aim){offset=control.aim.offset;const [x,y,z]=offset??[0,0,0];api.target(x,y,z,control.aim.rotation);}
       if(control.stroke){power=control.stroke.power;strokeAge=control.stroke.ageMs??0;api.stroke(now-strokeAge,power);}
     });
     matchTelemetry.motion(frame,now,receivedAt,offset,power,diagnostic);
     if(strokeAge!==undefined)matchTelemetry.event('swing_detected',{power,age:performance.now()-(now-strokeAge)});
     if(session.panel?.detail)put('paddle-status',session.panel.detail);
   },
 });
}
export function updateFirstPerson(v:any,reason:string,left:number,manual:boolean,_pointAt:number,hitAt:number){
 if(!root)return;
 root.dataset.phase=v.phase;root.dataset.leg=String(v.leg);
 put('scoreline','你 '+v.score.player+' : '+v.score.opponent+' SMILE');
 put('game-result',v.phase==='finished'?(v.winner==='player'?'你赢了':'SMILE 获胜'):
   v.phase==='point'?reason:v.phase==='ready'?(Number.isFinite(left)?'准备':'11 分对打'):'');
 const start=field('start-match') as HTMLButtonElement;
 if(start){start.hidden=v.phase==='flight'||v.phase==='point';start.textContent=v.phase==='finished'?'再来一场':'开始对打';}
 if(sound&&sound.state==='running'&&hitAt>audioAt&&Number.isFinite(hitAt)){
  audioAt=hitAt;const o=sound.createOscillator(),g=sound.createGain(),t=sound.currentTime;
  o.type='triangle';o.frequency.setValueAtTime(230,t);o.frequency.exponentialRampToValueAtTime(145,t+.035);
  g.gain.setValueAtTime(.032,t);g.gain.exponentialRampToValueAtTime(.0001,t+.065);
  o.connect(g).connect(sound.destination);o.start(t);o.stop(t+.066);
 }
}
