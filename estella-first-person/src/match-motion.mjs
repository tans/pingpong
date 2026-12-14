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
export function strokeGate(stroke,now){return Number.isFinite(stroke)&&now-stroke>=-10&&now-stroke<=235;}
export function replyVelocity(side,point,power,index){
 const dir=side==='player'?-1:1;
 const strength=clamp(Number.isFinite(power)?power:.4,0,1);
 const aimX=side==='player'?clamp(point.x*.45,-32,32):[0,24,-24][index%3];
 const targetZ=dir*67, distance=Math.abs(targetZ-point.z);
 const speed=435+105*strength, duration=clamp(distance/speed,.30,.68);
 const vy=(2-Math.max(8,point.y)+.5*981*duration*duration)/duration;
 return {x:(aimX-point.x)/duration,y:vy,z:dir*speed};
}

// Forgive small aim errors after a legal bounce. Sweep against the visible
// paddle in relative space, so a skipped render/physics tick does not miss it.
export function assistedPlayerContact(previous,ball,oldPaddle,paddle){
 if(![previous,ball,oldPaddle,paddle].every(p=>p&&[p.x,p.y,p.z].every(Number.isFinite))||
    ball.z<=previous.z||previous.z<0||ball.z<0)return null;
 const a={x:previous.x-oldPaddle.x,y:previous.y-oldPaddle.y,z:previous.z-oldPaddle.z};
 const b={x:ball.x-paddle.x,y:ball.y-paddle.y,z:ball.z-paddle.z};
 if(b.z<=a.z||b.z< -9||a.z>9)return null;
 const lerp=(x,y,t)=>x+(y-x)*t;
 const start=clamp((-9-a.z)/(b.z-a.z),0,1);
 const end=clamp((9-a.z)/(b.z-a.z),0,1);
 // Closest point on the swept segment, measured within an elliptical hit area.
 const ax=a.x/22,ay=a.y/19,dx=(b.x-a.x)/22,dy=(b.y-a.y)/19;
 const d=dx*dx+dy*dy;
 const t=d>1e-10?clamp(-(ax*dx+ay*dy)/d,start,end):clamp(-a.z/(b.z-a.z),start,end);
 if((ax+dx*t)**2+(ay+dy*t)**2>1)return null;
 return {x:lerp(previous.x,ball.x,t),y:lerp(previous.y,ball.y,t),z:lerp(previous.z,ball.z,t)};
}
