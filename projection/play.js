'use strict';
const $=id=>document.getElementById(id), canvas=$('screen'), ctx=canvas.getContext('2d');
const G=Projection.game(), connect=$('connect'), demo=$('demo'), status=$('status');
let input='none', device=null, stream=null, feed=null, timer=null, connecting=false, seenMotion=false;
const swing=Projection.swingDetector(t=>{if(input==='ble')G.swing(t,performance.now())});
const setStatus=s=>{if(status.textContent!==s)status.textContent=s};
const uuid=x=>'0000'+x+'-0000-1000-8000-00805f9a34fb', serviceId=uuid('ffe5');
function close(message){
 const d=device;device=null;clearTimeout(timer);timer=null;
 if(stream&&feed)stream.removeEventListener('characteristicvaluechanged',feed);
 stream=feed=null;if(d){d.removeEventListener('gattserverdisconnected',gone);if(d.gatt.connected)d.gatt.disconnect()}
 input='none';swing.reset();G.stop();connect.textContent='连接球拍';connect.disabled=false;demo.disabled=false;setStatus(message);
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
  device=d;input='none';G.stop();swing.reset();seenMotion=false;
  d.addEventListener('gattserverdisconnected',gone);
  setStatus('正在连接 '+(d.name||'WT 球拍')+'…');
  const g=await d.gatt.connect(), service=await g.getPrimaryService(serviceId);
  stream=await service.getCharacteristic(uuid('ffe4'));
  const writer=await service.getCharacteristic(uuid('ffe9'));
  let mode=null, pending=null;
  const parse=Projection.parseWit(null,p=>{
   if(device!==d)return;
   const now=performance.now();
   if('mode' in p){mode=p.mode;if(mode!==0){close('球拍还在位移模式。请先恢复游戏模式，再回来连接。');return}setStatus('已识别游戏模式，等待挥拍数据…');return}
   if(mode!==0)return;
   clearTimeout(timer);
   timer=setTimeout(()=>close('没有再收到球拍数据。关开球拍后重连。'),3100);
   if(!seenMotion){
    seenMotion=true;input='ble';G.start(now);
    connect.textContent='断开球拍';connect.disabled=false;
    setStatus((d.name||'球拍')+' 已连接 · 光圈亮起时挥拍');
   }
   pending=p.gyro;
  });
  feed=e=>{pending=null;parse(e.target.value);if(pending!==null)swing.push(performance.now(),pending)};
  stream.addEventListener('characteristicvaluechanged',feed);
  await stream.startNotifications();
  timer=setTimeout(()=>close(mode===0?'没收到挥拍数据，请重连球拍。':'没读到球拍模式，无法安全把这一路数据当成挥拍。'),3500);
  const data=Uint8Array.of(0xff,0xaa,0x27,0x96,0);
  if(writer.properties.write&&writer.writeValueWithResponse)await writer.writeValueWithResponse(data);
  else if(writer.writeValueWithoutResponse)await writer.writeValueWithoutResponse(data);
  else await writer.writeValue(data);
 }catch(e){close(e.name==='NotFoundError'&&!device?'没有选择球拍。旧游戏如果还连着，先退出再扫描。':'连接未完成：'+e.message)}
 finally{connecting=false}
});
demo.addEventListener('click',()=>{input='keyboard';G.start(performance.now());setStatus('键盘试玩 · 光圈亮起时按空格，不需要球拍。');demo.blur()});
window.addEventListener('keydown',e=>{if(input==='keyboard'&&e.code==='Space'&&!e.repeat&&!['BUTTON','INPUT'].includes(e.target?.tagName)){e.preventDefault();G.swing(performance.now())}});
$('full').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setStatus('这个浏览器没有开启全屏，仍可以直接投屏。')}});
window.addEventListener('pagehide',()=>{if(device)close('球拍已断开。')});
function shape(points,fill,stroke,line=2){ctx.beginPath();ctx.moveTo(...points[0]);for(const p of points.slice(1))ctx.lineTo(...p);ctx.closePath();ctx.fillStyle=fill;ctx.fill();if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function disc(x,y,r,fill,stroke,line=2){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function text(str,x,y,size,color){ctx.font='700 '+size+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(str,x,y)}
const mix=(a,b,t)=>a+(b-a)*t;
function render(t){
 G.advance(t);const v=G.view(t);
 const d=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 const s=Math.min(w/960,h/510),ox=(w-960*s)/2,oy=(h-510*s)/2;
 ctx.setTransform(d,0,0,d,0,0);ctx.fillStyle='#142326';ctx.fillRect(0,0,w,h);
 ctx.translate(ox,oy);ctx.scale(s,s);
 ctx.fillStyle='#22383a';ctx.fillRect(0,0,960,256);
 for(let i=0;i<6;i++){ctx.strokeStyle='#314749';ctx.beginPath();ctx.moveTo(i*192,0);ctx.lineTo(i*192,256);ctx.stroke()}
 shape([[0,254],[960,254],[960,510],[0,510]],'#253032');
 shape([[266,239],[694,239],[912,449],[48,449]],'#24605e','#9fb9a5',4);
 shape([[48,449],[912,449],[912,465],[48,465]],'#183b3a');
 ctx.strokeStyle='#cdd8be';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(480,240);ctx.lineTo(480,449);ctx.stroke();
 ctx.fillStyle='#132c32a8';ctx.fillRect(183,268,594,38);
 ctx.strokeStyle='#9cb4a9';for(let i=0;i<34;i++){ctx.beginPath();ctx.moveTo(183+i*18,268);ctx.lineTo(183+i*18,306);ctx.stroke()}
 ctx.fillStyle='#d9dfc8';ctx.fillRect(180,268,600,4);
 ctx.fillStyle='#b3bfaa';ctx.fillRect(181,267,4,52);ctx.fillRect(775,267,4,52);
 disc(480,389,v.armed?42:35,v.armed?'#ffdb7360':'#123a4350',v.armed?'#ffdb73':'#bdd6c5',v.armed?5:2);
 const board=v.state==='idle'?'挥拍接球':v.ready?'准备':v.feedback|| (v.armed?'现在挥拍':'');
 if(board)text(board,480,81,44,v.armed||v.feedback==='好球'?'#ffda75':'#f4ecd7');
 if(v.state==='idle')text('连球拍，或先用空格试节奏',480,127,22,'#adccc1');
 if(v.state==='incoming'&&!v.ready){
  const q=Math.min(1,v.age/v.flight);let y;
  if(v.age<v.bounce){const f=v.age/v.bounce;y=mix(190,340,f)-Math.sin(Math.PI*f)*104}
  else {const f=(v.age-v.bounce)/(v.flight-v.bounce);y=mix(340,389,f)-Math.sin(Math.PI*Math.min(1,f))*48}
  disc(480,y,7+12*q,'#fff6d8','#171f22',2);
 }else if(v.state==='return'&&v.elapsed<v.returnMs){
  const f=v.elapsed/v.returnMs;
  disc(mix(480,511,f),mix(389,225,f)-Math.sin(Math.PI*f)*125,mix(19,6,f),'#fff6d8','#171f22',2);
  if(f<.28){
   ctx.save();ctx.translate(480,389);ctx.rotate(-.42+1.6*f);ctx.fillStyle='#a87f5e';ctx.fillRect(-5,6,10,30);disc(0,0,19,'#a94737','#1b1d1b',2);ctx.restore();
   disc(480,389,44+f*90,null,'#ffd880',2.5);
  }
 }
 $('count').textContent='连击 '+v.streak+'　接到 '+v.hit+'　漏球 '+v.miss;
 requestAnimationFrame(render);
}
requestAnimationFrame(render);
