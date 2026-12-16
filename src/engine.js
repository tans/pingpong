(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./physics/court'));
  else root.Pingpong = make(root.PingpongCourt);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (physics) {
  'use strict';

  const {COURT, STEP_MS, GRAVITY, createCourt, fromMatrix, bladeOutline} = physics;
  const DT = STEP_MS / 1000;
  const HOME_Z = 1.56;
  const HOME_Y = 0.235;
  const CONTACT_Z = 1.40;
  const OPPONENT_HOME_Z = -1.59;
  const OPPONENT_REACH_Z = -1.44;
  const SWING_LEAD_MS = 60;
  const SWING_MS = 126;
  const RECOVERY_MS = 120;
  const TIMING_WINDOW_MS = 100;
  const BEGINNER_WINDOW_MS = 145;
  const ASSIST_WINDOW_MS = 130;
  const GUIDE_SHARE = .90;
  const GUIDE_LEAD_MS = 650;
  const GUIDE_SPEED = 2.4; // metres per second, including recovery
  const GUIDE_DEADBAND = .004;
  const ASSIST_X_METERS = 0.245;
  const ASSIST_Y_METERS = 0.235;
  const IDENTITY = [0, 0, 0, 1];
  const PITCH_SIN = Math.sin(0.05);
  const PITCH_COS = Math.cos(0.05);
  const SERVES = [
    {position: [0, 0.285, OPPONENT_HOME_Z], velocity: [0, 1.92, 4.6], spin: [0, 0, 0]},
    {position: [-0.12, 0.295, OPPONENT_HOME_Z], velocity: [-0.23, 1.94, 4.55], spin: [18, 0, 0]},
    {position: [0.12, 0.295, OPPONENT_HOME_Z], velocity: [0.23, 1.94, 4.55], spin: [18, 0, 0]}
  ];
  const RETURN_TARGETS = [0, 0.24, -0.24];
  const WIN_SCORE = 11;
  const FIRE_AFTER = 20;
  const FIRE_SPEED = 5.8; // forward speed in m/s, also reachable with touch controls
  const FIRE_CHANCE = .35;
  const MISREAD_CHANCE = .8;
  const COUNTDOWN_MS = 3000;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const smooth = t => t * t * (3 - 2 * t);
  const viewPosition = ([x, y, z]) => ({x: x / COURT.halfWidth, y, depth: (COURT.halfLength - z) / (2 * COURT.halfLength)});

  function swingPosition(swing, time) {
    const progress = clamp((time - swing.start) / SWING_MS, 0, 1);
    const {position} = swing.pose;
    return [position[0] + (swing.side || 0) * .12 * smooth(progress), position[1], position[2] - swing.reach * smooth(progress)];
  }

  function swingDuring(swing, time) {
    if (!swing || time >= swing.end || time + STEP_MS <= swing.start) return null;
    return {from: swingPosition(swing, time), to: swingPosition(swing, time + STEP_MS), rotation: swing.pose.rotation};
  }

  function playerRotation(matrix) {
    if (matrix) return fromMatrix(matrix);
    const [x, y, z, w] = IDENTITY;
    // The centered face starts slightly open. The sensor still controls relative tilt and turn.
    return [x * PITCH_COS + w * PITCH_SIN, y * PITCH_COS + z * PITCH_SIN,
      z * PITCH_COS - y * PITCH_SIN, w * PITCH_COS - x * PITCH_SIN];
  }

  function createGame(options = {}) {
    const strokeAgeMs = options.strokeAgeMs ?? 180;
    const onContact = options.onContact || function () {};
    const freePlay = !!options.freePlay;
    const beginner = !!options.beginner;
    const timingTraining = beginner || !!options.timingTraining;
    const guided = !!options.bluetoothAssist && !timingTraining;
    const assist = guided || (!!options.nativeAssist && !timingTraining);
    const assistWindow = guided ? 195 : ASSIST_WINDOW_MS;
    let receivePoint = null;
    const timingWindow = beginner ? BEGINNER_WINDOW_MS : TIMING_WINDOW_MS;
    let receiveSide = '';
    const court = createCourt();
    const replay = createCourt();
    const history = [];
    const trail = [];
    const state = {
      clock: 0, next: options.countdownMs ?? COUNTDOWN_MS, index: 0, phase: 'waiting', player: 0, opponent: 0, rally: 0,
      winner: '', feedback: '', pointAt: 0, landed: false, net: false, loss: null, contact: null, bounce: null
    };
    let assistReceive = null, assistStroke = null;
    let fire = false, misread = 0;
    let sensorAiming = false;
    let pending = null, animation = null, elapsed = 0, visualImpact = null;
    let timingBall = null, timingStroke = null, strokeFeedback = null;
    const readyPose = {position: [0, HOME_Y, HOME_Z], rotation: playerRotation()};
    const otherPose = {position: [0, HOME_Y, OPPONENT_HOME_Z], rotation: IDENTITY};
    let target = readyPose, pointer = false;

    function paddlePosition([x, y, z]) {
      return [x * 0.86, clamp(HOME_Y + y * 0.24, 0.07, 0.62), HOME_Z + z * 0.13];
    }

    function nativePaddlePosition(offset) {
      if (!Array.isArray(offset) || offset.length!==3 || !offset.every(Number.isFinite)) return null;
      const [x,y,z]=offset;
      return [clamp(x,-0.55,0.55),0.35+clamp(y,-0.28,0.28),HOME_Z+clamp(z,-0.32,0.32)];
    }

    function aim({offset, rotation, nativeOffsetM}, predict) {
      if (timingTraining) return;
      if (pointer) animation = null;
      pointer = false;
      const raw = nativePaddlePosition(nativeOffsetM);
      sensorAiming = !!raw || (guided && !!offset);
      target = {predict, position: assist && raw ? assistAim(raw) : raw || paddlePosition(offset), rotation: playerRotation(rotation)};
    }

    // Do not use unreliable estimated depth to decide whether the paddle
    // reaches the receive plane. Keep a smaller depth motion in the drawing.
    function assistAim([x, y, z]) {
      return [x * 0.82, 0.29 + (y - 0.35) * 0.55, HOME_Z + (z - HOME_Z) * 0.25];
    }

    function pointAt(x, y) {
      if (timingTraining) return;
      pointer = true;
      sensorAiming = false;
      const lateral = clamp(x, -0.88, 0.88);
      target = {position: [lateral, clamp(y, 0.07, 0.62), HOME_Z], rotation: playerRotation()};
    }

    function arcadeReturn(direction, x, time, impact, historical = false) {
      const {position} = court;
      if (direction < 0 && !historical) visualImpact = {position: viewPosition(position.toArray()), time: state.clock};
      // Arcade contacts aim for a bounce on the far half; the physics court still decides whether it lands.
      const speed = Math.min(5.85, 4.65 + state.rally * 0.14);
      const distance = Math.abs(direction * 0.74 - position.z);
      const flight = Math.expm1(0.075 * distance) / (0.075 * speed);
      const lift = GRAVITY * flight / 2 + (COURT.radius - position.y) / flight;
      court.restore({position: position.toArray(), velocity: [(x - position.x) / flight, lift, direction * speed], spin: [0, 0, 0]});
      state.rally++;
      beginLeg(direction < 0 ? 'return' : 'flight', time);
      if (!historical) onContact(direction > 0 ? 'opponent' : 'paddle', Math.min(1, impact / 8), position.x);
    }

    // Compress large IMU excursions before blending in the predicted
    // intercept. A wide ball can still take the paddle beyond hand range.
    function guide([x,y,z], point, amount) {
      const hand = [
        .32 * Math.tanh(x / .52),
        HOME_Y + .12 * Math.tanh((y - HOME_Y) / .16),
        HOME_Z + .04 * Math.tanh((z - HOME_Z) / .08)
      ];
      if (!point) return hand;
      const goal = [point[0], point[1], CONTACT_Z + .035];
      return hand.map((v,i) => v + (goal[i] - v) * amount);
    }

    function limitGuided([x,y,z]) {
      return [clamp(x, -.56, .56), clamp(y, .105, .48), clamp(z, 1.32, 1.60)];
    }

    function followGuided(hand) {
      const proximity = receivePoint ? smooth(clamp(1 - (state.idealAt - state.clock) / GUIDE_LEAD_MS, 0, 1)) : 0;
      let desired = guide(hand, receivePoint, GUIDE_SHARE * proximity);
      // Feed the stroke through the same limiter as the hand. Never snap
      // to a historical contact or jump back to a drifting IMU position.
      if (animation?.guided && state.clock < animation.end + RECOVERY_MS) {
        const stroke = swingPosition(animation, state.clock);
        const recovery = smooth(clamp((state.clock - animation.end) / RECOVERY_MS, 0, 1));
        desired = stroke.map((v,i) => v + (desired[i] - v) * recovery);
      }
      const bounded = limitGuided(desired);
      const delta = bounded.map((v,i) => v - readyPose.position[i]);
      const distance = Math.hypot(...delta);
      if (distance <= GUIDE_DEADBAND) return;
      const response = 1 - Math.exp(-STEP_MS / 38);
      const step = Math.min(GUIDE_SPEED * DT, (distance - GUIDE_DEADBAND) * response);
      readyPose.position = readyPose.position.map((v,i) => v + delta[i] * step / distance);
    }

    function followAim(projected) {
      if (guided && sensorAiming && !pointer) {
        followGuided(projected ? paddlePosition(projected.offset) : target.position);
        readyPose.rotation = projected ? playerRotation(projected.rotation) : target.rotation;
        return;
      }
      if (target.predict) {
        // IMU positions are already filtered. Avoid a second 22 ms lag.
        readyPose.position = projected ? paddlePosition(projected.offset) : target.position.slice();
        readyPose.rotation = projected ? playerRotation(projected.rotation) : target.rotation;
        return;
      }
      const response = 1 - Math.exp(-STEP_MS / 22);
      readyPose.position[0] += (target.position[0] - readyPose.position[0]) * response;
      readyPose.position[1] += (target.position[1] - readyPose.position[1]) * response;
      readyPose.position[2] += (target.position[2] - readyPose.position[2]) * response;
      readyPose.rotation = target.rotation;
    }

    function advanceOpponent() {
      const {position, velocity} = court;
      const from = otherPose.position;
      const chasing = state.phase === 'return' && position.z < (misread ? -.76 : -.42) && velocity.z < -.4;
      const striking = chasing && state.landed && position.z < -0.92;
      const lane = SERVES[state.index].position[0];
      const eta = chasing ? clamp((from[2] - position.z) / velocity.z, 0, 0.25) : 0;
      const x = chasing ? clamp(position.x + velocity.x * eta + misread, -0.81, 0.81) : lane;
      const y = chasing ? clamp(position.y + velocity.y * eta - GRAVITY * eta * eta / 2, 0.095, 0.51) : HOME_Y;
      const z = striking ? OPPONENT_REACH_Z : OPPONENT_HOME_Z;
      const to = [from[0] + clamp(x - from[0], -1.55 * DT, 1.55 * DT),
        from[1] + clamp(y - from[1], -2.1 * DT, 2.1 * DT),
        from[2] + clamp(z - from[2], -1.0 * DT, 1.0 * DT)];
      otherPose.position = to;
      return striking ? {from, to, rotation: IDENTITY} : null;
    }

    function arrival() {
      replay.restore(court.snapshot());
      let time = 0;
      while (replay.position.z < CONTACT_Z && replay.position.y > -0.3 && replay.velocity.z > 0 && time < 1500) {
        replay.step(DT);
        time += STEP_MS;
      }
      return replay.position.z >= CONTACT_Z ? {time, position: replay.position.toArray()} : null;
    }

    function remember(time) {
      history.push({time, ball: court.snapshot(), landed: state.landed,
        pose: {position: readyPose.position.slice(), rotation: readyPose.rotation}});
      while (history.length > 1 && history[0].time < time - strokeAgeMs - SWING_LEAD_MS - 22) history.shift();
    }

    function atTime(time) {
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].time <= time) return history[i];
      }
      return history[0];
    }

    function beginLeg(phase, time) {
      trail.length = 0;
      state.phase = phase;
      state.legAt = time;
      // Roll once per outgoing hit. The opponent can read the wrong lane,
      // but its blade still collides normally and the ball must land in bounds.
      fire = phase === 'return' && state.rally > FIRE_AFTER &&
        -court.velocity.z >= FIRE_SPEED && Math.random() < FIRE_CHANCE;
      misread = 0;
      if (fire && Math.random() < MISREAD_CHANCE) {
        const lane = court.position.x + court.velocity.x * .5;
        misread = lane >= 0 ? -.46 : .46;
      }
      state.landed = false;
      state.net = false;
      state.loss = null;
      history.length = 0;
      timingBall = timingStroke = null;
      assistReceive = assistStroke = null;
      receiveSide = '';
      receivePoint = null;
      if (phase === 'flight' && !pointer) {
        const receive = arrival();
        state.idealAt = receive ? time + receive.time : null;
        if (guided && receive) receivePoint = receive.position;
        if (timingTraining && receive) {
          const [x, y] = receive.position;
          if (beginner) receiveSide = x < -.12 ? 'left' : x > .12 ? 'right' : 'center';
          target = {position: [x, y, HOME_Z], rotation: playerRotation()};
        }
      } else state.idealAt = null;
    }

    function startServe(time) {
      court.restore(SERVES[state.index]);
      onContact('opponent', .55, court.position.x);
      state.serveAt = time;
      state.rally = 0;
      state.contact = null;
      visualImpact = null;
      state.bounce = null;
      state.winner = '';
      state.feedback = '';
      strokeFeedback = null;
      trail.length = 0;
      beginLeg('flight', time);
      if (!timingTraining) remember(time);
    }

    function noteReach(swing, before, after) {
      const near = swing.pose.position[2] + COURT.radius + COURT.bladeHalfHeight;
      const far = swing.pose.position[2] - swing.reach - COURT.radius - COURT.bladeHalfHeight;
      swing.reached ||= Math.min(before, after) <= near && Math.max(before, after) >= far;
      swing.behind = after > near;
    }

    function hit(swing, contact, time, historical) {
      const impact = Math.round(contact.impact * 100) / 100;
      strokeOutcome(swing.result, '击中');
      visualImpact = {position: viewPosition(contact.position), time: state.clock};
      swing.result.contact = state.contact = {surface: '拍面',
        positionMeters: contact.position.map(value => Math.round(value * 1000) / 1000),
        relativeSpeedMps: impact, afterServeMs: Math.round(time - state.serveAt), historical};
      pending = null;
      state.rally++;
      beginLeg('return', time);
      onContact('paddle', Math.min(1, impact / 8), contact.position[0]);
    }

    function strokeOutcome(result, outcome) {
      result.outcome = outcome;
      strokeFeedback = {outcome, until: state.clock + 1000};
    }

    function miss(swing) {
      strokeOutcome(swing.result, swing.reached ? '拍面未碰到球' : swing.behind ? '过晚' : '过早');
      pending = null;
    }

    function returnOnTime(result) {
      const {time, ball} = timingBall;
      // Apply a late-delivered swing at the same receive point as a queued swing.
      if (time < state.clock) {
        court.restore(ball);
        trail.length = 0;
        if (state.bounce?.time > time) state.bounce = null;
      }
      const side = beginner ? (receiveSide === 'left' ? 1 : receiveSide === 'right' ? -1 : 0) : 0;
      animation = {start: time, end: time + SWING_MS, reach: 0.19, side,
        pose: {position: [ball.position[0] - side * .065, ball.position[1], HOME_Z], rotation: playerRotation()}};
      strokeOutcome(result, '击中');
      arcadeReturn(-1, 0, time, court.velocity.length());
      for (let step = time; step + STEP_MS / 2 < state.clock && state.phase === 'return'; step += STEP_MS) {
        playStep(step, true);
      }
    }

    function timeStroke(peak) {
      const result = {drill: beginner ? '新手训练' : '时机训练', outcome: '来球间隔', timingMs: null};
      if (state.phase !== 'flight' || state.idealAt === null) return result;
      if (timingStroke) { result.outcome = '本球已挥拍'; return result; }
      const delta = peak - state.idealAt;
      result.timingMs = Math.round(delta);
      if (delta < -timingWindow) strokeOutcome(result, '过早');
      else if (delta > timingWindow) strokeOutcome(result, '过晚');
      else if (timingBall) returnOnTime(result);
      else if (state.loss) strokeOutcome(result, '未到接球区');
      else {
        result.outcome = '判定中';
        timingStroke = result;
      }
      return result;
    }

    function applyAssistedReturn(attempt) {
      const {time, ball} = assistReceive;
      const {result, x, y, power, direction, faceZ, rotation} = attempt;
      result.timingMs = Math.round(attempt.peak - time);
      if (result.timingMs < -assistWindow || result.timingMs > assistWindow) {
        strokeOutcome(result, result.timingMs < 0 ? '过早' : '过晚');
        assistStroke = null;
        return;
      }
      const [bx, by, bz] = ball.position;
      const [px,py] = guided ? limitGuided(guide([x,y,HOME_Z],ball.position,GUIDE_SHARE)) : [x,y];
      const edgeOn = Math.abs(faceZ) < (guided ? .055 : .18);
      if (edgeOn || Math.hypot((bx-px)/ASSIST_X_METERS,(by-py)/ASSIST_Y_METERS) > 1) {
        strokeOutcome(result, edgeOn ? '拍面太侧' : '拍面未碰到球');
        assistStroke = null;
        return;
      }
      // A real swing earned contact. Only then restore to the receive plane
      // and put pace/direction from the player's stroke into the existing court.
      const destination = clamp(bx * 0.26 + direction * (guided ? .48 : .82), -0.68, 0.68);
      const speed = 4.15 + 3 * power;
      // Faster drives land deeper. Keep the arc clear of the net even on low contacts.
      const depth = .68 + .38 * power;
      const flight = Math.expm1(.075 * (bz + depth)) / (.075 * speed);
      const netTime = Math.expm1(.075 * bz) / (.075 * speed);
      const clearance = COURT.netHeight + COURT.radius + .035;
      const lift = Math.max(GRAVITY * flight / 2 + (COURT.radius - by) / flight,
        GRAVITY * netTime / 2 + (clearance - by) / netTime);
      court.restore({position: ball.position, velocity: [(destination - bx) / flight, lift, -speed], spin: [0, 0, 0]});
      trail.length = 0;
      if (state.bounce?.time > time) state.bounce = null;
      animation = {start: state.clock, end: state.clock + SWING_MS, reach: 0.11 + 0.06 * power,
        pose: {position: guided ? [bx+(px-bx)*.25,by+(py-by)*.25,bz+.045] : readyPose.position.slice(), rotation},
        guided};
      hit({result}, {position: ball.position, impact: Math.hypot(...ball.velocity) + 2 * power}, time, time < state.clock - STEP_MS);
      // Replay only actual elapsed time; never move the live paddle retroactively.
      for (let step=time; step+STEP_MS/2<state.clock && state.phase==='return'; step+=STEP_MS) playStep(step,true);
    }

    function returnPower(stroke) {
      const swing = Number.isFinite(stroke.power) ? clamp(stroke.power, 0, 1) : .5;
      if (!Number.isFinite(stroke.accelerationG)) return swing;
      // Keep the slow end responsive while leaving room for hard drives.
      const acceleration = clamp((stroke.accelerationG - .14) / (3 - .14), 0, 1);
      return .55 * swing + .45 * acceleration;
    }

    function assistedStroke(stroke, peak) {
      const result = {drill: '半辅助对打', outcome: '来球间隔', timingMs: null};
      const native = nativePaddlePosition(stroke.nativeOffsetM);
      const hand = native ? assistAim(native) : guided && stroke.offset ? paddlePosition(stroke.offset) : null;
      if (state.phase !== 'flight' || !hand || state.idealAt === null) return result;
      const matrix = stroke.rotation;
      if (!Array.isArray(matrix) || !matrix.every(row=>Array.isArray(row) && row.length===3 && row.every(Number.isFinite)) || matrix.length!==3) return result;
      const receiveTime = assistReceive?.time ?? state.idealAt;
      result.timingMs = Math.round(peak - receiveTime);
      if (result.timingMs < -assistWindow) { strokeOutcome(result, '过早'); return result; }
      if (result.timingMs > assistWindow) { strokeOutcome(result, '过晚'); return result; }
      if (assistStroke) { result.outcome = '判定中'; return result; }
      const [x,y] = hand;
      const faceZ = matrix[2][2];
      assistStroke = {result, peak, x, y, faceZ, direction: clamp(-Math.sign(faceZ) * matrix[0][2], -1, 1),
        rotation: playerRotation(matrix), power: returnPower(stroke)};
      if (assistReceive) applyAssistedReturn(assistStroke);
      else result.outcome = '判定中';
      return result;
    }

    function swingWithResult(stroke = {}) {
      const age = clamp(stroke.ageMs || 0, 0, strokeAgeMs);
      const peak = state.clock - age;
      if (timingTraining) return timeStroke(peak);
      if (assist && sensorAiming && !pointer) return assistedStroke(stroke, peak);
      if (state.phase !== 'flight' || pending || !history.length) {
        return {drill: '对拉', outcome: pending ? '判定中' : '来球间隔', timingMs: null};
      }
      const poseAtPeak = atTime(peak).pose;
      const power = clamp(stroke.power ?? 0.5, 0, 1);
      const start = peak - SWING_LEAD_MS;
      const result = {drill: '对拉', outcome: '判定中',
        timingMs: state.idealAt === null ? null : Math.round(peak - state.idealAt)};
      const swing = {start, end: start + SWING_MS, reach: stroke.nativeOffsetM ? 0.08 + 0.06 * power : 0.21 + 0.23 * power, result,
        pose: {position: nativePaddlePosition(stroke.nativeOffsetM) || (stroke.offset ? paddlePosition(stroke.offset) : poseAtPeak.position),
          rotation: stroke.rotation ? playerRotation(stroke.rotation) : poseAtPeak.rotation},
        reached: false, behind: false};
      // Collision can rewind to the BLE peak; the visible paddle must keep tracking live aim.
      pending = swing;

      // BLE can report the peak after the contact. Recheck the elapsed steps with the original pose.
      const snapshot = atTime(start);
      replay.restore(snapshot.ball);
      let landed = snapshot.landed;
      for (let time = snapshot.time; time + STEP_MS / 2 < state.clock; time += STEP_MS) {
        const before = replay.position.z;
        const valid = !state.loss || time < state.loss.time;
        const motion = valid && landed ? swingDuring(swing, time) : null;
        const contacts = replay.step(DT, motion);
        const impactIndex = contacts.findIndex(contact => contact.surface === 'paddle');
        if (motion) noteReach(swing, before, replay.position.z);
        if (impactIndex >= 0) {
          const impact = contacts[impactIndex];
          court.restore(replay.snapshot());
          trail.length = 0;
          if (state.bounce && state.bounce.time > time + impact.at) state.bounce = null;
          hit(swing, impact, time + impact.at, true);
          handleContacts(contacts.slice(impactIndex + 1), time, true);
            for (let step = time + STEP_MS; step + STEP_MS / 2 < state.clock &&
              (state.phase === 'flight' || state.phase === 'return'); step += STEP_MS) {
            playStep(step, true);
          }
          return result;
        }
        landed ||= contacts.some(contact => contact.surface === 'table' && contact.position[2] >= 0);
      }
      if (state.clock >= swing.end) miss(swing);
      return result;
    }

    function swing(stroke) { return swingWithResult(stroke).outcome === '击中'; }

    function interruptSwing() {
      if (pending) pending.result.outcome = '判定中断';
      if (timingStroke) timingStroke.outcome = '判定中断';
      if (assistStroke) assistStroke.result.outcome = '判定中断';
      assistReceive = assistStroke = null;
      pending = timingStroke = strokeFeedback = null;
      animation = null;
    }

    function settle(winner, reason, time) {
      if (state.loss) return;
      state.loss = {winner, reason, time};
    }

    function award(time) {
      const {winner, reason} = state.loss;
      if (pending) miss(pending);
      if (timingStroke) strokeOutcome(timingStroke, '未到接球区');
      if (assistStroke) strokeOutcome(assistStroke.result, '未到接球区');
      assistReceive = assistStroke = null;
      timingBall = timingStroke = null;
      if (!freePlay) state[winner]++;
      state.winner = winner;
      state.feedback = reason;
      receivePoint = null;
      state.phase = state[winner] >= WIN_SCORE ? 'finished' : 'result';
      state.pointAt = time;
      state.next = time + 1000;
      state.index = (state.index + 1) % SERVES.length;
      history.length = 0;
    }

    function handleContacts(contacts, time, historical) {
      for (const contact of contacts) {
        if (state.loss) break;
        const at = time + contact.at;
        const receiving = state.phase === 'flight' ? 'player' : 'opponent';
        const sending = receiving === 'player' ? 'opponent' : 'player';
        if (contact.surface === 'table' || contact.surface === 'table-edge') {
          if (!historical) onContact('table', Math.min(1, contact.impact / 4), contact.position[0]);
          if (contact.surface === 'table-edge') continue;
          state.bounce = {position: viewPosition(contact.position), time: at};
          const onPlayerSide = contact.position[2] >= 0;
          if (state.landed) settle(sending, '两跳', at);
          else if (onPlayerSide === (receiving === 'player')) state.landed = true;
          else settle(receiving, state.net ? '回球下网' : '未落对方球台', at);
        } else if (contact.surface === 'net') {
          state.net = true;
          if (!historical) onContact('net', Math.min(1, contact.impact / 4), contact.position[0]);
        } else if (contact.surface === 'paddle') {
          hit(pending, contact, at, historical);
        } else if (contact.surface === 'opponent') {
          const lane = RETURN_TARGETS[(state.index + Math.floor(state.rally / 2)) % RETURN_TARGETS.length];
          arcadeReturn(1, lane, at, contact.impact, historical);
        }
      }
    }

    function playStep(time, historical = false) {
      const end = time + STEP_MS;
      const before = court.position.z;
      const motion = state.landed && !state.loss ? swingDuring(pending, time) : null;
      const contacts = court.step(DT, motion, advanceOpponent());
      if (motion) noteReach(pending, before, court.position.z);
      handleContacts(contacts, time, historical);
      if (pending && end >= pending.end) miss(pending);
      const crossing = state.phase === 'flight' && state.landed && !state.loss &&
        court.velocity.z > 0 && before < CONTACT_Z && court.position.z >= CONTACT_Z;
      if (timingTraining && crossing) {
        timingBall = {time: end, ball: court.snapshot()};
        if (timingStroke) returnOnTime(timingStroke);
      }
      if (assist && sensorAiming && !pointer && crossing) {
        assistReceive = {time: end, ball: court.snapshot()};
        if (assistStroke) {
          applyAssistedReturn(assistStroke);
          if (state.phase !== 'flight') return;
        }
      }
      if (pointer && crossing) {
        // Screen controls get the reference game's wider contact zone instead of the physical blade.
        const {x, y} = court.position;
        const [paddleX, paddleY] = readyPose.position;
        const offset = (x - paddleX) / 0.20;
        if (Math.hypot(offset, (y - paddleY) / 0.22) <= 1) {
          animation = {start: time, end: time + SWING_MS, reach: 0.19,
            pose: {position: readyPose.position.slice(), rotation: readyPose.rotation}};
          arcadeReturn(-1, clamp(offset * 0.76, -0.72, 0.72), end, court.velocity.length());
        }
      }

      const {x, y, z} = court.position;
      const out = Math.abs(x) > 1.85 || Math.abs(z) > 2.26 || y < -0.39 || end - state.legAt > 2600;
      if (out) {
        const receiving = state.phase === 'flight' ? 'player' : 'opponent';
        const sending = receiving === 'player' ? 'opponent' : 'player';
        settle(state.landed ? sending : receiving, state.landed ? '漏接' : state.net ? '回球下网' : '出界', end);
      }
      const holding = !pointer && state.phase === 'flight' && state.landed && state.loss &&
        (timingTraining ? timingBall && end < timingBall.time + timingWindow + strokeAgeMs :
          guided && assistReceive ? end < assistReceive.time + assistWindow + strokeAgeMs :
          pending || end < state.loss.time + strokeAgeMs);
      if (state.loss && !holding) award(end);
      if (!timingTraining && !pointer && state.phase === 'flight') remember(end);
      if (!trail.length || end - trail[trail.length - 1].time >= 12) {
        trail.push({position: viewPosition([x, y, z]), time: end});
      }
      while (trail.length && end - trail[0].time > 105) trail.shift();
    }

    function tick(ms, now) {
      if (state.phase === 'finished') return;
      elapsed += clamp(ms || 0, 0, 80);
      const projected = target.predict?.(now);
      while (elapsed >= STEP_MS) {
        elapsed -= STEP_MS;
        const time = state.clock;
        state.clock += STEP_MS;
        followAim(projected);
        if (state.phase === 'flight' || state.phase === 'return') playStep(time);
        else if (state.phase !== 'finished') {
          advanceOpponent();
          if (state.clock >= state.next) startServe(state.clock);
        }
      }
    }

    function visibleRacket() {
      if (!animation || animation.guided || state.clock < animation.start || state.clock >= animation.end + RECOVERY_MS) return readyPose;
      if (state.clock <= animation.end) return {position: swingPosition(animation, state.clock), rotation: animation.pose.rotation};
      const end = swingPosition(animation, animation.end);
      const fraction = smooth(clamp((state.clock - animation.end) / RECOVERY_MS, 0, 1));
      return {position: end.map((value, i) => value + (readyPose.position[i] - value) * fraction), rotation: readyPose.rotation};
    }

    function view() {
      const pose = visibleRacket();
      const inPlay = state.phase === 'flight' || state.phase === 'return';
      const ball = state.phase === 'waiting' ? viewPosition(SERVES[state.index].position) :
        inPlay ? viewPosition(court.position.toArray()) : null;
      const bounceAge = state.bounce ? state.clock - state.bounce.time : Infinity;
      return {phase: state.phase, freePlay, fire: inPlay && fire, clock: state.clock, speed: court.velocity.length(), ball, trail: inPlay ? trail : [],
        racket: bladeOutline(pose.position, pose.rotation), opponent: bladeOutline(otherPose.position, otherPose.rotation),
        impact: visualImpact && inPlay && state.clock - visualImpact.time < 205
          ? {position: visualImpact.position, progress: Math.max(0, state.clock - visualImpact.time) / 205} : null,
        bounce: bounceAge < 190 ? {time: state.bounce.time, position: state.bounce.position, progress: bounceAge / 190} : null,
        player: state.player, opponentScore: state.opponent, rally: state.rally, winner: state.winner,
        pointAge: state.clock - state.pointAt, feedback: state.feedback, contact: state.contact,
        guided: guided && sensorAiming && !pointer,
        swingCue: guided && sensorAiming && !pointer && !!receivePoint && !assistStroke &&
          state.idealAt-state.clock < 260 && state.clock-state.idealAt < assistWindow,
        timingTraining, beginner, receiveSide, strokeFeedback: strokeFeedback?.until > state.clock ? strokeFeedback.outcome : '',
        countdown: state.phase === 'waiting' ? Math.ceil((state.next - state.clock) / 1000) : 0,
        aimDepth: (COURT.halfLength - (assist && sensorAiming ? CONTACT_Z : HOME_Z)) / (2 * COURT.halfLength)};
    }

    return {aim, pointAt, swing, swingWithResult, interruptSwing, tick, view};
  }

  return {createGame};
});

