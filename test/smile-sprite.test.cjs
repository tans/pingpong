'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const {createGame} = require('../src/engine');
const {COURT} = require('../src/physics/court');
const renderer = require('../src/canvas');

test('Smile uses all eight frames around real serve and return, and rests at idle', () => {
  let contacts = 0;
  const game = createGame({countdownMs: 400, onContact(surface) { if (surface === 'opponent') contacts++; }});
  assert.equal(game.view().opponentFrame, 0);
  const seen = new Set([0]);
  let checked = 0;
  for (let j = 0; j < 1800 && contacts < 3; j++) {
    const v = game.view();
    if (v.ball) game.pointAt(v.ball.x * COURT.halfWidth, v.ball.y);
    const before = contacts;
    game.tick(8);
    const next = game.view();
    seen.add(next.opponentFrame);
    assert(Number.isInteger(next.opponentFrame) && next.opponentFrame >= 0 && next.opponentFrame < 8);
    if (contacts > before) {
      assert.equal(next.opponentFrame, 4, 'the real opponent contact selects the impact frame');
      checked++;
    }
  }
  assert(checked >= 2, 'serve and another actual opponent contact');
  assert.deepEqual([...seen].sort(), [0,1,2,3,4,5,6,7]);
});

test('atlas asset has eight 256px cells and is in the mini-game package', () => {
  const bmp = fs.readFileSync(path.join(__dirname, '../assets/smile-forehand.png'));
  assert.equal(bmp.subarray(1,4).toString(), 'PNG');
  assert.equal(bmp.readUInt32BE(16), 1024);
  assert.equal(bmp.readUInt32BE(20), 512);
  assert(bmp.length < 150 * 1024, 'keep mobile texture compact');
  const gameSource = fs.readFileSync(path.join(__dirname, '../game.js'), 'utf8');
  assert.match(gameSource, /wx\.createImage\(\)/);
  assert.match(gameSource, /assets\/smile-forehand\.png/);
});

test('sprite crops all eight frames and anchors the one paddle at the physics blade', () => {
  const anchor = [[118,180.5],[104,184.5],[68.5,194],[119,143.5],[124,136.5],[154,130],[117.5,179],[118,181]];
  const image = {}, sprite = {image, ready: true}, calls = [];
  let balance = 0, fail = false;
  const ctx = new Proxy({}, {get:(_,key) => {
    if (key === 'save') return () => balance++;
    if (key === 'restore') return () => balance--;
    if (key === 'drawImage') return (...args) => {
      if (args[0] === image) { calls.push(args); if (fail) throw Error('bad texture'); }
    };
    return () => {};
  }, set:()=>true});
  const draw = renderer(ctx,null,undefined,sprite);
  for (const [w,h] of [[320,693],[390,844],[430,932],[800,480]]) {
    const portrait = h > w, table = Math.min(w * (portrait ? .445 : .407), h * .83);
    const baseline = h * (portrait ? .705 : .81);
    const horizon = portrait ? baseline - Math.min(h * .41,w*.76) : h*.31;
    for (const x of [-.62,0,.62]) for (let frame = 0; frame < 8; frame++) {
      const v = createGame().view();
      v.opponentFrame = frame;
      v.opponent.center = [x, .235, -1.59];
      calls.length = 0;
      draw(w,h,v,true);
      assert.equal(calls.length,1);
      const [,sx,sy,sw,sh,dx,dy,dw,dh] = calls[0];
      assert.deepEqual([sx,sy,sw,sh], [frame%4*256,Math.floor(frame/4)*256,256,256]);
      const depth=(COURT.halfLength-v.opponent.center[2])/(2*COURT.halfLength);
      const scale=1/(1+Math.max(-.25,depth)*1.68);
      const expectedX=w/2+x/COURT.halfWidth*table*scale;
      const expectedY=horizon+(baseline-horizon-.235*table/COURT.halfWidth)*scale;
      assert(Math.abs(dx+anchor[frame][0]*dw/256-expectedX)<1e-6);
      assert(Math.abs(dy+anchor[frame][1]*dh/256-expectedY)<1e-6);
      assert.equal(balance,0);
    }
  }
  fail = true;
  const v=createGame().view();
  assert.doesNotThrow(()=>draw(390,844,v,true),'fall back to existing opponent on texture failure');
  assert.equal(sprite.ready,false);
  calls.length=0;
  draw(390,844,v,true);
  assert.equal(calls.length,0,'failed texture is not retried each frame');
  assert.equal(balance,0);
});
