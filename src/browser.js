'use strict';
(function () {
  const {decodeMotion, DEFAULT_MODE, MOTION_TIMEOUT_MS, MAX_STROKE_AGE_MS, BLE_SERVICE, BLE_NOTIFY} = PingpongSensor;
  var canvas = document.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const trainingOptions = {strokeAgeMs: MAX_STROKE_AGE_MS, onContact: sound.contact};
  var game = Pingpong.createGame(trainingOptions);
  var draw = PingpongCanvas(ctx);
  const button = document.querySelector('#connect-paddle');
  const controls = document.querySelectorAll('#bluetooth [data-action]');
  const status = document.querySelector('#bluetooth [role="status"]');
  const paddle = createPaddleSession({
    get: key => localStorage.getItem(key),
    set: (key, value) => localStorage.setItem(key, value)
  });
  const bluetooth = navigator.bluetooth;
  const deviceKey = 'pingpong.paddle-device';
  let knownDevice = null;
  let shouldConnect = false;
  let suspended = false;
  let retryTimer = null;
  let retryDelay = 1500;
  let connection = null;
  let linkMessage = '等待连接';
  let swings = 0;
  var width, height, previous;
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    var ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
  }
  resize(); window.addEventListener('resize', resize);

  function refreshControls() {
    const actions = paddle.actions();
    for (const control of controls) {
      const label = actions[control.dataset.action];
      control.disabled = !label;
      control.hidden = !label && (control.dataset.action === 'replay' || control.dataset.action === 'reuse');
      const text = label || control.dataset.label;
      if (control.textContent !== text) control.textContent = text;
    }
    const panel = paddle.panel;
    status.classList.toggle('sr-only', !!panel);
    const text = panel ? [panel.title, panel.detail, ...(panel.lines || [])].join('。') : linkMessage;
    if (status.textContent !== text) status.textContent = text;
  }

  function setMessage(message) {
    linkMessage = message;
    refreshControls();
  }

  for (const control of controls) {
    control.addEventListener('click', function () {
      paddle.act(control.dataset.action);
      refreshControls();
    });
  }

  function rememberDevice(id) {
    try {
      if (id) localStorage.setItem(deviceKey, id);
      else localStorage.removeItem(deviceKey);
    } catch (_) {}
  }

  function retry(message) {
    if (!shouldConnect || suspended || !knownDevice) return;
    setMessage(message + ' 正在自动重连…');
    button.textContent = '停止重连';
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (shouldConnect && !suspended && !connection) connect(knownDevice);
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 10000);
  }

  async function connect(selected) {
    let device, stream, timer;
    connection = close;
    button.disabled = true;
    if (!selected) setMessage('请选择蓝牙球拍…');

    function close(message, reconnect = false) {
      if (connection !== close) return;
      connection = null;
      paddle.offline(reconnect || suspended);
      clearTimeout(timer);
      if (stream) stream.removeEventListener('characteristicvaluechanged', receive);
      if (device) {
        device.removeEventListener('gattserverdisconnected', disconnected);
        if (device.gatt.connected) device.gatt.disconnect();
      }
      setMessage(message);
      button.textContent = '连接蓝牙球拍';
      button.disabled = false;
      if (reconnect) retry(message);
    }

    function disconnected() {
      close('球拍暂时断开，训练暂停。', true);
    }

    function watchMotion() {
      clearTimeout(timer);
      timer = setTimeout(() => close('未收到球拍数据，训练暂停。', true), MOTION_TIMEOUT_MS);
    }

    function receive(event) {
      if (connection !== close) return;
      const motion = decodeMotion(event.target.value, DEFAULT_MODE);
      if (!motion) return;
      retryDelay = 1500;
      watchMotion();
      const wasReady = paddle.ready;
      const control = paddle.receive(motion, performance.now(), event.target.value);
      if (control && control.aim) game.aim(control.aim);
      if (!wasReady && paddle.ready) linkMessage = device.name + ' · ' + (paddle.notice || '可以开始');
      if (control && control.stroke) {
        game.swing(control.stroke);
        linkMessage = control.stroke.action + ' · 累计挥拍 ' + ++swings + ' 次';
      }
      refreshControls();
    }

    try {
      const chosen = selected || await bluetooth.requestDevice({
        filters: [{namePrefix: 'WT901BLE'}, {namePrefix: 'WT9011DCL'}],
        optionalServices: [BLE_SERVICE]
      });
      if (connection !== close) return;
      device = chosen;
      knownDevice = device;
      paddle.select(device.id, device.name);
      rememberDevice(device.id);
      setMessage('正在连接 ' + device.name + '…');
      const gatt = await device.gatt.connect();
      if (connection !== close) { gatt.disconnect(); return; }
      device.addEventListener('gattserverdisconnected', disconnected);
      const service = await gatt.getPrimaryService(BLE_SERVICE);
      stream = await service.getCharacteristic(BLE_NOTIFY);
      if (connection !== close) return;
      setMessage('等待球拍数据…');
      stream.addEventListener('characteristicvaluechanged', receive);
      await stream.startNotifications();
      if (connection !== close) return;
      watchMotion();
      button.textContent = '断开球拍';
      button.disabled = false;
    } catch (error) {
      if (connection !== close) return;
      const permanent = error.name === 'SecurityError' || error.name === 'NotSupportedError' ||
        (device && device.gatt.connected && error.name === 'NotFoundError');
      if (permanent || !device) {
        shouldConnect = false;
        if (permanent) knownDevice = null;
        rememberDevice(null);
      }
      close('连接未完成 · ' + error.message, !permanent && !!device);
    }
  }

  async function restore() {
    if (!bluetooth || !bluetooth.getDevices) return;
    try {
      const id = localStorage.getItem(deviceKey);
      if (!id) return;
      const devices = await bluetooth.getDevices();
      if (shouldConnect || connection || suspended) return;
      const saved = devices.find(device => device.id === id);
      if (!saved) return;
      shouldConnect = true;
      connect(saved);
    } catch (_) {}
  }

  if (bluetooth) button.disabled = false;
  else linkMessage = '当前浏览器不支持 Web Bluetooth，请使用 Chrome。';
  refreshControls();
  button.addEventListener('click', function () {
    sound.unlock();
    if (connection || retryTimer !== null) {
      shouldConnect = false;
      rememberDevice(null);
      knownDevice = null;
      clearTimeout(retryTimer);
      retryTimer = null;
      if (connection) connection('球拍已断开，训练暂停。');
      else {
        paddle.offline(false);
        button.textContent = '连接蓝牙球拍';
        setMessage('已停止自动重连');
      }
      return;
    }
    shouldConnect = true;
    retryDelay = 1500;
    swings = 0;
    game = Pingpong.createGame(trainingOptions);
    connect(knownDevice);
  });
  window.addEventListener('pagehide', function () {
    suspended = true;
    clearTimeout(retryTimer);
    retryTimer = null;
    if (connection) connection('球拍已断开，训练暂停。');
  });
  window.addEventListener('pageshow', function (event) {
    suspended = false;
    if (event.persisted && shouldConnect && knownDevice && !connection) connect(knownDevice);
  });
  window.addEventListener('pointerdown', sound.unlock, {once: true});
  restore();

  function frame(now) {
    const elapsed = previous === undefined ? 0 : now - previous;
    if (paddle.ready) game.tick(elapsed);
    previous = now;
    draw(width, height, game.view(), paddle.ready, paddle.panel, elapsed);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
