const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {gzipSync,gunzipSync}=require('node:zlib');
const {endpoint,makeServer,valid}=require('../server/paddle-telemetry.cjs');
const create=require('../src/hardware/telemetry-uploader.js');
const session='91c3e56d-dd1a-4432-81ac-921e5d1ea819';
const origin='https://pingpong.example.com';
const sample={v:1,view:'classic',session,seq:0,rows:[{t:0,a:[0,0,1],g:[0,0,10]}]};
test('real HTTP stores batches once, rejects unknown fields and cross-origin writes',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paddle-data-'));
 const server=makeServer({dir,origin,maxBytes:240});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 t.after(async()=>{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});});
 const post=(data,from=origin,gzip=false)=>fetch('http://127.0.0.1:'+server.address().port+endpoint,{method:'POST',headers:{Origin:from,'Content-Type':'application/json',...(gzip?{'Content-Encoding':'gzip'}:{})},body:gzip?gzipSync(JSON.stringify(data)):JSON.stringify(data)});
 assert.equal((await post(sample,'https://elsewhere.example')).status,403);
 assert.equal((await post({...sample,deviceId:'unused'})).status,422);
 assert.equal((await post(sample,origin,true)).status,201);
 assert.equal((await post('x'.repeat(400000),origin,true)).status,413);
 assert.equal((await post(sample)).status,200);
 assert.equal((await post({...sample,rows:[{...sample.rows[0],g:[9,9,9]}]})).status,409);
 assert.equal((await post({...sample,seq:1,rows:[...sample.rows,...sample.rows,...sample.rows,...sample.rows]})).status,507);
 assert.deepEqual(fs.readdirSync(dir),[session+'.0.json.gz']);
 assert.deepEqual(JSON.parse(gunzipSync(fs.readFileSync(path.join(dir,session+'.0.json.gz')))).batch,sample);
});
test('uploads 250 motion frames in one 5-second batch, only when enabled',{timeout:5000},async()=>{
 let tick, now=0;const calls=[];
 const u=create({view:'side',newId:()=>session,clock:()=>now,
 schedule:(fn,ms)=>{assert.equal(ms,5000);tick=fn;return 1;},cancel:()=>{},
 fetchImpl:async(url,options)=>{const bytes=Buffer.from(await options.body.arrayBuffer()); const gz=options.headers['Content-Encoding']==='gzip';calls.push({batch:JSON.parse(gz?gunzipSync(bytes):bytes),gz});return {ok:true};}});
 const m={accelerationG:{x:0,y:0,z:1},angularVelocityDps:{x:5,y:0,z:0}};
 u.push(m,now);assert.equal(calls.length,0);u.start();
 for(let i=0;i<250;i++){now=i*20;u.push(m,now);}
 assert.equal(calls.length,0);tick();while(calls.length<1)await new Promise(r=>setTimeout(r,5));
 assert.equal(calls.length,1);assert.equal(calls[0].batch.rows.length,250);
 assert.equal(calls[0].batch.rows.at(-1).t,4980);assert.equal(calls[0].gz,true);
 tick();while(calls.length<1)await new Promise(r=>setTimeout(r,5));assert.equal(calls.length,1);
 u.push(m,5005);u.stop();while(calls.length<2)await new Promise(r=>setTimeout(r,5));
 assert.equal(calls.length,2);assert.equal(calls[1].batch.seq,1);assert.equal(calls[1].gz,false);
});

test('v2 validates decoded and receipt clocks, accepts sparse events, rejects unbounded fields',()=>{
 const batch={v:2,view:'first-person',session,seq:0,
  rows:[{t:88,r:118,a:[0,0,1],g:[0,5,0]}],
  events:[{t:84,k:'render_sample',phase:'flight',b:[0,14,140],p:[20,24,156],landed:true},
   {t:121,k:'swing_detected',s:.8,age:33},{t:124,k:'reject',actor:'player',reason:'gate_closed'}]};
 assert.ok(valid(batch));
 assert.ok(valid({...batch,rows:[]}));
 assert.equal(valid({...batch,view:'classic'}),false);
 assert.equal(valid({...batch,rows:[{...batch.rows[0],r:80}]}),false);
 assert.equal(valid({...batch,events:[{...batch.events[0],playerName:'not schema'}]}),false);
 assert.equal(valid({...batch,events:[{...batch.events[0],reason:'any text'}]}),false);
 assert.equal(valid({...batch,events:[...Array.from({length:321},()=>batch.events[0])]}),false);
 assert.equal(valid({...batch,events:[batch.events[2],batch.events[0]]}),false);
});
test('a v2 diagnostic session sends motions and visible/game events in one 5-second envelope, never before opt-in',async()=>{
 let run;let now=1000;
 const sends=[];
 const u=create({view:'side',version:2,newId:()=>session,clock:()=>now,
  schedule:(f,ms)=>{assert.equal(ms,5000);run=f;return 1;},cancel:()=>{},
  fetchImpl:async(_,req)=>{sends.push(JSON.parse(await req.body.text()));return {ok:true};}});
 const frame={accelerationG:{x:0,y:0,z:1},angularVelocityDps:{x:0,y:.123,z:0}};
 u.event('draw',1010,{phase:'incoming'});u.push(frame,1015,undefined,undefined,1020);
 assert.equal(sends.length,0);
 assert.equal(u.start(),true);
 // An older reconstructed sample may be delivered after the user's click.
 u.push(frame,999,undefined,undefined,1005);
 u.event('draw',1030,{phase:'incoming',b:[805,232,0]});
 u.push(frame,1040,undefined,undefined,1090);
 u.event('swing_detected',1095,{s:.7,age:55});
 u.event('contact',1100,{actor:'player'});
 run();await new Promise(setImmediate);
 assert.equal(sends.length,1);assert.ok(valid(sends[0]));
 assert.deepEqual(sends[0].rows,[{t:40,r:90,a:[0,0,1],g:[0,.123,0]}]);
 assert.deepEqual(sends[0].events.map(e=>[e.k,e.t]),[['draw',30],['swing_detected',95],['contact',100]]);
 u.stop();
 u.event('point',1200,{actor:'opponent'});
 await new Promise(setImmediate);
 assert.equal(sends.length,1);
});

test('web export marker enables no tracking and rejects existing opt-in',()=>{
 const {mark,marker}=require('../scripts/mark-estella-telemetry.cjs');
 const html='<html><head><title>Estella</title></head></html>';
 assert.equal(mark(html),'<html><head>\n    '+marker+'<title>Estella</title></head></html>');
 assert.equal(mark(mark(html)),mark(html));
 assert.throws(()=>mark('<head><meta name="paddle-telemetry" content="enabled"></head>'),/Unexpected/);
});

test('v2 accepts named side outcomes and marks only positioned draw anchors cosmetic',()=>{
 const reasons=['incoming_floor','incoming_net','return_floor','return_net','heavy_winner','weak_counter'];
 const b={v:2,view:'side',session,seq:12,rows:[],events:[]};
 for(const reason of reasons)assert.ok(valid({...b,events:[{t:0,k:'point',reason,actor:'player'}]}),reason);
 assert.ok(valid({...b,events:[{t:0,k:'draw',p:[780,230,0],pKind:'cosmetic_handle'}]}));
 assert.equal(valid({...b,events:[{t:0,k:'draw',pKind:'cosmetic_handle'}]}),false);
 assert.equal(valid({...b,events:[{t:0,k:'contact',p:[780,230,0],pKind:'cosmetic_handle'}]}),false);
});
