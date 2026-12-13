const test=require('node:test');
const assert=require('node:assert/strict');
const {createGame}=require('../src/engine.js');
const I=[[1,0,0],[0,1,0],[0,0,1]];
const p=(offset)=>{
  const g=createGame({countdownMs:10000});
  g.aim({nativeOffsetM:offset,rotation:I});
  for(let i=0;i<20;i++)g.tick(16);
  return g.view().racket.center;
};
test('native six directions reach rendered paddle without desktop-specific depth scaling',()=>{
  const home=p([0,0,0]);
  for(let axis=0;axis<3;axis++)for(const sign of [-1,1]){
    const offset=[0,0,0]; offset[axis]=sign*0.2;
    const moved=p(offset);
    for(let i=0;i<3;i++)assert.ok(Math.abs(moved[i]-home[i]-offset[i])<0.002);
  }
});
test('native center and clamping use a usable range in all axes',()=>{
  const hi=p([20,20,20]),lo=p([-20,-20,-20]);
  assert.ok(hi[0]-lo[0]>1.08);
  assert.ok(hi[1]-lo[1]>0.54);
  assert.ok(hi[2]-lo[2]>0.62);
});
test('legacy pointer mode still locks depth',()=>{
  const g=createGame({countdownMs:10000});
  g.pointAt(0.3,0.50);
  for(let i=0;i<20;i++)g.tick(16);
  assert.ok(Math.abs(g.view().racket.center[2]-1.56)<0.002);
});
test('native stroke at a reachable three-dimensional pose can hit the simulated ball',()=>{
  const {COURT}=require('../src/physics/court');
  const g=createGame({countdownMs:0});
  for(let i=0;i<600;i++){
    g.tick(4);
    const v=g.view(), b=v.ball;
    if(v.phase!=='flight'||!b)continue;
    const z=COURT.halfLength-b.depth*2*COURT.halfLength;
    if(z<1.35)continue;
    const target=[b.x*COURT.halfWidth,b.y-0.35,-0.12];
    g.aim({nativeOffsetM:target,rotation:I});
    const hit=g.swingWithResult({nativeOffsetM:target,rotation:I,power:0.45});
    for(let turn=0;turn<40 && hit.outcome==='判定中';turn++)g.tick(4);
    assert.equal(hit.outcome,'击中');
    return;
  }
  assert.fail('test serve did not reach player');
});

function receive({nativeAssist=true, z=1.37, side=0, height=0, depth=0, angle=0, power=0.5, ageMs=0, swing=true}={}) {
  const {COURT}=require('../src/physics/court');
  const g=createGame({countdownMs:0,nativeAssist});
  const c=Math.cos(angle),s=Math.sin(angle);
  const rotation=[[c,0,s],[0,1,0],[-s,0,c]];
  g.aim({nativeOffsetM:[side,height,depth],rotation});
  const convert=b=>COURT.halfLength-b.depth*2*COURT.halfLength;
  for(let i=0;i<650;i++){
    g.tick(4);
    const v=g.view();
    if(v.phase==='flight' && v.ball && convert(v.ball)>=z) {
      const offset=[v.ball.x*COURT.halfWidth+side,height,depth];
      g.aim({nativeOffsetM:offset,rotation});
      const result=swing ? g.swingWithResult({nativeOffsetM:offset,rotation,power,ageMs}) : null;
      for(let j=0;j<100 && (result===null || result.outcome==='判定中');j++)g.tick(4);
      return {g,result,convert};
    }
  }
  throw new Error('serve never passed the requested plane');
}
test('assisted contact tolerates a near miss and does not require guessed depth',()=>{
  const p={side:0.15,depth:0.32};
  assert.equal(receive({...p,nativeAssist:false}).result.outcome!=='击中',true);
  assert.equal(receive(p).result.outcome,'击中');
  assert.equal(receive({...p,depth:-0.32}).result.outcome,'击中');
});
test('assistance does not return the ball without swinging',()=>{
  const {g}=receive({swing:false});
  assert.equal(g.view().rally,0);
  assert.equal(g.view().contact,null);
});
test('wrong side, edge-on and bad timing still miss',()=>{
  for(const opt of [{side:0.55},{angle:Math.PI/2},{z:0.78},{z:1.37,ageMs:180}]) {
    const {result}=receive(opt);
    assert.notEqual(result.outcome,'击中',JSON.stringify(opt));
  }
  assert.equal(receive({z:1.37,ageMs:180}).result.outcome,'过早');
  assert.equal(receive({side:0.55}).result.outcome,'拍面未碰到球');
  assert.equal(receive({angle:Math.PI/2}).result.outcome,'拍面太侧');
});
test('late BLE delivery can be rewound, but an actual late swing cannot hit',()=>{
  const early=receive({z:1.62,ageMs:75});
  assert.equal(early.result.outcome,'击中');
  assert.ok(early.result.contact.historical);
  assert.equal(receive({z:1.97}).result.outcome,'过晚');
});
test('the face chooses both directions and swing power changes speed',()=>{
  const end={};
  for(const [key,angle,power] of [['left',.42,.4],['right',-.42,.4],['soft',0,.1],['fast',0,.9]]){
    const {g,result,convert}=receive({angle,power});
    assert.equal(result.outcome,'击中');
    for(let j=0;j<35;j++)g.tick(4);
    const {ball}=g.view();
    end[key]=[ball.x,convert(ball)];
  }
  assert.ok(end.left[0]<-.05 && end.right[0]>.05);
  assert.ok(end.fast[1]<end.soft[1]-.1);
});

