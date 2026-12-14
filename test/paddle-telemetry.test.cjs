const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {gzipSync,gunzipSync}=require('node:zlib');
const {endpoint,makeServer}=require('../server/paddle-telemetry.cjs');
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
