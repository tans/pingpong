(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./wt9011dcl'));
  else root.createPaddleSession = make(root.PingpongSensor);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (sensor) {
  'use strict';

  const steps = ['静止', ...sensor.STROKE_ACTIONS];
  const stepMs = 4000;
  const duration = steps.length * stepMs;
  const lastCheckKey = 'pingpong.last-motion-check.v1';

  // Store the notification bytes and original host timing. Replay goes through the game decoder.
  function packetBytes(packet) {
    return ArrayBuffer.isView(packet)
      ? new Uint8Array(packet.buffer, packet.byteOffset, packet.byteLength)
      : new Uint8Array(packet);
  }

  function validRecording(record) {
    if (!record || record.version !== 1 || typeof record.deviceId !== 'string' || !record.deviceId ||
        typeof record.name !== 'string' || !Array.isArray(record.frames) ||
        !record.frames.length || record.frames.length > 5000) return false;
    let previous = -1;
    return record.frames.every(row => {
      if (!Array.isArray(row) || row.length !== 21 || !Number.isInteger(row[0]) || row[0] < 0 ||
          row[0] < previous || row[0] > duration + sensor.MAX_STROKE_AGE_MS ||
          row[1] !== 0x55 || row[2] !== 0x61) return false;
      previous = row[0];
      return row.slice(1).every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255);
    });
  }

  function evaluate(record) {
    const track = sensor.createPaddleControl();
    if (sensor.validCenter(record.calibration)) track.center(record.calibration);
    const phases = steps.map(expected => ({expected, count: 0, detected: [], gap: false}));
    let previous = 0;
    function markGap(end) {
      // A half-second gap can hide an entire real swing; flag the affected window.
      if (end - previous > 500) {
        for (let i = Math.floor(previous / stepMs); i <= Math.floor(end / stepMs) && i < phases.length; i++) {
          phases[i].gap = true;
        }
      }
      previous = end;
    }
    for (const [index, row] of record.frames.entries()) {
      const time = row[0];
      markGap(time);
      const motion = sensor.decodeMotion(Uint8Array.from(row.slice(1)), sensor.DEFAULT_MODE);
      const attitude = record.attitudes?.[index];
      if (Array.isArray(attitude?.packet)) motion.quaternion = sensor.decodeQuaternion(Uint8Array.from(attitude.packet));
      const phase = phases[Math.floor(time / stepMs)];
      if (phase) phase.count++;
      const result = track(motion, time);
      if (result.stroke) {
        const atPeak = phases[Math.floor((time - result.stroke.ageMs) / stepMs)];
        if (atPeak) atPeak.detected.push({...result.stroke, triggerMs: time});
      }
    }
    markGap(duration);
    const frames = record.frames;
    const span = frames.length > 1 ? frames[frames.length - 1][0] - frames[0][0] : 0;
    const hz = span > 0 ? ((frames.length - 1) * 1000 / span).toFixed(1) : '—';
    const lines = phases.map((phase, i) => {
      phase.recognitionActive = phase.count > 0;
      let outcome;
      if (phase.count < 2 || phase.gap) outcome = '数据不完整';
      else if (i === 0) outcome = '误触 ' + phase.detected.length + ' 次';
      else if (!phase.detected.length) outcome = '未识别';
      else if (phase.detected.length > 1) outcome = '触发 ' + phase.detected.length + ' 次';
      else outcome = '已触发挥拍';
      return steps[i] + '　' + outcome;
    });
    return {phases, panel: {title: '动作自检结果', detail: record.name + ' · ' + frames.length + ' 帧 · ' + hz + ' Hz', lines,
      hint: '按每项做一次判读，结果仅保存在本机'}};
  }

  return function createSession(storage, recorder) {
    function read(key) {
      try { return JSON.parse(storage.get(key)); } catch (_) { return null; }
    }
    function write(key, value) {
      try { storage.set(key, JSON.stringify(value)); return true; } catch (_) { return false; }
    }

    const centerKey = () => 'pingpong.paddle-center.v1.' + encodeURIComponent(deviceId);
    let lastCheck = read(lastCheckKey);
    if (!validRecording(lastCheck)) lastCheck = null;
    let deviceId = null, name = '', tracker = null;
    let online = false, playing = false;
    let capture = null, panel = null, showingReport = false;
    let centering = null, centeredMotion = null, centerTimer, centerNotice = '', noticeUntil = 0;
    let auto = null;
    const newAuto = () => ({first:null,last:null,count:0,opening:[]});

    function endCenter(message, continuePlaying = online) {
      clearTimeout(centerTimer);
      centerTimer = undefined;
      centering = null;
      panel = null;
      playing = continuePlaying;
      centerNotice = message;
      noticeUntil = Date.now() + 3500;
    }

    function centerFrame(motion, now, automatic = false) {
      const c = automatic ? auto : centering;
      if (automatic) {
        c.since ??= now;
        if (now-c.since>2300) {auto=null;return;}
        if (c.opening) {
          if (now-c.since<1000) c.opening.push({...motion,t:now-c.since});
          else {
            // A moving start has no reliable single neutral frame.
            tracker.alignOpening(c.opening);
            c.opening=null;
          }
        }
      }
      const g = motion.angularVelocityDps, a = motion.accelerationG;
      const ready = sensor.canCenter(motion) && (!automatic ||
        (Math.hypot(g.x, g.y, g.z) < 12 && Math.abs(Math.hypot(a.x,a.y,a.z)-1) < .07));
      // Allow the player to lift the paddle during the countdown.
      if (!ready) {
        c.first = c.last = null; c.count = 0;
        return;
      }
      if (c.last === null || now < c.last || now - c.last > 270) {
        c.first = c.last = now; c.count = 1;
        c.rest=[{motion,now}];
        return;
      }
      if (now === c.last) return;
      c.last = now;
      c.rest.push({motion,now});
      if (++c.count < (automatic ? 4 : 3) || now - c.first < (automatic ? 240 : 160)) return;
      const next = {version: 1, recordedAt: Date.now(), eulerDeg: {...motion.eulerDeg}};
      if (motion.quaternion) next.quaternion = {...motion.quaternion};
      if (!sensor.validCenter(next)) delete next.quaternion;
      if (!sensor.validCenter(next)) {if (automatic) auto = newAuto(); else endCenter('未校正 · 姿态数据无效'); return;}
      centeredMotion = next;
      tracker.center(centeredMotion,c.rest.slice(0,automatic ? -1 : undefined));
      const saved = write(centerKey(), centeredMotion);
      auto = null;
      if (automatic) {
        centerNotice = saved ? '已自动对齐 · 本机记住这支拍' : '已自动对齐 · 仅本次有效';
        noticeUntil = Date.now() + 3500;
      } else endCenter(saved ? '校正完成 · 已本机保存' : '校正完成 · 仅本次有效');
    }

    function resetTracker() {
      tracker = sensor.createPaddleControl();
      if (centeredMotion) tracker.center(centeredMotion);
    }

    function select(id, deviceName) {
      if (id === deviceId) return;
      if (capture) interruptCapture('切换设备');
      recorder?.select(id, deviceName);
      if (centering) endCenter('', false);
      centeredMotion = null;
      centerNotice = '';
      deviceId = id;
      const saved = read(centerKey());
      if (sensor.validCenter(saved)) centeredMotion = saved;
      auto = centeredMotion ? null : newAuto();
      name = deviceName || '蓝牙球拍';
      resetTracker();
      online = playing = showingReport = false;
      panel = null;
    }

    function offline(keepProgress) {
      online = playing = false;
      auto = centeredMotion ? null : newAuto();
      if (centering) endCenter('校正中断 · 球拍已断开', false);
      recorder?.finish('连接结束');
      if (capture) {
        interruptCapture('自检连接中断');
        showingReport = true;
        panel = {title: '自检已中断', detail: '连接中断后可重新开始自检'};
      } else if (!showingReport) panel = null;
      if (keepProgress && tracker) resetTracker();
      else { deviceId = tracker = null; centeredMotion = null; }
    }

    function actions() {
      const canReplay = lastCheck && (!online || deviceId === lastCheck.deviceId);
      return {
        check: centering ? '' : showingReport ? '关闭结果' : capture ? '取消自检' : online ? '动作自检' : '',
        replay: canReplay && !capture && !showingReport && !centering ? '回放上次自检' : '',
        center: centering ? '取消校正' : online && !panel ? '校正拍面' : ''
      };
    }

    function showResult(record) {
      showingReport = true;
      playing = false;
      panel = evaluate(record).panel;
    }

    function concludeCapture(reachedMs, reason) {
      const {record} = capture;
      capture = null;
      const {panel, phases} = evaluate(record);
      recorder?.guided(record, phases, stepMs, reachedMs, reason);
      return panel;
    }

    function interruptCapture(reason) {
      const {frames} = capture.record;
      concludeCapture(frames.length ? frames[frames.length - 1][0] : 0, reason);
    }

    function act(action) {
      if (!actions()[action]) return;
      playing = false;
      if (action === 'center') {
        if (centering) { endCenter('已取消校正'); return; }
        recorder?.finish();
        auto = null;
        centering = {first: null, last: null, count: 0};
        panel = {title: '校正拍面', detail: '拍面竖直正对屏幕，拍柄朝下', hint: '持稳片刻，校正后自动继续'};
        centerTimer = setTimeout(() => endCenter('未校正 · 请竖直持拍并保持静止'), 3200);
        return;
      }
      if (action === 'replay') {
        recorder?.finish();
        showResult(lastCheck);
      } else if (capture || showingReport) {
        if (capture) interruptCapture('自检取消');
        showingReport = false;
        panel = null;
      } else {
        recorder?.finish();
        capture = {start: null, record: {version: 1, deviceId, name, at: Date.now(), calibration: centeredMotion, frames: [], attitudes: []}};
        panel = {title: '动作自检 1 / 5 · 静止', detail: '拍面正对屏幕，拍柄朝下，持稳 4 秒', hint: '自检时暂停发球'};
      }
    }

    function recordFrame(motion, now, packet) {
      if (capture.start === null) {
        capture.start = now;
        capture.record.at = Date.now();
      }
      const elapsed = Math.round(now - capture.start);
      const record = capture.record;
      if (elapsed >= duration + sensor.MAX_STROKE_AGE_MS) {
        panel = concludeCapture(duration, '');
        lastCheck = record;
        const stored = write(lastCheckKey, record);
        showingReport = true;
        if (!stored) panel.hint = '本次记录仅可在当前会话回放，本机存储不可用';
        return;
      }
      if (elapsed < 0 || record.frames.length >= 5000 ||
          (record.frames.length && elapsed < record.frames[record.frames.length - 1][0])) {
        interruptCapture('自检采样中断');
        showingReport = true;
        panel = {title: '自检已中断', detail: '采样时钟或帧数异常，请重新测试'};
        return;
      }
      if (motion.attitudeReply) {
        record.attitudes[record.frames.length] = {packet: [...motion.attitudeReply.packet], ageMs: motion.attitudeReply.ageMs};
      }
      record.frames.push([elapsed, ...packetBytes(packet)]);
      const index = Math.min(steps.length - 1, Math.floor(elapsed / stepMs));
      const remaining = Math.max(0, Math.ceil(((index + 1) * stepMs - elapsed) / 1000));
      const {x, y, z} = motion.angularVelocityDps;
      const hz = elapsed ? ((record.frames.length - 1) * 1000 / elapsed).toFixed(1) : '—';
      panel = {title: '动作自检 ' + (index + 1) + ' / 5 · ' + steps[index],
        detail: (index ? '按平时力度做一次，收拍停住' : '拍面正对屏幕，拍柄朝下，保持静止') + ' · ' + remaining + ' 秒',
        meter: '收包 ' + hz + ' Hz　角速度 ' + Math.round(Math.hypot(x, y, z)) + ' °/s',
        hint: '自检时暂停发球'};
    }

    function receive(motion, now, packet, onControl) {
      if (!tracker) return null;
      online = true;
      if (centering) { centerFrame(motion, now); return null; }
      if (capture) { recordFrame(motion, now, packet); return null; }
      if (showingReport) { recorder?.feed(motion, now, packet); return null; }
      if (auto) centerFrame(motion, now, true);
      const result = tracker(motion, now);
      playing = true;
      const game = onControl?.(result);
      recorder?.feed(motion, now, packet, {recognitionActive: true, calibration: centeredMotion, stroke: result.stroke, game});
      return result;
    }

    function resetTracking() {
      if (tracker) resetTracker();
      recorder?.finish();
    }

    return {select, offline, actions, act, receive, resetTracking,
      get ready() { return playing; }, get panel() { return panel; },
      get calibration() { return centeredMotion; },
      get centerNotice() { return Date.now() < noticeUntil && centerNotice ? centerNotice : online && auto ? '拍面正对屏幕、拍柄朝下，稳住即可自动对齐' : ''; }};
  };
});

