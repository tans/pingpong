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
test('tilt changes sign without reversing blade twist, heading, or the back face',()=>{
 for(const yaw of [-176,-36,18,178])for(const pitch of [-64,28])for(const roll of [-45,30])
  close(firstPersonBladeRotation(pose(yaw,pitch,roll)),pose(yaw,-pitch,roll));
});
test('pure twist and side turn are unchanged; invalid input clears the optional pose',()=>{
 const upright=pose(71,0,35);
 assert.equal(firstPersonBladeRotation(upright),upright);
 assert.equal(firstPersonBladeRotation(null),null);
 assert.equal(firstPersonBladeRotation([[1],[0],[0]]),null);
});
test('exactly vertical blade swaps vertical direction without invalid quaternion values',()=>{
 const r=firstPersonBladeRotation(rx(90));
 close(r,rx(-90));
});
