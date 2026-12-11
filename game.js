'use strict';
var Pingpong = require('./src/engine.js');
var game = Pingpong.createGame();
var createSwingDetector = require('./src/hardware/wt9011dcl.js').createSwingDetector;
var bluetoothStatus = '等待连接';
var ready = false;
var bluetooth = require('./src/hardware/wechat-ble.js').createProbe(wx, function (status) {
  ready = status.phase === 'ready';
  bluetoothStatus = status.message;
});
function stopBluetooth() {
  ready = false;
  bluetoothStatus = '球拍已断开，训练暂停。';
  bluetooth.stop();
}
if (typeof wx.onHide === 'function') wx.onHide(stopBluetooth);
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
      if (bluetooth.isRunning()) stopBluetooth();
      else {
        var detectsSwing = createSwingDetector();
        bluetooth.start({onMotion: function (motion, now) {
          if (detectsSwing(motion, now)) game.swing();
        }});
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
  ctx.fillText(bluetooth.isRunning() ? '断开球拍' : '连接蓝牙球拍', width - 122, 39);
  ctx.fillStyle = '#182c2c'; ctx.fillRect(12, height - 100, width - 24, 30);
  ctx.fillStyle = '#f7f2df';
  ctx.fillText(bluetoothStatus, 20, height - 80, width - 40);
}
function frame(now) {
  if (ready) game.tick(previous === undefined ? 0 : now - previous);
  previous = now;
  draw(width, height, game.view(), ready);
  drawBluetooth();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
