import { addSystemToSchedule, defineSystem, Schedule, Query, Mut, Res, Transform, Physics3D, Physics3DEvents } from 'esengine';
import { CourtProbe, CourtProbeMesh, CourtSurface } from './components';
type Reading={impactY:number|null,positive:number,falling:boolean,peak:number};
const readings=new Map<string,Reading>();
const sample=defineSystem(
 [Query(CourtProbe,Transform),Query(CourtProbeMesh,Mut(Transform)),Query(CourtSurface),Res(Physics3D),Res(Physics3DEvents)],
 (balls,meshes,surfaces,physics,events)=>{
  if(!physics)return;
  const positions=new Map<string,{x:number,y:number,z:number}>();
  const names=new Map<number,string>();
  for(const [id,surface] of surfaces)names.set(id,surface.surface);
  for(const [id,tag,pose] of balls){
   const position={x:pose.position.x,y:pose.position.y,z:pose.position.z};
   positions.set(tag.surface,position);
   const velocity=physics.getLinearVelocity(id);
   if(!velocity)continue;
   const r=readings.get(tag.surface)??{impactY:null,positive:0,falling:false,peak:-Infinity};
   if(velocity.y<-6)r.falling=true;
   for(const e of events.contactEnters){
    const other=e.entityA===id?e.entityB:e.entityB===id?e.entityA:null;
    if(other!==null&&names.get(other)===tag.surface&&r.impactY===null)r.impactY=e.pointY;
   }
   if(r.impactY!==null&&r.falling&&velocity.y>6){r.positive++;r.peak=Math.max(r.peak,position.y);}
   readings.set(tag.surface,r);
  }
  for(const [,tag,pose] of meshes){const p=positions.get(tag.surface);if(p)pose.position=p;}
  if(typeof document!=='undefined')document.documentElement.dataset.pingpongCourt=JSON.stringify(Object.fromEntries(readings));
 }
);
addSystemToSchedule(Schedule.FixedUpdate,sample);
