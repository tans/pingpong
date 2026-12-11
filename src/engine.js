(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./physics/court'));
  else root.Pingpong = make(root.PingpongCourt);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (physics) {
  'use strict';

  const {COURT, STEP_MS, createCourt, fromMatrix, bladeOutline} = physics;
  const HOME_Z = 1.56;
  const HOME_Y = 0.235;
  const CONTACT_Z = 1.40;
  const SWING_LEAD_MS = 60;
  const SWING_MS = 126;
  const RECOVERY_MS = 120;
  const DRILLS = [
    {name: '直线 · 长球', position: [-0.26, 0.31, -1.50], velocity: [-0.16, 1.875, 4.65], spin: [0, 0, 0]},
    {name: '侧旋 · 右侧', position: [0.15, 0.31, -1.50], velocity: [0.42, 1.75, 4.80], spin: [0, 44, 0]},
    {name: '下旋 · 短球', position: [0, 0.34, -1.50], velocity: [0, 2.225, 4.00], spin: [-40, 0, 0]},
    {name: '上旋 · 左侧', position: [-0.22, 0.33, -1.50], velocity: [-0.38, 2.05, 5.20], spin: [60, 0, 0]}
  ];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const smooth = t => t * t * (3 - 2 * t);
  const viewPosition = ([x, y, z]) => ({x: x / COURT.halfWidth, y, depth: (COURT.halfLength - z) / (2 * COURT.halfLength)});

  function swingPosition(swing, time) {
    const progress = clamp((time - swing.start) / SWING_MS, 0, 1);
    const {position} = swing.pose;
    return [position[0], position[1], position[2] - swing.reach * smooth(progress)];
  }

  function swingDuring(swing, time) {
    if (!swing || time >= swing.end || time + STEP_MS <= swing.start) return null;
    return {from: swingPosition(swing, time), to: swingPosition(swing, time + STEP_MS), rotation: swing.pose.rotation};
  }

  function createGame(options = {}) {
    const strokeAgeMs = options.strokeAgeMs ?? 180;
    const onContact = options.onContact || function () {};
    const court = createCourt();
    const replay = createCourt();
    const arrivalTimes = new Map();
    const history = [];
    const state = {
      clock: 0, next: 850, index: 0, total: 0, hits: 0, streak: 0, phase: 'waiting',
      outcome: '', feedback: '', timing: null, lift: 0, spent: false, loss: null, contact: null
    };
    let pending = null, animation = null, elapsed = 0;
    let returnLanded = false;
    const readyPose = {position: [0, HOME_Y, HOME_Z], rotation: [0, 0, 0, 1]};
    let target = readyPose;
    const drill = () => DRILLS[state.index];

    function aim(position) {
      const x = clamp(position.x || 0, -1, 1);
      const lift = clamp(position.lift || 0, -1, 1);
      state.lift = lift;
      target = {position: [x * 0.86, HOME_Y + lift * 0.128, HOME_Z],
        rotation: position.rotation ? fromMatrix(position.rotation) : [0, 0, 0, 1]};
    }

    function followAim() {
      const response = 1 - Math.exp(-STEP_MS / 35);
      readyPose.position[0] += (target.position[0] - readyPose.position[0]) * response;
      readyPose.position[1] += (target.position[1] - readyPose.position[1]) * response;
      readyPose.rotation = target.rotation;
    }

    function arrivalTime(settings) {
      if (!arrivalTimes.has(settings)) {
        replay.restore(settings);
        let time = 0;
        while (replay.position.z < CONTACT_Z && replay.position.y > COURT.floor && time < 1900) {
          replay.step(STEP_MS / 1000);
          time += STEP_MS;
        }
        arrivalTimes.set(settings, replay.position.z >= CONTACT_Z ? time : null);
      }
      return arrivalTimes.get(settings);
    }

    function remember() {
      history.push({time: state.clock, ball: court.snapshot(),
        pose: {position: readyPose.position.slice(), rotation: readyPose.rotation}});
      while (history.length > 1 && history[0].time < state.clock - strokeAgeMs - SWING_LEAD_MS - 22) history.shift();
    }

    function atTime(time) {
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].time <= time) return history[i];
      }
      return history[0];
    }

    function startServe() {
      const arrival = arrivalTime(drill());
      court.restore(drill());
      state.phase = 'flight';
      state.serveAt = state.clock;
      state.idealAt = arrival === null ? null : state.clock + arrival;
      state.outcome = '';
      state.feedback = '';
      state.timing = null;
      state.spent = false;
      state.loss = null;
      state.contact = null;
      history.length = 0;
      remember();
    }

    function points(outcome, timing) {
      state.spent = true;
      state.outcome = outcome;
      state.timing = timing;
      state.total++;
      if (outcome === '击中') { state.hits++; state.streak++; }
      else state.streak = 0;
    }

    function noteReach(swing, before, after) {
      const near = swing.pose.position[2] + COURT.radius + COURT.bladeHalfHeight;
      const far = swing.pose.position[2] - swing.reach - COURT.radius - COURT.bladeHalfHeight;
      swing.reached ||= Math.min(before, after) <= near && Math.max(before, after) >= far;
      swing.behind = after > near;
    }

    function hit(swing, contact, time, historical) {
      const impact = Math.round(contact.impact * 100) / 100;
      const recorded = {surface: '拍面', positionMeters: contact.position.map(value => Math.round(value * 1000) / 1000),
        relativeSpeedMps: impact, afterServeMs: Math.round(time - state.serveAt), historical};
      swing.result.outcome = '击中';
      swing.result.contact = state.contact = recorded;
      points('击中', swing.result.timingMs);
      pending = null;
      returnLanded = false;
      history.length = 0;
      state.phase = 'return';
      state.returnEnd = time + 1650;
      onContact('paddle', Math.min(1, impact / 8));
    }

    function miss(swing) {
      const outcome = swing.reached ? '挥空' : swing.behind ? '过晚' : '过早';
      swing.result.outcome = outcome;
      points(outcome, swing.result.timingMs);
      pending = null;
    }

    function swingWithResult(stroke = {}) {
      if (state.phase !== 'flight' || state.spent || pending) {
        return {drill: drill().name, outcome: pending ? '判定中' : '来球间隔', timingMs: null};
      }
      const age = clamp(stroke.ageMs || 0, 0, strokeAgeMs);
      const peak = state.clock - age;
      const poseAtPeak = atTime(peak).pose;
      const power = clamp(stroke.power ?? 0.5, 0, 1);
      const start = peak - SWING_LEAD_MS;
      const result = {drill: drill().name, outcome: '判定中',
        timingMs: state.idealAt === null ? null : Math.round(peak - state.idealAt)};
      const swing = {start, end: start + SWING_MS, reach: 0.21 + 0.23 * power, result,
        pose: {position: poseAtPeak.position, rotation: stroke.rotation ? fromMatrix(stroke.rotation) : poseAtPeak.rotation},
        reached: false, behind: false};
      animation = swing;
      pending = swing;

      // Try the part of the swing that is already on screen before advancing the live court.
      // The replay court uses the same solver, contacts and substeps as the live court.
      const snapshot = atTime(start);
      replay.restore(snapshot.ball);
      let found = null;
      const afterImpact = [];
      for (let time = snapshot.time; time + STEP_MS / 2 < state.clock; time += STEP_MS) {
        const before = replay.position.z;
        const motion = found ? null : swingDuring(swing, time);
        const contacts = replay.step(STEP_MS / 1000, motion);
        if (found) afterImpact.push(...contacts);
        if (!motion) continue;
        noteReach(swing, before, replay.position.z);
        const impact = contacts.find(contact => contact.surface === 'paddle');
        if (impact) found = {contact: impact, time: time + impact.at};
      }
      if (found) {
        court.restore(replay.snapshot());
        hit(swing, found.contact, found.time, true);
        returnContacts(afterImpact);
      } else if (state.clock >= swing.end) miss(swing);
      return result;
    }

    function swing(stroke) { return swingWithResult(stroke).outcome === '击中'; }

    function interruptSwing() {
      if (pending) pending.result.outcome = '判定中断';
      pending = null;
      animation = null;
    }

    function endFlight() {
      if (!state.spent) points(state.loss.outcome, null);
      state.phase = 'result';
      state.next = state.clock + 720;
      history.length = 0;
    }

    function returnContacts(contacts) {
      for (const contact of contacts) {
        if (contact.surface === 'net') state.feedback = '回球触网';
        if (contact.surface === 'table' && contact.position[2] < 0) {
          returnLanded = true;
          state.feedback = '回球落台';
        }
      }
      const down = contacts.some(contact => contact.surface === 'floor');
      const out = Math.abs(court.position.x) > 2 || Math.abs(court.position.z) > 2.75;
      if (down || out || state.clock >= state.returnEnd) {
        if (!state.feedback && !returnLanded) state.feedback = '回球出界';
        state.phase = 'result';
        state.next = state.clock + 520;
      }
    }

    function playStep(time) {
      const before = court.position.z;
      const motion = swingDuring(pending, time);
      const contacts = court.step(STEP_MS / 1000, motion);
      for (const contact of contacts) {
        if (contact.surface === 'table' || contact.surface === 'table-edge') onContact('table', Math.min(1, contact.impact / 4));
        if (contact.surface === 'net') onContact('net', Math.min(1, contact.impact / 4));
      }
      if (state.phase === 'return') { returnContacts(contacts); return; }

      if (motion) {
        noteReach(pending, before, court.position.z);
        const impact = contacts.find(contact => contact.surface === 'paddle');
        if (impact) {
          hit(pending, impact, time + impact.at, false);
          return;
        }
      }
      if (pending && state.clock >= pending.end) miss(pending);
      if (!state.loss) {
        const net = contacts.some(contact => contact.surface === 'net');
        const out = Math.abs(court.position.x) > 1.8 || court.position.z > 2.25 || court.position.z < -2.2;
        if (net && court.velocity.z <= 0) state.loss = {time: state.clock, outcome: '来球下网'};
        else if (out || contacts.some(contact => contact.surface === 'floor') || state.clock - state.serveAt > 2600) {
          state.loss = {time: state.clock, outcome: '漏球'};
        }
      }
      // A delayed BLE notification can still refer to a swing before the ball left play.
      if (state.loss && !pending && (state.spent || state.clock >= state.loss.time + strokeAgeMs)) endFlight();
      else remember();
    }

    function tick(ms) {
      elapsed += clamp(ms || 0, 0, 80);
      while (elapsed >= STEP_MS) {
        elapsed -= STEP_MS;
        const time = state.clock;
        state.clock += STEP_MS;
        followAim();
        if (state.phase === 'waiting' && state.clock >= state.next) startServe();
        else if (state.phase === 'flight' || state.phase === 'return') playStep(time);
        else if (state.phase === 'result' && state.clock >= state.next) {
          state.index = (state.index + 1) % DRILLS.length;
          state.next = state.clock + 440;
          state.phase = 'waiting';
        }
      }
    }

    function visibleRacket() {
      if (!animation || state.clock < animation.start || state.clock >= animation.end + RECOVERY_MS) return readyPose;
      if (state.clock <= animation.end) return {position: swingPosition(animation, state.clock), rotation: animation.pose.rotation};
      const end = swingPosition(animation, animation.end);
      const fraction = smooth(clamp((state.clock - animation.end) / RECOVERY_MS, 0, 1));
      return {position: end.map((value, i) => value + (readyPose.position[i] - value) * fraction), rotation: readyPose.rotation};
    }

    function view() {
      const pose = visibleRacket();
      const ball = state.phase === 'waiting' ? viewPosition(drill().position) :
        state.phase === 'result' ? null : viewPosition(court.position.toArray());
      return {phase: state.phase, ball, paddle: pose.position[0] / COURT.halfWidth, lift: state.lift,
        racket: bladeOutline(pose.position, pose.rotation), opponent: viewPosition(drill().position),
        swing: pose !== readyPose, drill: drill().name, outcome: state.outcome, feedback: state.feedback,
        timing: state.timing, total: state.total, hits: state.hits, streak: state.streak, contact: state.contact};
    }

    return {aim, swing, swingWithResult, interruptSwing, tick, view};
  }

  return {DRILLS, createGame};
});
