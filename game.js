'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/sound.js')(function () { return wx.createWebAudioContext(); });
var trainingOptions = {strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact};
var game = Pingpong.createGame(trainingOptions);
var paddle = require('./src/hardware/paddle-session.js')({
  get: function (key) { return wx.getStorageSync(key); },
  set: function (key, value) { wx.setStorageSync(key, value); }
});
var bluetoothStatus = '等待连接';
var deviceKey = 'pingpong.paddle-device';
var selected = null;
var foreground = true;
var shouldConnect = false;
var retryTimer = null;
var retryDelay = 1500;
if (typeof wx.getStorageSync === 'function') {
  try {
    var saved = wx.getStorageSync(deviceKey);
    if (saved && saved.deviceId && /^WT901(?:BLE|1DCL)/i.test(saved.name)) selected = saved;
  } catch (_) {}
}
shouldConnect = !!selected;
var bluetooth = require('./src/hardware/wechat-ble.js').createProbe(wx, function (status) {
  if (status.phase === 'error' || status.phase === 'stopped') paddle.offline(shouldConnect);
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
      paddle.select(device.deviceId, device.name);
      rememberDevice(device);
    },
    onMotion: function (motion, now, packet) {
      retryDelay = 1500;
      var wasReady = paddle.ready;
      var control = paddle.receive(motion, now, packet);
      if (control && control.aim) game.aim(control.aim);
      if (!wasReady && paddle.ready) bluetoothStatus = selected.name + ' · ' + (paddle.notice || '可以开始');
      if (control && control.stroke) game.swing(control.stroke);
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
  paddle.offline(shouldConnect);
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
  touchStart = t ? {x: t.clientX, y: t.clientY, when: Date.now(), action: buttonAt(t.clientX, t.clientY)} : null;
});
wx.onTouchEnd(function (event) {
  var end = event.changedTouches[0];
  if (touchStart && end && Date.now() - touchStart.when <= 310 &&
      Math.hypot(end.clientX - touchStart.x, end.clientY - touchStart.y) < 20) {
    var action = buttonAt(end.clientX, end.clientY);
    if (action && action === touchStart.action && action === 'connect') {
      if (bluetooth.isRunning() || retryTimer !== null) {
        shouldConnect = false;
        selected = null;
        rememberDevice(null);
        pauseBluetooth();
      } else {
        sound.unlock();
        shouldConnect = true;
        retryDelay = 1500;
        game = Pingpong.createGame(trainingOptions);
        connectBluetooth();
      }
    } else if (action && action === touchStart.action) {
      paddle.act(action);
    }
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function buttons() {
  var labels = paddle.actions();
  var connect = retryTimer !== null ? '停止重连' : bluetooth.isRunning() ? '断开球拍' : '连接蓝牙球拍';
  var items = [
    {id: 'connect', label: connect, enabled: true},
    {id: 'calibrate', label: labels.calibrate || '重新校准', enabled: !!labels.calibrate},
    {id: 'check', label: labels.check || '动作自检', enabled: !!labels.check}
  ];
  if (labels.reuse) items.push({id: 'reuse', label: labels.reuse, enabled: true});
  if (labels.replay) items.push({id: 'replay', label: labels.replay, enabled: true});
  var columns = Math.max(1, Math.min(items.length, Math.floor((width - 174) / 102)));
  items.forEach(function (item, i) {
    item.left = width - 108 - (i % columns) * 102;
    item.top = 12 + Math.floor(i / columns) * 46;
  });
  return items;
}
function buttonAt(x, y) {
  var item = buttons().find(function (b) {
    return b.enabled && x >= b.left && x < b.left + 96 && y >= b.top && y < b.top + 42;
  });
  return item && item.id;
}
function drawBluetooth() {
  ctx.font = '14px sans-serif';
  buttons().forEach(function (b) {
    ctx.fillStyle = '#273f3e';
    ctx.fillRect(b.left, b.top, 96, 42);
    ctx.fillStyle = b.enabled ? '#f7f2df' : '#a4b2ac';
    ctx.fillText(b.label, b.left + 6, b.top + 27, 84);
  });
  if (paddle.panel) return;
  ctx.fillStyle = '#182c2c'; ctx.fillRect(12, height - 100, width - 24, 30);
  ctx.fillStyle = '#f7f2df';
  ctx.fillText(bluetoothStatus, 20, height - 80, width - 40);
}
function frame(now) {
  var elapsed = previous === undefined ? 0 : now - previous;
  if (paddle.ready) game.tick(elapsed);
  previous = now;
  draw(width, height, game.view(), paddle.ready, paddle.panel, elapsed);
  drawBluetooth();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (selected) connectBluetooth();
