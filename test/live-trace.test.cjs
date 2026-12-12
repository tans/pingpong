const test=require('node:test');
const assert=require('node:assert/strict');
const create=require('../src/hardware/live-trace');
const {analyze}=require('../scripts/analyze-live-paddle.cjs');
const {createGame}=require('../src/engine');

test('opt-in rolling local trace separates callbacks, control, and screen pose and reloads',()=>{
 const map=new Map(); let now=0;
 const opts={clock:()=>now,wall:()=>1,source:'test',storage:{get:k=>map.get(k),set:(k,v)=>map.set(k,v)}};
 const t=create(opts);
 t.notification(Uint8Array.of(0x55,0x61),now);assert(!t.hasData);
 t.start({calibration:{version:1}});
 const m={accelerationG:{x:0,y:0,z:1},angularVelocityDps:{x:0,y:0,z:1},eulerDeg:{x:90,y:0,z:5}};
 const view={racket:{center:[0,.24,1.56]},phase:'flight'};
 for(let i=1;i<=7;i++){
   now=i*10000-100;t.notification(Uint8Array.of(0x55,0x61),now);
   t.motion(m,now,{aim:{offset:[.1,-.2,0]}});
   now+=50;t.frame(now,view,{mode:'空间对打',connected:true});
   now+=50;t.frame(now,view,{mode:'空间对打',connected:true});
 }
 t.stop();
 const payload=JSON.parse(t.exportText()), restored=JSON.parse(create(opts).exportText());
 assert.equal(payload.chunks.length,6);
 assert.deepEqual(payload,restored);
 assert(payload.chunks.flatMap(c=>c.rows).some(r=>r[1]==='rx' && r[2].hex==='5561'));
 assert(payload.chunks.flatMap(c=>c.rows).some(r=>r[1]==='view'&&r[2].positionM[2]===1.56));
 assert(analyze(payload).some(r=>r.packets&&r.lastMotionFrameAgeMs.p95!==null));
 assert.equal(t.overlay(),null);
});
test('storage failure keeps a local memory-only copy for export',()=>{
 let now=0;const t=create({clock:()=>now,source:'test',storage:{get(){},set(){throw Error('quota')}}});
 t.start();now=10000;t.frame(now,{phase:'waiting'},{mode:'空间对打',connected:false});
 assert.match(t.overlay().lines.at(-1),/仅内存/);
 assert(JSON.parse(t.exportText()).chunks.length);
 t.stop();
});
test('auto-rematch configuration keeps the shorter next-game countdown',()=>{
 const g=createGame({countdownMs:650});
 assert.equal(g.view().countdown,1);
 for(let i=0;i<83;i++)g.tick(8);
 assert.equal(g.view().phase,'flight');
});
