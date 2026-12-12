'use strict';
(function () {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const gameOptions = {strokeAgeMs: PingpongSensor.MAX_STROKE_AGE_MS, onContact: sound.contact};
  let game = Pingpong.createGame(gameOptions);
  const draw = PingpongCanvas(ctx);
  const button = document.querySelector('#connect-paddle');
  const tools = document.querySelector('#paddle-tools');
  const controls = document.querySelectorAll('#bluetooth [data-action]');
  const status = document.querySelector('#bluetooth [role="status"]');
  const play = document.querySelector('#play-match');
  const switchMode = document.querySelector('#switch-mode');
  const matchHint = document.querySelector('#match-hint');
  const matchStatus = document.querySelector('#match-status');
  const paddle = createPaddleSession({
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value)
  }, PingpongMotionStorage.createRecorder('网页训练'));
  let linkMessage = '等待连接';
  let width, height, previous;
  let pointerMode = false, timingTraining = false, started = false;
  let pointer = {x: 0, y: 0.235};

  function movePointer(x, y) {
    pointer = {x: Math.max(-0.88, Math.min(0.88, x)), y: Math.max(0.07, Math.min(0.62, y))};
    game.pointAt(pointer.x, pointer.y);
  }

  function startMatch(useTiming) {
    sound.unlock();
    timingTraining = useTiming;
    game = Pingpong.createGame({...gameOptions, beginner: timingTraining});
    started = true;
    pointerMode = !paddle.ready;
    if (pointerMode) movePointer(0, 0.235);
    tools.open = false;
    canvas.focus();
  }

  play.addEventListener('click', () => startMatch(paddle.ready && timingTraining));
  switchMode.addEventListener('click', () => {
    if (paddle.ready && !paddle.panel) startMatch(!timingTraining);
  });
  function aimPointer(event) {
    if (!pointerMode || event.pointerType !== 'mouse' && !event.buttons) return;
    const bounds = canvas.getBoundingClientRect();
    const point = draw.aimAt(event.clientX - bounds.left, event.clientY - bounds.top);
    movePointer(point.x, point.y);
  }
  canvas.addEventListener('pointermove', aimPointer);
  canvas.addEventListener('pointerdown', event => {
    if (pointerMode) canvas.setPointerCapture(event.pointerId);
    aimPointer(event);
  });
  canvas.addEventListener('keydown', event => {
    const delta = {ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, 0.06], ArrowDown: [0, -0.06]}[event.key];
    if (!pointerMode || !delta) return;
    event.preventDefault();
    movePointer(pointer.x + delta[0], pointer.y + delta[1]);
  });

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
  }

  function refreshControls() {
    const actions = paddle.actions();
    for (const control of controls) {
      const {action, label} = control.dataset;
      control.disabled = !actions[action];
      control.hidden = !actions[action] && action === 'replay';
      const text = actions[action] || label;
      if (control.textContent !== text) control.textContent = text;
    }
    const panel = paddle.panel;
    status.classList.toggle('sr-only', !!panel || linkMessage === '等待连接');
    button.classList.toggle('btn-primary', !paddle.ready);
    button.classList.toggle('btn-ghost', paddle.ready);
    const text = panel ? [panel.title, panel.detail, ...(panel.lines || [])].join('。') : (paddle.centerNotice || linkMessage);
    if (status.textContent !== text) status.textContent = text;
  }

  for (const control of controls) {
    control.addEventListener('click', () => {
      game.interruptSwing();
      paddle.act(control.dataset.action);
      tools.open = false;
      refreshControls();
    });
  }

  document.addEventListener('pointerdown', event => {
    if (tools.open && !tools.contains(event.target)) tools.open = false;
  });
  tools.addEventListener('keydown', event => {
    if (tools.open && event.key === 'Escape') {
      tools.open = false;
      tools.querySelector('summary').focus();
    }
  });
  window.addEventListener('pointerdown', sound.unlock, {once: true});
  button.addEventListener('click', sound.unlock);
  let deviceName = '';
  bindBrowserPaddle(button, {
    onStatus(message) {
      linkMessage = message;
      refreshControls();
    },
    onDevice(device) {
      deviceName = device.name || '蓝牙球拍';
      paddle.select(device.id, device.name);
    },
    onFrame(motion, now, packet) {
      if (!motion) return;
      const wasReady = paddle.ready;
      paddle.receive(motion, now, packet, control => {
        if (!paddle.ready) return;
        if (pointerMode || !started) {
          timingTraining = true;
          game = Pingpong.createGame({...gameOptions, beginner: true});
        }
        pointerMode = false;
        started = true;
        if (control.aim) game.aim(control.aim);
        if (control.stroke) return game.swingWithResult(control.stroke);
      });
      if (!wasReady && paddle.ready) linkMessage = deviceName + ' · 可以开始';
      refreshControls();
    },
    onOffline(keepProgress) {
      game.interruptSwing();
      paddle.offline(keepProgress);
    },
    onManualConnect() {
      if (!pointerMode) {
        timingTraining = false;
        game = Pingpong.createGame(gameOptions);
        started = false;
      }
    }
  });

  function frame(now) {
    const elapsed = previous === undefined ? 0 : now - previous;
    const ready = !paddle.panel && (pointerMode || paddle.ready);
    if (ready) game.tick(elapsed);
    previous = now;
    const view = game.view();
    draw(width, height, view, ready, paddle.panel, 0, started);
    const finished = view.phase === 'finished';
    play.hidden = !!paddle.panel || (ready && !finished);
    switchMode.hidden = !!paddle.panel || !paddle.ready;
    const mode = timingTraining ? '空间对打' : '新手训练';
    if (switchMode.textContent !== mode) switchMode.textContent = mode;
    const action = finished ? '再来一局' : started ? '用鼠标或触屏开新局' : '开始对打';
    if (play.textContent !== action) play.textContent = action;
    matchHint.hidden = !!paddle.panel || (started && !(pointerMode && view.countdown));
    const score = '你 ' + view.player + ' 比 ' + view.opponentScore + ' 电脑' +
      (finished ? '，' + (view.winner === 'player' ? '你赢了' : '电脑获胜') : '') +
      (ready && view.strokeFeedback ? '，已识别 · ' + view.strokeFeedback : '');
    if (matchStatus.textContent !== score) matchStatus.textContent = score;
    requestAnimationFrame(frame);
  }
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
})();
