'use strict';
const $=id=>document.getElementById(id), canvas=$('screen'), ctx=canvas.getContext('2d');
const G=Projection.game(), connect=$('connect'), demo=$('demo'), status=$('status');
let input='none', device=null, stream=null, feed=null, timer=null, connecting=false, seenMotion=false;
const swing=Projection.swingDetector((t,strength)=>{if(input==='ble')G.swing(t,performance.now(),strength)});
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
  const parse=Projection.parseWit(p=>{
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
   if(!pending||p.gyro>pending.gyro)pending=p;
  });
  feed=e=>{pending=null;parse(e.target.value);if(pending!==null)swing.push(performance.now(),pending.gyro,pending.force)};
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
const TABLE_Y=332, START_X=134, CATCH_X=805, NET_X=480;
const lerp=(a,b,t)=>a+(b-a)*t;
const pinch=t=>Math.min(1,Math.max(0,t));
function incoming(v){
 const f=pinch(v.age/v.flight);
 const x=lerp(START_X,CATCH_X,f);
 // Contact is on the side of the table nearest the viewer, independent of depth.
 if(v.age<=v.bounce){const k=pinch(v.age/v.bounce);return [x,lerp(237,TABLE_Y-10,k)-Math.sin(Math.PI*k)*145]}
 const k=pinch((v.age-v.bounce)/(v.flight-v.bounce));
 return [x,lerp(TABLE_Y-10,281,k)-Math.sin(Math.PI*k)*86];
}
function outgoing(f){
 const x=lerp(CATCH_X,START_X,f);
 if(f<.75){const k=f/.75;return [x,lerp(281,TABLE_Y-10,k)-Math.sin(Math.PI*k)*140]}
 const k=(f-.75)/.25;return [x,lerp(TABLE_Y-10,237,k)-Math.sin(Math.PI*k)*23];
}
function segment(x,y,x2,y2,color,width=2){
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke();
}
function ball(x,y){disc(x,y,10,'#fff6d8','#172023',2.5)}
function racket(x,y,tilt,color){
 ctx.save();ctx.translate(x,y);ctx.rotate(tilt);
 ctx.fillStyle='#b08760';ctx.fillRect(-4,7,8,29);disc(0,0,18,color,'#192121',2.5);ctx.restore();
}
function render(t){
 G.advance(t);const v=G.view(t);
 const d=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 const s=Math.min(w/960,h/510),ox=(w-960*s)/2,oy=(h-510*s)/2;
 ctx.setTransform(d,0,0,d,0,0);ctx.fillStyle='#142326';ctx.fillRect(0,0,w,h);
 ctx.translate(ox,oy);ctx.scale(s,s);
 ctx.fillStyle='#22383a';ctx.fillRect(0,0,960,365);
 for(let i=1;i<6;i++)segment(i*160,0,i*160,365,'#314749',1);
 segment(0,365,960,365,'#415450',3);
 ctx.fillStyle='#24312f';ctx.fillRect(0,366,960,144);
 // Long edge is horizontal. Shallow tabletop depth is only a visual cue.
 shape([[167,318],[792,318],[822,TABLE_Y],[138,TABLE_Y]],'#397977','#b9d3ba',2);
 shape([[138,TABLE_Y],[822,TABLE_Y],[822,343],[138,343]],'#21504e','#76a69c',2);
 shape([[194,344],[209,344],[199,457],[183,457]],'#203f40');
 shape([[752,344],[768,344],[779,457],[763,457]],'#203f40');
 segment(197,402,760,402,'#203f40',4);
 // Line of the net runs across the depth of the table, perpendicular to the flight.
 shape([[NET_X-12,266],[NET_X+10,277],[NET_X+10,TABLE_Y],[NET_X-12,319]],'#7c9a90','#d6dec3',2);
 for(let j=0;j<5;j++)segment(NET_X-12,277+j*9,NET_X+10,288+j*9,'#344f4b',1);
 segment(NET_X-1,273,NET_X-1,326,'#344f4b',1);
 text('对手',144,429,21,'#a8bcb1');text('你',816,429,21,'#ebd9ae');
 if(v.state==='incoming'&&!v.ready&&v.age<155)racket(122+v.age*.075,248,-.42+v.age*.006,'#893e35');
 else racket(120,248,-.42,'#893e35');
 if(v.state==='return'&&v.elapsed<200)racket(CATCH_X+17-v.elapsed*.16,287,.42-v.elapsed*.008,'#b44d3d');
 else racket(CATCH_X+26,302,.26,'#b44d3d');
 disc(CATCH_X,281,v.armed?31:25,v.armed?'#ffdb7348':null,v.armed?'#ffdb73':'#adc9b7',v.armed?4:2);
 const board=v.state==='idle'?'挥拍接球':v.ready?'准备':v.feedback||(v.armed?'现在挥拍':'');
 if(board)text(board,480,75,44,v.armed||v.feedback==='好球'?'#ffda75':'#f4ecd7');
 if(v.state==='idle')text('看球落台，光圈亮起时挥拍',480,121,22,'#adccc1');
 if(v.state==='incoming'&&!v.ready){
   ball(...incoming(v));
   if(Math.abs(v.age-v.bounce)<160){
     const k=Math.abs(v.age-v.bounce)/160,x=lerp(START_X,CATCH_X,v.bounce/v.flight);
     ctx.save();ctx.globalAlpha=1-k;segment(x-16,TABLE_Y-2,x+16,TABLE_Y-2,'#ffdb73',3);ctx.restore();
   }
 }else if(v.state==='return'&&v.elapsed<v.returnMs){
   const f=v.elapsed/v.returnMs;ball(...outgoing(f));
   if(f<.26)disc(CATCH_X,281,32+f*75,null,'#ffd880',2);
 }else if(v.state==='miss'&&v.elapsed<300){
   const f=v.elapsed/300;ball(lerp(CATCH_X,946,f),281+f*22+f*f*128);
 }
 const label='连击 '+v.streak+'　接到 '+v.hit+'　漏球 '+v.miss;
 if($('count').textContent!==label)$('count').textContent=label;
 requestAnimationFrame(render);
}
requestAnimationFrame(render);
