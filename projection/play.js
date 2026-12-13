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
const SUPER_BOUNCE=.62, NORMAL_BOUNCE=.75, BALL_REST_Y=TABLE_Y-10;
function outgoing(f,winning,superShot=false){
 const x=lerp(CATCH_X,winning?65:START_X,f);
 const bounce=superShot?SUPER_BOUNCE:NORMAL_BOUNCE;
 if(f<=bounce){
  const k=f/bounce;
  return [x,lerp(281,BALL_REST_Y,k)-Math.sin(Math.PI*k)*140];
 }
 const k=(f-bounce)/(1-bounce);
 // The ball compresses at the surface, then leaves it with a distinct second arc.
 const lift=superShot?(winning?105:76):23;
 return [x,lerp(BALL_REST_Y,winning?373:237,k)-4*lift*k*(1-k)];
}
function segment(x,y,x2,y2,color,width=2){
 ctx.beginPath();ctx.moveTo(x,y);wobble(x,y,x2,y2,.8);ctx.lineWidth=width;ctx.lineCap='round';ctx.strokeStyle=color;ctx.stroke();
}
function ball(x,y){
 disc(x,y,10,'#ffcf23','#101010',2.5);
 disc(x-2.6,y-3.3,2.6,'#fff1a8');
}
function fireBall(x,y,elapsed){
 const flicker=Math.sin(elapsed*.047)*6;
 ctx.save();ctx.translate(x,y);
 shape([[-8,-8],[8,-12],[22,-16],[17,-6],[47,-12],[37,-2],[69+flicker,1],
        [44,6],[50,12],[22,8],[26,16],[7,12],[-8,8]],'#ffcf23','#232323',1.7);
 shape([[2,-6],[19,-8],[14,-1],[35,1],[20,5],[23,10],[3,7]],'#fff1a8');
 segment(31,-18,52+flicker,-18,'#363636',1.2);
 segment(31,15,47+flicker,16,'#414141',1.2);
 ctx.restore();ball(x,y);
}
function reboundInk(x,y,elapsed){
 const f=pinch(elapsed/115);
 ctx.save();ctx.globalAlpha=(1-f)*.83;
 for(const [dx,dy] of [[-26,9],[-16,15],[14,17],[26,10]]){
  const side=Math.sign(dx);
  segment(x+side*(3+f*6),y-2,x+dx*(.62+f*.42),y-dy*(.72+f*.42),'#262626',2);
 }
 ctx.restore();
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
 const black='#202020', white='#fdfdfd', soft='#eeeeee', gray='#cdcdcd';
 const swing=pinch(stroke);
 const outline=(d,fill=white,weight=1.8,line=black)=>{
  const p=new Path2D(d);
  if(fill){ctx.fillStyle=fill;ctx.fill(p)}
  ctx.lineWidth=weight;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle=line;ctx.stroke(p);
 };
 ctx.save();ctx.translate(x,y);ctx.scale(face,1);
 ellipse(0,0,38,5.2,'#22222217');

 // Two separately drawn legs, with rounded knees and soles, not hinged polygons.
 outline('M-21 -78Q-17 -83 -5 -77L9 -53Q12 -47 6 -37L-10 -12L-23 -13Q-18 -29 -10 -46L-30 -65Q-33 -73 -21 -78Z',isSmile?'#ebebeb':white);
 outline('M-23 -14Q-18 -17 -11 -13L-4 -8Q1 -6 1 -2Q-4 2 -23 1L-35 0Q-40 -1 -37 -5Q-31 -8 -23 -14Z',white);
 outline('M-35 -3Q-21 -3 -4 -4',null,1,'#6a6a6a');
 outline(isSmile?'M6 -79Q20 -85 28 -72L34 -47Q35 -43 32 -38L19 -12L9 -12Q11 -28 19 -44L1 -63Q-5 -72 6 -79Z':
   'M4 -80Q21 -88 28 -73L35 -49Q37 -43 31 -37L20 -13L10 -13Q13 -29 23 -44L1 -62Q-3 -70 4 -80Z',white);
 outline('M10 -14Q15 -16 21 -13Q27 -8 35 -7Q42 -5 41 0Q36 2 14 1L7 0Q4 -2 10 -14Z',white);
 outline('M9 -3Q24 -2 38 -3M10 -19L22 -19M-21 -19L-10 -18',null,1,'#6a6a6a');
 if(!isSmile)outline('M-21 -94Q-2 -89 22 -93Q30 -80 33 -66Q29 -61 15 -58L3 -71L-6 -61Q-17 -59 -32 -64Q-30 -81 -21 -94Z',soft);
 else outline('M-23 -92Q0 -88 21 -93L27 -74M-4 -80Q-3 -73 1 -68',null,1,'#878787');

 const shift=isSmile?3*swing:7*swing;
 ctx.translate(shift,0);
 // Support arm, then the loose shoulder and drifting fabric.
 outline('M-19 -141Q-32 -140 -34 -126Q-34 -120 -45 -112Q-49 -107 -46 -104Q-42 -101 -36 -104L-25 -115Q-21 -119 -17 -130Z',soft);
 outline('M-8 -155Q-21 -150 -28 -143Q-30 -137 -25 -127L-20 -123Q-16 -111 -19 -99Q-22 -88 -21 -88Q0 -82 23 -90L19 -103Q18 -116 25 -128Q27 -134 26 -142Q21 -151 10 -155Z',white,2);
 outline('M-27 -136Q-24 -130 -18 -129M-18 -114Q-12 -104 -6 -100M-17 -94Q-4 -89 9 -90M18 -116Q11 -108 9 -104',null,1.15,'#898989');
 outline('M-15 -137Q-14 -130 -13 -125M-21 -132L-17 -129M-22 -130L-18 -127',null,1,'#929292');
 if(!isSmile){
  outline('M-12 -151L-7 -157L0 -150L7 -157L15 -151L10 -145L3 -148L-2 -142Z',soft,1.3);
  for(const a of [0,3])ellipse(3,-141-a,1,1,black);
  ctx.save();ctx.translate(14,-131);ctx.scale(-1,1);text('片瀬',0,0,7,'#444444');ctx.restore();
 }else outline('M-9 -153Q0 -144 12 -153',null,1.6);

 // Distinct side profiles: closed mouth and glasses for Smile; a round fringe and grin for Peco.
 outline('M-5 -168L-3 -153Q3 -148 11 -153L13 -168Z',white,1.5);
 outline(isSmile?
  'M-11 -199Q-5 -211 10 -207Q22 -205 23 -194L25 -187L31 -181Q32 -179 28 -178L26 -173Q25 -166 17 -164Q7 -165 -1 -171Q-11 -177 -12 -188Z':
  'M-13 -198Q-6 -210 10 -208Q23 -207 25 -194L25 -188L32 -182Q34 -180 29 -178Q29 -170 24 -168Q20 -162 12 -165Q0 -169 -8 -177Q-14 -184 -13 -198Z',white,1.8);
 outline(isSmile?
  'M-13 -183Q-18 -193 -15 -202L-18 -204Q-15 -211 -9 -209Q-1 -217 7 -213Q19 -215 24 -207L25 -199L20 -200L16 -204L10 -201L5 -204L4 -197L-1 -197L-2 -187Q-6 -191 -9 -184Z':
  'M-13 -181Q-18 -188 -18 -199Q-18 -211 -7 -216Q1 -221 15 -217Q30 -214 32 -199Q28 -197 22 -199Q17 -197 13 -199Q8 -198 4 -200L2 -190Q-6 -193 -7 -184Z',soft,1.9);
 outline(isSmile?
  'M-12 -202Q-7 -208 -2 -210M-7 -201Q-1 -207 4 -210M0 -202L11 -209M8 -204Q16 -208 20 -204':
  'M-13 -198Q-14 -209 -3 -214M-8 -199Q-8 -210 1 -214M-2 -200Q0 -211 8 -215M5 -201Q10 -210 15 -213M13 -201Q18 -209 23 -209M21 -201Q25 -205 28 -204',null,.95,'#696969');
 outline('M-6 -184Q-8 -190 -4 -191Q1 -192 0 -186Q0 -182 -3 -182M-5 -186Q-3 -188 -2 -186',null,1.2);
 if(isSmile){
  outline('M13 -191L27 -191L26 -181Q20 -179 14 -182Z',white,2);
  outline('M13 -188L1 -187M27 -187L30 -187M20 -187L23 -187M21 -174L26 -174',null,1.35);
 }else{
  outline('M20 -191Q23 -190 27 -190M22 -187L25 -187',null,1.6);
  outline('M19 -176Q25 -175 28 -177Q27 -171 22 -170Q20 -170 19 -176Z',soft,1.25);
  outline('M20 -175L26 -175',null,.8,'#777777');
 }

 // The hand and handle share a moving anchor, so the wrist never leaves the handle.
 const elbowX=24+swing*5, elbowY=-111-swing*8;
 const hx=37+swing*(isSmile?8:19), hy=-126-swing*(isSmile?27:7);
 outline('M11 -143Q19 -148 24 -142Q26 -133 '+(elbowX+5)+' '+(elbowY-4)+' Q'+(elbowX+13)+' '+(elbowY-9)+' '+(hx-5)+' '+(hy-4)+' Q'+hx+' '+(hy-5)+' '+(hx+3)+' '+hy+
  ' Q'+(hx+4)+' '+(hy+5)+' '+(hx-2)+' '+(hy+6)+' Q'+(elbowX+9)+' '+(elbowY+4)+' '+elbowX+' '+(elbowY+5)+' Q'+(elbowX-8)+' '+(elbowY+5)+' 13 -131Z',white,1.8);
 outline('M14 -134Q18 -125 '+(elbowX-2)+' '+(elbowY+1),null,1,'#929292');
 ctx.save();ctx.translate(hx,hy);ctx.rotate(isSmile?-.5+swing*.43:.25-swing*.57);
 outline('M-3 -14L3 -14L4 7Q1 10 -4 8Z',soft,1.45);
 outline('M-4 -13C-14 -15 -16 -29 -7 -36C-1 -42 8 -40 12 -32C17 -23 10 -14 4 -12Z','#e0e0e0',1.8);
 outline('M-10 -30Q-7 -35 -1 -36M-9 -22Q-7 -16 -2 -15',null,.95,'#8a8a8a');
 outline('M-6 -3Q-7 1 -4 5Q0 9 4 5Q7 2 5 -3Q2 -6 -6 -3Z',white,1.2);
 outline('M-4 -2L3 -3M-3 0L4 -1M-2 2L4 1',null,.8,'#707070');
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
   const f=v.elapsed/v.returnMs,pos=outgoing(f,v.winning,v.playerSuper);
   const sinceBounce=v.elapsed-v.returnMs*SUPER_BOUNCE;
   if(v.playerSuper&&sinceBounce>=0&&sinceBounce<115)
    reboundInk(outgoing(SUPER_BOUNCE,v.winning,true)[0],TABLE_Y,sinceBounce);
   if(v.playerSuper)fireBall(...pos,v.elapsed);else ball(...pos);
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
