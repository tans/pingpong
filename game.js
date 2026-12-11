'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/sound.js')(function () { return wx.createWebAudioContext(); });
var trainingOptions = {strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact};
var game = Pingpong.createGame(trainingOptions);
var bluetoothStatus = '等待连接';
var ready = false;
var warmup = null;
var deviceKey = 'pingpong.paddle-device';
var selected = null;
var foreground = true;
var shouldConnect = false;
var retryTimer = null;
var retryDelay = 1500;
var trackPaddle = sensor.createPaddleControl();
if (typeof wx.getStorageSync === 'function') {
  try {
    var saved = wx.getStorageSync(deviceKey);
    if (saved && saved.deviceId && /^WT901(?:BLE|1DCL)/i.test(saved.name)) selected = saved;
  } catch (_) {}
}
shouldConnect = !!selected;
var bluetooth = require('./src/hardware/wechat-ble.js').createProbe(wx, function (status) {
  ready = false;
  warmup = null;
  bluetoothStatus = status.message;
});
function rememberDevice(device) {
  try {
    if (device) wx.setStorageSync(deviceKey, device);
    else wx.removeStorageSync(deviceKey);
  } catch (_) {}
}
async function connectBluetooth() {
  if (!foreground || !shouldConnect || bluetooth.isRunning()) return;
  bluetoothStatus = selected ? '正在连接球拍…' : '正在查找球拍…';
  await bluetooth.start({
    device: selected,
    onDevice: function (device) {
      selected = device;
      rememberDevice(device);
    },
    onMotion: function (motion, now) {
      retryDelay = 1500;
      var control = trackPaddle(motion, now);
      warmup = control.warmup;
      if (control.aim) game.aim(control.aim);
      if (warmup) return;
      if (!ready) bluetoothStatus = '蓝牙球拍已连接 · 可以开始';
      ready = true;
      if (control.stroke) game.swing(control.stroke);
    }
  });
  if (!shouldConnect || !selected || !foreground) return;
  bluetoothStatus = '球拍暂时断开，正在自动重连…';
  retryTimer = setTimeout(function () {
    retryTimer = null;
    connectBluetooth();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 10000);
}
function pauseBluetooth() {
  ready = false;
  warmup = null;
  bluetoothStatus = '球拍已断开，训练暂停。';
  clearTimeout(retryTimer);
  retryTimer = null;
  bluetooth.stop();
}
if (typeof wx.onHide === 'function') wx.onHide(function () {
  foreground = false;
  pauseBluetooth();
});
if (typeof wx.onShow === 'function') wx.onShow(function () {
  foreground = true;
  if (retryTimer === null && shouldConnect && selected) connectBluetooth();
});
var canvas = wx.createCanvas();
var ctx = canvas.getContext('2d');
var draw = require('./src/canvas.js')(ctx);
var width, height, previous;
function resize(info) {
  var windowInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
  width = info && info.windowWidth || windowInfo.windowWidth;
  height = info && info.windowHeight || windowInfo.windowHeight;
  var ratio = Math.min(3, windowInfo.pixelRatio || 1);
  canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
}
resize();
if (typeof wx.onWindowResize === 'function') wx.onWindowResize(resize);
var touchStart;
wx.onTouchStart(function (event) {
  var t = event.touches[0];
  touchStart = t ? {x: t.clientX, y: t.clientY, when: Date.now()} : null;
});
wx.onTouchEnd(function (event) {
  var end = event.changedTouches[0];
  if (touchStart && end && Date.now() - touchStart.when <= 310 &&
      Math.hypot(end.clientX - touchStart.x, end.clientY - touchStart.y) < 20) {
    if (isBluetoothButton(touchStart) && isBluetoothButton({x:end.clientX,y:end.clientY})) {
      if (bluetooth.isRunning() || retryTimer !== null) {
        shouldConnect = false;
        selected = null;
        rememberDevice(null);
        pauseBluetooth();
      } else {
        sound.unlock();
        shouldConnect = true;
        retryDelay = 1500;
        trackPaddle = sensor.createPaddleControl();
        game = Pingpong.createGame(trainingOptions);
        connectBluetooth();
      }
    }
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function isBluetoothButton(point) {
  return point.x >= width - 132 && point.x <= width - 12 && point.y >= 12 && point.y <= 54;
}
function drawBluetooth() {
  ctx.fillStyle = '#273f3e'; ctx.fillRect(width - 132, 12, 120, 42);
  ctx.font = '14px sans-serif'; ctx.fillStyle = '#f7f2df';
  var action = retryTimer !== null ? '停止重连' : bluetooth.isRunning() ? '断开球拍' : '连接蓝牙球拍';
  ctx.fillText(action, width - 122, 39);
  if (warmup) return;
  ctx.fillStyle = '#182c2c'; ctx.fillRect(12, height - 100, width - 24, 30);
  ctx.fillStyle = '#f7f2df';
  ctx.fillText(bluetoothStatus, 20, height - 80, width - 40);
}
function frame(now) {
  var elapsed = previous === undefined ? 0 : now - previous;
  if (ready) game.tick(elapsed);
  previous = now;
  draw(width, height, game.view(), ready, warmup, elapsed);
  drawBluetooth();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (selected) connectBluetooth();
