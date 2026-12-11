(function (root, make) {
  var api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PingpongCanvas = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function renderer(ctx) {
    var W, H, table;
    var displayedX = 0, displayedLift = 0;
    var floor = -0.54;
    var netDepth = 0.52;

    function p(x, d, height) {
      var z = 1 / (1 + Math.max(-0.3, d) * 1.62);
      return [W / 2 + x * table * z, H * 0.24 + H * 0.48 * z - (height || 0) * H * z * 0.67];
    }

    function linear(y1, y2, top, bottom) {
      var gradient = ctx.createLinearGradient(0, y1, 0, Math.max(y2, y1 + 1));
      if (!gradient) return top;
      gradient.addColorStop(0, top);
      gradient.addColorStop(1, bottom);
      return gradient;
    }

    function path(points, closed) {
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (var i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
      if (closed) ctx.closePath();
    }

    function line(points, color, width) {
      path(points, false);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }

    function polygon(points, color) {
      path(points, true);
      ctx.fillStyle = color;
      ctx.fill();
    }

    function ellipse(x, y, rx, ry, fill) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
    }

    function label(str, x, y, color, size, bold, maxWidth) {
      ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(str, x, y, maxWidth || Math.max(1, W - x - 12));
    }

    function room() {
      var horizon = H * 0.44;
      ctx.fillStyle = linear(0, horizon, '#172329', '#39494a');
      ctx.fillRect(0, 0, W, horizon);
      ctx.fillStyle = linear(horizon, H, '#5b6056', '#303c38');
      ctx.fillRect(0, horizon, W, H - horizon);
      ctx.fillStyle = '#202d31';
      ctx.fillRect(0, horizon - 4, W, 5);
      for (var x = -3; x <= 3; x++) {
        line([[W / 2 + x * W * 0.09, horizon], [W / 2 + x * W * 0.43, H]], '#d3c6a31a', 1);
      }
      for (var row = 1; row <= 4; row++) {
        var y = horizon + (H - horizon) * Math.pow(row / 5, 1.75);
        line([[0, y], [W, y]], '#131f2340', 1);
      }
      var shadow = p(0, 0.44, floor);
      ellipse(shadow[0], shadow[1], table * 1.53, H * 0.065, '#17232480');
    }

    function tableTop() {
      [-0.8, 0.8].forEach(function (x) {
        line([p(x, 0.91, floor), p(x, 0.91, -0.04)], '#17252b', 6);
        line([p(x, 0.24, floor), p(x, 0.24, -0.04)], '#1b292f', 9);
        line([p(x - 0.014, 0.24, floor), p(x - 0.014, 0.24, -0.04)], '#889797', 1);
      });
      var nearLeft = p(-1, 0), nearRight = p(1, 0);
      var farLeft = p(-1, 1), farRight = p(1, 1);
      polygon([nearLeft, nearRight, p(1, 0, -0.048), p(-1, 0, -0.048)], '#193d43');
      polygon([nearLeft, farLeft, farRight, nearRight], linear(farLeft[1], nearLeft[1], '#267d77', '#105959'));
      line([p(-0.97, 0.012), p(-0.97, 0.986), p(0.97, 0.986), p(0.97, 0.012), p(-0.97, 0.012)],
        '#e8f0d8', 1.8);
      line([p(0, 0.012), p(0, 0.986)], '#d8e8d4a8', 1);
      line([p(-1.03, netDepth - 0.025), p(1.03, netDepth - 0.025)], '#143e446e', 4);
    }

    function net() {
      var bottom = 0.008, top = 0.105;
      polygon([p(-1.035, netDepth, bottom), p(1.035, netDepth, bottom),
        p(1.035, netDepth, top), p(-1.035, netDepth, top)], '#15292dc9');
      for (var mesh = -1; mesh <= 1.02; mesh += 0.048) {
        line([p(mesh, netDepth, bottom), p(mesh, netDepth, top)], '#839d9160', 0.7);
      }
      for (var thread = 1; thread < 5; thread++) {
        var height = bottom + (top - bottom) * thread / 5;
        line([p(-1.035, netDepth, height), p(1.035, netDepth, height)], '#839d9159', 0.7);
      }
      line([p(-1.04, netDepth, top), p(1.04, netDepth, top)], '#e4e8d5', 2);
      [-1.05, 1.05].forEach(function (x) {
        line([p(x, netDepth, -0.025), p(x, netDepth, 0.116)], '#b3c1bd', 3);
      });
    }

    function paddle(x, depth, height, close, active) {
      var point = p(x, depth, height);
      var size = Math.max(close ? 24 : 13, table * (close ? 0.14 : 0.075));
      var handle = linear(size * 0.4, size * 1.7, '#e0ba81', '#9b6540');
      var face = close ? linear(-size, size, '#d66350', '#92382f') : linear(-size, size, '#dfb679', '#9d5737');
      ctx.save();
      ctx.translate(point[0], point[1]);
      ctx.rotate((close ? -0.31 : 0.38) + x * 0.19 + (active ? 0.44 : 0));
      ctx.fillStyle = handle;
      ctx.fillRect(-size * 0.19, size * 0.54, size * 0.38, size * 0.96);
      ellipse(2, 3, size, size * 0.81, '#42342b');
      ellipse(0, 0, size, size * 0.81, face);
      ctx.strokeStyle = '#e6c596';
      ctx.lineWidth = close ? 1.8 : 1.2;
      ctx.stroke();
      ctx.restore();
    }

    function ballShadow(ball, radius) {
      if (ball.depth < 0 || ball.depth > 1) return;
      var shadow = p(ball.x, ball.depth, 0);
      ellipse(shadow[0] + ball.y * 12, shadow[1], radius * (0.95 + ball.y),
        radius * 0.33, 'rgba(8, 28, 29, ' + Math.max(0.1, 0.48 - ball.y) + ')');
    }

    function drawBall(ball, radius) {
      var pos = p(ball.x, ball.depth, ball.y);
      var highlight = ctx.createRadialGradient(pos[0] - radius * 0.32, pos[1] - radius * 0.43, 0,
        pos[0], pos[1], radius);
      if (highlight) {
        highlight.addColorStop(0, '#fffef4');
        highlight.addColorStop(0.62, '#f4ebd3');
        highlight.addColorStop(1, '#b9a887');
      }
      ctx.beginPath();
      ctx.arc(pos[0], pos[1], radius, 0, Math.PI * 2);
      ctx.fillStyle = highlight || '#fff4d5';
      ctx.fill();
    }

    function hud(view, ready, panel) {
      ctx.fillStyle = linear(0, 112, '#101a20dc', '#101a2000');
      ctx.fillRect(0, 0, W, 112);
      ctx.fillStyle = linear(H - 108, H, '#121d2100', '#111b20ee');
      ctx.fillRect(0, H - 108, W, 108);
      label('乒乓球反应训练', 20, 35, '#f7f3e6', 20, true);
      label(view.drill, 21, 61, '#cfdfd6', 14, false);
      label('命中 ' + view.hits + ' / ' + view.total + '    连击 ' + view.streak, 21, 83, '#e4e9dc', 13, false);
      if (view.outcome && !panel) {
        var timing = view.timing === null ? '' : '   ' + (view.timing <= 0 ? '早 ' : '晚 ') + Math.abs(view.timing) + ' ms';
        label(view.outcome + timing, 21, H - 49, view.phase === 'return' ? '#b9e8c0' : '#f8e7ca', 19, true);
      }
      var hint = ready ? '球靠近时挥拍，转动拍面控制回球'
        : panel ? panel.hint || '热身完成后自动开始训练' : '连接球拍，朝向球台中央';
      label(hint, 21, H - 22, '#e4e9dc', 13, false);
      if (panel) {
        var lines = panel.lines || (panel.meter ? [panel.meter] : []);
        var boxWidth = Math.min(W - 36, 365);
        var boxHeight = 66 + lines.length * 20;
        var left = (W - boxWidth) / 2;
        var top = Math.max(8, Math.min(Math.max(102, H * 0.25), H - boxHeight - 44));
        ctx.fillStyle = '#101c20ed';
        ctx.fillRect(left, top, boxWidth, boxHeight);
        label(panel.title, left + 16, top + 26, '#f7f3e6', 18, true, boxWidth - 32);
        label(panel.detail, left + 16, top + 49, '#cfdfd6', 14, false, boxWidth - 32);
        lines.forEach(function (entry, i) {
          label(entry, left + 16, top + 70 + i * 20, '#f7f3e6', 14, false, boxWidth - 32);
        });
      }
    }

    return function draw(width, height, view, ready, panel, elapsed) {
      W = width;
      H = height;
      table = Math.min(W * 0.44, H * 0.70);
      room();
      tableTop();
      paddle(view.opponent, 1.14, 0.17, false, false);
      var ball = view.ball;
      var radius = ball && Math.max(3, Math.min(10, Math.min(9, table * 0.029) / (1 + Math.max(-0.2, ball.depth) * 1.6)));
      if (ball) {
        ballShadow(ball, radius);
        if (ball.depth >= netDepth) drawBall(ball, radius);
      }
      net();
      var follow = 1 - Math.exp(-Math.max(0, Math.min(elapsed || 0, 100)) / (view.swing ? 48 : 115));
      displayedX += (view.paddle - displayedX) * follow;
      displayedLift += (view.lift - displayedLift) * follow;
      paddle(displayedX, -0.22, 0.18 + displayedLift * 0.12, true, view.swing);
      if (ball && ball.depth < netDepth) drawBall(ball, radius);
      hud(view, ready, panel);
    };
  }
  return renderer;
});
