const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {makeServer,endpoint,valid}=require('../server/paddle-telemetry.cjs');
const read=require('../scripts/read-paddle.cjs');
const {replay}=require('../scripts/replay-motion.cjs');
const {trackPose}=require('../src/hardware/paddle-orientation');
const upload=require('../src/hardware/telemetry-uploader');
const axis=(x=0,y=0,z=0)=>({x,y,z});
const frame=(t,x=0)=>({t,accelerationG:axis(x,1),angularVelocityDps:axis(),eulerDeg:axis(90)});
function slide(hz,duration,sign=1){
 const samples=[];
 for(let i=-hz;i<=Math.round((duration+1)*hz);i++){
  const u=i/hz/duration;
  const a=u>0&&u<1?sign*.15*60*u*(1-u)*(1-2*u)/(duration**2*9.81):0;
  samples.push(frame(i*1000/hz,a));
 }
 return samples;
}
test('smooth 15 cm translations hold at rest across speeds and signs',()=>{
 for(const hz of [10,50])for(const duration of [.4,.6,.8,1])for(const sign of [-1,1]){
  const [r]=replay({trials:[{samples:slide(hz,duration,sign)}]});
  assert.ok(Math.abs(r.v2.end[0]-15*sign)<(hz===50?.6:5),JSON.stringify(r));
  assert.ok(Math.abs(r.v1.end[0])<2);
  assert.equal(r.v2.rail,0);
 }
});
test('stalls clear velocity, centre resets position and optical updates leave depth alone',()=>{
 const p=trackPose();
 p.sample(frame(0),0);
 const a=p.sample(frame(20,.3),20).diagnostic;
 const b=p.sample(frame(500),500).diagnostic;
 assert.deepEqual(a.beforeLimit,b.beforeLimit);
 assert.deepEqual(b.velocity,[0,0,0]);assert.ok(b.uncertain);
 p.center(frame(500));p.sample(frame(500),500);
 p.observe([.08,-.05,null],1);
 const d=p.sample(frame(520),520).diagnostic;
 assert.deepEqual(d.beforeLimit,[.08,-.05,0]);
 p.reset();assert.deepEqual(p.sample(frame(0),0).offset,[0,0,0]);
});
test('mounting geometry and gain are independent of acceleration',()=>{
 const p=trackPose({sensorArm:[0,0,0],bladeArm:[0,.1,0],gain:[2,1,1]});
 p.sample(frame(0),0);
 const m=frame(20);m.eulerDeg=axis(0);m.accelerationG=axis(0,0,1);
 const d=p.sample(m,20).diagnostic;
 assert.ok(Math.abs(d.beforeLimit[1]+.1)<1e-6);
 assert.ok(Math.hypot(...d.gripM)<1e-6);
});
test('diagnostic upload passes the strict schema and rejects extraneous fields',async()=>{
 let captured;
 const u=upload({view:'classic',clock:()=>0,newId:()=>require('node:crypto').randomUUID(),
  fetchImpl:async(_,req)=>{captured=JSON.parse(await req.body.text());return {ok:true};}});
 const m=frame(0),p=trackPose().sample(m,0);
 u.start();u.push(m,0,p.offset,undefined,0,p.diagnostic);u.stop();
 await new Promise(setImmediate);
 assert.ok(valid(captured));assert.equal(captured.rows[0].d.v,2);
 captured.rows[0].d.secret='x';assert.ok(!valid(captured));
});
test('private HTTP export fails closed, survives restart and paginates by numeric sequence',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ping-read-'));
 const origin='https://example.org',token=require('node:crypto').randomBytes(32).toString('hex');
 const session=require('node:crypto').randomUUID();
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 async function start(readToken){
  const server=makeServer({dir,origin,readToken});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.close();server.closeAllConnections();});
  const base='http://127.0.0.1:'+server.address().port;
  return {base,url:base+endpoint.replace('batches','sessions')};
 }
 const off=await start();
 assert.equal((await fetch(off.url)).status,404);
 for(const seq of [7,10,1,8,0]){
  const batch={v:1,view:'classic',session,seq,rows:[{t:seq*20,a:[0,1,0],g:[0,0,0],e:[90,0,0]}]};
  assert.equal((await fetch(off.base+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batch)})).status,201);
 }
 const {url}=await start(token);
 const headers={Authorization:'Bearer '+token};
 assert.equal((await fetch(url)).status,401);
 assert.equal((await fetch(url+'?token='+token)).status,401);
 assert.equal((await fetch(url+'?session=../bad',{headers})).status,404);
 assert.equal((await fetch(url+'?after=bad',{headers})).status,400);
 const list=await read(url,null,token);
 assert.equal(list[0].batches,5);
 const data=await read(url,session,token);
 assert.deepEqual(data.map(r=>r.batch.seq),[0,1,7,8,10]);
 assert.equal(replay(data)[0].n,5);
});
test('a small constant startup offset is not integrated as movement',()=>{
 const p=trackPose();
 for(let i=0;i<=500;i++){
  const r=p.sample(frame(i*20,.022),i*20);
  assert.ok(Math.abs(r.offset[0])<.001);
 }
});
