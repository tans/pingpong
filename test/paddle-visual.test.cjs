const test = require('node:test');
const assert = require('node:assert/strict');
const {createGame} = require('../src/engine');
const advance = (game, ms) => { for (; ms >= 5; ms -= 5) game.tick(5); };
const center = game => [...game.view().racket.center];

test('late BLE collision replay never teleports or freezes the visible paddle', () => {
  const game = createGame({countdownMs: 0});
  game.aim({offset: [0, 0, 0]});
  advance(game, 275);
  assert.equal(game.view().phase, 'flight');
  const before = center(game);
  const stroke = game.swingWithResult({ageMs: 60, power: 1, offset: [-0.2, 0, 0]});
  assert.notEqual(stroke.outcome, '来球间隔');
  assert.deepEqual(center(game), before, 'use live pose, not the archived pose advanced by 120 ms');
  game.aim({offset: [0.2, 0, 0]});
  advance(game, 50);
  assert(center(game)[0] > before[0] + 0.10, 'live lateral input still moves the paddle during recovery');
  assert.equal(center(game)[2], before[2], 'collision motion does not move the visible paddle forward');
});

test('screen control keeps its visible swing and returns to live BLE aim when resumed', () => {
  const game = createGame({countdownMs: 0});
  game.pointAt(0, 0.235);
  const before = center(game);
  for (let i = 0; i < 500 && !game.view().rally; i++) game.tick(5);
  assert.equal(game.view().rally, 1);
  advance(game, 60);
  assert(center(game)[2] < before[2] - 0.05, 'the non-BLE assist retains its animation');
  game.aim({offset: [0, 0, 0]});
  assert.deepEqual(center(game), before);
});

test('BLE paddle stays upright on small turns and switches faces only beyond edge-on', () => {
  const g=createGame({countdownMs:0});
  function aim(deg) {
    const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
    g.aim({offset:[0,0,0],rotation:[[c,0,s],[0,1,0],[-s,0,c]]});
    return g.view().racket;
  }
  const flat=aim(0);
  assert.deepEqual(aim(24),flat);
  assert.equal(aim(100).frontVisible,true);
  const back=aim(145);
  assert.equal(back.frontVisible,false);
  assert.deepEqual(aim(80),back);
  assert.deepEqual(aim(55),flat);
});
