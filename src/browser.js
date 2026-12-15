'use strict';
(function () {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const native = !!window.__TAURI__?.core?.invoke;
  const gameOptions = {strokeAgeMs: PingpongSensor.MAX_STROKE_AGE_MS, onContact: sound.contact, nativeAssist: native};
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
  }, PingpongMotionStorage.createRecorder('网页训练'));
  let nativeReady=false;
  const paddleReady=()=>native ? nativeReady : paddle.ready;
  let linkMessage = '等待连接';
  let width, height, previous;
  let pointerMode = false, started = false, restartAt = null;
  let pointer = {x: 0, y: 0.235};

  function movePointer(x, y) {
    pointer = {x: Math.max(-0.88, Math.min(0.88, x)), y: Math.max(0.07, Math.min(0.62, y))};
    game.pointAt(pointer.x, pointer.y);
  }

  function startMatch() {
    sound.unlock();
    restartAt = null;
    game = Pingpong.createGame(gameOptions);
    started = true;
    pointerMode = !paddleReady();
    if (pointerMode) movePointer(0, 0.235);
    canvas.focus();
  }

  play.addEventListener('click', startMatch);
  const trace = PingpongLiveTrace({source:'browser',build:'h5-nine-axis-trace-20261212.1',clock:()=>performance.now(),storage:{
    get:k=>localStorage.getItem(k),set:(k,v)=>localStorage.setItem(k,v)}});
  const cloudToggle = document.querySelector('#cloud-trace-toggle');
  const cloudStatus = document.querySelector('#cloud-trace-status');
  const cloudConfig = document.querySelector('meta[name="paddle-telemetry"]');
  const uploader = !native && cloudToggle && cloudConfig?.content === 'enabled'
    ? window.createPaddleUploader({
      view: 'classic',
      endpoint: cloudConfig.dataset.endpoint || undefined,
      status(message) {
        cloudStatus.textContent = message;
        cloudToggle.textContent = uploader.active ? '停止上传' : '上传球拍数据';
      }
    })
    : null;
  if (uploader) {
    cloudToggle.hidden = false;
    cloudToggle.onclick = () => {
      if (uploader.active) uploader.stop();
      else uploader.start();
    };
    window.addEventListener('pagehide', () => uploader.stop());
  }
  const traceToggle=document.querySelector('#trace-toggle'), traceExport=document.querySelector('#trace-export');
  traceToggle.onclick=()=>{
    if(trace.active) trace.stop();
    else trace.start({calibration:paddle.calibration,fusionAxes});
  };
  traceExport.onclick=()=>{
    const url=URL.createObjectURL(new Blob([trace.exportText()],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download='pingpong-motion-live.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)trace.stop('background');});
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
      trace.event('calibration-button',{action:control.dataset.action});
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
  let deviceName = '', fusionAxes = null;
  bindBrowserPaddle(button, {
    rate:PingpongStream.createPaddleRate(text=>document.querySelector('#actual-rate').textContent=text),
    sampleClock:PingpongStream.createSampleClock(),
    onStatus(message,phase) {
      linkMessage = message;
      trace.event('ble-status',{phase});
      refreshControls();
    },
    onDevice(device) {
      deviceName = device.name || '蓝牙球拍';
      if(!native)paddle.select(device.id, device.name);
    },
    onNotification: trace.notification,
    onMagnetic: trace.magnetic,
    recordMagnetic:()=>trace.active,
    onFusionMode(axes) { fusionAxes = axes; trace.event('fusion-mode',{axes}); },
    onFrame(motion, now, packet, nativeControl) {
      if (!motion) return;
      if(native){
        if(!nativeControl){
          linkMessage='拍柄朝下，传感器朝自己，停稳片刻…';
          trace.motion(motion,now,null,null);
          refreshControls();
          return;
        }
        if(!nativeReady)linkMessage=deviceName+' · 半辅助对打';
        nativeReady=true;
        if(pointerMode || !started){restartAt=null;game=Pingpong.createGame(gameOptions);}
        pointerMode=false;started=true;
        game.aim(nativeControl.aim);
        const result=nativeControl.stroke ? game.swingWithResult(nativeControl.stroke) : null;
        trace.motion(motion,now,nativeControl,result);
        refreshControls();
        return;
      }
      const wasReady = paddle.ready;
      const before=paddle.calibration;
      let result;
      const control = paddle.receive(motion, now, packet, control => {
        if (!paddle.ready) return;
        if (pointerMode || !started) {
          restartAt = null;
          game = Pingpong.createGame(gameOptions);
        }
        pointerMode = false;
        started = true;
        if (control.aim) game.aim(control.aim, control.predict);
        if (control.stroke) return (result=game.swingWithResult(control.stroke));
      });
      trace.motion(motion,now,control,result);
      uploader?.push(motion,now,control?.aim?.offset,control?.stroke?.power,nativeControl,control?.diagnostic);
      if (before !== paddle.calibration) trace.event('calibration-applied',{calibration:paddle.calibration});
      if (!wasReady && paddle.ready) linkMessage = deviceName + ' · 可以开始';
      refreshControls();
    },
    onOffline(keepProgress) {
      game.interruptSwing();
      fusionAxes = null;
      if(native)nativeReady=false;
      else paddle.offline(keepProgress);
    },
    onManualConnect() {
      if(native)nativeReady=false;
      if (!pointerMode) {
        restartAt = null;
        game = Pingpong.createGame(gameOptions);
        started = false;
      }
    }
  });

  function frame(now) {
    const elapsed = previous === undefined ? 0 : now - previous;
    const ready = !paddle.panel && (pointerMode || paddleReady());
    if (ready) game.tick(elapsed, performance.now());
    previous = now;
    let view = game.view();
    if (ready && view.phase === 'finished') {
      if (restartAt===null) restartAt=now+1100;
      if (now>=restartAt) {
        game=Pingpong.createGame({...gameOptions,countdownMs:650});
        if(pointerMode) game.pointAt(pointer.x,pointer.y);
        restartAt=null; view=game.view(); trace.event('next-match');
      }
    }
    trace.frame(now,view,{mode:pointerMode?'触控':native?'半辅助对打':'空间对打',connected:paddleReady()});
    draw(width, height, view, ready, paddle.panel, 0, started);
    draw.trace(trace.overlay(now));
    const traceLabel=trace.active?'停录':'运动记录';
    if(traceToggle.textContent!==traceLabel)traceToggle.textContent=traceLabel;
    traceExport.hidden=!trace.hasData;
    play.hidden=!!paddle.panel || ready;
    play.textContent=started?'用鼠标或触屏继续':'开始对打';
    matchHint.hidden = !!paddle.panel || (started && !(pointerMode && view.countdown));
    const score = (native && nativeReady && !pointerMode ? '半辅助对打 · ' : '') + '你 ' + view.player + ' 比 ' + view.opponentScore + ' 电脑' +
      (view.phase === 'finished' ? '，' + (view.winner === 'player' ? '你赢了' : '电脑获胜') : '') +
      (ready && view.strokeFeedback ? '，已识别 · ' + view.strokeFeedback : '');
    if (matchStatus.textContent !== score) matchStatus.textContent = score;
    requestAnimationFrame(frame);
  }
  resize();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
})();
