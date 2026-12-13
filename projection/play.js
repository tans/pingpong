'use strict';
const $=id=>document.getElementById(id), canvas=$('screen');
let ctx=canvas.getContext('2d'),backdrop=null,backdropScale=0;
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
  let mode=null, pending=[];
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
    setStatus((d.name||'球拍')+' 已连接 · 随时挥拍，挥得重一点有机会拿分');
   }
   pending.push(p);
  });
  feed=e=>{pending=[];parse(e.target.value);const m=Projection.strongest(pending);if(m)swing.push(performance.now(),m.gyro,m.force,m.power)};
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
demo.addEventListener('click',()=>{input='keyboard';G.start(performance.now());setStatus('键盘试玩 · 空格轻挥，Shift + 空格重挥。');demo.blur()});
window.addEventListener('keydown',e=>{if(input==='keyboard'&&e.code==='Space'&&!e.repeat&&!['BUTTON','INPUT'].includes(e.target?.tagName)){e.preventDefault();const now=performance.now();G.swing(now,now,e.shiftKey ? .92 : .35)}});
$('full').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{setStatus('这个浏览器没有开启全屏，仍可以直接投屏。')}});
window.addEventListener('pagehide',()=>{if(device)close('球拍已断开。')});
function wobble(x,y,x2,y2,scale){
 const d=Math.hypot(x2-x,y2-y)||1;
 const k=Math.sin((x+x2)*.137+(y+y2)*.083)*Math.min(0.85,d*.048)*scale;
 ctx.quadraticCurveTo((x+x2)/2-(y2-y)/d*k,(y+y2)/2+(x2-x)/d*k,x2,y2);
}
function shape(points,fill,stroke,line=2){
 ctx.beginPath();ctx.moveTo(...points[0]);
 for(let i=1;i<points.length;i++)wobble(...points[i-1],...points[i],1);
 wobble(...points[points.length-1],...points[0],.65);ctx.closePath();
 ctx.fillStyle=fill;ctx.fill();
 if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.lineJoin='round';ctx.stroke()}
}
function disc(x,y,r,fill,stroke,line=2){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=line;ctx.stroke()}}
function text(str,x,y,size,color){ctx.font='700 '+size+'px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;ctx.fillText(str,x,y)}
const TABLE_Y=332, START_X=134, CATCH_X=805, NET_X=480;
const lerp=(a,b,t)=>a+(b-a)*t;
const pinch=t=>Math.min(1,Math.max(0,t));
function incoming(v){
 const f=pinch(v.age/v.flight);
 const x=lerp(START_X,CATCH_X,f);
 // Contact is on the side of the table nearest the viewer, independent of depth.
 if(v.age>v.flight){const over=pinch((v.age-v.flight)/300);return [CATCH_X+18*over,281+15*over]}
 if(v.age<=v.bounce){const k=pinch(v.age/v.bounce);return [x,lerp(237,TABLE_Y-10,k)-Math.sin(Math.PI*k)*145]}
 const k=pinch((v.age-v.bounce)/(v.flight-v.bounce));
 return [x,lerp(TABLE_Y-10,281,k)-Math.sin(Math.PI*k)*86];
}
function outgoing(f,winning){
 const x=lerp(CATCH_X,winning?65:START_X,f);
 if(f<.75){const k=f/.75;return [x,lerp(281,TABLE_Y-10,k)-Math.sin(Math.PI*k)*140]}
 const k=(f-.75)/.25;return [x,lerp(TABLE_Y-10,winning?373:237,k)-Math.sin(Math.PI*k)*23];
}
function segment(x,y,x2,y2,color,width=2){
 ctx.beginPath();ctx.moveTo(x,y);wobble(x,y,x2,y2,.8);ctx.lineWidth=width;ctx.lineCap='round';ctx.strokeStyle=color;ctx.stroke();
}
function ball(x,y){
 disc(x,y,10,'#ffcf23','#101010',2.5);
 disc(x-2.6,y-3.3,2.6,'#fff1a8');
}
function gymBackground(){
 ctx.fillStyle='#fcfcfc';ctx.fillRect(0,0,960,510);
 segment(0,33,960,25,'#7c7c7c',2);
 for(let i=0;i<4;i++){
  const x=45+i*236;
  shape([[x,48],[x+128,45],[x+149,51],[x+16,57]],'#f7f7f7','#a0a0a0',1.5);
 }
 for(let i=0;i<3;i++){
  const x=103+i*286;
  shape([[x,107],[x+181,107],[x+181,232],[x,232]],'#ffffff','#a6a6a6',2);
  segment(x+59,107,x+59,232,'#b7b7b7',1.4);segment(x+119,107,x+119,232,'#b7b7b7',1.4);
  segment(x,170,x+181,170,'#b7b7b7',1.4);
  segment(x-4,237,x+185,237,'#999999',1.3);
  for(const n of [14,139])segment(x+n,160,x+n+19,112,'#e3e3e3',1);
 }
 for(const y of [274,292]){segment(18,y,942,y,'#b3b3b3',1.2);segment(16,y+6,944,y+6,'#e6e6e6',1)}
 segment(0,365,960,365,'#959595',2);
 for(let i=-2;i<=12;i++)segment(480+(i-5)*58,365,480+(i-5)*116,510,'#d7d7d7',1);
 for(const y of [386,409,443,484])segment(0,y,960,y,'#e6e6e6',1);
}
function ellipse(x,y,rx,ry,fill){
 ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);
 ctx.fillStyle=fill;ctx.fill();
}
function athlete(x,y,face,isSmile,stroke=0){
 const ink='#181818',skin='#fbfbfb',shade='#c5c5c5',light='#ffffff';
 const shirt=isSmile?'#fafafa':'#ffffff', fold=isSmile?'#ededed':'#f5f5f5';
 ctx.save();ctx.translate(x,y);ctx.scale(face,1);
 const p=(pts,f,w=2.4)=>shape(pts,f,ink,w);
 ellipse(4,1,44,8,'#22222224');
 // Feet and bent knees keep weight on the balls of the feet.
 if(isSmile){
  p([[-19,-71],[-3,-70],[8,-47],[-7,-16],[-15,-8],[-28,-12],[-13,-48],[-32,-61]],'#f7f7f7');
  p([[7,-77],[28,-73],[36,-45],[21,-16],[22,-7],[9,-7],[10,-23],[22,-47],[4,-59]],'#eeeeee');
 }else{
  p([[-24,-61],[-7,-58],[4,-45],[-12,-17],[-22,-13],[-26,-16],[-13,-45],[-27,-53]],skin);
  p([[22,-62],[33,-58],[37,-45],[24,-15],[13,-13],[14,-22],[23,-44],[15,-52]],light);
  p([[-23,-86],[22,-85],[32,-65],[20,-58],[7,-58],[2,-68],[-6,-57],[-27,-55],[-33,-63]],'#f6f6f6');
  segment(-24,-60,-9,-61,'#9b9b9b',2);segment(21,-62,29,-64,'#9b9b9b',2);
 }
 p([[-27,-14],[-15,-10],[-7,-6],[-5,1],[-32,1],[-39,-3]],'#dddddd',2);
 p([[10,-10],[21,-9],[28,-5],[36,-5],[41,1],[9,1]],'#fcfcfc',2);
 segment(-36,-2,-8,-2,'#626262',1);segment(12,-2,38,-2,'#757575',1);
 // Far arm is kept behind the torso and has a distinct relaxed hand.
 p([[-14,-142],[-24,-146],[-32,-131],[-43,-112],[-47,-103],[-41,-100],[-33,-106],[-20,-118],[-8,-130]],shade,2);
 p([[-16,-151],[1,-154],[19,-151],[27,-143],[26,-123],[16,-101],[25,-80],[8,-74],[-24,-80],[-18,-108],[-25,-128]],shirt);
 p([[-20,-147],[-8,-149],[-9,-128],[-16,-114],[-10,-86],[-24,-81],[-18,-108],[-25,-128]],fold,1);
 for(let i=0;i<6;i++)segment(-20+i*1.7,-102+i*2.2,-15+i*1.7,-97+i*2.2,'#afafaf',.75);
 segment(-8,-113,7,-107,'#9c9c9c',1.3);segment(-11,-94,7,-89,'#9c9c9c',1.3);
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
   p([[-9,-193],[-6,-203],[3,-212],[19,-211],[26,-204],[29,-195],[22,-195],[17,-200],[16,-194],[7,-196],[4,-184],[0,-178],[-5,-181]],'#f7f7f7',2);
   segment(-5,-199,7,-206,'#737373',1.8);segment(7,-206,19,-205,'#898989',1.1);
 }else{
   // Peco's short rounded bowl cut gives an instantly different profile from Smile.
   p([[-11,-187],[-12,-198],[-8,-208],[0,-214],[12,-215],[24,-212],[31,-205],[34,-196],[28,-195],[26,-197],[18,-195],[15,-197],[8,-195],[7,-184],[-1,-182],[-8,-183]],'#f5f5f5',2.2);
   segment(-7,-202,4,-210,'#555555',2);segment(6,-211,17,-211,'#757575',1.4);
 }
 for(let i=0;i<9;i++){
   const x=-6+i*3.4;
   const top=(isSmile?-205:-210)+Math.abs(i-4)*1.7;
   segment(x,top,x-2.5,top+7+(i%3)*2,'#4d4d4d',1.05);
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
     i%3===0?'#202020':'#4a4a4a');
 }
 segment(x+18+f*32,y-12,x+34+f*39,y-17,'#252525',2);
 ctx.restore();
}
function drawBackdrop(d){
 const scale=d>1.2?2:1;
 if(!backdrop||backdropScale!==scale){
  backdrop=document.createElement('canvas');
  backdrop.width=960*scale;backdrop.height=510*scale;backdropScale=scale;
  const live=ctx;ctx=backdrop.getContext('2d');ctx.setTransform(scale,0,0,scale,0,0);
  gymBackground();
 shape([[167,318],[792,318],[822,TABLE_Y],[138,TABLE_Y]],'#ffffff','#272727',2);
 shape([[138,TABLE_Y],[822,TABLE_Y],[822,343],[138,343]],'#f2f2f2','#272727',2);
 shape([[194,344],[209,344],[199,457],[183,457]],'#ffffff','#353535',1.8);
 shape([[752,344],[768,344],[779,457],[763,457]],'#ffffff','#353535',1.8);
 segment(197,402,760,402,'#5a5a5a',2);
 // Line of the net runs across the depth of the table, perpendicular to the flight.
 shape([[NET_X-12,266],[NET_X+10,277],[NET_X+10,TABLE_Y],[NET_X-12,319]],'#ededed','#262626',2);
 for(let j=0;j<5;j++)segment(NET_X-12,277+j*9,NET_X+10,288+j*9,'#444444',1);
 segment(NET_X-1,273,NET_X-1,326,'#444444',1);
  ctx=live;
 }
 ctx.drawImage(backdrop,0,0,960,510);
}
function fastBall(x,y,heading){
 ctx.save();
 for(const [offset,dx,dy] of [[-3,35,-5],[0,56,0],[4,28,5]]) {
  segment(x-heading*17,y+offset,x-heading*(17+dx),y+offset+dy,'#414141',1.6);
 }
 ctx.restore();ball(x,y);
}
function render(t){
 G.advance(t);const v=G.view(t);
 const d=Math.min(2,window.devicePixelRatio||1),w=canvas.clientWidth,h=canvas.clientHeight;
 if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
 const s=Math.min(w/960,h/510),ox=(w-960*s)/2,oy=(h-510*s)/2;
 ctx.setTransform(d,0,0,d,0,0);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
 ctx.translate(ox,oy);ctx.scale(s,s);
 const hitEffect=v.state==='return'&&v.elapsed<142;
 drawBackdrop(d);
 const cpu=v.state==='incoming'&&!v.ready?Math.sin(Math.PI*pinch(v.age/200)):0;
 const player=Math.max(Math.sin(Math.PI*pinch(v.swingAge/210)),hitEffect?Math.sin(Math.PI*pinch((v.elapsed+28)/170))*.82:0);
 const recoil=hitEffect&&!reduceMotion?.matches?Math.sin(v.elapsed*.22)*(1-v.elapsed/142)*1.5:0;
 athlete(78,420,1,true,cpu);
 athlete(878+recoil,420,-1,false,player);
 text('SMILE',79,454,16,'#323232');text('PECO · 你',880,454,16,'#323232');
 const board=v.state==='idle'?'挥拍对拉':v.state==='point'?'得一分':
   v.state==='lost'?'超级球没接住':
   v.state==='return'&&v.playerSuper&&v.elapsed<450?'你的超级球':
   (v.state==='incoming'||v.state==='waiting')&&v.npcSuper?'SMILE · 超级球':
   v.state==='waiting'?'等你挥拍':v.ready?'准备':'';
 if(v.npcSuper&&(v.state==='incoming'||v.state==='waiting'))
   text('用力挥拍接回去',480,116,19,'#373737');
 if(board)text(board,480,75,44,v.state==='point'?'#151515':'#464646');
 if(v.state==='idle')text('普通挥拍对拉，重挥打超级球',480,121,22,'#505050');
 if(v.state==='incoming'&&!v.ready){
   const pos=incoming(v);
   if(v.npcSuper)fastBall(...pos,1);else ball(...pos);
   if(Math.abs(v.age-v.bounce)<160){
     const k=Math.abs(v.age-v.bounce)/160,x=lerp(START_X,CATCH_X,v.bounce/v.flight);
     ctx.save();ctx.globalAlpha=1-k;segment(x-16,TABLE_Y-2,x+16,TABLE_Y-2,'#2a2a2a',2);ctx.restore();
   }
 }else if(v.state==='return'&&v.elapsed<v.returnMs){
   const f=v.elapsed/v.returnMs,pos=outgoing(f,v.winning);
   if(v.playerSuper)fastBall(...pos,-1);else ball(...pos);
   if(hitEffect)impactMark(CATCH_X,281,v.elapsed/ (1+v.strength*.35));
 }else if(v.state==='waiting'){
   ball(CATCH_X,281);
 }else if(v.state==='lost'&&v.elapsed<300){
   const f=v.elapsed/300;fastBall(lerp(CATCH_X,965,f),281+f*24+f*f*100,1);
 }else if(v.state==='point'&&v.elapsed<240){
   const f=v.elapsed/240;ball(lerp(65,24,f),373+53*f-28*Math.sin(Math.PI*f));
 }
 const label='你 '+v.points+' : '+v.npcPoints+' SMILE　回球 '+v.hit;
 if($('count').textContent!==label)$('count').textContent=label;
 requestAnimationFrame(render);
}
requestAnimationFrame(render);
