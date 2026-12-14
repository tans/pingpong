import { Graphics } from 'esengine';

// Small vector adapter. Paths are tessellated once by Estella, not drawn on a second Canvas.
const sizes={M:2,L:2,Q:4,C:6,Z:0};
export class InkPath {
 constructor(d){
  const tokens=d.match(/[MLQCZ]|[+-]?(?:\d+\.?\d*|\.\d+)/g)??[];
  this.ops=[];
  for(let i=0;i<tokens.length;){
   const op=tokens[i++], length=sizes[op];
   if(length===undefined||i+length>tokens.length)throw Error('Bad ink path');
   this.ops.push([op,...tokens.slice(i,i+length).map(Number)]);i+=length;
  }
 }
}
const rgba=(hex,alpha)=>{const n=Number.parseInt(hex.slice(1),16),a=hex.length===9? n&255:255,x=hex.length===9?n>>>8:n;return {r:(x>>>16)/255,g:((x>>>8)&255)/255,b:(x&255)/255,a:alpha*a/255}};
export function makeBrush(){
 const mesh=new Graphics(),stack=[];
 const identity=[1,0,0,1,0,0];
 let state={m:identity,fillStyle:'#000000',strokeStyle:'#000000',lineWidth:1,lineJoin:'round',lineCap:'round',globalAlpha:1}, ops=[];
 const map=(x,y)=>{const [a,b,c,d,e,f]=state.m;return [a*x+c*y+e,-(b*x+d*y+f)]};
 const combine=(a,b,c,d,e,f)=>{const [p,q,r,s,t,u]=state.m;state.m=[p*a+r*b,q*a+s*b,p*c+r*d,q*c+s*d,p*e+r*f+t,q*e+s*f+u]};
 const emit=(path)=>{
  for(const [op,...p] of path){
   if(op==='Z'){mesh.closePath();continue}
   const q=[];for(let i=0;i<p.length;i+=2)q.push(...map(p[i],p[i+1]));
   if(op==='M')mesh.moveTo(...q);
   if(op==='L')mesh.lineTo(...q);
   if(op==='Q')mesh.curveTo(...q);
   if(op==='C')mesh.cubicCurveTo(...q);
  }
 };
 const fill=(path)=>{mesh.lineStyle(0,{r:0,g:0,b:0,a:0});mesh.beginFill(rgba(state.fillStyle,state.globalAlpha));emit(path);mesh.endFill()};
 const ellipse=(x,y,rx,ry)=>{for(let i=0;i<24;i++){const a=i*Math.PI/12;ops.push([i?'L':'M',x+rx*Math.cos(a),y+ry*Math.sin(a)])}ops.push(['Z'])};
 const ctx={mesh,save(){stack.push({...state})},restore(){state=stack.pop()??state},
  translate(x,y){combine(1,0,0,1,x,y)},scale(x,y){combine(x,0,0,y,0,0)},
  rotate(a){combine(Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),0,0)},
  beginPath(){ops=[]},moveTo(...a){ops.push(['M',...a])},lineTo(...a){ops.push(['L',...a])},
  quadraticCurveTo(...a){ops.push(['Q',...a])},closePath(){ops.push(['Z'])},
  ellipse,arc(x,y,r){ellipse(x,y,r,r)},
  fill(p){fill(p?.ops??ops)},
  stroke(p){mesh.lineStyle(state.lineWidth,rgba(state.strokeStyle,state.globalAlpha),{join:state.lineJoin,cap:state.lineCap});emit(p?.ops??ops);mesh.lineStyle(0,{r:0,g:0,b:0,a:0})},
  fillRect(x,y,w,h){fill([['M',x,y],['L',x+w,y],['L',x+w,y+h],['L',x,y+h],['Z']])}
 };
 for(const k of ['fillStyle','strokeStyle','lineWidth','lineJoin','lineCap','globalAlpha'])Object.defineProperty(ctx,k,{get:()=>state[k],set:v=>{state[k]=v}});
 return ctx;
}
