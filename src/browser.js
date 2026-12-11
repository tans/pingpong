'use strict';
(function () {
  var canvas = document.querySelector('canvas');
  var ctx = canvas.getContext('2d');
  var game = Pingpong.createGame();
  var draw = PingpongCanvas(ctx);
  var width, height, previous, touchStart;
  function resize() {
    width = canvas.clientWidth; height = canvas.clientHeight;
    var ratio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
    ctx.scale(ratio, ratio);
  }
  function aim(event) {
    game.aim((event.clientX / width - 0.5) / 0.42);
  }
  resize(); window.addEventListener('resize', resize);
  canvas.addEventListener('pointermove', aim);
  canvas.addEventListener('pointerdown', function (event) {
    aim(event);
    touchStart = {id:event.pointerId, x:event.clientX, y:event.clientY, when:performance.now()};
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointerup', function (event) {
    if (touchStart && touchStart.id === event.pointerId && performance.now() - touchStart.when <= 310 &&
        Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y) < 24) game.swing();
    touchStart = null;
  });
  canvas.addEventListener('pointercancel', function () { touchStart = null; });
  window.addEventListener('keydown', function (event) {
    if (event.code === 'Space') {
      event.preventDefault(); if (!event.repeat) game.swing();
    } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      event.preventDefault(); game.aim(game.view().paddle + (event.code === 'ArrowLeft' ? -0.14 : 0.14));
    }
  });
  function frame(now) {
    game.tick(previous === undefined ? 0 : now - previous); previous = now;
    draw(width, height, game.view());
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
