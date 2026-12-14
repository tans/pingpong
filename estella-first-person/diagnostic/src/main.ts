import { addSystemToSchedule, defineSystem, Schedule, Query, Mut, Res, Transform, Physics3D } from 'esengine';
import { CourtProbe, CourtProbeMesh } from './components';

type Reading={last:number|null,low:number,positive:number,falling:boolean,peak:number};
const readings=new Map<string,Reading>();
const sample=defineSystem(
 [Query(CourtProbe,Transform),Query(CourtProbeMesh,Mut(Transform)),Res(Physics3D)],
 (balls,meshes,physics)=>{
  if(!physics)return;
  const positions=new Map<string,{x:number,y:number,z:number}>();
  for(const [id,tag,pose] of balls){
   const position={x:pose.position.x,y:pose.position.y,z:pose.position.z};
   positions.set(tag.surface,position);
   const velocity=physics.getLinearVelocity(id);
   if(!velocity)continue;
   const r=readings.get(tag.surface)??{last:null,low:Infinity,positive:0,falling:false,peak:-Infinity};
   if(velocity.y<-6)r.falling=true;
   r.low=Math.min(r.low,position.y);
   if(r.falling&&velocity.y>6){
    r.positive++;
    r.peak=Math.max(r.peak,position.y);
   }
   r.last=position.y;
   readings.set(tag.surface,r);
  }
  for(const [,tag,pose] of meshes){
   const p=positions.get(tag.surface);
   if(p)pose.position=p;
  }
  if(typeof document!=='undefined'){
   document.documentElement.dataset.pingpongCourt=JSON.stringify(Object.fromEntries(readings));
  }
 }
);
addSystemToSchedule(Schedule.Update,sample);
