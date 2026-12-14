import fs from 'node:fs';
import {court,surfaces,vector} from './src/court.mjs';
const entities=[];
const C=(type,data)=>({type,data});
function entity(name,...components){entities.push({id:entities.length,name,parent:null,children:[],components,visible:true});}
const t=(p,extra={})=>C('Transform',{position:vector(p),...extra});
const mesh=(name,r,g,b)=>C('MeshRenderer',{mesh:'builtin:'+name,color:{r,g,b,a:1},lit:false,opaque:true});
const mark=kind=>C('ArenaPart',{kind});
const scale=size=>({scale:vector(size.map(v=>v/100))});
const ink=(name,p,size,v)=>entity(name,t(p,scale(size)),mesh('cube',v,v,v));
entity('First-person camera',t([0,75,268],{rotation:{x:-.135,y:0,z:0,w:.990845}}),
 C('Camera',{projectionType:0,fov:52,nearPlane:2,farPlane:3000,isActive:true,priority:0}));
for(const s of surfaces){
 const id=s.name.toLowerCase(),color=id==='table'?[.74,.74,.74]:id==='net'?[.65,.65,.65]:[.94,.94,.94];
 entity(s.name,t(s.position),mark(id),C('RigidBody3D',{bodyType:0}),
  C('BoxCollider3D',{halfExtents:vector(s.size.map(x=>x/2)),restitution:s.restitution,friction:s.friction}));
 entity(s.name+' mesh',t(s.position,scale(s.size)),mesh('cube',...color));
}
for(const side of [-1,1]){
 const x=side*(court.width/2-1.2);
 entity('Sideline '+side,t([x,.12,0],scale([1.2,.24,court.length])),mesh('cube',.17,.17,.17));
 entity('Endline '+side,t([0,.12,side*(court.length/2-.7)],scale([court.width,.24,1.2])),mesh('cube',.17,.17,.17));
 for(const z of [-108,108])entity('Leg',t([side*62,-39,z],scale([5,74,5])),mesh('cube',.25,.25,.25));
}
entity('Center line',t([0,.12,0],scale([.7,.24,court.length])),mesh('cube',.34,.34,.34));
// Architecture is ink only: no ArenaPart, hitboxes or changes to the camera.
// Keep the entire viewport in the paper-colored room without changing physics.
ink('Paper wall',[0,84,-321],[1500,440,4],.99);
for(const [kind,z] of [['player',156],['opponent',-147]]){
 const c=kind==='player'?[.15,.15,.15]:[.29,.29,.29];
 entity(kind+' paddle body',t([0,23.5,z]),mark(kind),C('RigidBody3D',{bodyType:1}),
  C('BoxCollider3D',{halfExtents:{x:8.4,y:8.8,z:.75},restitution:.6,friction:.55}));
 entity(kind+' paddle face',t([0,23.5,z],scale([16.8,17.6,1.5])),mark(kind+'-mesh'),mesh('sphere',...c));
}
entity('Yellow match ball',t([0,-130,0],scale([4,4,4])),mark('ball-mesh'),mesh('sphere',1,.66,.025));
ink('Floor mat',[0,-76.19,-8],[1500,.35,930],.95);
ink('Wall seam',[0,-44,-316],[700,1,1],.66);
ink('Wainscot base',[0,-72,-316],[700,1,1],.56);
ink('Overhead seam',[0,106,-316],[700,1,1],.66);
for(const x of [-140,140]){
 ink('Window paper',[x,59,-316],[92,46,1],.92);
 for(const dx of [-46,0,46])ink('Window mullion',[x+dx,59,-315],[1,46,1],.45);
 for(const y of [36,59,82])ink('Window crossbar',[x,y,-315],[92,1,1],.45);
 ink('Window sill',[x,34,-314],[99,1.2,1],.43);
}
for(const x of [-242,-80,80,242])ink('Wall upright',[x,-6,-316],[.75,73,1],.76);
for(const x of [-70,70])ink('Floor court boundary',[x,-75.88,-170],[.75,.16,95],.62);
for(const x of [-court.width/2,court.width/2])ink('Table ink edge',[x,-1.1,0],[.6,2.2,court.length],.22);
for(const z of [-court.length/2,court.length/2])ink('Table end edge',[0,-1.1,z],[court.width,2.2,.65],.22);
// Keep the net's physical plane unchanged. Contrast only its top tape and posts.
const netSpan=court.width+2*court.netOverhang;
ink('Net paper tape',[0,court.netHeight-.45,0],[netSpan,.9,1],.94);
for(const x of [-netSpan/2,netSpan/2])ink('Net post',[x,court.netHeight/2,0],[1.4,court.netHeight,1.4],.18);
for(let j=1;j<26;j++)ink('Net warp',[netSpan*(j/26-.5),court.netHeight/2,.47],[.22,court.netHeight,.12],.31);
for(const y of [3,6,9,12])ink('Net weft',[0,y,.47],[netSpan,.24,.12],.35);
for(const [kind,z] of [['player',156],['opponent',-147]]){
 entity(kind+' grip',t([0,12.2,z],scale([4.5,10,1.7])),mark(kind+'-grip'),mesh('cube',.20,.20,.20));
 entity(kind+' grip tape',t([0,12.2,z],scale([2.5,8,1.9])),mark(kind+'-grip'),mesh('cube',.71,.71,.71));
}
fs.writeFileSync(new URL('./assets/scenes/main.esscene',import.meta.url),JSON.stringify({version:4,name:'Main',entities},null,2)+'\n');
