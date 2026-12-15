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
#match-ui{position:fixed;inset:0;pointer-events:none;z-index:10;color:#181818;font:600 15px system-ui,sans-serif;--paper:#fafafa;--ink:#181818;--line:#d5d5d5}
#match-ui header{position:absolute;top:max(18px,env(safe-area-inset-top));left:clamp(14px,4vw,54px);right:clamp(14px,4vw,54px);display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
#match-ui .match-brand{display:grid;gap:2px;color:var(--ink);border-left:4px solid var(--ink);padding:4px 8px 4px 10px;background:var(--paper);text-shadow:0 1px var(--paper)}
#match-ui .match-brand b{font-size:clamp(18px,3vw,31px);font-weight:900;font-style:italic;letter-spacing:-.065em;line-height:1}
#match-ui .match-brand small{font-size:10px;font-weight:750;letter-spacing:.13em}
#match-ui .match-meter{display:grid;justify-items:end;gap:6px}
#match-ui #scoreline{white-space:nowrap;padding:.48em .8em;background:var(--paper);border:1px solid var(--ink);box-shadow:3px 3px 0 var(--ink);font-size:clamp(13px,2.1vw,23px);font-weight:900;letter-spacing:.03em;font-variant-numeric:tabular-nums}
#match-ui #game-result{position:absolute;top:21%;left:8%;right:8%;text-align:center;font-size:clamp(23px,5vw,56px);font-weight:900;letter-spacing:.04em;text-shadow:2px 2px var(--paper),-1px -1px var(--paper)}
#match-ui footer{position:absolute;bottom:max(14px,env(safe-area-inset-bottom));left:12px;right:12px;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap}
#match-ui button{pointer-events:auto;background:var(--paper);border:1px solid var(--ink);padding:.55em .85em;color:var(--ink);border-radius:2px;font:inherit;cursor:pointer}
#match-ui #start-match{background:var(--ink);color:white;font-weight:800;box-shadow:2px 2px 0 var(--paper),3px 3px 0 var(--ink)}
#match-ui button:not(:disabled):hover{outline:1px solid var(--ink);outline-offset:2px}
#match-ui button:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
#match-ui #rate-readout{max-width:min(54vw,320px);text-align:right;padding:.18em .42em;background:var(--paper);border:1px solid var(--line);font:650 11px system-ui;font-variant-numeric:tabular-nums}
#match-ui button:disabled{opacity:.45;cursor:default}
#match-ui #paddle-status{flex-basis:100%;text-align:center;font-size:12px;margin:2px 0 0;text-shadow:0 1px var(--paper)}
@media(max-width:540px){#match-ui header{gap:8px}#match-ui footer{gap:7px}#match-ui button{font-size:13px}#match-ui #rate-readout{font-size:10px}}
canvas{touch-action:none}
</style><header><div class="match-brand"><b>PINGPONG</b><small>第一视角 · 11 分制</small></div><div class="match-meter"><span id="scoreline">你 0 : 0 SMILE</span><div id="rate-readout">实收 — Hz · 未连接</div></div></header>
<div id="game-result"></div><footer><button id="start-match">开始对打</button><button id="connect-paddle">连接蓝牙球拍</button><button id="center-paddle" hidden>校正拍面</button><p id="paddle-status" role="status">鼠标、触屏或方向键移动球拍；先到 11 分获胜。</p></footer>`;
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
       diagnostic=control.diagnostic;if(control.aim){offset=control.aim.offset;const [x,y,z]=offset??[0,0,0];api.target(x,y,z,control.aim.rotation,control.predict);}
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
