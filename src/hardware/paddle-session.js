(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./wt9011dcl'));
  else root.createPaddleSession = make(root.PingpongSensor);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (sensor) {
  'use strict';

  const steps = ['静止', ...sensor.WARMUP_ACTIONS];
  const stepMs = 4000;
  const duration = steps.length * stepMs;
  const lastCheckKey = 'pingpong.last-motion-check.v1';
  const profileKey = id => 'pingpong.paddle-calibration.' + id;
  const bindingKey = id => 'pingpong.paddle-binding.' + id;
  const nameKey = name => 'pingpong.paddle-name.' + name;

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

  function evaluate(record, calibration) {
    const track = sensor.isCalibration(calibration) ? sensor.createPaddleControl(calibration) : null;
    const phases = steps.map(() => ({count: 0, peak: 0, detected: [], gap: false}));
    let centeredAt = Infinity;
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
    for (const row of record.frames) {
      const time = row[0];
      markGap(time);
      const motion = sensor.decodeMotion(Uint8Array.from(row.slice(1)), sensor.DEFAULT_MODE);
      const phase = phases[Math.floor(time / stepMs)];
      if (phase) {
        phase.count++;
        const {x, y, z} = motion.angularVelocityDps;
        phase.peak = Math.max(phase.peak, Math.hypot(x, y, z));
      }
      if (!track) continue;
      const result = track(motion, time);
      if (!result.warmup && centeredAt === Infinity) centeredAt = time;
      if (result.stroke) {
        const atPeak = phases[Math.floor((time - result.stroke.ageMs) / stepMs)];
        if (atPeak) atPeak.detected.push(result.stroke.action);
      }
    }
    markGap(duration);
    const frames = record.frames;
    const span = frames[frames.length - 1][0] - frames[0][0];
    const hz = span > 0 ? ((frames.length - 1) * 1000 / span).toFixed(1) : '—';
    const lines = phases.map((phase, i) => {
      let outcome;
      if (phase.count < 2 || phase.gap) outcome = '数据不完整';
      else if (!track) outcome = '峰值 ' + Math.round(phase.peak) + ' °/s';
      else if (centeredAt >= (i + 1) * stepMs) outcome = '球拍尚未归中';
      else if (i === 0) outcome = '误触 ' + phase.detected.length + ' 次';
      else if (!phase.detected.length) outcome = '未识别';
      else if (phase.detected.length > 1) outcome = '触发 ' + phase.detected.length + ' 次';
      else outcome = phase.detected[0] === steps[i] ? '识别正确' : '识别为' + phase.detected[0];
      return steps[i] + '　' + outcome;
    });
    return {title: '动作自检结果', detail: record.name + ' · ' + frames.length + ' 帧 · ' + hz + ' Hz', lines,
      hint: track ? '按每项做一次判读，结果仅保存在本机' : '完成这支球拍的校准后，可回放这段记录检查识别结果'};
  }

  return function createSession(storage) {
    function read(key) {
      try { return JSON.parse(storage.get(key)); } catch (_) { return null; }
    }
    function write(key, value) {
      try { storage.set(key, JSON.stringify(value)); return true; } catch (_) { return false; }
    }
    function boundProfile(id) {
      const binding = read(bindingKey(id));
      return typeof binding === 'string' && binding ? binding : id;
    }

    let lastCheck = read(lastCheckKey);
    if (!validRecording(lastCheck)) lastCheck = null;
    let lastCheckProfile = lastCheck && boundProfile(lastCheck.deviceId);
    let deviceId = null, profileId = null, name = '', calibration = null, tracker = null;
    let sameName = null;
    let online = false, playing = false, replacing = false;
    let capture = null, panel = null, showingReport = false, notice = '';

    function resetTracker(saved) {
      tracker = sensor.createPaddleControl(saved);
      playing = false;
      panel = {title: '球拍归中', detail: saved ? '已载入动作校准，朝向球台中央持稳半秒' : '朝向球台中央，持稳半秒'};
    }

    function select(id, deviceName) {
      if (id === deviceId) return;
      deviceId = id;
      name = deviceName || '蓝牙球拍';
      profileId = boundProfile(id);
      const saved = read(profileKey(profileId));
      calibration = sensor.isCalibration(saved) ? saved : null;
      sameName = null;
      if (!calibration && deviceName) {
        // A browser can issue a new opaque ID. A matching broadcast name alone is ambiguous.
        const priorId = read(nameKey(name));
        const prior = typeof priorId === 'string' && priorId !== profileId && read(profileKey(priorId));
        if (sensor.isCalibration(prior)) sameName = {profileId: priorId, calibration: prior};
      }
      notice = calibration ? '已复用这支球拍的校准' : '';
      replacing = false;
      showingReport = false;
      capture = null;
      online = false;
      resetTracker(calibration);
      panel = null;
    }

    function offline(keepProgress) {
      online = playing = false;
      if (capture) {
        capture = null;
        showingReport = true;
        panel = {title: '自检已中断', detail: '连接中断后可重新开始自检'};
      } else if (!showingReport) panel = null;
      if (!keepProgress) {
        deviceId = profileId = null;
        calibration = tracker = sameName = null;
        replacing = false;
      }
    }

    function actions() {
      const canReplay = lastCheck && (!online || profileId === lastCheckProfile);
      return {
        calibrate: online && !capture && !showingReport ? (replacing ? '取消校准' : '重新校准') : '',
        check: showingReport ? '关闭结果' : capture ? '取消自检' : online ? '动作自检' : '',
        reuse: online && sameName && !capture && !showingReport ? '沿用同名校准' : '',
        replay: canReplay && !capture && !showingReport ? '回放上次自检' : ''
      };
    }

    function showResult(record) {
      const saved = profileId === lastCheckProfile && calibration ? calibration : read(profileKey(lastCheckProfile));
      showingReport = true;
      playing = false;
      panel = evaluate(record, saved);
    }

    function act(action) {
      if (!actions()[action]) return;
      playing = false;
      if (action === 'calibrate') {
        if (replacing) {
          replacing = false;
          resetTracker(calibration);
          notice = '已恢复上次校准';
        } else {
          replacing = !!calibration;
          notice = '';
          resetTracker(null);
        }
      } else if (action === 'reuse') {
        profileId = sameName.profileId;
        if (lastCheckProfile === deviceId) lastCheckProfile = profileId;
        calibration = sameName.calibration;
        sameName = null;
        const stored = write(bindingKey(deviceId), profileId);
        notice = stored ? '已沿用这支球拍的校准' : '本次已沿用校准，本机存储不可用';
        resetTracker(calibration);
      } else if (action === 'replay') {
        showResult(lastCheck);
      } else if (capture || showingReport) {
        capture = null;
        showingReport = false;
        panel = null;
      } else {
        capture = {start: null, record: {version: 1, deviceId: profileId, name, frames: []}};
        panel = {title: '动作自检 1 / 5 · 静止', detail: '朝向球台中央，持稳 4 秒', hint: '自检时暂停发球'};
      }
    }

    function recordFrame(motion, now, packet) {
      if (capture.start === null) capture.start = now;
      const elapsed = Math.round(now - capture.start);
      const record = capture.record;
      if (elapsed >= duration + sensor.MAX_STROKE_AGE_MS) {
        capture = null;
        lastCheck = record;
        lastCheckProfile = profileId;
        const stored = write(lastCheckKey, record);
        showResult(record);
        if (!stored) panel.hint = '本次记录仅可在当前会话回放，本机存储不可用';
        return;
      }
      if (elapsed < 0 || record.frames.length >= 5000 ||
          (record.frames.length && elapsed < record.frames[record.frames.length - 1][0])) {
        capture = null;
        showingReport = true;
        panel = {title: '自检已中断', detail: '采样时钟或帧数异常，请重新测试'};
        return;
      }
      record.frames.push([elapsed, ...packetBytes(packet)]);
      const index = Math.min(steps.length - 1, Math.floor(elapsed / stepMs));
      const remaining = Math.max(0, Math.ceil(((index + 1) * stepMs - elapsed) / 1000));
      const {x, y, z} = motion.angularVelocityDps;
      const hz = elapsed ? ((record.frames.length - 1) * 1000 / elapsed).toFixed(1) : '—';
      panel = {title: '动作自检 ' + (index + 1) + ' / 5 · ' + steps[index],
        detail: (index ? '按平时力度做一次，收拍停住' : '朝向球台中央，保持静止') + ' · ' + remaining + ' 秒',
        meter: '收包 ' + hz + ' Hz　角速度 ' + Math.round(Math.hypot(x, y, z)) + ' °/s',
        hint: '自检时暂停发球'};
    }

    function receive(motion, now, packet) {
      if (!tracker) return null;
      online = true;
      if (capture) { recordFrame(motion, now, packet); return null; }
      if (showingReport) return null;
      const result = tracker(motion, now);
      panel = result.warmup || null;
      playing = !panel;
      if (result.calibration) {
        calibration = result.calibration;
        sameName = null;
        replacing = false;
        const stored = write(profileKey(profileId), calibration);
        if (stored) write(nameKey(name), profileId);
        notice = stored ? '已保存这支球拍的校准' : '校准仅在本次会话有效，本机存储不可用';
      }
      return result;
    }

    return {select, offline, actions, act, receive,
      get ready() { return playing; }, get panel() { return panel; }, get notice() { return notice; }};
  };
});
