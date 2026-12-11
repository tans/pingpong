'use strict';
(function () {
  const {decodeMotion, createPaddleControl, DEFAULT_MODE, MOTION_TIMEOUT_MS, MAX_STROKE_AGE_MS, BLE_SERVICE, BLE_NOTIFY} = PingpongSensor;
  var canvas = document.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  const sound = PingpongSound(() => new AudioContext());
  const trainingOptions = {strokeAgeMs: MAX_STROKE_AGE_MS, onContact: sound.contact};
  var game = Pingpong.createGame(trainingOptions);
  var draw = PingpongCanvas(ctx);
  const button = document.querySelector('#bluetooth button');
  const status = document.querySelector('#bluetooth [role="status"]');
  const bluetooth = navigator.bluetooth;
  const deviceKey = 'pingpong.paddle-device';
  let knownDevice = null;
  let shouldConnect = false;
  let suspended = false;
  let retryTimer = null;
  let retryDelay = 1500;
  let connection = null;
  let ready = false;
  let warmup = null;
  let trackPaddle = createPaddleControl();
  let swings = 0;
  var width, height, previous;
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    var ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
  }
  resize(); window.addEventListener('resize', resize);

  function rememberDevice(id) {
    try {
      if (id) localStorage.setItem(deviceKey, id);
      else localStorage.removeItem(deviceKey);
    } catch (_) {}
  }

  function retry(message) {
    if (!shouldConnect || suspended || !knownDevice) return;
    status.textContent = message + ' 正在自动重连…';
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
    if (!selected) status.textContent = '请选择蓝牙球拍…';

    function close(message, reconnect = false) {
      if (connection !== close) return;
      connection = null;
      ready = false;
      warmup = null;
      status.classList.remove('sr-only');
      clearTimeout(timer);
      if (stream) stream.removeEventListener('characteristicvaluechanged', receive);
      if (device) {
        device.removeEventListener('gattserverdisconnected', disconnected);
        if (device.gatt.connected) device.gatt.disconnect();
      }
      status.textContent = message;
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
      const control = trackPaddle(motion, performance.now());
      warmup = control.warmup;
      if (control.aim) game.aim(control.aim);
      if (warmup) {
        const step = warmup.title + '。' + warmup.detail;
        status.classList.add('sr-only');
        if (status.textContent !== step) status.textContent = step;
        return;
      }
      if (!ready) {
        status.classList.remove('sr-only');
        status.textContent = device.name + ' 已连接 · 可以开始';
      }
      ready = true;
      if (control.stroke) {
        game.swing(control.stroke);
        status.textContent = device.name + ' · 检测到挥拍 ' + ++swings + ' 次';
      }
    }

    try {
      const chosen = selected || await bluetooth.requestDevice({
        filters: [{namePrefix: 'WT901BLE'}, {namePrefix: 'WT9011DCL'}],
        optionalServices: [BLE_SERVICE]
      });
      if (connection !== close) return;
      device = chosen;
      knownDevice = device;
      rememberDevice(device.id);
      status.textContent = '正在连接 ' + device.name + '…';
      const gatt = await device.gatt.connect();
      if (connection !== close) { gatt.disconnect(); return; }
      device.addEventListener('gattserverdisconnected', disconnected);
      const service = await gatt.getPrimaryService(BLE_SERVICE);
      stream = await service.getCharacteristic(BLE_NOTIFY);
      if (connection !== close) return;
      status.textContent = '等待球拍数据…';
      stream.addEventListener('characteristicvaluechanged', receive);
      await stream.startNotifications();
      if (connection !== close) return;
      watchMotion();
      button.textContent = '断开球拍';
      button.disabled = false;
    } catch (error) {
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
  else status.textContent = '当前浏览器不支持 Web Bluetooth，请使用 Chrome。';
  button.addEventListener('click', function () {
    sound.unlock();
    if (connection || retryTimer !== null) {
      shouldConnect = false;
      rememberDevice(null);
      clearTimeout(retryTimer);
      retryTimer = null;
      if (connection) connection('球拍已断开，训练暂停。');
      else {
        button.textContent = '连接蓝牙球拍';
        status.textContent = '已停止自动重连';
      }
      return;
    }
    shouldConnect = true;
    retryDelay = 1500;
    trackPaddle = createPaddleControl();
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
    if (ready) game.tick(elapsed);
    previous = now;
    draw(width, height, game.view(), ready, warmup, elapsed);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
