import fs from 'node:fs';
import {court,surfaces,probes,vector} from './src/court.mjs';
const entities=[];
const comp=(type,data)=>({type,data});
function entity(name,components){
 entities.push({id:entities.length,name,parent:null,children:[],components,visible:true});
}
const transform=(position,extra={})=>comp('Transform',{position:vector(position),...extra});
const solid=(mesh,color)=>comp('MeshRenderer',{mesh,color:{r:color[0],g:color[1],b:color[2],a:1},lit:false,opaque:true});
entity('Player camera',[
 transform([0,86,268],{rotation:{x:-.15643447,y:0,z:0,w:.98768834}}),
 comp('Camera',{projectionType:0,fov:52,nearPlane:2,farPlane:3000,isActive:true,priority:0}),
]);
for(const s of surfaces){
 entity(s.name,[transform(s.position),comp('RigidBody3D',{bodyType:0}),
  comp('BoxCollider3D',{halfExtents:vector(s.size.map(x=>x/2)),restitution:s.restitution,friction:s.friction})]);
 // Built-in meshes are 100 px on each axis. Keep visual scale separate from collider transforms.
 entity(s.name+' mesh',[transform(s.position,{scale:vector(s.size.map(x=>x/100))}),solid('builtin:cube',s.name==='Table'?[.25,.29,.29]:s.name==='Net'?[.17,.17,.17]:[.79,.79,.79])]);
}
for(const p of probes)entity(p.name,[transform(p.position),
 comp('RigidBody3D',{bodyType:2,mass:court.ballMass,linearDamping:0,angularDamping:.11,continuousCollision:true}),
 comp('SphereCollider3D',{radius:court.ballRadius,restitution:.08,friction:.18}),
 comp('CourtProbe',{surface:p.expect}),
]);
// Visual linkage is in code; separation keeps scale out of physics dimensions.
for(const p of probes)entity(p.name+' mesh',[transform(p.position,{scale:{x:.04,y:.04,z:.04}}),solid('builtin:sphere',[1,.68,.02]),comp('CourtProbeMesh',{surface:p.expect})]);
fs.writeFileSync(new URL('./assets/scenes/main.esscene',import.meta.url),JSON.stringify({version:4,name:'Main',entities},null,2)+'\n');
