'use strict';
(function () {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const trainingOptions = {strokeAgeMs: PingpongSensor.MAX_STROKE_AGE_MS, onContact: sound.contact};
  let game = Pingpong.createGame(trainingOptions);
  const draw = PingpongCanvas(ctx);
  const button = document.querySelector('#connect-paddle');
  const controls = document.querySelectorAll('#bluetooth [data-action]');
  const status = document.querySelector('#bluetooth [role="status"]');
  const paddle = createPaddleSession({
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value)
  }, PingpongMotionStorage.createRecorder('网页训练'));
  let linkMessage = '等待连接', swings = 0;
  let width, height, previous;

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
      control.hidden = !actions[action] && (action === 'replay' || action === 'reuse');
      const text = actions[action] || label;
      if (control.textContent !== text) control.textContent = text;
    }
    const panel = paddle.panel;
    status.classList.toggle('sr-only', !!panel);
    const text = panel ? [panel.title, panel.detail, ...(panel.lines || [])].join('。') : linkMessage;
    if (status.textContent !== text) status.textContent = text;
  }

  for (const control of controls) {
    control.addEventListener('click', () => {
      game.interruptSwing();
      paddle.act(control.dataset.action);
      refreshControls();
    });
  }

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
        if (control.aim) game.aim(control.aim);
        if (!control.stroke) return;
        const contact = game.swingWithResult(control.stroke);
        linkMessage = control.stroke.action + ' · 累计挥拍 ' + ++swings + ' 次';
        return contact;
      });
      if (!wasReady && paddle.ready) linkMessage = deviceName + ' · ' + (paddle.notice || '可以开始');
      refreshControls();
    },
    onOffline(keepProgress) {
      game.interruptSwing();
      paddle.offline(keepProgress);
    },
    onManualConnect() {
      swings = 0;
      game = Pingpong.createGame(trainingOptions);
    }
  });

  function frame(now) {
    const elapsed = previous === undefined ? 0 : now - previous;
    if (paddle.ready) game.tick(elapsed);
    previous = now;
    draw(width, height, game.view(), paddle.ready, paddle.panel);
    requestAnimationFrame(frame);
  }
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
})();
