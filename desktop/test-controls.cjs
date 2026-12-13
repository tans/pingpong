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
