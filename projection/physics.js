(function(root){
'use strict';
const W=960,R=10,G=1550, TABLE_Y=332,FLOOR_Y=456, LEFT=139,RIGHT=822,NET_X=480,NET_TOP=266;
const TABLE_RESTITUTION=.83,FLOOR_RESTITUTION=.56,STEP_MS=1000/240;
function height(y,v,t){return y+v*t+G*t*t/2}
function downTime(y,v,target){
 const d=v*v+2*G*(target-y);
 return d>=0?(-v+Math.sqrt(d))/G:Infinity;
}
function move(b,dt,contact){
 let remain=dt;
 for(let n=0;n<5&&remain>1e-8;n++){
  if(b.rest){b.x+=b.vx*remain;b.vx*=Math.exp(-5*remain);b.x=Math.max(R,Math.min(W-R,b.x));break}
  let time=remain,hit=null;
  function claim(t,kind,where){if(t>=-1e-8&&t<=time){time=Math.max(0,t);hit={kind,where}}}
  const table=downTime(b.y,b.vy,TABLE_Y-R);
  if(table>=0&&table<=time&&b.y<=TABLE_Y-R+1e-5){
   const x=b.x+b.vx*table;
   if(x>=LEFT&&x<=RIGHT)claim(table,'table',TABLE_Y-R);
  }
  const floor=downTime(b.y,b.vy,FLOOR_Y-R);
  if(floor>=0&&floor<=time)claim(floor,'floor',FLOOR_Y-R);
  if(b.vx){
   const dir=Math.sign(b.vx),bar=NET_X-dir*(R+12);
   const dtNet=(bar-b.x)/b.vx;
   if(dtNet>=0&&dtNet<=time){
    const y=height(b.y,b.vy,dtNet);
    if(y+R>=NET_TOP&&y-R<=TABLE_Y)claim(dtNet,'net',bar);
   }
   const wall=dir>0?W-R:R,tWall=(wall-b.x)/b.vx;
   if(tWall>=0&&tWall<=time)claim(tWall,'wall',wall);
  }
  b.x+=b.vx*time;b.y=height(b.y,b.vy,time);b.vy+=G*time;remain-=time;
  if(!hit)break;
  const {kind,where}=hit,speed=Math.abs(kind==='net'||kind==='wall'?b.vx:b.vy);
  if(kind==='table'||kind==='floor'){
   b.y=where;
   b.vy=-speed*(kind==='table'?TABLE_RESTITUTION:FLOOR_RESTITUTION);
   b.vx*=kind==='table'?.975:.72;
   if(kind==='floor'&&Math.abs(b.vy)<38){b.vy=0;b.rest=true}
  }else{
   b.x=where;
   b.vx*=(kind==='net'?-.25:-.38);b.vy*=.9;
  }
  contact?.({kind,x:b.x,y:b.y,speed,outgoingY:b.vy});
 }
}
function launch(b,targetX,targetY,ms){
 // Choose initial velocity for a playable one-bounce rally; only collisions move the ball thereafter.
 const dt=ms/1000,dx=targetX-b.x,dir=Math.sign(dx);
 let best=null;
 for(let i=55;i<=90;i++){
  const q=i/100,t1=q*dt, t2=(1-q)*dt/.975, bx=b.x+dx*q;
  if(bx<LEFT+4||bx>RIGHT-4)continue;
  const v=(TABLE_Y-R-b.y-.5*G*t1*t1)/t1;
  const nt=(NET_X-dir*(R+13)-b.x)/dx*dt;
  const ny=height(b.y,v,nt);
  const apex=height(b.y,v,Math.max(0,-v/G));
  const end=height(TABLE_Y-R,-TABLE_RESTITUTION*(v+G*t1),t2);
  const cost=Math.abs(end-targetY)+2.7*Math.max(0,110-apex)+7*Math.max(0,ny-(NET_TOP-R-8))+
    3*Math.max(0,end-(TABLE_Y-R-8))+2*Math.max(0,208-end);
  if(!best||cost<best.cost)best={cost,v};
 }
 b.vx=dx/dt;b.vy=best?.v??-270;b.rest=false;
}
const api={move,launch,STEP_MS,G,R,TABLE_Y,FLOOR_Y,LEFT,RIGHT,NET_X,NET_TOP};
if(typeof module==='object'&&module.exports)module.exports=api;else root.ProjectionPhysics=api;
})(globalThis);
