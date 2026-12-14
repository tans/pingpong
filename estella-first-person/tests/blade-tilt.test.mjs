import test from 'node:test';
import assert from 'node:assert/strict';
import {firstPersonBladeRotation} from '../src/blade-tilt.mjs';
const deg=n=>n*Math.PI/180;
const rx=n=>{const c=Math.cos(deg(n)),s=Math.sin(deg(n));return [[1,0,0],[0,c,-s],[0,s,c]]};
const ry=n=>{const c=Math.cos(deg(n)),s=Math.sin(deg(n));return [[c,0,s],[0,1,0],[-s,0,c]]};
const rz=n=>{const c=Math.cos(deg(n)),s=Math.sin(deg(n));return [[c,-s,0],[s,c,0],[0,0,1]]};
const mul=(a,b)=>a.map(r=>r.map((_,j)=>r.reduce((s,x,i)=>s+x*b[i][j],0)));
const pose=(heading,pitch,roll)=>mul(mul(ry(heading),rx(pitch)),rz(roll));
const close=(a,b)=>a.forEach((r,i)=>r.forEach((x,j)=>assert.ok(Math.abs(x-b[i][j])<1e-8,JSON.stringify({a,b,i,j}))));
test('forward and backward blade tilt are reversed without changing upright neutral',()=>{
 for(const pitch of [-36,0,36])close(firstPersonBladeRotation(rx(pitch)),rx(-pitch));
});
test('tilt changes sign along with blade twist without changing heading or the back face',()=>{
 for(const yaw of [-176,-36,18,178])for(const pitch of [-64,28])for(const roll of [-45,30])
  close(firstPersonBladeRotation(pose(yaw,pitch,roll)),pose(yaw,-pitch,-roll));
});
test('pure twist reverses and side turn is unchanged; invalid input clears the optional pose',()=>{
 const upright=pose(71,0,35);
 close(firstPersonBladeRotation(upright),pose(71,0,-35));
 close(firstPersonBladeRotation(ry(-85)),ry(-85));
 assert.equal(firstPersonBladeRotation(null),null);
 assert.equal(firstPersonBladeRotation([[1],[0],[0]]),null);
});
test('twisted blade stays continuous across the flat pose in both directions',()=>{
 for(const yaw of [-70,0,110])for(const roll of [-45,30])for(const pitch of [-90.01,-90,-89.99,89.99,90,90.01]){
  const r=firstPersonBladeRotation(pose(yaw,pitch,roll));
  close(r,pose(yaw,-pitch,-roll));
  close(firstPersonBladeRotation(r),pose(yaw,pitch,roll));
 }
});
