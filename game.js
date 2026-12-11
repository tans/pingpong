'use strict';
var Pingpong = require('./src/engine.js');
var game = Pingpong.createGame();
var probeStatus = null;
var probe = require('./src/hardware/wechat-ble.js').createProbe(wx, function (status) { probeStatus = status; });
if (typeof wx.onHide === 'function') wx.onHide(function () { probe.stop(); });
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
    if (isProbeButton(touchStart) && isProbeButton({x:end.clientX,y:end.clientY})) {
      if (probe.isRunning()) probe.stop();
      else probe.start();
    } else if (!isProbeButton(touchStart) && !probe.isRunning()) game.swing();
  }
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function isProbeButton(point) {
  return point.x >= width - 112 && point.y >= 12 && point.y <= 54;
}
function drawProbe() {
  ctx.fillStyle = '#273f3e'; ctx.fillRect(width - 112, 12, 100, 42);
  ctx.font = '14px sans-serif'; ctx.fillStyle = '#f7f2df';
  ctx.fillText(probe.isRunning() ? '停止蓝牙测试' : '蓝牙测试', width - 104, 39);
  if (!probeStatus) return;
  ctx.fillStyle = '#182c2c'; ctx.fillRect(12, height - 116, width - 24, 53);
  ctx.fillStyle = '#f7f2df';
  ctx.fillText(probeStatus.message, 20, height - 95, width - 40);
  if (probeStatus.frames !== undefined) {
    var reading = probeStatus.frames + ' 帧 · ' +
      (probeStatus.hz === null ? '—' : probeStatus.hz.toFixed(1)) + ' 帧/秒 · ' +
      (probeStatus.estimatedG === null ? '—' : probeStatus.estimatedG.toFixed(2)) + ' g（按默认模式估算）';
    ctx.fillText(reading, 20, height - 73, width - 40);
  }
}
function frame(now) {
  if (!probe.isRunning()) game.tick(previous === undefined ? 0 : now - previous);
  previous = now;
  draw(width, height, game.view());
  drawProbe();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
