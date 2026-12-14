export const COURT={start:134,catch:805,table:332,net:270,floor:456,radius:10,g:1550};
const flight=1470, variation=[1,.96,1.07,1.02,1.11,.98], e=Math.sqrt(23/30);
const clamp=n=>Math.max(0,Math.min(1,n));
export function serveVelocity(ball,target,duration,landingFraction){
 const t=duration/1000,t1=t*landingFraction;
 // Aim the launch; only Box2D applies gravity, contacts and rebound after launch.
 // Select an arc that bounces once near the target half and clears the net.
 const netTime=t*(480-ball.x)/(target-ball.x);
 const h=(y,v,s)=>y+v*s+.5*COURT.g*s*s;
 const surface=COURT.table-COURT.radius;
 let best=null;
 const latest=Math.min(t-.09, t-Math.abs(target>ball.x?target-810:target-150)/Math.abs((target-ball.x)/t));
 for(let s=Math.max(netTime+.08,t1-.17);s<=latest;s+=.004){
  const v=(surface-ball.y-.5*COURT.g*s*s)/s;
  const margin=Math.max(0,Math.min(.036,netTime*.10));
  const netY=Math.max(h(ball.y,v,netTime-margin),h(ball.y,v,netTime+margin));
  const end=h(surface,-e*(v+COURT.g*s),t-s);
  const cost=Math.abs(end-236)+300*Math.max(0,netY-(COURT.net-COURT.radius-26))+
     10*Math.max(0,end-300)+3*Math.max(0,176-end)+3*Math.max(0,38-h(ball.y,v,Math.max(0,-v/COURT.g)))+25*Math.abs(s-t1);
  if(!best||cost<best.cost)best={v,cost};
 }
 return {vx:(target-ball.x)/t,vy:best?.v??(surface-ball.y-.5*COURT.g*t1*t1)/t1};
}
export function makeRally(driver){
 const trace=[];
 const record=(entry,reason)=>{trace.push({t, ...entry});if(trace.length>36)trace.shift();if(driver.observe)driver.observe(reason?{...entry,reason}:entry);};
 let serveToken=0;
 let state='idle',t=0,at=0,due=0,queued=null,ball=null,points=0,npcPoints=0,hit=0,serial=0,npcReturns=0;
 let swingAt=-Infinity,pressure=0,strength=0,npcSuper=false,playerSuper=false,counter=false,winning=false,landings=0,floors=0,bounce=null,strike=null;
 function ready(){
  serveToken++;driver.park();state='ready';at=t;due=t+350;ball={x:COURT.start,y:250};
  queued=null;playerSuper=npcSuper=counter=winning=false;bounce=strike=null;
 }
 function fly(next,target,ms,fraction){
  at=t;state=next;landings=0;bounce=null;
  const velocity=serveVelocity(ball,target,ms,fraction);
  record({phase:next,event:'launch',ball:{...ball},velocity});
  driver.launch(ball,velocity);
 }
 function npc(fromRally=false,ordinary=false){
  if(fromRally)npcReturns++;
  npcSuper=fromRally&&npcReturns%5===0&&!ordinary;playerSuper=false;
  fly('incoming',COURT.catch,flight/(npcSuper?1.5:variation[serial++%variation.length]),npcSuper?.83:.70);
 }
 function drop(won,why,reason){
  record({phase:state,event:'drop',why,ball,landings,won},reason);
  serveToken++;queued=null;state=won?'point':'lost';at=t;floors=0;pressure=0;
  if(won)points++;else npcPoints++;
 }
 function playSwing(){
  if(state!=='waiting'||queued===null)return;
  strength=queued;queued=null;
  if(npcSuper&&strength<.78){driver.launch(ball,{vx:76,vy:60});drop(false,'contact','weak_counter');return}
  counter=npcSuper;playerSuper=strength>=.59;
  pressure=playerSuper?pressure+1:Math.max(0,pressure-1);
  winning=!counter&&playerSuper&&(strength>=.85||pressure>=2);
  hit++;strike={...ball,t};
  fly('return',COURT.start,playerSuper?835-67*strength:1175-210*strength,playerSuper?.82:.72);
 }
 return {
  start(now){t=now;points=npcPoints=hit=serial=npcReturns=pressure=0;swingAt=-Infinity;ready()},
  stop(){serveToken++;driver.park();state='idle';ball=null;queued=null;bounce=strike=null},
  cue(now){
   if(state==='idle'||state==='point'||state==='lost')return null;
   swingAt=now;return serveToken;
  },
  confirm(token,power=.5){
   if(token!==serveToken||state==='idle'||state==='point'||state==='lost')return;
   queued=Math.max(queued??0,Number.isFinite(power)?clamp(power):.5);
  },
  swing(_t,now,power=.5){
   if(state==='idle')return;swingAt=now;
   if(state==='point'||state==='lost')return;
   queued=Math.max(queued??0,Number.isFinite(power)?clamp(power):.5);
  },
  step(now,body,contacts){
   t=now;
   if(state==='ready'){if(t>=due)npc();return}
   if(state==='waiting'){playSwing();return}
   if(state==='idle')return;
   if(body)ball={x:body.x,y:body.y};
   for(const c of contacts){
    record({phase:state,event:c.kind,ball,contact:c});
    if(c.kind==='table'||c.kind==='floor')bounce={...c,t};
    if(c.kind==='table')landings++;
    if(c.kind==='net'||c.kind==='floor'){
     if(state==='incoming'||state==='return')drop(state==='incoming','contact',state+'_'+c.kind);
     if(c.kind==='floor')floors++;
    }
   }
   if((state==='incoming'||state==='return')&&t-at>2700){drop(state==='incoming','timeout','timeout');return}
   if(!body)return;
   if(state==='incoming'&&ball.x>=COURT.catch){
    if(!landings){drop(true,'no table by catch','no_table_player');return}
    record({phase:state,event:'receive',ball,landings});
    state='waiting';driver.park();playSwing();
   }else if(state==='return'&&ball.x<=COURT.start){
    if(!landings){drop(false,'no table by opponent','no_table_opponent');return}
    if(winning)drop(true,'contact','heavy_winner');else npc(true,counter);
   }else if((state==='point'||state==='lost')&&((floors>=2&&t-(bounce?.t??t)>150)||t-at>2300)){
    ready();
   }
  },
  view(){return {state,ball,points,npcPoints,hit,npcReturns,landings,trace,age:t-at,swingAge:t-swingAt,npcSuper,playerSuper,strength,
    bounce:bounce?{...bounce,age:t-bounce.t}:null,strike:strike&&state==='return'?{...strike,age:t-strike.t}:null}}
 };
}
