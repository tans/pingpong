'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/sound.js')(function () { return wx.createWebAudioContext(); });
var gameOptions = {freePlay: true, strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact, bluetoothAssist:true};
var game = Pingpong.createGame(gameOptions);
var paddle = require('./src/hardware/paddle-session.js')({
  get: function (key) { return wx.getStorageSync(key); },
  set: function (key, value) { wx.setStorageSync(key, value); }
});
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
    onMotion: function (motion, now, packet) {
      retryDelay = 1500;
      var wasReady = paddle.ready;
      paddle.receive(motion, now, packet, function (control) {
        if (!paddle.ready || paused || !foreground) return;
        if (pointerMode || !started) {
          restartAt = null;
          game = Pingpong.createGame(gameOptions);
        }
        pointerMode = false;
        started = true;
        if (control.aim) game.aim(control.aim, control.predict);
        if (control.stroke) game.swingWithResult(control.stroke);
      });
      if (!wasReady && paddle.ready) bluetoothStatus = '球拍已连接';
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
  else bluetoothStatus = '球拍已断开';
}
if (typeof wx.onHide === 'function') wx.onHide(function () {
  foreground = false;
  if (started && !paddle.panel && game.view().phase !== 'finished') paused = true;
  touchStart = null;
  pauseBluetooth('background');
});
if (typeof wx.onShow === 'function') wx.onShow(function () {
  foreground = true;
  if (retryTimer === null && shouldConnect && selected) connectBluetooth();
});
var canvas = wx.createCanvas();
var ctx = canvas.getContext('2d');
var draw = require('./src/canvas.js')(ctx, wx.createOffscreenCanvas ? () => wx.createOffscreenCanvas({type:'2d'}) : null);
var width, height, previous;
var insetLeft = 0, insetRight = 0, insetBottom = 0;
var pointerMode = false, started = false, paused = false, restartAt = null;
function startMatch(restart) {
  sound.unlock();
  if (!restart && started && !paddle.ready) {
    pointerMode = true;
    game.pointAt(0, 0.235);
    return;
  }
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
  if (paused || !t || !pointerMode || !touchStart || touchStart.action || paddle.panel) return;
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
    if ((action === 'play' || action === 'match' || action === 'switch') && action === touchStart.action) {
      if (action === 'switch') {
        paused = false;
        previous = undefined;
        gameOptions.freePlay = !gameOptions.freePlay;
      } else if (!started) gameOptions.freePlay = action === 'play';
      startMatch(action === 'switch');
    } else if (action === 'pause' && action === touchStart.action) {
      paused = !paused;
      previous = undefined;
      if (!paused) sound.unlock();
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
        connectBluetooth();
      }
    } else if (action === 'center' && action === touchStart.action) {
      game.interruptSwing();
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
  if (paused && !paddle.panel) return primary.concat([
    {id:'pause', label:'继续对打', enabled:true, left:(width-154)/2, top:height/2, width:154},
    {id:'switch',label:gameOptions.freePlay?'重新开始 11 分赛':'重新开始自由对打',enabled:true,left:(width-154)/2,top:height/2+48,width:154}
  ]);
  if (started && !paddle.panel && (paddle.ready || pointerMode)) primary = [];
  if (started && !paddle.panel && (paddle.ready || pointerMode) && restartAt === null)
    primary.push({id:'pause',label:'暂停',enabled:true,left:insetLeft+12,top:height-insetBottom-52,width:72});
  if(!paddle.panel && !paddle.ready && !pointerMode)
    primary.push({id:'play',label:started?'用触屏继续':'自由对打',enabled:true,left:width/2-(started?62:128),top:height-insetBottom-59,width:124});
  if (!started && !paddle.panel && !paddle.ready)
    primary.push({id:'match',label:'11 分赛',enabled:true,left:width/2+4,top:height-insetBottom-59,width:124});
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
  if (paused && !panel) {
    ctx.fillStyle = 'rgba(16,44,48,.73)';
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = '#fff3df';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(gameOptions.freePlay ? '自由对打已暂停' : '11 分赛已暂停',width/2,height/2-22);
    ctx.font = 'bold 15px sans-serif';
  }
  buttons().forEach(function (b) {
    var connect = b.id === 'connect' && !bluetooth.isRunning();
    ctx.fillStyle = paused || b.id === 'play' ? '#f0d5a5' : connect ? '#9ce0b8' : '#363630';
    ctx.fillRect(b.left, b.top, b.width, 38);
    ctx.fillStyle = paused || b.id === 'play' || connect ? '#2f2923' : b.enabled ? '#fff2d6' : '#c6b8ee';
    ctx.fillText(b.label, b.left + b.width / 2, b.top + 24, b.width - 10);
  });
  if (!panel && !started) {
    ctx.fillStyle = '#f5e9d0';
    ctx.fillText('滑动屏幕移动球拍', width / 2, height - insetBottom - 7);
  }
  if (paused || panel || (started && (pointerMode || paddle.ready)) || bluetoothStatus === '等待连接') return;
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a5c2be';
  var message = bluetoothFailure && shouldConnect ? bluetoothFailure + ' · 重连中' : (paddle.centerNotice || (paddle.ready ? '球拍已连接' : bluetoothStatus));
  ctx.fillText(message, width - insetRight - 12, 69, Math.min(260, width - insetRight - 30));
}
function frame(now) {
  var elapsed = previous === undefined ? 0 : now - previous;
  var panel = paddle.panel;
  var ready = !panel && (pointerMode || paddle.ready);
  if (foreground && !paused && ready) game.tick(elapsed, Date.now());
  previous = now;
  var view = game.view(), stamp = Date.now();
  if(foreground && !paused && ready && view.phase==='finished') {
    if(restartAt===null)restartAt=stamp+1100;
    if(stamp>=restartAt){game=Pingpong.createGame({...gameOptions,countdownMs:650});if(pointerMode)game.pointAt(0,.235);restartAt=null;view=game.view();}
  }
  draw(width, height, view, ready, panel, insetLeft, started);
  drawBluetooth(panel);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (selected) connectBluetooth();
