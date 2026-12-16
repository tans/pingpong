'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/sound.js')(function () { return wx.createWebAudioContext(); });
var gameOptions = {strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact, bluetoothAssist:true};
var game = Pingpong.createGame(gameOptions);
var motionRecords = require('./src/hardware/motion-records.js');
var motionPrefix = 'pingpong.motion-record.';
function motionKeys() {
  try { return wx.getStorageInfoSync().keys.filter(function (key) { return key.startsWith(motionPrefix); }); }
  catch (_) { return []; }
}
function motionMessage(title) {
  if (typeof wx.showToast === 'function') wx.showToast({title: title, icon: 'none'});
}
var recorder = motionRecords.createRecorder({source: '微信训练', save: function (records) {
  for (var record of records) {
    wx.setStorageSync(motionPrefix + record.id, record);
  }
}, onError: function () { motionMessage('动作记录保存失败'); }});
var paddle = require('./src/hardware/paddle-session.js')({
  get: function (key) { return wx.getStorageSync(key); },
  set: function (key, value) { wx.setStorageSync(key, value); }
}, recorder);

var motionHz = '';
var bluetoothStatus = '等待连接';
var bluetoothFailure = '';
var trace = require('./src/hardware/live-trace.js')({source:'wechat',clock:Date.now,storage:{
  get:k=>wx.getStorageSync(k),set:(k,v)=>wx.setStorageSync(k,v)}});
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
    game.interruptSwing();
    paddle.offline(shouldConnect);
    if (!bluetoothFailure || !shouldConnect) bluetoothFailure = status.message;
  }
  if (status.phase === 'ready') bluetoothFailure = '';
  bluetoothStatus = status.message;
  trace.event('ble-status',{phase:status.phase,reason:status.reason});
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
    onRate: function (s) { motionHz = s.split(' · ')[0]; },
    onNotification: trace.notification,
    onMotion: function (motion, now, packet) {
      retryDelay = 1500;
      var wasReady = paddle.ready;
      var before=paddle.calibration, result;
      var control = paddle.receive(motion, now, packet, function (control) {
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
      if (before !== paddle.calibration) trace.event('calibration-applied',{calibration:paddle.calibration});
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
  trace.stop('background');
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
var insetLeft = 0, insetRight = 0, insetBottom = 0;
var pointerMode = false, started = false, restartAt = null;
function startMatch() {
  sound.unlock();
  game = Pingpong.createGame(gameOptions);
  started = true;
  restartAt = null;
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
  if (!t || !pointerMode || !touchStart || touchStart.action || paddle.panel) return;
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
      startMatch();
    } else if (action === 'trace' && action === touchStart.action) {
      if (trace.active) trace.stop(); else trace.start({calibration:paddle.calibration});
    } else if (action === 'trace-export' && action === touchStart.action) {
      if (typeof wx.setClipboardData === 'function') wx.setClipboardData({data:trace.exportText(),
        success:()=>motionMessage('已复制运动记录 JSON'),fail:()=>motionMessage('复制失败，请先停录再试')});
    } else if (action === 'connect' && action === touchStart.action) {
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
          restartAt = null;
          game = Pingpong.createGame(gameOptions);
          started = false;
        }
        connectBluetooth();
      }
    } else if (action === 'center' && action === touchStart.action) {
      game.interruptSwing();
      trace.event('calibration-button');
      paddle.act('center');
    }
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function buttons() {
  var labels = paddle.actions();
  var connect = retryTimer !== null ? '停止重连' : bluetooth.isRunning() ? '断开球拍' : '连接蓝牙球拍';
  var right = width - insetRight - 12;
  var primary = [
    {id: 'connect', label: connect, enabled: true, left: right - (labels.center ? 194 : 108), top: 12, width: 108}
  ];
  if (labels.center) primary.push({id:'center', label:labels.center, enabled:true, left:right-80, top:12, width:80});
  primary.push({id:'trace',label:trace.active?'停录':'运动记录',enabled:true,left:insetLeft+10,top:height-insetBottom-44,width:75});
  if(trace.hasData) primary.push({id:'trace-export',label:'复制记录',enabled:true,left:insetLeft+10,top:height-insetBottom-85,width:75});
  if(!paddle.panel && !paddle.ready && !pointerMode)
    primary.push({id:'play',label:started?'用触屏继续':'开始对打',enabled:true,left:(width-124)/2,top:height-insetBottom-59,width:124});
  return primary;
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
  if (!panel && !started) {
    ctx.fillStyle = '#f5e9d0';
    ctx.fillText('滑动屏幕移动球拍', width / 2, height - insetBottom - 7);
  }
  if (panel || bluetoothStatus === '等待连接') return;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a5c2be';
  var message = bluetoothFailure && shouldConnect ? bluetoothFailure + ' · 重连中' : (paddle.centerNotice || bluetoothStatus + (paddle.ready && motionHz ? " · " + motionHz : ""));
  ctx.fillText(message, width - insetRight - 12, 69, Math.min(260, width - insetRight - 30));
}
function frame(now) {
  var elapsed = previous === undefined ? 0 : now - previous;
  var panel = paddle.panel;
  var ready = !panel && (pointerMode || paddle.ready);
  if (foreground && ready) game.tick(elapsed, Date.now());
  previous = now;
  var view = game.view(), stamp = Date.now();
  if(foreground && ready && view.phase==='finished') {
    if(restartAt===null)restartAt=stamp+1100;
    if(stamp>=restartAt){game=Pingpong.createGame({...gameOptions,countdownMs:650});if(pointerMode)game.pointAt(0,.235);restartAt=null;view=game.view();trace.event('next-match');}
  }
  trace.frame(stamp,view,{mode:pointerMode?'触控':'半辅助对打',connected:paddle.ready});
  draw(width, height, view, ready, panel, insetLeft, started);
  draw.trace(trace.overlay(stamp),insetLeft);
  drawBluetooth(panel);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (selected) connectBluetooth();
