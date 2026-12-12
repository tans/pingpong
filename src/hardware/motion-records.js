(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./wt9011dcl'), require('./paddle-orientation'));
  else root.PingpongMotionRecords = make(root.PingpongSensor, root.PingpongOrientation);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (sensor, orientation) {
  'use strict';

  const TURN_DPS = 32;
  const MOVE_G = 0.2;
  const PRE_MS = 300;
  const QUIET_MS = 280;
  const GAP_MS = 450;
  const CLIP_MS = 3000;
  const FRAME_LIMIT = 5000;
  const bundleKind = 'pingpong-motion-records';
  const labels = ['静止', ...sensor.STROKE_ACTIONS, '翻面', '旋转', '平移', '其他'];

  function packetHex(packet) {
    const bytes = ArrayBuffer.isView(packet) ? new Uint8Array(packet.buffer, packet.byteOffset, packet.byteLength) : new Uint8Array(packet);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function bytesFromHex(hex) {
    return Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  }

  function frameRow(packet, time, reply) {
    const row = [time, packetHex(packet)];
    if (reply) row.push(packetHex(reply.packet), Math.round(reply.ageMs));
    return row;
  }

  function decodeFrame([time, packet, quaternionPacket]) {
    const motion = sensor.decodeMotion(bytesFromHex(packet), sensor.DEFAULT_MODE);
    if (quaternionPacket) motion.quaternion = sensor.decodeQuaternion(bytesFromHex(quaternionPacket));
    const turn = orientation.fromMotion(motion);
    return {time, motion, turn, ...movement(motion, turn)};
  }

  function movement(motion, turn = orientation.fromMotion(motion)) {
    const {x, y, z} = motion.angularVelocityDps;
    const a = motion.accelerationG;
    const world = orientation.apply(turn, [a.x, a.y, a.z]);
    const speed = Math.hypot(x, y, z);
    const linearG = Math.hypot(world[0], world[1], world[2] - 1);
    return {speed, linearG, active: speed >= TURN_DPS || linearG >= MOVE_G};
  }

  function eventAt(stroke, game, triggerMs) {
    const {action, ageMs, x, lift, power, rotation} = stroke;
    return {action, atMs: triggerMs - ageMs, triggerMs, x, lift, power, rotation, game: game || null};
  }

  function newRecord(device, source, fields) {
    return {id: String(fields.at).padStart(13, '0') + '-' + Math.random().toString(36).slice(2, 11),
      device, source, ...fields};
  }

  function createRecorder({source, save, onError, wallTime = Date.now}) {
    let device = null, clip = null, recent = [];
    let previousTime = null;

    function persist(records) {
      if (!records.length) return;
      try { Promise.resolve(save(records)).catch(error => onError?.(error)); }
      catch (error) { onError?.(error); }
    }

    function finish(reason = '') {
      if (!clip) { recent = []; previousTime = null; return; }
      const {firstTime, frames, events, at, type, expected, calibration, recognitionActive} = clip;
      const durationMs = frames[frames.length - 1][0] - firstTime;
      persist([newRecord(device, source, {at, type, expected, calibration, recognitionActive, reason, durationMs,
        frames: frames.map(([time, ...row]) => [time - firstTime, ...row]),
        events: events.map(event => ({...event, atMs: event.atMs - firstTime, triggerMs: event.triggerMs - firstTime}))})]);
      clip = null;
      recent = [];
      previousTime = null;
    }

    function select(id, name) {
      if (device?.id === id) return;
      finish('切换设备');
      device = {id, name: name || '蓝牙球拍'};
    }

    function feed(motion, time, packet, details = {}) {
      if (!device || !Number.isFinite(time)) return;
      if (previousTime !== null && (time < previousTime || time - previousTime > GAP_MS)) finish('采样间断');
      previousTime = time;
      const active = movement(motion).active || !!details.stroke;
      const row = frameRow(packet, Math.round(time), motion.attitudeReply);
      recent = recent.filter(frame => time - frame[0] <= PRE_MS);
      if (active && !clip) {
        const firstTime = recent[0]?.[0] ?? row[0];
        clip = {firstTime, at: Math.round(wallTime() - (time - firstTime)), type: 'motion',
          expected: details.expected || null, calibration: details.calibration || null,
          recognitionActive: !!details.recognitionActive, frames: recent.slice(), events: [],
          activeUntil: time};
      }
      if (clip) {
        clip.frames.push(row);
        if (active) {
          clip.activeUntil = time;
          if (details.recognitionActive) {
            clip.recognitionActive = true;
            clip.calibration ||= details.calibration;
          }
        }
        if (details.stroke) clip.events.push(eventAt(details.stroke, details.game, time));
        if (time - clip.activeUntil >= QUIET_MS) {
          finish();
        } else if (clip.frames.length >= FRAME_LIMIT || (time - clip.firstTime >= CLIP_MS &&
          !clip.events.some(event => event.game?.outcome === '判定中'))) {
          finish('连续运动分段');
        }
      }
      recent.push(row);
    }

    function guided(capture, phases, stepMs, reachedMs, reason) {
      if (!device) return;
      const rows = capture.frames.map(([time, ...bytes], index) => frameRow(bytes, time, capture.attitudes?.[index]));
      const records = [];
      for (const [index, phase] of phases.entries()) {
        const start = index * stepMs;
        if (start > reachedMs) break;
        const durationMs = Math.min(stepMs, reachedMs - start);
        const frames = rows.filter(row => row[0] >= start && row[0] < start + stepMs)
          .map(([time, ...row]) => [time - start, ...row]);
        records.push(newRecord(device, source, {type: 'check', at: capture.at + start, group: capture.at,
          durationMs, frames, reason: durationMs < stepMs ? reason : '', expected: phase.expected,
          calibration: capture.calibration, recognitionActive: phase.recognitionActive,
          events: phase.detected.map(stroke => eventAt(stroke, null, stroke.triggerMs - start))}));
      }
      persist(records);
    }

    return {select, feed, finish, guided};
  }

  function analyze(record) {
    const samples = record.frames.map(decodeFrame);
    let peak = null, linearPeak = 0, sweep = 0, flip = 0, activeFrames = 0, turnFrames = 0;
    let previous = null, gap = samples[0]?.time || 0;
    const normal = samples.length ? orientation.bladeNormal(samples[0].turn) : [];
    for (const sample of samples) {
      if (!peak || sample.speed > peak.speed) peak = sample;
      if (sample.active) activeFrames++;
      if (sample.speed >= TURN_DPS) turnFrames++;
      linearPeak = Math.max(linearPeak, sample.linearG);
      const face = orientation.bladeNormal(sample.turn);
      flip = Math.max(flip, angle(normal[0] * face[0] + normal[1] * face[1] + normal[2] * face[2]));
      if (previous) {
        const interval = sample.time - previous.time;
        gap = Math.max(gap, interval);
        if (interval <= GAP_MS && (sample.speed >= TURN_DPS || previous.speed >= TURN_DPS)) {
          sweep += interval * (sample.speed + previous.speed) / 2000;
        }
      }
      previous = sample;
    }
    gap = Math.max(gap, record.durationMs - (previous?.time || 0));
    const span = samples.length > 1 ? previous.time - samples[0].time : 0;
    const refs = compare(record.calibration, peak);
    const [nearest, next] = refs;
    const guess = turnFrames >= 2 && nearest && nearest.similarity >= .65 &&
      (!next || nearest.similarity - next.similarity >= .10) ? nearest.action : null;
    let estimate = '静止';
    if (!samples.length) estimate = '没有采到动作数据';
    else if (flip >= 130) estimate = '翻面';
    else if (turnFrames) estimate = guess ? '接近' + guess : '球拍转动';
    else if (activeFrames) estimate = '出现平移加速度';
    const reference = refs.find(item => item.action === (record.actual || record.expected)) || nearest;
    return {samples, peak, linearPeak, sweep, flip, estimate, guess, reference, activeFrames, gap,
      hz: span > 0 ? (samples.length - 1) * 1000 / span : null};
  }

  function angle(cosine) {
    return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI;
  }

  function compare(calibration, peak) {
    if (!peak?.speed || !sensor.isLegacyCalibration(calibration)) return [];
    const {x, y, z} = peak.motion.angularVelocityDps;
    return calibration.samples.map(sample => {
      const speed = Math.hypot(sample.x, sample.y, sample.z);
      const similarity = (x * sample.x + y * sample.y + z * sample.z) / (peak.speed * speed);
      return {action: sample.action, speed, difference: peak.speed - speed, similarity, directionDeg: angle(similarity)};
    }).sort((a, b) => b.similarity - a.similarity);
  }

  function differences(record, report) {
    const notes = [];
    const expected = record.actual || record.expected;
    const [event] = record.events;
    if (record.reason) notes.push(record.reason);
    if (!report.samples.length || report.gap > GAP_MS) notes.push('采样有缺口');
    else if (report.activeFrames === 1) notes.push('动作只采到 1 帧');
    if (record.actual && record.expected && record.actual !== record.expected) notes.push('实际动作与提示不同');
    if (expected === '静止') {
      if (event) notes.push('静止时段触发了挥拍');
      else if (report.activeFrames) notes.push('静止时段采到了运动');
    } else if (record.recognitionActive) {
      if (record.events.length > 1 && record.type === 'check') notes.push('本轮触发了 ' + record.events.length + ' 次');
      if (event && event.action !== '挥拍' && (record.actual || sensor.STROKE_ACTIONS.includes(expected)) && event.action !== expected) {
        notes.push('识别动作与' + (record.actual ? '实际动作' : '提示') + '不同');
      }
      if (!event && report.activeFrames) notes.push('采到动作，未触发');
      if (!report.activeFrames && expected && !event) notes.push('提示时段未采到明显动作');
    } else if (record.type === 'check') {
      if (!report.activeFrames && expected) notes.push('提示时段未采到明显动作');
      if (report.activeFrames) notes.push('当时未运行动作识别');
    }
    if (event && !expected) {
      if (report.estimate === '翻面') notes.push('采到翻面，识别为' + event.action);
      else if (report.guess && report.guess !== event.action) notes.push('数据接近' + report.guess + '，识别为' + event.action);
    }
    for (const {game} of record.events) {
      if (game && game.outcome !== '击中' && !notes.includes(game.outcome)) notes.push(game.outcome);
    }
    return notes;
  }

  function validRecord(value) {
    return value && typeof value.id === 'string' && /^\d{13}-[a-z0-9]+$/.test(value.id) &&
      Number.isSafeInteger(value.at) && value.at >= 0 && value.at < 10000000000000 &&
      typeof value.source === 'string' && typeof value.device?.name === 'string' &&
      Number.isFinite(value.durationMs) && value.durationMs >= 0 && value.durationMs <= 10000 &&
      Array.isArray(value.events) && value.events.every(event => typeof event?.action === 'string' && Number.isFinite(event.atMs) &&
        (!event.game || (typeof event.game.outcome === 'string' && typeof event.game.drill === 'string'))) &&
      Array.isArray(value.frames) && value.frames.length <= FRAME_LIMIT && value.frames.every((row, index) =>
        Array.isArray(row) && Number.isFinite(row[0]) && row[0] >= (index ? value.frames[index - 1][0] : 0) &&
        row[0] <= value.durationMs && typeof row[1] === 'string' && /^5561[\da-f]{36}$/.test(row[1]) &&
        (!row[2] || (typeof row[2] === 'string' && /^55715100[\da-f]{32}$/.test(row[2]))));
  }

  function bundle(records) { return {format: bundleKind, version: 1, records}; }
  function readBundle(value) {
    if (value?.format !== bundleKind || value.version !== 1 || !Array.isArray(value.records) || !value.records.every(validRecord)) {
      throw new Error('无法读取此动作记录文件');
    }
    return value.records;
  }

  return {createRecorder, analyze, differences, labels, bundle, readBundle};
});
