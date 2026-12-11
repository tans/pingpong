(function (root, make) {
  var api = make();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PingpongCanvas = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  function renderer(ctx) {
    var W, H, table;
    function p(x, d, height) {
      var z = 1 / (1 + Math.max(-0.3, d) * 1.62);
      return [W / 2 + x * table * z, H * 0.27 + H * 0.46 * z - (height || 0) * H * z * 0.75];
    }
    function line(points, color, width) {
      ctx.beginPath();
      points.forEach(function (point, i) { if (!i) ctx.moveTo(point[0], point[1]); else ctx.lineTo(point[0], point[1]); });
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
    }
    function polygon(points, color) {
      ctx.beginPath();
      points.forEach(function (point, i) { if (!i) ctx.moveTo(point[0], point[1]); else ctx.lineTo(point[0], point[1]); });
      ctx.closePath(); ctx.fillStyle = color; ctx.fill();
    }
    function paddle(x, depth, color, close, active) {
      var point = p(x, depth, close ? 0.24 : 0.20);
      var size = Math.max(close ? 25 : 12, table * (close ? 0.16 : 0.09));
      ctx.save(); ctx.translate(point[0], point[1]); ctx.rotate((close ? -0.35 : 0.36) + (active ? 0.34 : 0));
      ctx.fillStyle = '#c6a578'; ctx.fillRect(-size * 0.16, size * 0.50, size * 0.32, size);
      ctx.beginPath(); ctx.ellipse(0, 0, size, size * 0.82, 0, 0, Math.PI * 2);
      ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#fff0da'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }
    function label(str, x, y, color, size, bold) {
      ctx.font = (bold ? 'bold ' : '') + size + 'px sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(str, x, y);
    }
    return function draw(width, height, view, ready) {
      W = width; H = height; table = Math.min(W * 0.36, H * 0.62);
      ctx.fillStyle = '#111c22'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#192930'; ctx.fillRect(0, H * 0.44, W, H * 0.56);
      ctx.fillStyle = '#25383d'; ctx.fillRect(0, H * 0.44, W, 2);
      polygon([p(-1, 1), p(1, 1), p(1, 0), p(-1, 0)], '#149382');
      polygon([p(-1, 0), p(1, 0), p(1, 0, -0.028), p(-1, 0, -0.028)], '#0d665d');
      line([p(-1, 0), p(-1, 1), p(1, 1), p(1, 0), p(-1, 0)], '#e1f1e8', 2);
      line([p(0, 0), p(0, 1)], '#e1f1e8', 1);
      paddle(view.opponent, 1.15, '#e2bb62', false, false);
      var net = [p(-1.04, 0.52), p(1.04, 0.52), p(1.04, 0.52, 0.105), p(-1.04, 0.52, 0.105)];
      polygon(net, '#173940dd'); line([net[3], net[2]], '#d5e6e4', 2);
      for (var i = -1; i <= 1.01; i += 0.1) line([p(i, 0.52), p(i, 0.52, 0.105)], '#416367', 1);
      paddle(view.paddle * 0.84, -0.22, view.swing ? '#ffb68b' : '#f47762', true, view.swing);
      if (view.ball) {
        var ball = view.ball, pos = p(ball.x, ball.depth, ball.y);
        if (ball.depth >= 0 && ball.depth <= 1) {
          var shadow = p(ball.x, ball.depth);
          ctx.beginPath(); ctx.ellipse(shadow[0], shadow[1], 6, 2.4, 0, 0, Math.PI * 2); ctx.fillStyle = '#15463f'; ctx.fill();
        }
        var radius = Math.max(3, Math.min(11, 8.5 / (1 + Math.max(-0.2, ball.depth) * 1.6)));
        ctx.beginPath(); ctx.arc(pos[0], pos[1], radius, 0, Math.PI * 2);
        ctx.fillStyle = '#fff4d5'; ctx.fill(); ctx.strokeStyle = '#cd9c57'; ctx.lineWidth = 1; ctx.stroke();
      }
      label('PINGPONG / 反应训练', 18, 42, '#f7f2df', 19, true);
      label(view.drill, 18, 66, '#a9cfbf', 14, false);
      label('命中 ' + view.hits + '/' + view.total + ' · 连击 ' + view.streak, 18, 87, '#c8d6d2', 13, false);
      if (view.outcome) label(view.outcome + ((view.phase === 'return' || view.phase === 'result') && view.timing !== null ?
        '  ' + (view.timing <= 0 ? '早 ' : '晚 ') + Math.abs(view.timing) + ' ms（相对理想时机）' : ''),
        18, H - 53, view.phase === 'return' ? '#bbe9bb' : '#fff0d0', 15, true);
      label(ready ? '等球靠近 · 挥动球拍击球' : '连接蓝牙球拍后开始训练', 18, H - 25, '#d7e3db', 13, false);
    };
  }
  return renderer;
});
