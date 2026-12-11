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
  var HIT_WINDOW_MS = 90;
  var RETURN_BOUNCE = 0.73;
  function createGame(options) {
    var strokeAgeMs = options && options.strokeAgeMs || 0;
    var onContact = options && options.onContact || function () {};
    var state = {clock: 0, start: 850, paddle: 0, lift: 0, index: 0, total: 0, hits: 0, streak: 0,
      phase: 'waiting', previous: '', swingEnd: -1, reaction: null};
    function finish(outcome, reaction) {
      state.phase = outcome === '击中' ? 'return' : 'result';
      state.previous = outcome;
      state.reaction = reaction;
      state.total++;
      if (outcome === '击中') { state.hits++; state.streak++; } else state.streak = 0;
      state.end = state.clock + 850;
    }
    function aim(position) {
      state.paddle = position.x;
      state.lift = position.lift;
    }
    function swing(stroke) {
      state.swingEnd = state.clock + 180;
      if (state.phase !== 'flight') return false;
      var drill = DRILLS[state.index];
      var hitClock = state.clock - (stroke ? clamp(stroke.ageMs, 0, strokeAgeMs) : 0);
      var progress = (hitClock - state.start) / drill.time;
      var offset = hitClock - (state.start + drill.time * 0.9);
      var reaction = Math.round(offset);
      if (Math.abs(offset) > HIT_WINDOW_MS) {
        finish(offset < 0 ? '过早' : '过晚', reaction);
        return false;
      }
      state.contact = ballAt(drill, progress);
      var power = stroke ? stroke.power : 0.5;
      var lift = stroke ? stroke.lift : 0;
      state.returnTo = stroke ? clamp(stroke.x * 0.72 + (state.contact.x - stroke.x) * 0.5, -0.87, 0.87) : -drill.landing;
      state.returnArc = 0.27 + lift * 0.12 + power * 0.08;
      state.returnMs = 680 - power * 230;
      state.returnStart = state.clock;
      onContact('paddle', power);
      finish('击中', reaction);
      return true;
    }
    function swingWithResult(stroke) {
      var inFlight = state.phase === 'flight';
      swing(stroke);
      return {drill: DRILLS[state.index].name, outcome: inFlight ? state.previous : '来球间隔',
        timingMs: inFlight ? state.reaction : null};
    }
    function tick(ms) {
      var before = state.clock;
      state.clock += clamp(ms || 0, 0, 50);
      var drill = DRILLS[state.index];
      if (state.phase === 'waiting' && state.clock >= state.start) {
        state.phase = 'flight';
        state.previous = '';
      } else if (state.phase === 'flight') {
        var bounceAt = state.start + drill.time * drill.bounce;
        if (before < bounceAt && state.clock >= bounceAt) onContact('table', 0.5);
        if (state.clock >= state.start + drill.time + strokeAgeMs) finish('漏球', null);
      } else if ((state.phase === 'return' || state.phase === 'result') && state.clock >= state.end) {
        state.index = (state.index + 1) % DRILLS.length;
        state.start = state.clock + 500;
        state.phase = 'waiting';
      } else if (state.phase === 'return') {
        var returnBounceAt = state.returnStart + state.returnMs * RETURN_BOUNCE;
        if (before < returnBounceAt && state.clock >= returnBounceAt) onContact('table', 0.32);
      }
    }
    function view() {
      var drill = DRILLS[state.index];
      var progress = (state.clock - state.start) / drill.time;
      var ball = ballAt(drill, progress);
      if (state.phase === 'return') {
        var u = clamp((state.clock - state.returnStart) / state.returnMs, 0, 1);
        var arc = u / RETURN_BOUNCE;
        var rebound = (u - RETURN_BOUNCE) / (1 - RETURN_BOUNCE);
        var height = u <= RETURN_BOUNCE ? state.contact.y * (1 - arc) + 4 * state.returnArc * arc * (1 - arc)
          : state.returnArc * 0.4 * Math.sin(rebound * Math.PI * 0.7);
        ball = u < 1 ? {x: lerp(state.contact.x, state.returnTo, u), depth: lerp(state.contact.depth, 1, u), y: height} : null;
      } else if (state.phase === 'result' || (state.phase === 'flight' && progress > 1)) ball = null;
      else if (state.phase === 'waiting') ball = ballAt(drill, 0);
      return {phase: state.phase, ball: ball, paddle: state.paddle, lift: state.lift, swing: state.swingEnd > state.clock,
        opponent: clamp(-drill.landing * 0.46 + Math.sin(state.clock / 450) * 0.10, -0.8, 0.8),
        drill: drill.name, outcome: state.previous, timing: state.reaction,
        total: state.total, hits: state.hits, streak: state.streak};
    }
    return {aim: aim, swing: swing, swingWithResult: swingWithResult, tick: tick, view: view};
  }
  return {DRILLS: DRILLS, HIT_WINDOW_MS: HIT_WINDOW_MS, ballAt: ballAt, createGame: createGame};
});
