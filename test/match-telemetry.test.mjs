import test from 'node:test';
import assert from 'node:assert/strict';
import {matchTelemetry as telemetry} from '../src/hardware/match-telemetry.mjs';

test('Estella control is disabled by default, player-opt-in, and records current render pose',async t=>{
 const prior=Object.fromEntries(['document','window','requestAnimationFrame','fetch','setInterval','clearInterval'].map(k=>[k,globalThis[k]]));
 t.after(()=>{for(const [k,v] of Object.entries(prior))globalThis[k]=v;});
 let flag=null, flush, raf;
 const listeners={},children=[], requests=[];
 globalThis.document={querySelector:()=>flag,createElement:()=>({setAttribute(){},addEventListener(_k,f){this.click=f;}}),addEventListener(k,f){listeners[k]=f;}};
 globalThis.window={addEventListener(k,f){listeners[k]=f;}};
 globalThis.requestAnimationFrame=f=>{raf=f;};
 globalThis.setInterval=(f,ms)=>{assert.equal(ms,5000);flush=f;return 5;};
 globalThis.clearInterval=()=>{};
 globalThis.fetch=async (path,req)=>{assert.equal(path,'/paddle-log/api/paddle-telemetry/v1/batches');requests.push(JSON.parse(await req.body.text()));return {ok:true};};
 const footer={append:(...items)=>{children.push(...items);}};
 const pose={phase:'flight',leg:3,landed:true,paddle:{x:7,y:4,z:6}};
 telemetry.mount('first-person',footer);
 assert.equal(children.length,0);
 telemetry.beforePaint({...pose,ball:{x:1,y:20,z:10}});
 assert.equal(raf,undefined);
 for(const endpoint of [undefined,'//elsewhere.invalid/batches','/paddle-log/../api/batches','https://elsewhere.invalid/batches']){
  flag={content:'enabled',dataset:{endpoint}};telemetry.mount('first-person',footer);assert.equal(children.length,0);
 }
 flag={content:'enabled',dataset:{endpoint:'/paddle-log/api/paddle-telemetry/v1/batches'}};
 telemetry.mount('first-person',footer);
 assert.equal(children.length,2);
 assert.equal(telemetry.active,false);
 assert.equal(flush,undefined);
 children[0].click();
 assert.equal(telemetry.active,true);
 telemetry.beforePaint({...pose,ball:{x:1,y:20,z:10}});
 telemetry.beforePaint({...pose,ball:{x:2,y:18,z:14}});
 raf();
 telemetry.event('point',{phase:'point',reason:'miss',actor:'opponent'});
 flush();await new Promise(setImmediate);
 assert.equal(requests.length,1);
 assert.equal(requests[0].v,2);
 assert.equal(requests[0].events[0].k,'render_sample');
 assert.deepEqual(requests[0].events[0].b,[2,18,14]);
 assert.equal(requests[0].events[1].reason,'miss');
 globalThis.document.hidden=true;listeners.visibilitychange();
 assert.equal(telemetry.active,false);
});
