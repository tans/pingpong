'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/sound.js')(function () { return wx.createWebAudioContext(); });
var gameOptions = {strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact};
var game = Pingpong.createGame(gameOptions);
var motionRecords = require('./src/hardware/motion-records.js');
var paddleCapture = require('./src/hardware/paddle-capture.js');
var motionPrefix = 'pingpong.motion-record.';
function motionKeys() {
  try { return wx.getStorageInfoSync().keys.filter(function (key) { return key.startsWith(motionPrefix); }); }
  catch (_) { return []; }
}
var motionCount = motionKeys().length;
function motionMessage(title) {
  if (typeof wx.showToast === 'function') wx.showToast({title: title, icon: 'none'});
}
var recorder = motionRecords.createRecorder({source: '微信训练', save: function (records) {
  for (var record of records) {
    wx.setStorageSync(motionPrefix + record.id, record);
    motionCount++;
  }
}, onError: function () { motionMessage('动作记录保存失败'); }});
var paddle = require('./src/hardware/paddle-session.js')({
  get: function (key) { return wx.getStorageSync(key); },
  set: function (key, value) { wx.setStorageSync(key, value); }
}, recorder);

function copyMotionRecords() {
  try {
    var records = motionKeys().map(function (key) { return wx.getStorageSync(key); }).filter(Boolean);
    wx.setClipboardData({data: JSON.stringify(motionRecords.bundle(records)),
      success: function () { motionMessage('已复制动作 JSON'); },
      fail: function () { motionMessage('复制动作记录失败'); }});
  } catch (_) { motionMessage('读取动作记录失败'); }
}
var capturePrefix = 'pingpong.ble-capture.v1.';
var capture = null;
var captureMemory = new Map();
var savedRates = new Set();
try {
  var keys = wx.getStorageInfoSync().keys;
  paddleCapture.CONFIGURED_RATES.forEach(function (hz) {
    if (keys.includes(capturePrefix + hz)) savedRates.add(hz);
  });
} catch (_) {}
function chooseRate(rates, action) {
  if (!rates.length) return;
  if (rates.length === 1) { action(rates[0]); return; }
  wx.showActionSheet({itemList: rates.map(function (hz) { return '原厂配置 ' + hz + ' Hz'; }),
    success: function (result) { if (rates[result.tapIndex]) action(rates[result.tapIndex]); }});
}
function platformInfo(method) {
  try { return wx[method]() || {}; } catch (_) { return {}; }
}
function startCapture() {
  chooseRate(paddleCapture.CONFIGURED_RATES, function (hz) {
    if (!paddle.ready || !foreground || capture || paddle.panel) return;
    var device = platformInfo('getDeviceInfo');
    var app = platformInfo('getAppBaseInfo');
    var build = platformInfo('getAccountInfoSync').miniProgram || {};
    var legacy = platformInfo('getSystemInfoSync');
    game.interruptSwing();
    paddle.resetTracking();
    capture = paddleCapture.createCapture(Date.now(), hz, {sensor: selected?.name, model: device.model || legacy.model,
      system: device.system || legacy.system, wechat: app.version || legacy.version, sdk: app.SDKVersion || legacy.SDKVersion,
      wechatBuild: build.version, wechatEnvironment: build.envVersion, paddleCalibration: paddle.calibration});
  });
}
function finishCapture(now, interruption) {
  if (!capture) return;
  var record = capture.finish(now, interruption);
  capture = null;
  var data = JSON.stringify(record);
  var hz = record.configuredHz;
  savedRates.add(hz);
  try {
    wx.setStorageSync(capturePrefix + hz, data);
    captureMemory.delete(hz);
    if (foreground) motionMessage(record.completed ? '收包录制已保存' : '已保存中断前的收包');
  } catch (_) {
    captureMemory.set(hz, data);
    if (foreground) motionMessage('请在退出前复制收包记录');
  }
}
function copyCapture() {
  chooseRate(paddleCapture.CONFIGURED_RATES.filter(function (hz) { return savedRates.has(hz); }), function (hz) {
    try {
      var data = captureMemory.get(hz) || wx.getStorageSync(capturePrefix + hz);
      wx.setClipboardData({data: data,
        success: function () { motionMessage('已复制收包 JSON'); },
        fail: function () { motionMessage('复制收包记录失败'); }});
    } catch (_) { motionMessage('读取收包记录失败'); }
  });
}
var bluetoothStatus = '等待连接';
var bluetoothFailure = '';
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
  if (status.phase === 'error' || status.phase === 'stopped') {
    finishCapture(status.at, {code: status.reason, message: status.message});
    game.interruptSwing();
    paddle.offline(shouldConnect);
    if (!bluetoothFailure || !shouldConnect) bluetoothFailure = status.message;
  }
  if (status.phase === 'ready') bluetoothFailure = '';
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
    onNotification: function (packet, now) {
      if (!capture) return;
      if (now >= capture.endAt) { finishCapture(now); return; }
      var reason = capture.receive(packet, now);
      if (reason) finishCapture(now, {code: reason,
        message: reason === 'receiver-clock' ? '手机接收时钟倒退' : '达到本机录制大小上限'});
    },
    onMotion: function (motion, now, packet) {
      retryDelay = 1500;
      if (capture) return;
      var wasReady = paddle.ready;
      paddle.receive(motion, now, packet, function (control) {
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
      if (!wasReady && paddle.ready) bluetoothStatus = selected.name + ' · 可以开始';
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
function pauseBluetooth(reason) {
  clearTimeout(retryTimer);
  retryTimer = null;
  if (bluetooth.isRunning()) bluetooth.stop(reason);
  else bluetoothStatus = '球拍已断开，训练暂停。';
}
if (typeof wx.onHide === 'function') wx.onHide(function () {
  foreground = false;
  pauseBluetooth('background');
});
if (typeof wx.onShow === 'function') wx.onShow(function () {
  foreground = true;
  if (retryTimer === null && shouldConnect && selected) connectBluetooth();
});
var canvas = wx.createCanvas();
var ctx = canvas.getContext('2d');
var draw = require('./src/canvas.js')(ctx);
var width, height, previous;
var insetLeft = 0, insetRight = 0, insetBottom = 0, toolsOpen = false;
var pointerMode = false, timingTraining = false, started = false, matchFinished = false;
function startMatch(useTiming) {
  toolsOpen = false;
  sound.unlock();
  timingTraining = useTiming;
  game = Pingpong.createGame({...gameOptions, beginner: timingTraining});
  started = true;
  matchFinished = false;
  pointerMode = !paddle.ready;
  if (pointerMode) game.pointAt(0, 0.235);
}
function resize(info) {
  var windowInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
  width = info && info.windowWidth || windowInfo.windowWidth;
  height = info && info.windowHeight || windowInfo.windowHeight;
  var safeArea = windowInfo.safeArea;
  insetLeft = safeArea ? Math.max(0, safeArea.left) : 0;
  insetRight = safeArea ? Math.max(0, width - safeArea.right) : 0;
  insetBottom = safeArea ? Math.max(0, height - safeArea.bottom) : 0;
  if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
    var menu = wx.getMenuButtonBoundingClientRect();
    if (menu && menu.left > width / 2 && menu.left < width) insetRight = Math.max(insetRight, width - menu.left + 6);
  }
  var ratio = Math.min(3, windowInfo.pixelRatio || 1);
  canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
}
resize();
if (typeof wx.onWindowResize === 'function') wx.onWindowResize(resize);
var touchStart;
function movePaddle(t) {
  if (!t || !pointerMode || !touchStart || touchStart.action || toolsOpen || paddle.panel) return;
  var point = draw.aimAt(t.clientX, t.clientY);
  game.pointAt(point.x, point.y);
}
wx.onTouchStart(function (event) {
  var t = event.touches[0];
  touchStart = t ? {x: t.clientX, y: t.clientY, when: Date.now(), action: buttonAt(t.clientX, t.clientY)} : null;
  movePaddle(t);
});
if (typeof wx.onTouchMove === 'function') wx.onTouchMove(function (event) { movePaddle(event.touches[0]); });
wx.onTouchEnd(function (event) {
  var end = event.changedTouches[0];
  if (touchStart && end && Date.now() - touchStart.when <= 310 &&
      Math.hypot(end.clientX - touchStart.x, end.clientY - touchStart.y) < 20) {
    var action = buttonAt(end.clientX, end.clientY);
    if (action === 'play' && action === touchStart.action) {
      startMatch(paddle.ready && timingTraining);
    } else if (action === 'mode' && action === touchStart.action) {
      startMatch(!timingTraining);
    } else if (action === 'tools' && action === touchStart.action) {
      toolsOpen = !toolsOpen;
    } else if (action === 'connect' && action === touchStart.action) {
      toolsOpen = false;
      if (bluetooth.isRunning() || retryTimer !== null) {
        shouldConnect = false;
        selected = null;
        rememberDevice(null);
        pauseBluetooth();
      } else {
        sound.unlock();
        bluetoothFailure = '';
        shouldConnect = true;
        retryDelay = 1500;
        if (!pointerMode) {
          timingTraining = false;
          game = Pingpong.createGame(gameOptions);
          started = false;
        }
        connectBluetooth();
      }
    } else if (action && action === touchStart.action) {
      toolsOpen = false;
      if (action === 'records') copyMotionRecords();
      else if (action === 'capture') startCapture();
      else if (action === 'copy-capture') copyCapture();
      else if (action === 'stop-capture') finishCapture(Date.now(), {code: 'manual-stop', message: '手动结束录制'});
      else {
        game.interruptSwing();
        paddle.act(action);
      }
    } else if (!action && !touchStart.action) toolsOpen = false;
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function buttons() {
  var labels = paddle.actions();
  var connect = retryTimer !== null ? '停止重连' : bluetooth.isRunning() ? '断开球拍' : '连接蓝牙球拍';
  var right = width - insetRight - 12;
  var primary = [
    {id: 'connect', label: connect, enabled: true, left: right - 194, top: 12, width: 108},
    {id: capture ? 'stop-capture' : 'tools', label: capture ? '结束录制' : '球拍工具',
      enabled: true, left: right - 80, top: 12, width: 80}
  ];
  if (capture) return primary;
  if (!toolsOpen) {
    var mode = !paddle.panel && paddle.ready;
    if (!paddle.panel && (matchFinished || !paddle.ready && !pointerMode)) {
      primary.push({id: 'play', label: matchFinished ? '再来一局' : started ? '用触屏开新局' : '开始对打',
        enabled: true, left: (width - 132) / 2 - (mode ? 58 : 0), top: height - insetBottom - 59, width: 132});
    }
    if (mode) primary.push({id: 'mode', label: timingTraining ? '空间对打' : '新手训练', enabled: true,
      left: (width - 108) / 2 + (matchFinished ? 70 : 0), top: height - insetBottom - 59, width: 108});
    return primary;
  }
  var items = [
    {id: 'center', label: labels.center || '校正拍面', enabled: !!labels.center},
    {id: 'check', label: labels.check || '动作自检', enabled: !!labels.check},
    {id: 'records', label: '复制动作记录', enabled: motionCount > 0},
    {id: 'capture', label: '录制收包', enabled: paddle.ready && !paddle.panel},
    {id: 'copy-capture', label: '复制收包记录', enabled: savedRates.size > 0}
  ];
  if (labels.replay) items.push({id: 'replay', label: labels.replay, enabled: true});
  items.forEach(function (item, i) {
    item.width = 140;
    item.left = right - item.width;
    item.top = 58 + i * 42;
  });
  return primary.concat(items);
}
function buttonAt(x, y) {
  var item = buttons().find(function (b) {
    return b.enabled && x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + 38;
  });
  return item && item.id;
}
function drawBluetooth(panel) {
  ctx.font = '13px sans-serif';
  ctx.textAlign = 'center';
  buttons().forEach(function (b) {
    var connect = b.id === 'connect' && !bluetooth.isRunning();
    ctx.fillStyle = b.id === 'play' ? '#f0d5a5' : connect ? '#9ce0b8' : '#363630';
    ctx.fillRect(b.left, b.top, b.width, 38);
    ctx.fillStyle = b.id === 'play' || connect ? '#2f2923' : b.enabled ? '#fff2d6' : '#c6b8ee';
    ctx.fillText(b.label, b.left + b.width / 2, b.top + 24, b.width - 10);
  });
  if (!panel && !toolsOpen && (!started || pointerMode && !matchFinished)) {
    ctx.fillStyle = '#f5e9d0';
    ctx.fillText('滑动屏幕移动球拍', width / 2, height - insetBottom - 7);
  }
  if (panel || toolsOpen || bluetoothStatus === '等待连接') return;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a5c2be';
  var message = bluetoothFailure && shouldConnect ? bluetoothFailure + ' · 重连中' : (paddle.centerNotice || bluetoothStatus);
  ctx.fillText(message, width - insetRight - 12, 69, Math.min(260, width - insetRight - 30));
}
function frame(now) {
  var elapsed = previous === undefined ? 0 : now - previous;
  var time = capture && Date.now();
  if (capture && time >= capture.endAt) finishCapture(time);
  var panel = capture ? capture.panel(time) : paddle.panel;
  var ready = !panel && (pointerMode || paddle.ready);
  if (foreground && ready) game.tick(elapsed);
  previous = now;
  var view = game.view();
  matchFinished = view.phase === 'finished';
  draw(width, height, view, ready, panel, insetLeft, started);
  drawBluetooth(panel);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (selected) connectBluetooth();
