const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
export const serves=[
 {position:{x:0,y:28.5,z:-159},velocity:{x:0,y:192,z:460}},
 {position:{x:-12,y:29.5,z:-159},velocity:{x:-23,y:194,z:455}},
 {position:{x:12,y:29.5,z:-159},velocity:{x:23,y:194,z:455}},
];
export function aimPose(p,swing=false,age=0){
 const {x=0,y=0,z=0}=p;
 return {x:clamp(x,-1,1)*86,y:clamp(23.5+y*24,7,62),z:156+clamp(z,-1,1)*13-(swing?Math.sin(clamp(age/130,0,1)*Math.PI)*14:0)};
}
export function npcPose(p,ball,tracking,dt){
 const target=tracking?clamp(ball.x,-74,74):0;
 const x=p.x+clamp(target-p.x,-dt*275,dt*275);
 return {x,y:tracking?clamp(ball.y,12,48):24,z:-147};
}
export function strokeGate(stroke,now){return Number.isFinite(stroke)&&now-stroke>=-10&&now-stroke<=145;}
export function replyVelocity(side,point,power,index){
 const dir=side==='player'?-1:1;
 const strength=clamp(Number.isFinite(power)?power:.4,0,1);
 const aimX=side==='player'?clamp(point.x*.45,-32,32):[0,24,-24][index%3];
 const targetZ=dir*67, distance=Math.abs(targetZ-point.z);
 const speed=435+105*strength, duration=clamp(distance/speed,.30,.68);
 const vy=(2-Math.max(8,point.y)+.5*981*duration*duration)/duration;
 return {x:(aimX-point.x)/duration,y:vy,z:dir*speed};
}
