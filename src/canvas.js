(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./physics/court').COURT);
  else root.PingpongCanvas = make(root.PingpongCourt.COURT);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (court) {
  'use strict';

  const NET_DEPTH = 0.5;
  const NET_WIDTH = court.netHalfWidth / court.halfWidth;
  const INK = '#fff9ff';
  const MUTED = '#dfd6fb';
  const PADDLE = {face: ['#ff5b56', '#e23133'], back: ['#ff6860', '#ce292c'], rim: '#f5ebe1'};

  function renderer(ctx) {
    let width, height, table, horizon, baseline, scoreY;

    function perspective(depth) { return 1 / (1 + Math.max(-0.25, depth) * 1.68); }

    function p(x, depth, y = 0) {
      const scale = perspective(depth);
      return [width / 2 + x * table * scale,
        horizon + (baseline - horizon - y * table / court.halfWidth) * scale];
    }

    function depthAt(z) { return (court.halfLength - z) / (2 * court.halfLength); }

    function worldPoint([x, y, z]) { return p(x / court.halfWidth, depthAt(z), y); }

    function linear(y1, y2, top, bottom) {
      const gradient = ctx.createLinearGradient(0, y1, 0, Math.max(y2, y1 + 1));
      if (!gradient) return top;
      gradient.addColorStop(0, top);
      gradient.addColorStop(1, bottom);
      return gradient;
    }

    function path(points, closed) {
      ctx.beginPath();
      ctx.moveTo(points[0][0], points[0][1]);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
      if (closed) ctx.closePath();
    }

    function line(points, color, weight) {
      path(points, false);
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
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

    function label(str, x, y, color, size, weight, align = 'left', maxWidth = width - 32) {
      ctx.font = weight + ' ' + size + 'px "Avenir Next", "PingFang SC", sans-serif';
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(str, x, y, Math.max(1, maxWidth));
    }

    function room() {
      const seam = p(0, 1, court.floor)[1];
      ctx.fillStyle = '#2f2475';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = linear(seam, height, '#382b81', '#23185f');
      ctx.fillRect(0, seam, width, height - seam);
      line([[0, seam], [width, seam]], '#ffffff19', 1);
      const shadow = p(0, 0.27, court.floor);
      const shadowY = Math.min(height - 3, shadow[1]);
      ellipse(shadow[0], shadowY, table * 0.94, table * 0.073, '#080f14a0');
    }

    function tableTop() {
      for (const x of [-0.76, 0.76]) {
        for (const depth of [0.88, 0.15]) {
          polygon([p(x - 0.016, depth), p(x + 0.016, depth),
            p(x + 0.040, depth, court.floor), p(x + 0.004, depth, court.floor)], '#241950');
          line([p(x - 0.016, depth, -0.04), p(x + 0.004, depth, court.floor)], '#665499', 1);
        }
      }
      const nearLeft = p(-1, 0), nearRight = p(1, 0);
      const farLeft = p(-1, 1), farRight = p(1, 1);
      polygon([nearLeft, nearRight, p(1, 0, -court.tableThickness), p(-1, 0, -court.tableThickness)], '#271b65');
      polygon([farLeft, farRight, p(1, NET_DEPTH), p(-1, NET_DEPTH)], '#5945bd');
      polygon([p(-1, NET_DEPTH), p(1, NET_DEPTH), nearRight, nearLeft], '#4331a4');
      line([p(-0.975, 0.008), p(-0.975, 0.989), p(0.975, 0.989), p(0.975, 0.008), p(-0.975, 0.008)],
        '#e9e3ff', Math.max(1.15, table * 0.0045));
      line([p(0, 0.008), p(0, 0.989)], '#e9e3ff80', 1);
    }

    function net() {
      const top = court.netHeight;
      polygon([p(-NET_WIDTH, NET_DEPTH), p(NET_WIDTH, NET_DEPTH),
        p(NET_WIDTH, NET_DEPTH, top), p(-NET_WIDTH, NET_DEPTH, top)], '#26194aaf');
      for (let x = -NET_WIDTH; x <= NET_WIDTH; x += 0.047) {
        line([p(x, NET_DEPTH), p(x, NET_DEPTH, top)], '#e9e3ff38', 0.7);
      }
      for (let row = 1; row < 5; row++) {
        line([p(-NET_WIDTH, NET_DEPTH, top * row / 5), p(NET_WIDTH, NET_DEPTH, top * row / 5)], '#e9e3ff38', 0.7);
      }
      line([p(-NET_WIDTH, NET_DEPTH, top), p(NET_WIDTH, NET_DEPTH, top)], '#d9e5d2', 1.7);
      for (const x of [-NET_WIDTH, NET_WIDTH]) {
        line([p(x, NET_DEPTH, -court.tableThickness), p(x, NET_DEPTH, top + 0.008)], '#7f9c94', 2.5);
      }
    }

    function racket(shape) {
      const front = shape.front.map(worldPoint);
      const back = shape.back.map(worldPoint);
      const face = shape.frontVisible ? front : back;
      const far = shape.frontVisible ? back : front;
      const ys = face.map(point => point[1]);
      const [top, bottom] = shape.frontVisible ? PADDLE.face : PADDLE.back;
      polygon(shape.handle.map(worldPoint), '#a58162');
      polygon(far, '#514638');
      for (let i = 0; i < front.length; i++) {
        const j = (i + 1) % front.length;
        polygon([front[i], front[j], back[j], back[i]], PADDLE.rim);
      }
      polygon(face, linear(Math.min(...ys), Math.max(...ys), top, bottom));
      ctx.strokeStyle = PADDLE.rim;
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    function ballRadius(ball) {
      return Math.max(1.75, court.radius * table / court.halfWidth * perspective(ball.depth));
    }

    function overTable(ball) {
      return Math.abs(ball.x) <= 1 && ball.depth >= 0 && ball.depth <= 1;
    }

    function bounceMark(bounce) {
      if (!bounce) return;
      const {position, progress} = bounce;
      const [x, y] = p(position.x, position.depth);
      const r = ballRadius(position) * (1 + progress * 3.5);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (height / table > 2 ? 0.43 : 0.31), 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(250, 224, 157, ' + (1 - progress) * 0.64 + ')';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    function ballShadow(ball) {
      if (!overTable(ball) || ball.y < 0) return;
      const [x, y] = p(ball.x, ball.depth);
      const radius = ballRadius(ball) * (1 + ball.y);
      ellipse(x + ball.y * 7, y, radius, radius * 0.35, 'rgba(6, 24, 23, ' + Math.max(0.1, 0.47 - ball.y) + ')');
    }

    function drawBall(ball) {
      const [x, y] = p(ball.x, ball.depth, ball.y);
      const r = ballRadius(ball);
      ellipse(x, y, r * 1.55, r * 1.55, '#ffda8b23');
      const fill = ctx.createRadialGradient(x - r * 0.27, y - r * 0.38, 0, x, y, r);
      if (fill) {
        fill.addColorStop(0, '#fffbed');
          fill.addColorStop(0.58, '#f9fc56');
        fill.addColorStop(1, '#e2e23a');
      }
      ellipse(x, y, r, r, fill || '#f9fc56');
    }

    function drawTrail(trail, farSide) {
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1].position;
        const b = trail[i].position;
        if ((a.depth >= NET_DEPTH) !== farSide || (b.depth >= NET_DEPTH) !== farSide) continue;
        if ((overTable(a) && a.y < 0) || (overTable(b) && b.y < 0)) continue;
        const alpha = i / trail.length;
        line([p(a.x, a.depth, a.y), p(b.x, b.depth, b.y)],
          'rgba(249, 252, 86, ' + alpha * 0.47 + ')', Math.max(1, ballRadius(b) * alpha * 0.83));
      }
    }

    function score(view, ready, panel) {
      const x = width / 2;
      const size = Math.min(height * 0.102, 52);
      const gap = Math.min(width * 0.16, 65);
      const emphasis = view.phase === 'finished' || view.pointAge < 650;
      const you = emphasis && view.winner === 'player';
      const computer = emphasis && view.winner === 'opponent';
      label('你', x - gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label('电脑', x + gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label(String(view.player), x - gap, scoreY, you ? '#f9fc56' : INK, size, 700, 'center', gap * 1.65);
      label(String(view.opponentScore), x + gap, scoreY, computer ? '#f9fc56' : INK, size, 700, 'center', gap * 1.65);
      line([[x - 8, scoreY - size * 0.34], [x + 8, scoreY - size * 0.34]], '#c4b8f1', 1.5);
      if (!panel && ready && view.phase === 'result') {
        const result = (view.winner === 'player' ? '你得分' : '电脑得分') + ' · ' + view.feedback;
        label(result, x, scoreY + 24, MUTED, 13, 650, 'center');
      } else if (!panel && ready && view.rally >= 2) {
        label(view.rally + ' 拍对拉', x, scoreY + 24, MUTED, 13, 600, 'center');
      }
    }

    function hud(view, ready, panel, inset, started) {
      label(view.timingTraining ? '时机训练' : '乒乓对打', inset + 18, 37, INK, 17, 700, 'left', Math.max(1, width - inset - 218));
      score(view, ready, panel);
      if (!panel) {
        if (view.phase === 'finished') {
          label(view.winner === 'player' ? '你赢了' : '电脑获胜', width / 2, scoreY + 48, '#f9fc56', 28, 750, 'center');
        } else if (ready && view.countdown) {
          label(String(view.countdown), width / 2, scoreY + 80, '#f9fc56', Math.min(60, height * 0.16), 750, 'center');
        } else if (!ready && started) {
          label('球拍未连接 · 比赛暂停', width / 2, scoreY + 28, MUTED, 13, 600, 'center');
        } else if (ready && view.strokeFeedback) {
          label('已识别 · ' + view.strokeFeedback, width / 2, scoreY + 46,
            view.strokeFeedback === '击中' ? '#f9fc56' : INK, 14, 650, 'center');
        }
        if ((!started || ready && view.countdown) && view.phase !== 'finished') {
          label('先到 11 分获胜', width / 2, scoreY + 26, MUTED, 13, 600, 'center');
        }
        return;
      }

      const lines = panel.lines || (panel.meter ? [panel.meter] : []);
      const boxWidth = Math.min(width - 32, 370);
      const boxHeight = 108 + lines.length * 19;
      const left = (width - boxWidth) / 2;
      const top = Math.max(66, Math.min(height * 0.36, height - boxHeight - 12));
      ctx.fillStyle = '#10232afa';
      ctx.fillRect(left, top, boxWidth, boxHeight);
      ctx.strokeStyle = '#365653';
      ctx.lineWidth = 1;
      ctx.strokeRect(left, top, boxWidth, boxHeight);
      const textWidth = boxWidth - 34;
      label(panel.title, left + 17, top + 27, INK, 17, 700, 'left', textWidth);
      label(panel.detail, left + 17, top + 51, '#bfdbd1', 13, 500, 'left', textWidth);
      lines.forEach((entry, i) => {
        label(entry, left + 17, top + 74 + i * 19, INK, 13, 500, 'left', textWidth);
      });
      label(panel.hint || '关闭结果后继续对打', left + 17, top + boxHeight - 15, MUTED, 12, 500, 'left', textWidth);
    }

    let aimDepth = 0;
    function draw(w, h, view, ready, panel, inset = 0, started = ready) {
      aimDepth = view.aimDepth;
      width = w;
      height = h;
      const portrait = height > width * 1.1;
      table = Math.min(width * 0.407, height * 0.83);
      horizon = height * (portrait ? 0.285 : 0.31);
      baseline = height * (portrait ? 0.72 : 0.81);
      scoreY = Math.max(height < 510 ? 108 : 133, Math.min(166, height * 0.215));
      room();
      const {ball, trail, opponent, racket: player} = view;
      const below = ball && ball.y < -court.radius && overTable(ball);
      if (below) drawBall(ball);
      tableTop();
      bounceMark(view.bounce);
      if (ball && !below) ballShadow(ball);
      const nearBall = ball && !below && ball.depth < NET_DEPTH;
      const farBall = ball && !below && !nearBall;
      drawTrail(trail, true);
      if (farBall && ball.depth >= depthAt(opponent.center[2])) drawBall(ball);
      racket(opponent);
      if (farBall && ball.depth < depthAt(opponent.center[2])) drawBall(ball);
      net();
      drawTrail(trail, false);
      if (nearBall && ball.depth >= depthAt(player.center[2])) drawBall(ball);
      racket(player);
      if (nearBall && ball.depth < depthAt(player.center[2])) drawBall(ball);
      hud(view, ready, panel, inset, started);
    }
    draw.aimAt = function (x, y) {
      if (!table) return {x: 0, y: 0.235};
      const scale = table * perspective(aimDepth);
      const neutral = p(0, aimDepth);
      return {x: (x - neutral[0]) * court.halfWidth / scale, y: (neutral[1] - y) * court.halfWidth / scale};
    };
    return draw;
  }

  return renderer;
});
