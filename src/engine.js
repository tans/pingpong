(function (root, make) {
  var api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Pingpong = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var DRILLS = [
    {name: '直线 · 长球', curve: 0, landing: -0.46, bounce: 0.66, time: 1370},
    {name: '侧旋 · 右侧', curve: 0.32, landing: 0.55, bounce: 0.57, time: 1550},
    {name: '下旋 · 短球', curve: -0.13, landing: -0.08, bounce: 0.47, time: 1740},
    {name: '上旋 · 左侧', curve: -0.25, landing: -0.61, bounce: 0.55, time: 1150}
  ];
  var clamp = function (n, a, b) { return Math.max(a, Math.min(b, n)); };
  var lerp = function (a, b, u) { return a + (b - a) * u; };
  function ballAt(drill, progress) {
    var t = clamp(progress, 0, 1);
    var pre = t <= drill.bounce;
    var u = pre ? t / drill.bounce : (t - drill.bounce) / (1 - drill.bounce);
    var start = -drill.landing * 0.25;
    var end = clamp(drill.landing + drill.curve * 0.46, -0.93, 0.93);
    var x = pre ? lerp(start, drill.landing, u) + drill.curve * Math.sin(u * Math.PI)
      : lerp(drill.landing, end, u) + drill.curve * 0.18 * Math.sin(u * Math.PI);
    var depth = pre ? lerp(0.96, lerp(0.04, 0.43, 1 - drill.bounce), u)
      : lerp(lerp(0.04, 0.43, 1 - drill.bounce), -0.12, u);
    var y = pre ? 0.13 * (1 - u) + 0.30 * Math.sin(u * Math.PI)
      : 0.14 * Math.sin(u * Math.PI * 0.76);
    return {x: x, depth: depth, y: y};
  }
  function createGame() {
    var state = {clock: 0, start: 850, paddle: 0, index: 0, total: 0, hits: 0, streak: 0,
      phase: 'waiting', previous: '', swingEnd: -1, reaction: null};
    function aim(lane) {
      if (typeof lane === 'number' && Number.isFinite(lane)) state.paddle = clamp(lane, -1, 1);
    }
    function finish(outcome, reaction) {
      state.phase = outcome === '击中' ? 'return' : 'result';
      state.previous = outcome;
      state.reaction = reaction;
      state.total++;
      if (outcome === '击中') { state.hits++; state.streak++; } else state.streak = 0;
      state.end = state.clock + 850;
    }
    function swing() {
      state.swingEnd = state.clock + 180;
      if (state.phase !== 'flight') return false;
      var drill = DRILLS[state.index];
      var progress = (state.clock - state.start) / drill.time;
      if (progress < 0.70) { state.previous = '太早，等球靠近'; return false; }
      var ball = ballAt(drill, progress);
      if (progress >= 0.78 && Math.abs(ball.x - state.paddle) <= 0.20) {
        state.contact = ball;
        finish('击中', Math.round(state.clock - (state.start + drill.time * 0.9)));
        return true;
      }
      state.previous = progress < 0.78 ? '再等一下' : '移向来球落点';
      return false;
    }
    function tick(ms) {
      state.clock += clamp(ms || 0, 0, 50);
      var drill = DRILLS[state.index];
      if (state.phase === 'waiting' && state.clock >= state.start) {
        state.phase = 'flight';
        state.previous = '';
      } else if (state.phase === 'flight' && state.clock >= state.start + drill.time) {
        finish('漏球', null);
      } else if ((state.phase === 'return' || state.phase === 'result') && state.clock >= state.end) {
        state.index = (state.index + 1) % DRILLS.length;
        state.start = state.clock + 500;
        state.phase = 'waiting';
      }
    }
    function view() {
      var drill = DRILLS[state.index];
      var progress = (state.clock - state.start) / drill.time;
      var ball = ballAt(drill, progress);
      if (state.phase === 'return') {
        var u = clamp((state.clock - state.end + 850) / 620, 0, 1);
        ball = u < 1 ? {x: lerp(state.contact.x, -drill.landing, u), depth: lerp(state.contact.depth, 1, u),
          y: lerp(state.contact.y, 0.12, u) + Math.sin(u * Math.PI) * 0.32} : null;
      } else if (state.phase === 'result') ball = null;
      else if (state.phase === 'waiting') ball = ballAt(drill, 0);
      return {phase: state.phase, ball: ball, paddle: state.paddle, swing: state.swingEnd > state.clock,
        opponent: clamp(-drill.landing * 0.46 + Math.sin(state.clock / 450) * 0.10, -0.8, 0.8),
        drill: drill.name, outcome: state.previous, timing: state.reaction,
        total: state.total, hits: state.hits, streak: state.streak};
    }
    return {aim: aim, swing: swing, tick: tick, view: view};
  }
  return {DRILLS: DRILLS, ballAt: ballAt, createGame: createGame};
});
