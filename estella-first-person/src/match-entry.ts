import { addSystemToSchedule, defineSystem, Schedule, Query, Mut, Commands, Res, Transform,
    RigidBody3D, SphereCollider3D, BodyType, Physics3D, Physics3DEvents } from 'esengine';
import { ArenaPart, RallySphere } from './components';
import { court } from './court.mjs';
import { firstPersonJudge } from './first-person-rules.mjs';
import { firstPersonBladeRotation } from './blade-tilt.mjs';
import { mountFirstPerson, updateFirstPerson } from './web-controls';
import { serves, replyVelocity, aimPose, npcPose, strokeGate, assistedPlayerContact } from './match-motion.mjs';

import {matchTelemetry} from '../../src/hardware/match-telemetry.mjs';

const judge=firstPersonJudge();
const pointReasons:Record<string,string>={'两跳':'two_bounces','回球下网':'net_return','未落对方球台':'wrong_table','漏接':'miss','出界':'out'};
let startRequested=false, pendingAt=Infinity, launched=-1, generation=0, issued=-1;
let aim={x:0,y:0,z:0}, rotation:any=null, manual=false, strokeAt=-Infinity, strength=0, misses='';
let pointAt=-Infinity, lastAudio=-Infinity;
let ballPosition={x:0,y:25,z:-159}, desiredVelocity=serves[0].velocity, serveIndex=0, lastFixed=0;
let contactBatch:any[]=[];
let previousPaddle:any=null;
let predictPose:((now:number)=>{offset:number[],rotation:number[][]}|null)|undefined;
const commands={
 start(){startRequested=true;},
 target(x:number,y:number,z=0,matrix:any=null,predict?:typeof predictPose){predictPose=predict;aim={x,y,z};rotation=firstPersonBladeRotation(matrix);},
 mode(value:boolean){manual=value;if(!manual)strokeAt=-Infinity;},
 stroke(t:number,power:number){if(Number.isFinite(t)){strokeAt=t;strength=power;}},
 cancel(){predictPose=undefined;strokeAt=-Infinity;},
};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
function quat(m:any){
 if(!Array.isArray(m)||m.length!==3)return {x:0,y:0,z:0,w:1};
 const [a,b,c]=m[0],[d,e,f]=m[1],[g,h,i]=m[2];const tr=a+e+i;
 let v:number[];
 if(tr>0){const x=2*Math.sqrt(1+tr);v=[(h-f)/x,(c-g)/x,(d-b)/x,x/4];}
 else if(a>e&&a>i){const x=2*Math.sqrt(1+a-e-i);v=[x/4,(b+d)/x,(c+g)/x,(h-f)/x];}
 else if(e>i){const x=2*Math.sqrt(1+e-a-i);v=[(b+d)/x,x/4,(f+h)/x,(c-g)/x];}
 else{const x=2*Math.sqrt(1+i-a-e);v=[(c+g)/x,(f+h)/x,x/4,(d-b)/x];}
 const n=Math.hypot(...v);return n>0&&Number.isFinite(n)?{x:v[0]/n,y:v[1]/n,z:v[2]/n,w:v[3]/n}:{x:0,y:0,z:0,w:1};
}
addSystemToSchedule(Schedule.Startup,defineSystem([],()=>{if(typeof document!=='undefined')mountFirstPerson(commands);}));
const gameplay=defineSystem([Res(Physics3D),Res(Physics3DEvents),Commands(),Query(ArenaPart,Mut(Transform)),Query(RallySphere,Transform)],(physics,events,cmd,arena,balls)=>{
 if(!physics)return;
 const now=performance.now();const dt=clamp((now-lastFixed)/1000,0,.08);lastFixed=now;
 if(startRequested){
  startRequested=false;judge.restart();generation++;launched=-1;issued=-1;
  pendingAt=now+1200;pointAt=-Infinity;strokeAt=-Infinity;serveIndex=0;misses='';contactBatch=[];
 }
 if(now>=pendingAt){
  const row=serves[serveIndex++%serves.length];
  if(judge.serve(now)){generation++;ballPosition={...row.position};desiredVelocity=row.velocity;issued=-1;launched=-1;}
  pendingAt=Infinity;
 }
 const view=judge.view();
 if(view.phase==='flight'&&issued!==generation){
  cmd.spawn('Match ball').insert(Transform,{position:ballPosition})
   .insert(RallySphere,{generation})
   .insert(RigidBody3D,{bodyType:BodyType.Dynamic,mass:court.ballMass,linearDamping:0,angularDamping:.11,continuousCollision:true})
   .insert(SphereCollider3D,{radius:court.ballRadius,restitution:.05,friction:.18});
  issued=generation;
 }
 const projected=manual?predictPose?.(now):null;
 const [x,y,z]=projected?.offset??[aim.x,aim.y,aim.z];
 const swing=manual&&now-strokeAt>=0&&now-strokeAt<=130;
 const paddle=aimPose({x,y,z},swing,now-strokeAt);
 const paddleRotation=quat(projected?firstPersonBladeRotation(projected.rotation):rotation);
 const roles=new Map<number,string>();
 let drawnBall,drawnPaddle,playerPose;
 const cosmeticGrips:{kind:string,pose:any}[]=[];
 const cosmeticFaces=new Map<string,{position:any,rotation:any}>();
 for(const [id,tag,pose] of arena){
  if(!tag.kind.endsWith('-grip'))roles.set(id,tag.kind);
  if(tag.kind==='player'||tag.kind==='player-mesh'){
   const p=paddle;
   if(tag.kind==='player'){playerPose=p;}
   if(tag.kind==='player-mesh'&&matchTelemetry.active)drawnPaddle=p;
   pose.position=tag.kind==='player'&&(view.receiver!=='player'||!view.landed||(manual&&!strokeGate(strokeAt,now)))?{x:p.x,y:-145,z:p.z}:p;pose.rotation=paddleRotation;
   if(tag.kind==='player-mesh')cosmeticFaces.set('player-grip',{position:pose.position,rotation:pose.rotation});
  }else if(tag.kind==='opponent'||tag.kind==='opponent-mesh'){
   const p=npcPose(pose.position,ballPosition,view.receiver==='opponent'&&view.phase==='flight',dt);
   pose.position=tag.kind==='opponent'&&(view.receiver!=='opponent'||!view.landed)?{...p,y:-145}:p;
   if(tag.kind==='opponent-mesh')cosmeticFaces.set('opponent-grip',{position:pose.position,rotation:pose.rotation});
  }else if(tag.kind==='player-grip'||tag.kind==='opponent-grip'){
   cosmeticGrips.push({kind:tag.kind,pose});
  }else if(tag.kind==='ball-mesh'){
   pose.position=view.phase==='ready'?{x:0,y:-130,z:0}:ballPosition;
   if(view.phase!=='ready'&&matchTelemetry.active)drawnBall=ballPosition;
  }
 }
 // Attach decorative grips to the visible paddle after the physics poses are set.
 for(const {kind,pose} of cosmeticGrips){
  {
   const face=cosmeticFaces.get(kind);
   if(!face)continue;
   const {position}=face;const r=face.rotation??{x:0,y:0,z:0,w:1};const dy=-11.3;
   pose.position={x:position.x+dy*2*(r.x*r.y-r.z*r.w),y:position.y+dy*(1-2*(r.x*r.x+r.z*r.z)),z:position.z+dy*2*(r.y*r.z+r.x*r.w)};
   pose.rotation=r;
  }
 }
 if(drawnBall)matchTelemetry.beforePaint({ball:drawnBall,paddle:drawnPaddle,phase:view.phase,leg:view.leg,landed:view.landed});
 function reflect(id:any,side:string,point:any){
  const v=replyVelocity(side,point,side==='player'?strength:.40,serveIndex);
  physics!.setLinearVelocity(id,v);
  lastAudio=now;
 }
 function process(result:any){
  if(result?.kind==='point'){
   if(matchTelemetry.active){const v=judge.view();matchTelemetry.event('point',{phase:v.phase,leg:v.leg,landed:v.landed,ball:ballPosition,paddle:drawnPaddle,actor:result.winner,reason:pointReasons[result.reason]});}
   pointAt=now;strokeAt=-Infinity;misses=result.reason;if(!result.finished)pendingAt=now+1200;}
 }
 for(const [entity,tag,tr] of balls){
  if(tag.generation!==generation){cmd.despawn(entity);continue;}
  if(launched!==generation){
   if(physics.setLinearVelocity(entity,desiredVelocity))launched=generation;
   continue;
  }
  const previousBall=ballPosition;
  ballPosition={x:tr.position.x,y:tr.position.y,z:tr.position.z};
  if(view.phase!=='flight')continue;
  contactBatch=events.contactEnters.filter(e=>e.entityA===entity||e.entityB===entity);
  // Resolve court contacts first so a legal bounce and paddle on one step are read in that order.
  contactBatch.sort((a,b)=>{
   const kind=(e:any)=>roles.get(e.entityA===entity?e.entityB:e.entityA);
   return Number(['player','opponent'].includes(kind(a)??''))-Number(['player','opponent'].includes(kind(b)??''));
  });
  for(const e of contactBatch){
   const kind=roles.get(e.entityA===entity?e.entityB:e.entityA);
   if(kind==='table'||kind==='net'||kind==='floor'){
    process(judge.contact({kind,at:now,z:e.pointZ,top:kind!=='table'||e.pointY>=-1.1}));
    if(now-lastAudio>33)lastAudio=now;
   }else if(kind==='player'||kind==='opponent'){
    const authorized=kind==='opponent'||!manual||strokeGate(strokeAt,now);
    const before=matchTelemetry.active?judge.view():null;
    const result=judge.contact({kind:'paddle',at:now,side:kind,authorized});
    if(before){
     const rule=result?.kind==='return'?'contact':'reject';
     const reason=rule==='contact'?undefined:!before.landed?'not_landed':kind!==before.receiver?'not_receiver':!authorized?'gate_closed':undefined;
     matchTelemetry.event(rule,{phase:before.phase,leg:before.leg,landed:before.landed,actor:kind,ball:ballPosition,paddle:drawnPaddle,
      reason,age:kind==='player'?now-strokeAt:undefined,power:kind==='player'&&Number.isFinite(strokeAt)?strength:undefined});
    }
    if(result?.kind==='return'){
      reflect(entity,kind,{x:e.pointX,y:e.pointY,z:e.pointZ});misses='';
      if(kind==='player')strokeAt=-Infinity;
    }
   }
  }
  const afterContacts=judge.view();
  if(playerPose&&afterContacts.phase==='flight'&&afterContacts.leg===view.leg&&afterContacts.landed&&afterContacts.receiver==='player'&&(!manual||strokeGate(strokeAt,now))){
   const point=assistedPlayerContact(previousBall,ballPosition,previousPaddle,playerPose);
   if(point&&judge.contact({kind:'paddle',at:now,side:'player',authorized:true})?.kind==='return'){
    if(matchTelemetry.active)matchTelemetry.event('contact',{phase:afterContacts.phase,leg:afterContacts.leg,landed:true,actor:'player',ball:ballPosition,paddle:playerPose,age:manual?now-strokeAt:undefined,power:manual?strength:undefined});
    reflect(entity,'player',point);misses='';strokeAt=-Infinity;
   }
  }
  if(Math.abs(ballPosition.z)>254||Math.abs(ballPosition.x)>230||ballPosition.y<-96)process(judge.contact({kind:'out',at:now}));
 }
 // Even if a resting, lost, or unlaunched body never reports a contact,
 // resolve the point and let the existing serve scheduler continue.
 process(judge.tick(now));
 previousPaddle=playerPose??null;
 if(typeof document!=='undefined')updateFirstPerson(judge.view(),misses,pendingAt-now,manual,pointAt,lastAudio);
});
// Jolt publishes contactEnters per fixed tick. Sample where those events live,
// not from an RAF that can collapse multiple steps into one.
addSystemToSchedule(Schedule.FixedUpdate,gameplay);
