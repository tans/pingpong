'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createGame, ballAt, DRILLS, HIT_WINDOW_MS} = require('../src/engine.js');
function advance(game, ms) {
  while (ms > 0) { const dt = Math.min(50, ms); game.tick(dt); ms -= dt; }
}
test('four different drills each bounce on the table and curve toward a defined receiving lane', () => {
  assert.equal(DRILLS.length, 4);
  for (const drill of DRILLS) {
    const bounce = ballAt(drill, drill.bounce);
    assert.ok(Math.abs(bounce.y) < 1e-9);
    assert.ok(Math.abs(bounce.x - drill.landing) < 1e-9);
    assert.ok(bounce.depth > 0 && bounce.depth < 0.52);
    assert.ok(ballAt(drill, drill.bounce * 0.5).y > 0.15);
    assert.ok(ballAt(drill, (drill.bounce + 1) / 2).y > 0.08);
  }
  assert.equal(new Set(DRILLS.map(d => d.time)).size, 4);
});
test('a timely swing scores regardless of landing lane and cannot score twice', () => {
  const game = createGame();
  advance(game, 850);
  for (const drill of DRILLS) {
    advance(game, Math.round(drill.time * 0.9));
    assert.equal(game.swing(), true);
    assert.equal(game.view().phase, 'return');
    assert.equal(game.swing(), false);
    advance(game, 850 + 500);
  }
  assert.equal(game.view().hits, 4);
  assert.equal(game.view().total, 4);
});
test('early, late, and no swing are different outcomes', () => {
  for (const [offset, outcome] of [[-HIT_WINDOW_MS - 3, '过早'], [HIT_WINDOW_MS + 3, '过晚']]) {
    const game = createGame();
    advance(game, 850 + Math.round(DRILLS[0].time * 0.9) + offset);
    assert.equal(game.swing(), false);
    assert.equal(game.view().outcome, outcome);
    assert.equal(game.view().total, 1);
    assert.equal(game.view().hits, 0);
  }
  const game = createGame();
  advance(game, 850 + DRILLS[0].time);
  assert.equal(game.view().outcome, '漏球');
  assert.equal(game.view().timing, null);
});
test('WeChat game.js creates a Canvas and draws initial frames in a simulated runtime', () => {
  const calls = {fillRect: 0, ellipse: 0, fillText: 0};
  const ctx = new Proxy({}, {get: (_, name) => () => { if (name in calls) calls[name]++; }, set: () => true});
  const canvas = {getContext: t => {assert.equal(t, '2d'); return ctx;}};
  const touch = {};
  let frame;
  global.wx = {createCanvas: () => canvas, getWindowInfo: () => ({windowWidth: 800, windowHeight: 400, pixelRatio: 2}),
    onTouchStart: f => {touch.start = f;}, onTouchEnd: f => {touch.end = f;}};
  global.requestAnimationFrame = fn => {frame = fn;};
  try {
    require('../game.js');
    assert.equal(canvas.width, 1600); assert.equal(canvas.height, 800);
    frame(0);
    const point = {clientX: 400, clientY: 280};
    touch.start({touches:[point]}); touch.end({changedTouches:[point]});
    frame(16);
    assert.ok(calls.ellipse >= 4, 'both paddles drew in each frame');
    assert.ok(calls.fillRect >= 4 && calls.fillText >= 6);
  } finally {
    delete global.wx; delete global.requestAnimationFrame;
  }
});
