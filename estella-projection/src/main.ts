import {
 addStartupSystem, addSystemToSchedule, defineSystem, Commands, Query, Res, Schedule,
 Transform, Time, RigidBody2D, BodyType, CircleCollider2D, BoxCollider2D, Physics2D, Physics2DEvents
} from 'esengine';
import { RallyBody } from './components';
import { makeRally, COURT } from './rally.js';
import { mountArt } from './art.js';
import { mountControls } from './browser.js';
import { mountHud, paintHud } from './hud.js';

import {matchTelemetry} from '../../src/hardware/match-telemetry.mjs';

const ballRole=1, surfaces=['','','table','net','floor'];
let generation=0;
type Spawn = {x:number,y:number,vx:number,vy:number};
let pending: Spawn | null=null, applied=-1, initialized=-1;
let simulationMs=0;
const rally=makeRally({
 observe(e:any){
  if(!matchTelemetry.active)return;
  if(e.event==='drop')matchTelemetry.event('point',{phase:e.phase,ball:e.ball,landed:e.landings>0,
    actor:e.won?'player':'opponent',reason:e.why==='no table by catch'?'no_table_player':e.why==='no table by opponent'?'no_table_opponent':e.why});
  else if(e.event==='launch'&&e.phase==='return')matchTelemetry.event('contact',{phase:e.phase,ball:e.ball,landed:true,actor:'player'});
 },
 park(){generation++;pending=null},
 launch(p:{x:number,y:number},v:{vx:number,vy:number}){generation++;pending={...p,...v}},
});
const transform=(x:number,y:number)=>({position:{x,y:-y,z:0}});
addStartupSystem(defineSystem([Commands()],cmd=>{
 for(const [role,x,y,w,h,rest] of [
  [2,480,336,684,8,Math.sqrt(23/30)], // upper edge exactly at y=332.
  [3,480,301,10,62,.24],
  [4,480,465,2100,18,.56],
  [4,-22,260,12,500,.4],
  [4,982,260,12,500,.4],
 ]){
  // Wall colliders are not floor bounces.
  const kind=w===12?5:role;
  cmd.spawn(surfaces[kind]||'wall').insert(Transform,transform(x,y))
   .insert(RallyBody,{role:kind}).insert(RigidBody2D,{bodyType:BodyType.Static})
   .insert(BoxCollider2D,{halfExtents:{x:w/200,y:h/200},radius:0,friction:0,restitution:rest});
 }
 mountHud();mountControls({start:()=>rally.start(simulationMs),stop:()=>rally.stop(),cue:()=>rally.cue(simulationMs),confirm:(token:number|null,power:number)=>rally.confirm(token,power),swing:(_event:number,_arrival:number,power:number)=>rally.swing(simulationMs,simulationMs,power)});mountArt(rally);
}));
const tick=defineSystem([Commands(),Res(Physics2D),Res(Physics2DEvents),Res(Time),Query(RallyBody,Transform)],(cmd,physics,events,time,rows)=>{
 simulationMs=time.fixedTick*time.fixedDelta*1000;
 const ppu=physics.getPixelsPerUnit();
 physics.setGravity({x:0,y:-COURT.g/ppu});
 let body=null;
 let id:number|null=null;
 const roles=new Map<number,number>();
 for(const [entity,tag,pose] of rows){
  roles.set(entity,tag.role);
  if(tag.role!==ballRole)continue;
  if(tag.generation!==generation){cmd.despawn(entity);continue}
  if(initialized!==generation){
   if(!pending||physics.getMass(entity)<=0)continue;
   physics.setAwake(entity,true);
   physics.setLinearVelocity(entity,{x:pending.vx/ppu,y:-pending.vy/ppu});
   initialized=generation;
   // Do not feed the staging transform to game rules on the launch frame.
   continue;
  }
  id=entity;body={x:pose.position.x,y:-pose.position.y};
 }
 const contacts=[];
 for(const e of events.collisionEnters){
  const other=e.entityA===id?e.entityB:e.entityB===id?e.entityA:null;
  if(other===null)continue;
  const kind=surfaces[roles.get(other)??0];
  if(kind)contacts.push({kind,x:e.contactX,y:-e.contactY});
 }
 rally.step(simulationMs,body,contacts);
 if(pending&&applied!==generation){
  const {x,y}=pending;
  cmd.spawn('Yellow ball').insert(Transform,transform(x,y))
   .insert(RallyBody,{role:ballRole,generation})
   .insert(RigidBody2D,{bodyType:BodyType.Dynamic,bullet:true,fixedRotation:true,linearDamping:0})
   .insert(CircleCollider2D,{radius:COURT.radius/ppu,friction:0,restitution:0,density:1});
  applied=generation;
 }
 paintHud(rally.view());
});
addSystemToSchedule(Schedule.Update,tick);
