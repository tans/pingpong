'use strict';
(function () {
  const {decodeMotion, createSwingDetector, DEFAULT_MODE, MOTION_TIMEOUT_MS, BLE_SERVICE, BLE_NOTIFY} = PingpongSensor;
  var canvas = document.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  var game = Pingpong.createGame();
  var draw = PingpongCanvas(ctx);
  const button = document.querySelector('#bluetooth button');
  const status = document.querySelector('#bluetooth [role="status"]');
  const bluetooth = navigator.bluetooth;
  let connection = null;
  let ready = false;
  var width, height, previous;
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    var ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
  }
  resize(); window.addEventListener('resize', resize);

  async function connect() {
    let device, stream, timer;
    let swings = 0;
    const detectsSwing = createSwingDetector();
    connection = close;
    button.disabled = true;
    status.textContent = '请选择蓝牙球拍…';

    function close(message) {
      if (connection !== close) return;
      connection = null;
      ready = false;
      clearTimeout(timer);
      if (stream) stream.removeEventListener('characteristicvaluechanged', receive);
      if (device) {
        device.removeEventListener('gattserverdisconnected', disconnected);
        if (device.gatt.connected) device.gatt.disconnect();
      }
      status.textContent = message;
      button.textContent = '连接蓝牙球拍';
      button.disabled = false;
    }

    function disconnected() {
      close('球拍已断开，训练暂停。');
    }

    function watchMotion() {
      clearTimeout(timer);
      timer = setTimeout(() => close('未收到球拍数据，训练暂停。请重新连接。'), MOTION_TIMEOUT_MS);
    }

    function receive(event) {
      if (connection !== close) return;
      const motion = decodeMotion(event.target.value, DEFAULT_MODE);
      if (!motion) return;
      if (!ready) status.textContent = device.name + ' 已连接';
      ready = true;
      watchMotion();
      if (detectsSwing(motion, performance.now())) {
        game.swing();
        status.textContent = device.name + ' · 检测到挥拍 ' + ++swings + ' 次';
      }
    }

    try {
      const chosen = await bluetooth.requestDevice({
        filters: [{namePrefix: 'WT901BLE'}, {namePrefix: 'WT9011DCL'}],
        optionalServices: [BLE_SERVICE]
      });
      if (connection !== close) return;
      device = chosen;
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
      close('连接未完成 · ' + error.message);
    }
  }

  if (bluetooth) button.disabled = false;
  else status.textContent = '当前浏览器不支持 Web Bluetooth，请使用 Chrome。';
  button.addEventListener('click', function () {
    if (connection) connection('球拍已断开，训练暂停。');
    else connect();
  });
  window.addEventListener('pagehide', function () {
    if (connection) connection('球拍已断开，训练暂停。');
  });

  function frame(now) {
    if (ready) game.tick(previous === undefined ? 0 : now - previous);
    previous = now;
    draw(width, height, game.view(), ready);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
