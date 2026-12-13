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
function ball(x,y){
 disc(x,y,10,'#ffcf23','#101010',2.5);
 disc(x-2.6,y-3.3,2.6,'#fff1a8');
}
function gymBackground(){
 const wall=ctx.createLinearGradient(0,0,0,382);
 wall.addColorStop(0,'#303030');wall.addColorStop(.67,'#404040');wall.addColorStop(1,'#303030');
 ctx.fillStyle=wall;ctx.fillRect(0,0,960,371);
 // Ceiling beams, frosted windows, and folded wooden bleachers.
 shape([[0,0],[960,0],[960,27],[0,38]],'#242424');
 segment(0,40,960,29,'#6a6a6a',2);
 for(let i=0;i<4;i++){
   const x=48+i*235;
   shape([[x,47],[x+132,43],[x+151,50],[x+18,55]],'#6f6f6f');
   segment(x+17,54,x+147,50,'#ababab',2);
 }
 for(let i=0;i<3;i++){
   const x=103+i*286;
   shape([[x,101],[x+181,101],[x+181,235],[x,235]],'#2e2e2e','#676767',3);
   const glass=ctx.createLinearGradient(x,101,x+137,244);
   glass.addColorStop(0,'#7a7a7a');glass.addColorStop(1,'#5c5c5c');
   ctx.fillStyle=glass;ctx.fillRect(x+5,107,171,122);
   ctx.fillStyle='#d2d2d215';ctx.fillRect(x+9,111,24,114);
   segment(x+59,107,x+59,228,'#4e4e4e',3);segment(x+119,107,x+119,228,'#4e4e4e',3);
   segment(x+5,165,x+177,165,'#4e4e4e',3);
   segment(x+2,237,x+183,237,'#a8a8a8',2);
 }
 const deck=ctx.createLinearGradient(0,370,0,510);
 deck.addColorStop(0,'#383838');deck.addColorStop(1,'#575757');
 ctx.fillStyle=deck;ctx.fillRect(0,370,960,140);
 for(let i=-2;i<=12;i++)segment(480+(i-5)*58,370,480+(i-5)*116,510,'#212121',1.1);
 for(const y of [386,408,440,483])segment(0,y,960,y,'#262626',1.2);
 // Quiet court lights and painted lines recede behind the table.
 segment(0,366,960,366,'#7c7c7c',3);
 segment(0,469,960,469,'#969696',1.7);
 for(const y of [268,284,300]){
   shape([[18,y],[942,y],[956,y+8],[4,y+8]],'#4e4e4e');
   segment(7,y+8,953,y+8,'#313131',2);
 }
 for(const x of [75,300,660,885])segment(x,272,x,324,'#323232',6);
 const vignette=ctx.createRadialGradient(480,275,155,480,275,570);
 vignette.addColorStop(0,'#16161600');vignette.addColorStop(1,'#09090965');
 ctx.fillStyle=vignette;ctx.fillRect(0,0,960,510);
}
function ellipse(x,y,rx,ry,fill){
 ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
 ctx.fillStyle=fill;ctx.fill();
}
function athlete(x,y,face,isSmile,stroke=0){
 const ink='#181818',skin='#c0c0c0',shade='#959595',light='#d9d9d9';
 const shirt=isSmile?'#6e6e6e':'#f4f4f4', fold=isSmile?'#464646':'#bababa';
 ctx.save();ctx.translate(x,y);ctx.scale(face,1);
 const p=(pts,f,w=2.4)=>shape(pts,f,ink,w);
 ellipse(4,1,44,8,'#16161687');
 // Feet and bent knees keep weight on the balls of the feet.
 if(isSmile){
  p([[-19,-71],[-3,-70],[8,-47],[-7,-16],[-15,-8],[-28,-12],[-13,-48],[-32,-61]],'#404040');
  p([[7,-77],[28,-73],[36,-45],[21,-16],[22,-7],[9,-7],[10,-23],[22,-47],[4,-59]],'#545454');
 }else{
  p([[-24,-61],[-7,-58],[4,-45],[-12,-17],[-22,-13],[-26,-16],[-13,-45],[-27,-53]],skin);
  p([[22,-62],[33,-58],[37,-45],[24,-15],[13,-13],[14,-22],[23,-44],[15,-52]],light);
  p([[-23,-86],[22,-85],[32,-65],[20,-58],[7,-58],[2,-68],[-6,-57],[-27,-55],[-33,-63]],'#636363');
  segment(-24,-60,-9,-61,'#9b9b9b',2);segment(21,-62,29,-64,'#9b9b9b',2);
 }
 p([[-27,-14],[-15,-10],[-7,-6],[-5,1],[-32,1],[-39,-3]],'#dddddd',2);
 p([[10,-10],[21,-9],[28,-5],[36,-5],[41,1],[9,1]],'#fcfcfc',2);
 segment(-36,-2,-8,-2,'#626262',1);segment(12,-2,38,-2,'#757575',1);
 // Far arm is kept behind the torso and has a distinct relaxed hand.
 p([[-14,-142],[-24,-146],[-32,-131],[-43,-112],[-47,-103],[-41,-100],[-33,-106],[-20,-118],[-8,-130]],shade,2);
 p([[-16,-151],[1,-154],[19,-151],[27,-143],[26,-123],[16,-101],[25,-80],[8,-74],[-24,-80],[-18,-108],[-25,-128]],shirt);
 p([[-20,-147],[-8,-149],[-9,-128],[-16,-114],[-10,-86],[-24,-81],[-18,-108],[-25,-128]],fold,1);
 segment(-8,-113,7,-107,fold,2);segment(-11,-94,7,-89,fold,2);
 segment(19,-143,25,-131,isSmile?'#f8f8f8':'#636363',isSmile?2:3);
 if(!isSmile){
  p([[-7,-151],[1,-155],[7,-148],[15,-154],[20,-148],[9,-140],[3,-145],[-2,-141]],'#787878',1.4);
  segment(7,-142,10,-134,'#7b7b7b',1.4);
  ctx.save();ctx.translate(12,-124);ctx.scale(-1,1);text('片瀬',0,0,7,'#5c5c5c');ctx.restore();
 }
 // Neck, profile, eye, and Smile's square frames.
 p([[-1,-157],[0,-176],[16,-174],[14,-154],[18,-149],[3,-147]],skin,2);
 p([[-3,-201],[10,-208],[23,-199],[28,-187],[34,-179],[28,-176],[27,-170],[20,-164],[9,-166],[2,-172],[-3,-183]],skin);
 if(isSmile){
   p([[-9,-193],[-6,-203],[3,-212],[19,-211],[26,-204],[29,-195],[22,-195],[17,-200],[16,-194],[7,-196],[4,-184],[0,-178],[-5,-181]],'#292929',2);
   segment(-5,-199,7,-206,'#737373',1.8);segment(7,-206,19,-205,'#898989',1.1);
 }else{
   // Peco's short rounded bowl cut gives an instantly different profile from Smile.
   p([[-11,-187],[-12,-198],[-8,-208],[0,-214],[12,-215],[24,-212],[31,-205],[34,-196],[28,-195],[26,-197],[18,-195],[15,-197],[8,-195],[7,-184],[-1,-182],[-8,-183]],'#252525',2.2);
   segment(-7,-202,4,-210,'#555555',2);segment(6,-211,17,-211,'#757575',1.4);
 }
 ellipse(7,-183,3.2,5.1,shade);
 segment(23,-174,27,-173,'#494949',1.4);
 if(isSmile){
   ctx.fillStyle='#eeeeee70';ctx.fillRect(16,-193,13,12);
   ctx.strokeStyle=ink;ctx.lineWidth=2.4;ctx.strokeRect(16,-193,13,12);
   segment(16,-188,8,-186,ink,2);segment(29,-188,31,-187,ink,1.5);
 }
 segment(22,-187,25,-187,'#292929',1.7);
 if(!isSmile){
   segment(19,-192,27,-191,'#373737',1.8);
   p([[18,-176],[23,-175],[28,-177],[26,-171],[22,-170]],'#464646',1.5);
   segment(20,-175,25,-175,'#f0f0f0',1.25);
 }
 // A continuous shoulder–elbow–wrist contour and fingers closing around the handle.
 // Both paddle and hand use this same moving grip point.
 const k=pinch(stroke),elbowX=24+k*5,elbowY=-112-k*13;
 const hx=35+k*(isSmile?8:22), hy=-124-k*(isSmile?34:3);
 p([[12,-146],[24,-143],[elbowX+5,elbowY-3],[hx-5,hy-4],[hx+1,hy-4],[hx+5,hy+1],[hx+1,hy+6],[hx-4,hy+5],[elbowX,elbowY+6],[12,-131]],skin,2);
 segment(17,-133,elbowX,elbowY+2,shade,1.4);
 const angle=isSmile?-.53+k*.48:.22-k*.61;
 ctx.save();ctx.translate(hx,hy);ctx.rotate(angle);
 p([[-4,-13],[4,-13],[4,9],[-4,9]],'#838383',1.6);
 ellipse(0,-24,13,17,'#424242');
 disc(1,-25,13,isSmile?'#5e5e5e':'#606060',ink,2);
 segment(-8,-31,7,-35,'#949494',1.1);
 ellipse(0,0,5.4,5.8,light);
 segment(-2,-3,3,-4,shade,1);segment(-1,0,4,-1,shade,1);
 ctx.restore();ctx.restore();
}

const reduceMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)');
function impactMark(x,y,elapsed) {
 const f=pinch(elapsed/142);
 if(f>=1)return;
 ctx.save();ctx.globalAlpha=(1-f)*.82;
 for(let i=0;i<7;i++){
   const angle=(i-3)*.36+Math.PI, a=17+f*35, b=a+15+(i%3)*7;
   const cs=Math.cos(angle),sn=Math.sin(angle);
   shape([[x+cs*a,y+sn*a],[x+Math.cos(angle+.08)*(b-2),y+Math.sin(angle+.08)*(b-2)],[x+cs*b,y+sn*b]],
     i%3===0?'#ececec':'#f9f9f9');
 }
 segment(x+18+f*32,y-12,x+34+f*39,y-17,'#f7f7f7',2);
 ctx.restore();
}
function render(t){
 G.advance(t);const v=G.view(t);
 const d=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 const s=Math.min(w/960,h/510),ox=(w-960*s)/2,oy=(h-510*s)/2;
 ctx.setTransform(d,0,0,d,0,0);ctx.fillStyle='#141414';ctx.fillRect(0,0,w,h);
 ctx.translate(ox,oy);ctx.scale(s,s);
 const hitEffect=v.state==='return'&&v.elapsed<142;
 ctx.save();
 if(hitEffect&&!reduceMotion?.matches){
   const fade=1-v.elapsed/142;
   ctx.translate(Math.sin(v.elapsed*.135)*3.2*fade,Math.sin(v.elapsed*.23)*1.6*fade);
 }
 gymBackground();
 const cpu=v.state==='incoming'&&!v.ready?Math.sin(Math.PI*pinch(v.age/200)):0;
 const player=v.state==='return'?Math.sin(Math.PI*pinch(v.elapsed/235)):0;
 athlete(78,420,1,true,cpu);
 athlete(878,420,-1,false,player);
 shape([[167,318],[792,318],[822,TABLE_Y],[138,TABLE_Y]],'#6c6c6c','#dbdbdb',2);
 shape([[138,TABLE_Y],[822,TABLE_Y],[822,343],[138,343]],'#404040','#a3a3a3',2);
 shape([[194,344],[209,344],[199,457],[183,457]],'#313131');
 shape([[752,344],[768,344],[779,457],[763,457]],'#313131');
 segment(197,402,760,402,'#313131',4);
 // Line of the net runs across the depth of the table, perpendicular to the flight.
 shape([[NET_X-12,266],[NET_X+10,277],[NET_X+10,TABLE_Y],[NET_X-12,319]],'#9a9a9a','#ececec',2);
 for(let j=0;j<5;j++)segment(NET_X-12,277+j*9,NET_X+10,288+j*9,'#444444',1);
 segment(NET_X-1,273,NET_X-1,326,'#444444',1);
 ctx.restore(); // Screen-space type and the receive cue do not shake.
 text('SMILE',79,454,16,'#d5d5d5');text('PECO · 你',880,454,16,'#ececec');
 disc(CATCH_X,281,v.armed?31:25,v.armed?'#ededed48':null,v.armed?'#ededed':'#d0d0d0',v.armed?4:2);
 const board=v.state==='idle'?'挥拍接球':v.ready?'准备':v.feedback||(v.armed?'现在挥拍':'');
 if(board)text(board,480,75,44,v.armed||v.feedback==='好球'?'#ededed':'#ffffff');
 if(v.state==='idle')text('看球落台，光圈亮起时挥拍',480,121,22,'#d3d3d3');
 if(v.state==='incoming'&&!v.ready){
   ball(...incoming(v));
   if(Math.abs(v.age-v.bounce)<160){
     const k=Math.abs(v.age-v.bounce)/160,x=lerp(START_X,CATCH_X,v.bounce/v.flight);
     ctx.save();ctx.globalAlpha=1-k;segment(x-16,TABLE_Y-2,x+16,TABLE_Y-2,'#ededed',3);ctx.restore();
   }
 }else if(v.state==='return'&&v.elapsed<v.returnMs){
   const f=v.elapsed/v.returnMs;ball(...outgoing(f));
   if(hitEffect)impactMark(CATCH_X,281,v.elapsed);
 }else if(v.state==='miss'&&v.elapsed<300){
   const f=v.elapsed/300;ball(lerp(CATCH_X,946,f),281+f*22+f*f*128);
 }
 const label='连击 '+v.streak+'　接到 '+v.hit+'　漏球 '+v.miss;
 if($('count').textContent!==label)$('count').textContent=label;
 requestAnimationFrame(render);
}
requestAnimationFrame(render);
