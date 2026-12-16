'use strict';
(function () {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const native = !!window.__TAURI__?.core?.invoke;
  const gameOptions = {freePlay: true, strokeAgeMs: PingpongSensor.MAX_STROKE_AGE_MS, onContact: sound.contact, bluetoothAssist: true};
  let game = Pingpong.createGame(gameOptions);
  const draw = PingpongCanvas(ctx);
  const button = document.querySelector('#connect-paddle');
  const controls = document.querySelectorAll('#bluetooth [data-action]');
  const status = document.querySelector('#bluetooth [role="status"]');
  const play = document.querySelector('#play-match');
  const matchHint = document.querySelector('#match-hint');
  const matchStatus = document.querySelector('#match-status');
  const paddle = createPaddleSession({
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value)
  });
  let nativeReady=false;
  const paddleReady=()=>native ? nativeReady : paddle.ready;
  let linkMessage = '等待连接';
  let width, height, previous;
  let pointerMode = false, started = false, paused = false, restartAt = null;
  let pointer = {x: 0, y: 0.235};

  function movePointer(x, y) {
    pointer = {x: Math.max(-0.88, Math.min(0.88, x)), y: Math.max(0.07, Math.min(0.62, y))};
    game.pointAt(pointer.x, pointer.y);
  }

  const competitive = document.querySelector('#competitive');
  const switchMode = document.querySelector('#switch-mode');
  const bluetooth = document.querySelector('#bluetooth');

  function startMatch(freePlay, restart = false) {
    sound.unlock();
    if (!restart && started && !paddleReady()) {
      pointerMode = true;
      movePointer(pointer.x, pointer.y);
      canvas.focus();
      return;
    }
    gameOptions.freePlay = freePlay;
    restartAt = null;
    game = Pingpong.createGame(gameOptions);
    started = true;
    pointerMode = !paddleReady();
    if (pointerMode) movePointer(0, 0.235);
    canvas.focus();
  }

  play.onclick = () => startMatch(true);
  competitive.onclick = () => startMatch(false);
  switchMode.onclick = () => {
    setPaused(false);
    startMatch(!gameOptions.freePlay, true);
  };
  const pause = document.querySelector('#pause-match');
  const resume = document.querySelector('#resume-match');
  const overlay = document.querySelector('#pause-overlay');
  const download = document.querySelector('#desktop-download');
  function setPaused(value) {
    if (!started || paddle.panel || paused === value || game.view().phase === 'finished') return;
    paused = value;
    previous = undefined;
    overlay.hidden = !paused;
    canvas.inert = paused;
    pause.hidden = paused;
    if (paused) {
      const mode = gameOptions.freePlay ? '自由对打' : '11 分赛';
      document.querySelector('#pause-title').textContent = mode + '已暂停';
      switchMode.textContent = gameOptions.freePlay ? '切换到 11 分赛' : '切换到自由对打';
      resume.focus();
    } else {
      sound.unlock();
      canvas.focus();
    }
  }
  pause.onclick = () => setPaused(true);
  resume.onclick = () => setPaused(false);
  document.addEventListener('keydown', event => {
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    const space = event.code === 'Space' && (event.target === canvas || event.target === document.body);
    if (event.key !== 'Escape' && !space) return;
    if (!started || (!paused && pause.hidden)) return;
    event.preventDefault();
    setPaused(!paused);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !pause.hidden) setPaused(true);
  });

  function aimPointer(event) {
    if (paused || !pointerMode || event.pointerType !== 'mouse' && !event.buttons) return;
    const bounds = canvas.getBoundingClientRect();
    const point = draw.aimAt(event.clientX - bounds.left, event.clientY - bounds.top);
    movePointer(point.x, point.y);
  }
  canvas.addEventListener('pointermove', aimPointer);
  canvas.addEventListener('pointerdown', event => {
    if (!paused && pointerMode) canvas.setPointerCapture(event.pointerId);
    aimPointer(event);
  });
  canvas.addEventListener('keydown', event => {
    const delta = {ArrowLeft: [-0.08, 0], ArrowRight: [0.08, 0], ArrowUp: [0, 0.06], ArrowDown: [0, -0.06]}[event.key];
    if (paused || !pointerMode || !delta) return;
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
    const actions = native ? (nativeReady ? {center:'校正拍面'} : {}) : paddle.actions();
    for (const control of controls) {
      const {action, label} = control.dataset;
      control.disabled = !actions[action];
      control.hidden = !actions[action];
      const text = actions[action] || label;
      if (control.textContent !== text) control.textContent = text;
    }
    const panel = native ? null : paddle.panel;
    status.classList.toggle('sr-only', !!panel || linkMessage === '等待连接');
    button.classList.toggle('btn-primary', !paddleReady());
    button.classList.toggle('btn-ghost', paddleReady());
    const text = panel ? [panel.title, panel.detail, ...(panel.lines || [])].join('。') : (paddle.centerNotice || linkMessage);
    if (status.textContent !== text) status.textContent = text;
  }

  for (const control of controls) {
    control.addEventListener('click', () => {
      game.interruptSwing();
      if(native){
        nativeReady=false;
        linkMessage='拍柄朝下，传感器朝自己，停稳片刻…';
        window.__TAURI__.core.invoke('paddle_recenter').catch(error=>{linkMessage=String(error);refreshControls();});
      } else paddle.act(control.dataset.action);
      refreshControls();
    });
  }

  window.addEventListener('pointerdown', sound.unlock, {once: true});
  button.addEventListener('click', sound.unlock);
  function applyControl(control) {
    if (paused || document.hidden) return;
    if (pointerMode || !started) {
      restartAt = null;
      game = Pingpong.createGame(gameOptions);
    }
    pointerMode = false;
    started = true;
    if (control.aim) game.aim(control.aim, control.predict);
    if (control.stroke) game.swingWithResult(control.stroke);
  }

  bindBrowserPaddle(button, {
    rate: PingpongStream.createPaddleRate(() => {}),
    sampleClock: PingpongStream.createSampleClock(),
    onStatus(message, phase) {
      if (phase === 'live' || phase === 'connected') linkMessage = '球拍已连接';
      else if (phase === 'waiting') linkMessage = '正在连接球拍…';
      else if (phase === 'idle' && message.includes('恢复上次')) linkMessage = '等待连接';
      else linkMessage = message;
      refreshControls();
    },
    onDevice(device) {
      if (!native) paddle.select(device.id, device.name);
    },
    onFrame(motion, now, packet, nativeControl) {
      if (!motion) return;
      if (native) {
        nativeReady = !!nativeControl;
        linkMessage = nativeReady ? '球拍已连接' : '拍柄朝下，持稳片刻…';
        if (nativeReady) applyControl(nativeControl);
      } else {
        paddle.receive(motion, now, packet, control => {
          if (paddle.ready) applyControl(control);
        });
      }
      refreshControls();
    },
    onOffline(keepProgress) {
      game.interruptSwing();
      if (native) nativeReady = false;
      else paddle.offline(keepProgress);
    },
    onManualConnect() {
      if (native) nativeReady = false;
    }
  });

  function frame(now) {
    const elapsed = previous === undefined ? 0 : now - previous;
    const ready = !paddle.panel && (pointerMode || paddleReady());
    if (ready && !paused && !document.hidden) game.tick(elapsed, performance.now());
    previous = now;
    let view = game.view();
    if (!paused && ready && view.phase === 'finished') {
      if (restartAt===null) restartAt=now+1100;
      if (now>=restartAt) {
        game=Pingpong.createGame({...gameOptions,countdownMs:650});
        if(pointerMode) game.pointAt(pointer.x,pointer.y);
        restartAt=null; view=game.view();
      }
    }
    draw(width, height, view, ready, paddle.panel, 0, started);
    pause.hidden = paused || !started || !ready || view.phase === 'finished';
    download.hidden = started;
    overlay.hidden = !paused || !!paddle.panel;
    bluetooth.hidden = started && ready && !paused;
    competitive.hidden = started || ready || !!paddle.panel;
    play.hidden = paused || !!paddle.panel || ready;
    if (!play.hidden) {
      const text = started ? '用触屏或鼠标继续' : '自由对打';
      if (play.textContent !== text) play.textContent = text;
    }
    matchHint.hidden = !!paddle.panel || started;
    const score = view.freePlay ? (view.phase === 'result' ? view.rally + ' 拍对拉' : '自由对打') : (view.guided ? '半辅助对打 · ' : '') + '你 ' + view.player + ' 比 ' + view.opponentScore + ' 电脑' +
      (view.phase === 'finished' ? '，' + (view.winner === 'player' ? '你赢了' : '电脑获胜') : '') +
      (ready && view.strokeFeedback ? '，' + view.strokeFeedback : '');
    if (matchStatus.textContent !== score) matchStatus.textContent = score;
    requestAnimationFrame(frame);
  }
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
})();
