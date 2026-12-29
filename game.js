'use strict';
var Pingpong = require('./src/engine.js');
var sensor = require('./src/hardware/wt9011dcl.js');
var sound = require('./src/wechat-sound.js')(wx);
var storage = {
  get: function (key) { return wx.getStorageSync(key); },
  set: function (key, value) { wx.setStorageSync(key, value); }
};
var gameOptions = {lake: Pingpong.createLake(storage), strokeAgeMs: sensor.MAX_STROKE_AGE_MS, onContact: sound.contact, bluetoothAssist:true};
var game = Pingpong.createGame(gameOptions);
var paddle = require('./src/hardware/paddle-session.js')(storage);
var flatSince = null;
var lastMotionAt = -Infinity;
function paddleAtRest(motion, now) {
  var a = motion.accelerationG;
  var g = motion.angularVelocityDps;
  // The module's Z axis is normal to the blade. Either face can rest on the table.
  var flat = Math.hypot(a.x, a.y) < .25 && Math.abs(Math.abs(a.z) - 1) < .08;
  var still = Math.hypot(g.x, g.y, g.z) < 6;
  if (!flat || !still) {
    flatSince = null;
    return false;
  }
  if (now - lastMotionAt > 250 || now < lastMotionAt) flatSince = null;
  lastMotionAt = now;
  if (flatSince === null) flatSince = now;
  return now - flatSince >= 3000;
}
var bluetoothStatus = '等待连接';
var bluetoothFailure = '';
var connectionBlock = '';
var awaitingPrivacy = false;
var privacyRequest = null;
if (typeof wx.onNeedPrivacyAuthorization === 'function' && typeof wx.openPrivacyContract === 'function') {
  wx.onNeedPrivacyAuthorization(function (resolve) {
    if (!foreground || !awaitingPrivacy || privacyRequest) {
      resolve({event: 'disagree'});
      return;
    }
    touchStart = null;
    privacyRequest = {resolve: resolve, failed: false};
  });
}
function handlePrivacyAction(action) {
  var request = privacyRequest;
  if (action === 'contract') {
    wx.openPrivacyContract({
      fail: function (err) {
        console.warn('[球拍] openPrivacyContract', err.errno, err.errMsg);
        request.failed = true;
      },
      success: function () { request.failed = false; }
    });
  } else if (action === 'agree' || action === 'disagree') {
    privacyRequest = null;
    request.resolve({event: action});
  }
}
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
  awaitingPrivacy = status.phase === 'privacy';
  if (!awaitingPrivacy) privacyRequest = null;
  if (status.reason === 'privacy-required' || status.reason === 'bluetooth-unavailable' ||
      status.reason === 'bluetooth-denied') {
    shouldConnect = false;
    connectionBlock = status.reason;
  }
  if (status.phase === 'error' || status.phase === 'stopped') {
    game.interruptSwing();
    flatSince = null;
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
async function connectBluetooth(interactive = false) {
  if (!foreground || !shouldConnect || bluetooth.isRunning()) return;
  connectionBlock = '';
  bluetoothStatus = selected ? '正在连接球拍…' : '正在查找球拍…';
  await bluetooth.start({
    interactive: interactive,
    device: selected,
    onDevice: function (device) {
      selected = device;
      paddle.select(device.deviceId, device.name);
      rememberDevice(device);
    },
    onMotion: function (motion, now, packet) {
      retryDelay = 1500;
      var wasReady = paddle.ready;
      if (paused || !foreground || paddle.panel || !wasReady) flatSince = null;
      paddle.receive(motion, now, packet, function (control) {
        if (!paddle.ready || paused || !foreground) return;
        if (!started) {
          restartAt = null;
          game = Pingpong.createGame(gameOptions);
        } else if (pointerMode) game.interruptSwing();
        pointerMode = false;
        started = true;
        if (restartAt === null && paddleAtRest(motion, now)) {
          paused = true;
          previous = undefined;
          touchStart = null;
          game.interruptSwing();
          return;
        }
        if (control.aim) game.aim(control.aim, control.predict);
        if (control.stroke) game.swingWithResult(control.stroke);
      });
      if (!wasReady && paddle.ready) bluetoothStatus = '球拍已连接';
    }
  });
  if (!selected) shouldConnect = false;
  if (!shouldConnect || !foreground) return;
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
  else if (!connectionBlock) bluetoothStatus = '球拍已断开';
}
function keepScreenOn() {
  if (typeof wx.setKeepScreenOn === 'function') wx.setKeepScreenOn({keepScreenOn: true});
}
if (typeof wx.onHide === 'function') wx.onHide(function () {
  foreground = false;
  if (started && game.view().phase !== 'finished') paused = true;
  previous = undefined;
  restartAt = null;
  touchStart = null;
  // Opening the privacy contract may temporarily hide the game.
  if (!privacyRequest) pauseBluetooth('background');
});
if (typeof wx.onShow === 'function') wx.onShow(function () {
  foreground = true;
  sound.unlock();
  keepScreenOn();
  if (retryTimer === null && shouldConnect && selected) connectBluetooth();
});
var canvas = wx.createCanvas();
var ctx = canvas.getContext('2d');
// Decode the packaged atlas once. Loading and failed-image fallback do not stall play.
var smileSprite = {image: null, ready: false};
if (typeof wx.createImage === 'function') {
  try {
    var smileImage = wx.createImage();
    smileSprite.image = smileImage;
    smileImage.onload = function () {
      smileSprite.ready = smileImage.width === 1024 && smileImage.height === 512;
    };
    smileImage.onerror = function () { smileSprite.ready = false; };
    smileImage.src = 'assets/smile-forehand.png';
  } catch (_) { smileSprite.ready = false; }
}
var draw = require('./src/canvas.js')(ctx, wx.createOffscreenCanvas ? () => wx.createOffscreenCanvas({type:'2d'}) : null, canvas, smileSprite);
var width, height, previous, lastDraw;
var insetLeft = 0, insetRight = 0, insetTop = 0, insetBottom = 0;
var portrait, buttonHeight, connectionRight, hudTop;
var pointerMode = false, started = false, paused = false, restartAt = null;
var pointer = {x: 0, y: 0.235};
function startMatch() {
  sound.unlock();
  paused = false;
  flatSince = null;
  previous = undefined;
  if (started && !paddle.ready) {
    pointerMode = true;
    game.pointAt(pointer.x, pointer.y);
    return;
  }
  game = Pingpong.createGame(gameOptions);
  started = true;
  restartAt = null;
  pointerMode = !paddle.ready;
  if (pointerMode) {
    pointer = {x: 0, y: 0.235};
    game.pointAt(pointer.x, pointer.y);
  }
}
function resize(info) {
  touchStart = null;
  lastDraw = undefined;
  var windowInfo = typeof wx.getWindowInfo === 'function' ? wx.getWindowInfo() : wx.getSystemInfoSync();
  var size = info && (info.size || info) || windowInfo;
  width = size.windowWidth || windowInfo.windowWidth;
  height = size.windowHeight || windowInfo.windowHeight;
  var safeArea = windowInfo.safeArea;
  insetLeft = safeArea ? Math.max(0, safeArea.left) : 0;
  insetRight = safeArea ? Math.max(0, width - safeArea.right) : 0;
  insetTop = safeArea ? Math.max(0, safeArea.top) : 0;
  insetBottom = safeArea ? Math.max(0, height - safeArea.bottom) : 0;
  portrait = height > width;
  buttonHeight = portrait ? 46 : 40;
  hudTop = portrait ? insetTop : 0;
  connectionRight = width - insetRight - 12;
  if (typeof wx.getMenuButtonBoundingClientRect === 'function') {
    var menu = wx.getMenuButtonBoundingClientRect();
    if (menu && menu.left > width / 2 && menu.left < width) {
      if (portrait && menu.bottom > 0) hudTop = Math.max(hudTop, menu.bottom);
      connectionRight = Math.min(connectionRight, menu.left - 8);
    }
  }
  var ratio = Math.min(3, windowInfo.pixelRatio || 1);
  canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);
}
resize();
if (typeof wx.onWindowResize === 'function') wx.onWindowResize(resize);
var touchStart;
function activeTouch(touches) {
  return Array.from(touches).find(function (touch) { return touch.identifier === touchStart.id; });
}
function movePaddle(t) {
  if (privacyRequest || paused || !t || !pointerMode || !touchStart || touchStart.action || paddle.panel) return;
  pointer = draw.aimAt(t.clientX, t.clientY);
  game.pointAt(pointer.x, pointer.y);
}
wx.onTouchStart(function (event) {
  if (!foreground || touchStart) return;
  var t = (event.changedTouches || event.touches)[0];
  if (!t) return;
  touchStart = {id: t.identifier, x: t.clientX, y: t.clientY, action: buttonAt(t.clientX, t.clientY)};
  movePaddle(t);
});
if (typeof wx.onTouchMove === 'function') wx.onTouchMove(function (event) {
  if (!touchStart) return;
  var t = activeTouch(event.touches);
  if (t && Math.hypot(t.clientX - touchStart.x, t.clientY - touchStart.y) >= 20) touchStart.moved = true;
  movePaddle(t);
});
wx.onTouchEnd(function (event) {
  if (!touchStart) return;
  var end = activeTouch(event.changedTouches);
  if (!end) return;
  if (!touchStart.moved &&
      Math.hypot(end.clientX - touchStart.x, end.clientY - touchStart.y) < 20) {
    var action = buttonAt(end.clientX, end.clientY);
    if (privacyRequest) {
      if (action === touchStart.action) handlePrivacyAction(action);
    } else if (action === 'play' && action === touchStart.action) {
      startMatch();
    } else if (action === 'pause' && action === touchStart.action) {
      paused = !paused;
      flatSince = null;
      previous = undefined;
      if (!paused) sound.unlock();
    } else if (action === 'connect' && action === touchStart.action) {
      if (needsBluetoothSettings()) {
        wx.openSetting({
          success: function (result) {
            if (result.authSetting && result.authSetting['scope.bluetooth'] === false) return;
            connectionBlock = 'retry';
            bluetoothStatus = '请重新连接球拍';
          },
          fail: function (err) {
            console.warn('[球拍] openSetting', err.errCode, err.errMsg);
            connectionBlock = 'retry';
            bluetoothStatus = '请在手机设置中允许微信使用蓝牙';
          }
        });
      } else if (bluetooth.isRunning() || retryTimer !== null) {
        shouldConnect = false;
        selected = null;
        rememberDevice(null);
        pauseBluetooth();
      } else {
        sound.unlock();
        bluetoothFailure = '';
        shouldConnect = true;
        retryDelay = 1500;
        connectBluetooth(true);
      }
    } else if (action === 'center' && action === touchStart.action) {
      game.interruptSwing();
      paddle.act('center');
    }
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function (event) {
  if (touchStart && (!event.changedTouches || activeTouch(event.changedTouches))) touchStart = null;
});
function controlTop() {
  return height - insetBottom - Math.max(80, Math.min(102, height * .115));
}
function needsBluetoothSettings() {
  return connectionBlock === 'bluetooth-denied' && typeof wx.openSetting === 'function';
}
function buttons() {
  if (privacyRequest) {
    var half = Math.min(150, (width - 40) / 2);
    var x = width / 2, y = height / 2;
    var choices = [
      {id:'contract', label:'查看《用户隐私保护指引》', left:x-half, top:y-15, width:half*2},
      {id:'disagree', label:'暂不连接', left:x-half, top:y+42, width:half-5}
    ];
    if (!privacyRequest.failed) {
      choices.push({id:'agree', label:'同意并连接', accent:true, left:x+5, top:y+42, width:half-5});
    }
    return choices;
  }
  var labels = paddle.actions();
  var connect = '连接蓝牙球拍';
  if (retryTimer !== null) connect = '停止重连';
  else if (bluetooth.isRunning()) connect = '断开球拍';
  else if (needsBluetoothSettings()) connect = '打开设置';
  else if (connectionBlock) connect = '重新连接';
  var ready = pointerMode || paddle.ready;
  var available = width - insetLeft - insetRight;
  var mid = insetLeft + available / 2;
  var playWidth = portrait ? Math.min(192, available * .46) : 154;
  var connectWidth = portrait ? Math.min(144, available * .38) : 108;
  var paired = portrait && !paused && !paddle.panel && !ready && !labels.center;
  var top = portrait ? controlTop() : insetTop + 12;
  var rowWidth = connectWidth + (labels.center ? 88 : 0);
  var right = portrait ? mid + rowWidth / 2 : connectionRight;
  var center = (portrait ? mid : width / 2) - playWidth / 2;
  if (paired) {
    center = mid - (playWidth + connectWidth + 12) / 2;
    right = center + playWidth + 12 + connectWidth;
  } else if (portrait && labels.center && !ready && !paused && !paddle.panel) {
    top -= buttonHeight + 8;
  }
  var primary = [];
  if (!started || paused || paddle.panel || (!paddle.ready && !pointerMode)) {
    if (labels.center) {
      primary.push({id:'center', label:labels.center, left:right-80, top:top, width:80});
      right -= 88;
    }
    primary.push({id:'connect', label:connect, left:right-connectWidth, top:top, width:connectWidth});
  }
  if (paused && !paddle.panel) return primary.concat([
    {id:ready ? 'pause' : 'play', label:ready ? '继续对打' : '用触屏继续', accent:true, left:center, top:height/2, width:playWidth}
  ]);
  if (started && !paddle.panel && ready && restartAt === null)
    primary.push({id:'pause',label:'暂停',left:insetLeft+16,top:height-insetBottom-56,width:72});
  if (!paddle.panel && !ready)
    primary.push({id:'play',label:started?'用触屏继续':'开始 11 分赛',accent:true,left:center,top:portrait ? controlTop() : height-insetBottom-60,width:playWidth});
  return primary;
}
function buttonAt(x, y) {
  var item = buttons().find(function (b) {
    return x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + buttonHeight;
  });
  return item && item.id;
}
function drawControls(panel) {
  ctx.save();
  ctx.textAlign = 'center';
  if (privacyRequest) {
    ctx.fillStyle = 'rgba(12,39,43,.94)';
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = '#fff3df';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText('连接智能球拍', width/2, height/2-88);
    ctx.font = '14px sans-serif';
    ctx.fillText('游戏通过蓝牙读取挥拍动作，用于控制球拍。', width/2, height/2-59, width-32);
    var hint = privacyRequest.failed ? '指引打开失败，请重新查看或取消连接' : '请阅读隐私指引，暂不连接也可用触屏对打。';
    ctx.fillText(hint, width/2, height/2-35, width-32);
  } else if (paused && !panel) {
    ctx.fillStyle = 'rgba(16,44,48,.73)';
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle = '#fff3df';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('11 分赛已暂停',width/2,height/2-22);
  }
  var controls = buttons();
  controls.forEach(function (b) {
    var h = buttonHeight;
    var connect = b.id === 'connect' && !bluetooth.isRunning() && retryTimer === null;
    ctx.fillStyle = b.accent ? '#ffbf83' : connect ? '#8ad5c5' : '#17383aeb';
    ctx.beginPath();
    ctx.moveTo(b.left + 10, b.top);
    ctx.arcTo(b.left + b.width, b.top, b.left + b.width, b.top + h, 10);
    ctx.arcTo(b.left + b.width, b.top + h, b.left, b.top + h, 10);
    ctx.arcTo(b.left, b.top + h, b.left, b.top, 10);
    ctx.arcTo(b.left, b.top, b.left + b.width, b.top, 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.accent ? '#382431' : connect ? '#17353a' : '#fff3df';
    ctx.font = b.accent ? 'bold 16px sans-serif' : 'bold 13px sans-serif';
    ctx.fillText(b.label, b.left + b.width / 2, b.top + h / 2 + 5, b.width - 12);
  });
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#fff3df';
  if (!privacyRequest && !panel && !started) ctx.fillText('滑动屏幕移动球拍，靠近来球自动回击',
    (width + insetLeft - insetRight) / 2, portrait ? controlTop() + 69 : height - insetBottom - 6,
    width - insetLeft - insetRight - 24);
  var connection = controls.find(function (b) { return b.id === 'connect'; });
  if (!panel && connection && bluetoothStatus !== '等待连接') {
    ctx.textAlign = portrait ? 'center' : 'right';
    var message = bluetoothFailure && shouldConnect ? bluetoothFailure + ' · 重连中' : (paddle.centerNotice || bluetoothStatus);
    var x = portrait ? (width + insetLeft - insetRight) / 2 : width - insetRight - 12;
    var y = portrait ? connection.top - 12 : insetTop + 70;
    ctx.fillText(message, x, y, Math.min(260, width - insetRight - insetLeft - 24));
  }
  ctx.restore();
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!foreground) return;
  var elapsed = previous === undefined ? 0 : now - previous;
  previous = now;
  var panel = paddle.panel;
  var ready = !panel && (pointerMode || paddle.ready);
  var playing = ready && !paused && !privacyRequest;
  // Keep the simulation clock separate from the slower menu and pause redraws.
  if (!playing && elapsed > 0 && lastDraw !== undefined) {
    var interval = started || panel ? 100 : 1000 / 30;
    if (now - lastDraw < interval - 1) return;
  }
  lastDraw = now;
  if (playing) game.tick(elapsed, Date.now());
  var view = game.view();
  if (playing && view.phase === 'finished') {
    if (restartAt === null) restartAt = now + 1100;
    if (now >= restartAt) {
      game = Pingpong.createGame({...gameOptions, countdownMs:650});
      if (pointerMode) game.pointAt(pointer.x, pointer.y);
      restartAt = null;
      view = game.view();
    }
  }
  draw(width, height, view, ready, panel, hudTop, started);
  drawControls(panel);
}
requestAnimationFrame(frame);
keepScreenOn();
if (selected) connectBluetooth();
