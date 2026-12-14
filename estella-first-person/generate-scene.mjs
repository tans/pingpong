import fs from 'node:fs';
import {court,surfaces,vector} from './src/court.mjs';
const entities=[];
const C=(type,data)=>({type,data});
function entity(name,...components){entities.push({id:entities.length,name,parent:null,children:[],components,visible:true});}
const t=(p,extra={})=>C('Transform',{position:vector(p),...extra});
const mesh=(name,r,g,b)=>C('MeshRenderer',{mesh:'builtin:'+name,color:{r,g,b,a:1},lit:false,opaque:true});
const mark=kind=>C('ArenaPart',{kind});
const scale=size=>({scale:vector(size.map(v=>v/100))});
entity('First-person camera',t([0,75,268],{rotation:{x:-.135,y:0,z:0,w:.990845}}),
 C('Camera',{projectionType:0,fov:52,nearPlane:2,farPlane:3000,isActive:true,priority:0}));
for(const s of surfaces){
 const id=s.name.toLowerCase(),color=id==='table'?[.27,.33,.33]:id==='net'?[.22,.22,.22]:[.81,.81,.81];
 entity(s.name,t(s.position),mark(id),C('RigidBody3D',{bodyType:0}),
  C('BoxCollider3D',{halfExtents:vector(s.size.map(x=>x/2)),restitution:s.restitution,friction:s.friction}));
 entity(s.name+' mesh',t(s.position,scale(s.size)),mesh('cube',...color));
}
for(const side of [-1,1]){
 const x=side*(court.width/2-1.2);
 entity('Sideline '+side,t([x,.12,0],scale([1.2,.24,court.length])),mesh('cube',.88,.88,.88));
 entity('Endline '+side,t([0,.12,side*(court.length/2-.7)],scale([court.width,.24,1.2])),mesh('cube',.88,.88,.88));
 for(const z of [-108,108])entity('Leg',t([side*62,-39,z],scale([5,74,5])),mesh('cube',.25,.25,.25));
}
entity('Center line',t([0,.12,0],scale([.7,.24,court.length])),mesh('cube',.82,.82,.82));
entity('Back wall',t([0,22,-320],scale([700,200,4])),mesh('cube',.92,.92,.92));
for(const [kind,z] of [['player',156],['opponent',-147]]){
 const c=kind==='player'?[.55,.18,.17]:[.23,.23,.23];
 entity(kind+' paddle body',t([0,23.5,z]),mark(kind),C('RigidBody3D',{bodyType:1}),
  C('BoxCollider3D',{halfExtents:{x:8.4,y:8.8,z:.75},restitution:.6,friction:.55}));
 entity(kind+' paddle face',t([0,23.5,z],scale([16.8,17.6,1.5])),mark(kind+'-mesh'),mesh('sphere',...c));
}
entity('Yellow match ball',t([0,-130,0],scale([4,4,4])),mark('ball-mesh'),mesh('sphere',1,.66,.025));
fs.writeFileSync(new URL('./assets/scenes/main.esscene',import.meta.url),JSON.stringify({version:4,name:'Main',entities},null,2)+'\n');
