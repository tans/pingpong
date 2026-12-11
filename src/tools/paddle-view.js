'use strict';
(function () {
  const byId = id => document.getElementById(id);
  const stage = byId('paddle-stage');
  const stageNote = byId('stage-note');
  const position = stage.querySelector('.paddle-position');
  const racket = stage.querySelector('.racket');
  const shadow = stage.querySelector('.paddle-shadow');
  const modeButtons = document.querySelectorAll('button[data-mode]');
  const linkStatus = byId('ble-status');
  const sensorControls = byId('sensor-controls');
  const manualControls = byId('manual-controls');
  const referenceStatus = byId('reference-status');
  const centerButton = byId('recenter');
  const axes = ['x', 'y', 'z'];
  const inputs = kind => axes.map(axis => byId(kind + '-' + axis));
  const moveInputs = inputs('move');
  const turnInputs = inputs('turn');
  const angles = inputs('angle');
  const {rotation, trackPose, matrixCss} = PingpongPaddlePose;
  const zero = {x: 0, y: 0, z: 0};
  const neutral = rotation(zero);
  const tracker = trackPose();
  const recorder = PingpongMotionStorage.createRecorder('虚拟球拍');
  const instructions = '传感器贴合拍面。拍柄朝下，装有传感器的一面朝自己，持稳片刻。';
  let mode = 'sensor', livePose = null, liveAngles = null, drag = null;

  function travel() {
    return [Math.max(0, (stage.clientWidth - racket.offsetWidth) / 2 - 15),
      Math.max(0, (stage.clientHeight - racket.offsetHeight) / 2 - 18),
      Math.min(165, stage.clientWidth * 0.24)];
  }

  function draw(orientation, offset) {
    const [x, y, z] = travel().map((range, index) => range * offset[index]);
    position.style.transform = 'translate3d(' + x + 'px,' + -y + 'px,' + z + 'px)';
    racket.style.transform = matrixCss(orientation);
    shadow.style.transform = 'translate(' + x + 'px,' + (z * .11 - y * .14) + 'px) scale(' + (1 + z / 650) + ')';
  }

  function text(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function render() {
    if (mode === 'manual') {
      const offset = moveInputs.map(input => Number(input.value) / 100);
      const [x, y, z] = turnInputs.map(input => Number(input.value));
      draw(rotation({x, y, z}), offset);
      for (const input of [...moveInputs, ...turnInputs]) {
        const unit = turnInputs.includes(input) ? '°' : '';
        text(document.querySelector('output[for="' + input.id + '"]'), input.value + unit);
      }
      text(stageNote, '拖动画面移动球拍 · 用滑块转动');
      return;
    }

    const ready = livePose?.state === 'ready';
    draw(ready ? livePose.orientation : neutral, ready ? livePose.offset : [0, 0, 0]);
    text(stageNote, ready ? '跟随实物球拍' : liveAngles ? '竖直持拍并稍停，建立原点' : '连接球拍后开始跟随');
    const referenceNote = ready ? '已归零。移动或转动实物球拍查看效果。' :
      livePose?.state === 'upright' ? '把拍面竖起，让拍柄朝下。' : instructions;
    text(referenceStatus, referenceNote);
    axes.forEach((axis, index) => text(angles[index], liveAngles ? liveAngles[axis].toFixed(1) + '°' : '—'));
    centerButton.disabled = !liveAngles;
  }

  function selectMode(source) {
    mode = source;
    stage.dataset.mode = source;
    if (source === 'manual') recorder.finish();
    sensorControls.hidden = mode !== 'sensor';
    manualControls.hidden = mode !== 'manual';
    drag = null;
    for (const button of modeButtons) {
      const active = mode === button.dataset.mode;
      button.classList.toggle('btn-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    render();
  }

  for (const button of modeButtons) button.addEventListener('click', () => selectMode(button.dataset.mode));
  for (const input of [...moveInputs, ...turnInputs]) input.addEventListener('input', render);
  byId('flip-paddle').addEventListener('click', () => {
    const yaw = Number(turnInputs[1].value);
    turnInputs[1].value = String(yaw >= 0 ? yaw - 180 : yaw + 180);
    render();
  });
  byId('reset-demo').addEventListener('click', () => {
    for (const input of [...moveInputs, ...turnInputs]) input.value = '0';
    render();
  });
  centerButton.addEventListener('click', () => {
    tracker.reset();
    livePose = null;
    render();
  });

  stage.addEventListener('pointerdown', event => {
    if (mode !== 'manual' || !event.isPrimary || event.button !== 0) return;
    drag = {pointer: event.pointerId, x: event.clientX, y: event.clientY,
      start: moveInputs.map(input => Number(input.value))};
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const [xRange, yRange] = travel();
    moveInputs[0].value = String(Math.round(drag.start[0] + (event.clientX - drag.x) * 100 / Math.max(1, xRange)));
    moveInputs[1].value = String(Math.round(drag.start[1] - (event.clientY - drag.y) * 100 / Math.max(1, yRange)));
    render();
  });
  stage.addEventListener('lostpointercapture', event => {
    if (drag?.pointer === event.pointerId) drag = null;
  });

  bindBrowserPaddle(byId('connect-paddle'), {
    onStatus(message, phase) {
      linkStatus.textContent = message;
      linkStatus.dataset.state = phase;
    },
    onDevice(device) { tracker.reset(); recorder.select(device.id, device.name); },
    onFrame(motion, time, packet) {
      if (!motion) return;
      liveAngles = motion.eulerDeg;
      livePose = tracker.sample(motion, time);
      if (mode === 'sensor') {
        recorder.feed(motion, time, packet);
        render();
      }
    },
    onOffline() {
      recorder.finish('连接结束');
      tracker.reset();
      livePose = liveAngles = null;
      if (mode === 'sensor') render();
    }
  });
  selectMode(mode);
  new ResizeObserver(render).observe(stage);
})();