test('assisted mode supports several real back-and-forth returns without autoplay',()=>{
  const {COURT}=require('../src/physics/court');
  const g=createGame({countdownMs:0,nativeAssist:true});
  g.aim({nativeOffsetM:[0,0,0],rotation:I});
  const swings=[];
  for(let i=0;i<1800;i++){
    g.tick(4);
    const v=g.view();
    if(v.phase!=='flight'||!v.ball||(v.rally!==0 && v.rally%2!==0))continue;
    if(swings.length>v.rally/2)continue;
    const z=COURT.halfLength-v.ball.depth*2*COURT.halfLength;
    const x=v.ball.x*COURT.halfWidth;
    g.aim({nativeOffsetM:[x/0.82,(v.ball.y-0.29)/0.55,0],rotation:I});
    if(z<1.37) continue;
    swings.push(g.swingWithResult({nativeOffsetM:[x/0.82,(v.ball.y-0.29)/0.55,0],rotation:I,power:0.48}));
    if (swings.length>=3) {
      for(let j=0;j<25 && swings.at(-1).outcome==='判定中';j++)g.tick(4);
      assert.deepEqual(swings.map(s=>s.outcome),['击中','击中','击中']);
      assert.ok(g.view().rally>=5);
      return;
    }
  }
  assert.fail('player/CPU did not trade at least three returns');
});

function swingOnly({z=1.38, ageMs=0, swing=true, noisy=false}={}) {
  const {COURT}=require('../src/physics/court');
  const g=createGame({countdownMs:0,nativeSwingOnly:true});
  g.aim(noisy ? {nativeOffsetM:[1,-2,3],rotation:[[0,0,1],[0,1,0],[-1,0,0]]} : {});
  for(let i=0;i<650;i++){
    g.tick(4);
    const v=g.view();
    if(v.phase!=='flight'||!v.ball||COURT.halfLength-v.ball.depth*2*COURT.halfLength<z)continue;
    const stroke=noisy ? {ageMs,nativeOffsetM:[-1,-2,-3],rotation:[[0,0,1],[0,1,0],[-1,0,0]]} : {ageMs};
    const result=swing ? g.swingWithResult(stroke) : null;
    for(let j=0;j<100 && (!result || result.outcome==='判定中');j++)g.tick(4);
    return {result, view:g.view()};
  }
  throw Error('missing receive plane');
}
test('native swing-only accepts a timestamp without a position or face',()=>{
  const plain=swingOnly(), noisy=swingOnly({noisy:true});
  assert.equal(plain.result.outcome,'击中');
  assert.equal(plain.result.drill,'挥拍对打');
  assert.deepEqual(noisy.result,plain.result);
});
test('native swing-only cannot autoplay and still rejects early and late swings',()=>{
  assert.equal(swingOnly({swing:false}).view.contact,null);
  assert.equal(swingOnly({z:0.78}).result.outcome,'过早');
  assert.equal(swingOnly({z:1.97}).result.outcome,'过晚');
});
test('native swing-only uses the swing peak and not notification arrival',()=>{
  assert.equal(swingOnly({z:1.62,ageMs:75}).result.outcome,'击中');
});
