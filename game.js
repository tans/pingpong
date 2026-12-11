'use strict';
var Pingpong = require('./src/engine.js');
var game = Pingpong.createGame();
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
function aim(event) {
  var touch = event.touches[0] || event.changedTouches[0];
  if (touch) game.aim((touch.clientX / width - 0.5) / 0.42);
}
var touchStart;
wx.onTouchStart(function (event) {
  aim(event);
  var t = event.touches[0];
  touchStart = t ? {x: t.clientX, y: t.clientY, when: Date.now()} : null;
});
wx.onTouchMove(aim);
wx.onTouchEnd(function (event) {
  var end = event.changedTouches[0];
  if (touchStart && end && Date.now() - touchStart.when <= 310 &&
      Math.hypot(end.clientX - touchStart.x, end.clientY - touchStart.y) < 20) game.swing();
  touchStart = null;
});
if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(function () { touchStart = null; });
function frame(now) {
  game.tick(previous === undefined ? 0 : now - previous);
  previous = now;
  draw(width, height, game.view());
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
