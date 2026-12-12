const test = require('node:test');
const assert = require('node:assert/strict');
const {createGame} = require('../src/engine');
const {COURT} = require('../src/physics/court');
const renderer = require('../src/canvas');
const makeSound = require('../src/sound');

test('ink impact marks player return, not an unreturned ball or opponent', () => {
  const idle = createGame();
  for (let i=0;i<500;i++) { idle.tick(8); assert.equal(idle.view().impact, null); }
  const contacts = [], game = createGame({onContact: s => contacts.push(s)});
  let seen = null;
  for (let i=0;i<600;i++) {
    const view = game.view();
    if (view.ball) game.pointAt(view.ball.x * COURT.halfWidth, view.ball.y);
    game.tick(8);
    const next = game.view();
    if (next.impact) { seen = next; break; }
  }
  assert(seen);
  assert.equal(seen.phase, 'return');
  assert(contacts.includes('paddle') && contacts.includes('table'));
  for (let i=0;i<27;i++) game.tick(8);
  assert.equal(game.view().impact, null);
});

test('shared comic renderer keeps pointer projection independent of impact', () => {
  let saves=0;
  const ctx = new Proxy({}, {get:(_o,k) => k==='save' ? () => ++saves : k==='restore' ? () => --saves : () => {},set:()=>true});
  const view=createGame().view(),draw=renderer(ctx);
  for(const [w,h] of [[390,780],[800,480]]) {
    draw(w,h,view,false);
    const aim=draw.aimAt(w/2,h*.6);
    draw(w,h,{...view,impact:{position:{x:0,y:.2,depth:.1},progress:.2}},true);
    assert.deepEqual(draw.aimAt(w/2,h*.6),aim);
    assert.equal(saves,0);
  }
});

test('soft contact audio is gesture-gated and uses distinct low sine notes', () => {
  const notes=[], levels=[];
  const context={state:'running', currentTime:1,destination:{},createOscillator() {
    return {frequency:{setValueAtTime:v=>notes.push(v),exponentialRampToValueAtTime(){}},connect(){},start(){assert.equal(this.type,'sine')},stop(){}};
  },createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime:v=>levels.push(v),exponentialRampToValueAtTime(){}},connect(){}};}};
  const sound=makeSound(()=>context);
  sound.contact('paddle', 1);
  assert.deepEqual(notes,[]);
  sound.unlock();
  sound.contact('table', 1);
  sound.contact('paddle', 1);
  assert.deepEqual(notes,[280,365]);
  assert(levels[0] < levels[1] && levels[1] < .10);
});
