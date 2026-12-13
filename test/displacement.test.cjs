const assert=require('node:assert/strict'), test=require('node:test');
const {analyze,END_MS}=require('../src/hardware/displacement');
function synthetic(dt,cm,axis,sign,rotation=0,bigGap=false){
 const rows=[];
 for(let t=0;t<=END_MS;t+=dt){
  if(bigGap&&t>2150&&t<2520)continue;
  const a=[0,1,0], u=(t-1750)/1200;
  if(u>0&&u<1)a[axis]+=sign*(cm/100)*(60*u-180*u*u+120*u*u*u)/1.44/9.80665;
  rows.push({t,eulerDeg:{x:90,y:0,z:u>0&&u<1?rotation:0},angularVelocityDps:{x:0,y:0,z:0},
    accelerationG:{x:a[0],y:a[1],z:a[2]}});
 }
 return rows;
}
for(const dt of [20,100])test('known 15 cm displacement and static endpoint at '+1000/dt+' Hz',()=>{
 for(const [direction,axis,sgn] of [['left',0,-1],['right',0,1],['up',1,1],['down',1,-1],['forward',2,-1],['back',2,1]]){
  const r=analyze(synthetic(dt,15,axis,sgn),direction);
  assert.equal(r.valid,true,direction+': '+r.reason);assert(r.directionOK,direction);
  assert(Math.abs(r.errorCm)<2.5,JSON.stringify(r));
  assert(r.holdCm<.01);
 }
});
test('does not mistake missing data, no move, rotation, or wrong sign for a successful translation',()=>{
 assert(!analyze(synthetic(100,15,0,1,0,true),'right').valid);
 assert(!analyze(synthetic(100,0,0,1),'right').valid);
 assert(!analyze(synthetic(100,15,0,1,25),'right').valid);
 const r=analyze(synthetic(100,15,0,-1),'right');
 assert(r.valid&&!r.directionOK&&r.signedCm<0);
});
test('guided H5 connects, captures a trial, renders and unlocks export',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const elements=new Map();let time=0,next,ble;
 function element(id){if(!elements.has(id))elements.set(id,{id,value:id==='direction-test'?'right':'',replaceChildren(...nodes){this.children=nodes;}});return elements.get(id);}
 const context={document:{getElementById:element,addEventListener(){},createElement:()=>({})},
   localStorage:{getItem(){},setItem(k,v){this.data=JSON.parse(v);}},
   performance:{now:()=>time},requestAnimationFrame:fn=>{next=fn;},
   PingpongDisplacement:require('../src/hardware/displacement'),bindBrowserPaddle:(_,o)=>{ble=o;}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../src/tools/displacement.js'),'utf8'),context);
 ble.onFrame(synthetic(100,15,0,1)[0],0);
 assert(!element('start-test').disabled);
 element('start-test').onclick();
 for(const frame of synthetic(100,15,0,1)){time=frame.t;ble.onFrame(frame,time);next(time);}
 time=5600;next(time);
 assert(!element('export-test').disabled);
 assert(context.localStorage.data[0].result.directionOK);
 assert.match(element('result-test').children[0].textContent,/方向正确/);
});


test('readiness distinguishes a stationary grip from pre-cue movement',()=>{
 const {startIsStable}=require('../src/hardware/displacement');
 const data=synthetic(100,15,0,1);
 assert(startIsStable(data.filter(s=>s.t>250&&s.t<1500)));
 assert(!startIsStable(data.filter(s=>s.t>1750&&s.t<2950)));
});

test('report a robust launch direction without claiming distance during a turn',()=>{
 const rows=synthetic(100,15,0,1);
 // Tilt channel disagrees with gravity after launch: no publishable centimetre result.
 for(const row of rows.filter(s=>s.t>=2350&&s.t<2950))row.eulerDeg.z=18;
 const r=analyze(rows,'left');
 assert(!r.valid);
 assert.equal(r.observedDirection,'right');
 assert.equal(r.signedCm,undefined);
});
