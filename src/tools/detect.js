'use strict';
(function () {
  const byId = id => document.getElementById(id);
  const axes = ['x', 'y', 'z'];
  const readings = Array.from(document.querySelectorAll('[data-reading]'));
  const linkStatus = byId('ble-status');
  const rate = byId('rate');
  const gravity = byId('gravity');
  const goodCount = byId('good-frames');
  const otherCount = byId('other-frames');
  const attitudeCount = byId('attitude-packets');
  const clearButton = byId('clear-data');
  const exportButton = byId('export-data');
  const canvas = byId('gyro-chart');
  const chartEmpty = byId('chart-empty');
  const context = canvas.getContext('2d');
  const theme = getComputedStyle(document.documentElement);
  const colors = axes.map(axis => theme.getPropertyValue('--trace-' + axis).trim());
  const checkButtons = document.querySelectorAll('[data-action]');
  const checkStep = byId('check-step');
  const checkDetail = byId('check-detail');
  const checkMeter = byId('check-meter');
  const checkResults = byId('check-results');
  const paddle = createPaddleSession({
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value)
  }, PingpongMotionStorage.createRecorder('设备检测'));
  const samples = [];
  const chartWindow = 8000;
  let deviceId = null, good = 0, other = 0, attitude = 0, lastAction = '', pendingDraw = false, previousLines = null;

  function drawChart() {
    pendingDraw = false;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width < 70 || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const left = 40, right = width - 10, top = 12, bottom = height - 24;
    const end = samples.at(-1)?.time || 0;
    const begin = end - chartWindow;
    const inView = samples.filter(sample => sample.time >= begin);
    let peak = 0;
    for (const {motion} of inView) {
      for (const axis of axes) peak = Math.max(peak, Math.abs(motion.angularVelocityDps[axis]));
    }
    const limit = [50, 100, 200, 400, 800, 1200, 2000].find(value => value >= peak) || 2000;
    const atTime = time => left + (time - begin) * (right - left) / chartWindow;
    const atSpeed = speed => top + (1 - speed / limit) * (bottom - top) / 2;
    context.font = '11px system-ui';
    context.fillStyle = '#acbeb7';
    context.textBaseline = 'middle';
    context.textAlign = 'right';
    for (const value of [limit, limit / 2, 0, -limit / 2, -limit]) {
      const y = atSpeed(value);
      context.strokeStyle = value === 0 ? '#58706a' : '#334a47';
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.fillText(String(value), left - 6, y);
    }
    for (let seconds = 8; seconds >= 0; seconds -= 2) {
      const x = atTime(end - seconds * 1000);
      context.strokeStyle = '#334a47';
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.textAlign = seconds ? 'center' : 'right';
      context.fillText(seconds ? '−' + seconds + ' 秒' : '现在', x, bottom + 14);
    }
    axes.forEach((axis, index) => {
      context.strokeStyle = context.fillStyle = colors[index];
      context.lineWidth = 1.7;
      context.beginPath();
      let previous = -Infinity;
      for (const {time, motion} of inView) {
        const x = atTime(time), y = atSpeed(motion.angularVelocityDps[axis]);
        if (time - previous > 400) context.moveTo(x, y);
        else context.lineTo(x, y);
        previous = time;
      }
      context.stroke();
      if (inView.length) {
        context.beginPath();
        context.arc(right, atSpeed(inView.at(-1).motion.angularVelocityDps[axis]), 2.6, 0, 2 * Math.PI);
        context.fill();
      }
    });
  }

  function queueDraw() {
    if (!pendingDraw) requestAnimationFrame(drawChart);
    pendingDraw = true;
  }

  function updateReadings() {
    const newest = samples.at(-1);
    const recent = newest ? samples.filter(sample => newest.time - sample.time <= 3500) : [];
    const span = recent.length > 1 ? newest.time - recent[0].time : 0;
    rate.textContent = span > 0 ? ((recent.length - 1) * 1000 / span).toFixed(1) : '—';
    gravity.textContent = newest ? Math.hypot(...axes.map(axis => newest.motion.accelerationG[axis])).toFixed(3) : '—';
    goodCount.textContent = good;
    otherCount.textContent = other;
    for (const row of readings) {
      const values = newest?.motion[row.dataset.reading];
      axes.forEach((axis, index) => {
        row.cells[index + 1].textContent = values ? values[axis].toFixed(row.dataset.reading === 'accelerationG' ? 3 : 1) : '—';
      });
    }
    clearButton.disabled = good + other + attitude === 0;
    exportButton.disabled = !samples.length;
    chartEmpty.hidden = !!samples.length;
    queueDraw();
  }

  function refreshCheck() {
    const panel = paddle.panel;
    const actions = paddle.actions();
    for (const control of checkButtons) {
      const {action, label} = control.dataset;
      control.disabled = !actions[action];
      control.hidden = !actions[action] && !label;
      const text = actions[action] === '动作自检' ? '开始自检' : actions[action] || label;
      if (text && control.textContent !== text) control.textContent = text;
    }
    const detail = panel?.detail || (lastAction && '最近识别 · ' + lastAction) ||
      (paddle.ready && paddle.notice) || '先静止，再按提示各做一次正手、反手和两种削球。';
    const text = [[checkStep, panel?.title], [checkDetail, detail], [checkMeter, panel?.meter || panel?.hint]];
    for (const [element, value] of text) {
      element.hidden = !value;
      if (element.textContent !== (value || '')) element.textContent = value || '';
    }
    if (previousLines !== panel?.lines) {
      previousLines = panel?.lines;
      checkResults.replaceChildren(...(previousLines || []).map(line => {
        const item = document.createElement('li');
        item.textContent = line;
        return item;
      }));
      checkResults.hidden = !previousLines?.length;
    }
  }

  function clear() {
    good = other = attitude = 0;
    attitudeCount.textContent = '四元数回复 0 帧';
    samples.length = 0;
    lastAction = '';
    updateReadings();
    refreshCheck();
  }

  clearButton.addEventListener('click', clear);
  exportButton.addEventListener('click', () => {
    const first = samples[0].time;
    const columns = ['elapsed_ms', 'ax_g', 'ay_g', 'az_g', 'wx_dps', 'wy_dps', 'wz_dps', 'roll_deg', 'pitch_deg', 'yaw_deg', 'packet_hex'];
    const rows = samples.map(({motion, time, bytes}) => {
      const values = [motion.accelerationG, motion.angularVelocityDps, motion.eulerDeg];
      const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(' ');
      return [(time - first).toFixed(1), ...values.flatMap(values => axes.map(axis => values[axis])), hex].join(',');
    });
    const url = URL.createObjectURL(new Blob([[columns.join(','), ...rows].join('\r\n')], {type: 'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pingpong-motion-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  for (const control of checkButtons) control.addEventListener('click', () => {
    paddle.act(control.dataset.action);
    refreshCheck();
  });
  bindBrowserPaddle(byId('connect-paddle'), {
    onStatus(message, phase) {
      linkStatus.textContent = message;
      linkStatus.dataset.state = phase;
      refreshCheck();
    },
    onDevice(device) {
      if (deviceId !== device.id) clear();
      deviceId = device.id;
      paddle.select(device.id, device.name);
    },
    onQuaternion() {
      attitudeCount.textContent = '四元数回复 ' + ++attitude + ' 帧';
      clearButton.disabled = false;
    },
    onFrame(motion, time, packet) {
      if (!motion) {
        otherCount.textContent = ++other;
        clearButton.disabled = false;
        return;
      }
      const bytes = ArrayBuffer.isView(packet) ? new Uint8Array(packet.buffer, packet.byteOffset, packet.byteLength) : new Uint8Array(packet);
      samples.push({time, motion, bytes: bytes.slice()});
      while (samples.length > 3000 || time - samples[0].time > 30000) samples.shift();
      good++;
      const control = paddle.receive(motion, time, packet);
      if (control?.stroke) lastAction = control.stroke.action;
      updateReadings();
      refreshCheck();
    },
    onOffline: keepProgress => paddle.offline(keepProgress)
  });
  new ResizeObserver(queueDraw).observe(canvas);
})();
