(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./physics/court').COURT);
  else root.PingpongCanvas = make(root.PingpongCourt.COURT);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (court) {
  'use strict';

  const NET_DEPTH = 0.5;
  const NET_WIDTH = court.netHalfWidth / court.halfWidth;
  const INK = '#fcf2dd';
  const MUTED = '#e2d6bb';
  const PADDLE = {face: ['#a44939', '#8d3c34'], back: ['#3d403b', '#292c29'], rim: '#b99467'};

  function renderer(ctx) {
    let width, height, table, horizon, baseline, scoreY;
    const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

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
      const seam = p(0, 1, court.floor)[1], w = width, h = height;
      ctx.fillStyle = '#b6aa97'; ctx.fillRect(0, 0, w, h);
      polygon([[0,0],[w,0],[w,h*.14],[0,h*.20]], '#9e9281');
      ctx.fillStyle = '#8f8576'; ctx.fillRect(0, seam, w, Math.max(0, h-seam));
      line([[0, seam], [w, seam]], '#60574a', 1.2);
      polygon([[0,h*.17],[w*.27,h*.195],[w*.27,h*.43],[0,h*.46]], '#d9cdb0');
      for (let i=0;i<5;i++) {
        const x = i*w*.066;
        line([[x,h*(.17+i*.006)],[x,h*(.46-i*.007)]], '#74695a', 1.4);
      }
      line([[0,h*.31],[w*.27,h*.31]], '#74695a', 1.2);
      polygon([[0,h*.46],[w*.27,h*.43],[w*.53,seam],[w*.19,seam]], '#c2b59e');
      ctx.fillStyle='#606657'; ctx.fillRect(w*.80,h*.27,w*.14,h*.23);
      ctx.fillStyle='#a69c85'; ctx.fillRect(w*.82,h*.298,w*.043,h*.078); ctx.fillRect(w*.889,h*.298,w*.033,h*.078);
      line([[w*.88,h*.27],[w*.88,h*.50]], '#383d35', 1.25);
      line([[w*.29,h*.495],[w*.68,h*.495]], '#695642', 3.5);
      for (let i=0;i<5;i++) line([[w*(.25+i*.125),seam],[w*(i*.36-.22),h]], '#c8bba360', 1);
      const shadow = p(0, .27, court.floor);
      ellipse(shadow[0], Math.min(h-3,shadow[1]),table*.94,table*.073,'#302b245a');
    }

    function tableTop() {
      for (const x of [-0.76, 0.76]) {
        for (const depth of [0.88, 0.15]) {
          polygon([p(x - 0.016, depth), p(x + 0.016, depth),
            p(x + 0.040, depth, court.floor), p(x + 0.004, depth, court.floor)], '#4d463b');
          line([p(x - 0.016, depth, -0.04), p(x + 0.004, depth, court.floor)], '#7d725e', 1);
        }
      }
      const nearLeft = p(-1, 0), nearRight = p(1, 0);
      const farLeft = p(-1, 1), farRight = p(1, 1);
      polygon([nearLeft, nearRight, p(1, 0, -court.tableThickness), p(-1, 0, -court.tableThickness)], '#32433f');
      polygon([farLeft, farRight, p(1, NET_DEPTH), p(-1, NET_DEPTH)], '#55706d');
      polygon([p(-1, NET_DEPTH), p(1, NET_DEPTH), nearRight, nearLeft], '#3a5658');
      line([p(-0.975, 0.008), p(-0.975, 0.989), p(0.975, 0.989), p(0.975, 0.008), p(-0.975, 0.008)],
        '#f1e6cf', Math.max(1.15, table * 0.0045));
      line([p(0, 0.008), p(0, 0.989)], '#e7dcc480', 1);
    }

    function net() {
      const top = court.netHeight;
      polygon([p(-NET_WIDTH, NET_DEPTH), p(NET_WIDTH, NET_DEPTH),
        p(NET_WIDTH, NET_DEPTH, top), p(-NET_WIDTH, NET_DEPTH, top)], '#3c46465e');
      for (let x = -NET_WIDTH; x <= NET_WIDTH; x += 0.047) {
        line([p(x, NET_DEPTH), p(x, NET_DEPTH, top)], '#353c3588', 0.7);
      }
      for (let row = 1; row < 5; row++) {
        line([p(-NET_WIDTH, NET_DEPTH, top * row / 5), p(NET_WIDTH, NET_DEPTH, top * row / 5)], '#353c3588', 0.7);
      }
      line([p(-NET_WIDTH, NET_DEPTH, top), p(NET_WIDTH, NET_DEPTH, top)], '#eee1c3', 1.7);
      for (const x of [-NET_WIDTH, NET_WIDTH]) {
        line([p(x, NET_DEPTH, -court.tableThickness), p(x, NET_DEPTH, top + 0.008)], '#77776b', 2.5);
      }
    }

    function racket(shape) {
      const front = shape.front.map(worldPoint);
      const back = shape.back.map(worldPoint);
      // Screen Y points down. Projected winding accounts for the elevated
      // camera and off-centre paddles when the blade turns nearly edge-on.
      const frontVisible = front.reduce((area, [x, y], i) => {
        const [u, v] = front[(i + 1) % front.length];
        return area + x * v - y * u;
      }, 0) < 0;
      const face = frontVisible ? front : back;
      const far = frontVisible ? back : front;
      const ys = face.map(point => point[1]);
      const [top, bottom] = frontVisible ? PADDLE.face : PADDLE.back;
      polygon(shape.handle.map(worldPoint), '#a58162');
      polygon(far, '#514638');
      for (let i = 0; i < front.length; i++) {
        const j = (i + 1) % front.length;
        polygon([front[i], front[j], back[j], back[i]], PADDLE.rim);
      }
      polygon(face, linear(Math.min(...ys), Math.max(...ys), top, bottom));
      ctx.strokeStyle = '#392e27';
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
      ctx.beginPath();
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fff2d6';
      ctx.fill();
      ctx.strokeStyle = '#252621';
      ctx.lineWidth = Math.max(.72, r * .16);
      ctx.stroke();
      if (r > 3) polygon([[x-r*.76,y+r*.22],[x-r*.28,y+r*.59],[x+r*.74,y+r*.22],
        [x+r*.42,y+r*.73],[x-r*.37,y+r*.76]], '#c6ae80');
    }

    function drawTrail(trail, farSide) {
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1].position;
        const b = trail[i].position;
        if ((a.depth >= NET_DEPTH) !== farSide || (b.depth >= NET_DEPTH) !== farSide) continue;
        if ((overTable(a) && a.y < 0) || (overTable(b) && b.y < 0)) continue;
        const alpha = i / trail.length;
        line([p(a.x, a.depth, a.y), p(b.x, b.depth, b.y)],
          'rgba(242, 226, 181, ' + alpha * 0.36 + ')', Math.max(.7, ballRadius(b) * alpha * 0.47));
      }
    }

    function smile(shape) {
      const [cx, cy] = worldPoint([shape.center[0] + .14, 0, shape.center[2]]);
      const unit = Math.max(24, Math.min(width * .20, height * .24));
      const hand = worldPoint(shape.handle[2] || shape.center);
      const grip = [Math.max(-.75,Math.min(.32,(hand[0]-cx)/unit)),Math.max(-.80,Math.min(-.4,(hand[1]-cy)/unit))];
      const g = ctx;
      const ln = (_g, pts, color, weight) => line(pts, color, weight);
      const poly = (_g, pts, fill, stroke, weight) => {
        polygon(pts, fill);
        if (stroke) {g.strokeStyle = stroke; g.lineWidth = weight; g.stroke();}
      };
      g.save(); g.translate(cx, cy + unit * .08); g.scale(unit,unit);
      const charcoal='#242724', jersey='#4e6c76', pale='#dddccd', tone='#d8b69c', warm='#b68c78';
      const [px,py]=grip;
      // Sketch in small, body-local units. All outlines scale with the character.
      poly(g,[[-.30,-.36],[-.40,-.14],[-.52,.02],[-.30,.05],[-.08,-.17],[.03,-.20],[.24,.035],[.47,-.005],[.35,-.24],[.23,-.41]],'#353a39',charcoal,.019);
      poly(g,[[-.13,-.89],[-.28,-.84],[-.46,-.73],[-.40,-.55],[-.29,-.59],[-.32,-.40],[-.22,-.34],[.17,-.35],[.28,-.41],[.265,-.59],[.37,-.56],[.43,-.7],[.29,-.82],[.126,-.89]],jersey,charcoal,.02);
      poly(g,[[-.29,-.70],[-.14,-.738],[-.18,-.53],[-.25,-.42],[-.30,-.43]],'#364f59');
      poly(g,[[.17,-.815],[.36,-.728],[.32,-.63],[.24,-.647],[.22,-.575],[.13,-.64]],'#69828a');
      ln(g,[[-.439,-.684],[-.397,-.573],[-.305,-.601]],pale,.025);
      ln(g,[[.41,-.686],[.37,-.583],[.281,-.615]],pale,.022);
      poly(g,[[-.093,-.96],[-.087,-.852],[-.145,-.833],[-.082,-.769],[.037,-.753],[.133,-.822],[.078,-.871],[.084,-.953]],tone,charcoal,.017);
      ln(g,[[-.134,-.839],[-.071,-.782],[.033,-.763],[.124,-.823]],pale,.027);
      ln(g,[[.18,-.714],[.169,-.662],[.195,-.644]],pale,.018);
      ln(g,[[.18,-.694],[.196,-.69],[.179,-.675],[.196,-.669]],pale,.010);
      ln(g,[[-.14,-.534],[-.115,-.489],[-.145,-.429]],'#2c454d',.015);
      ln(g,[[.121,-.48],[.069,-.461],[.018,-.428]],'#2c454d',.013);
      poly(g,[[-.41,-.56],[-.36,-.48],[-.25,-.484],[px-.044,py+.14],[px+.025,py+.13],[px+.07,py+.074],[px+.01,py+.065],[-.26,-.603],[-.29,-.616]],tone,charcoal,.02);
      poly(g,[[.29,-.60],[.375,-.58],[.429,-.489],[.541,-.43],[.584,-.374],[.53,-.341],[.409,-.402],[.315,-.485]],tone,charcoal,.02);
      // Smile: low, tidy black fringe, square-rim glasses, quiet eyes.
      g.save();g.translate(.018,-1.025);g.rotate(-.038);
      poly(g,[[-.148,-.13],[-.173,-.075],[-.177,.012],[-.149,.079],[-.105,.134],[-.032,.168],[.035,.16],[.105,.12],[.151,.049],[.158,-.061],[.133,-.14],[.004,-.189]],tone,charcoal,.016);
      poly(g,[[.121,-.042],[.15,-.038],[.147,.058],[.103,.125],[.036,.155],[.003,.153],[.072,.111],[.095,.055]],warm);
      poly(g,[[-.164,.057],[-.187,-.026],[-.192,-.097],[-.159,-.16],[-.092,-.196],[-.004,-.203],[.089,-.185],[.156,-.143],[.169,-.081],[.150,.017],[.132,-.068],[.077,-.075],[.041,-.101],[-.008,-.084],[-.066,-.09],[-.111,-.072],[-.139,-.027]],charcoal);
      ln(g,[[-.161,-.112],[-.119,-.151],[-.041,-.17],[.05,-.161]],'#44453c',.015);
      ln(g,[[-.143,-.096],[-.108,-.12],[-.064,-.127]],'#565449',.009);
      const L=[[-.142,-.041],[-.024,-.039],[-.024,.018],[-.038,.039],[-.12,.032],[-.133,.013]], R=[[.015,-.039],[.129,-.046],[.124,.009],[.111,.032],[.035,.037],[.018,.019]];
      poly(g,L,'#e1e1d366',charcoal,.018);poly(g,R,'#e1e1d366',charcoal,.018);
      ln(g,[[-.026,-.026],[.001,-.033],[.018,-.026]],charcoal,.014);ln(g,[[.13,-.041],[.155,-.055]],charcoal,.014);
      ln(g,[[-.105,-.004],[-.055,-.003]],charcoal,.011);ln(g,[[.047,-.006],[.091,-.009]],charcoal,.011);
      ln(g,[[.012,.031],[.003,.071],[.023,.074]],'#775744',.010);
      ln(g,[[-.04,.109],[.025,.106]],'#533e35',.012);
      ln(g,[[-.121,-.026],[-.092,-.03]],'#f4ebd1aa',.008);
      g.restore();
      g.restore();
    }

    function drawImpact(impact) {
      if (!impact) return;
      const {position, progress} = impact;
      const [x,y] = p(position.x, position.depth, position.y);
      const scale = Math.min(width,height) / 430 * (1 + progress * .55);
      const angles = [-2.63,-2.2,-1.75,-1.28,-.73,-.31,.46,2.73];
      ctx.save();
      ctx.globalAlpha = (1-progress)*.88;
      angles.forEach((a,i)=>{
        const inner=(14+i%3*3)*scale, outer=(32+i%3*9)*scale;
        polygon([[x+Math.cos(a-.09)*inner,y+Math.sin(a-.09)*inner],
          [x+Math.cos(a)*outer,y+Math.sin(a)*outer],
          [x+Math.cos(a+.09)*inner,y+Math.sin(a+.09)*inner]], i%3 ? '#272821' : '#fff0ba');
      });
      ctx.restore();
    }

    function score(view, ready, panel) {
      const x = width / 2;
      const size = Math.min(height * 0.102, 52);
      const gap = Math.min(width * 0.16, 65);
      const emphasis = view.phase === 'finished' || view.pointAge < 650;
      const you = emphasis && view.winner === 'player';
      const computer = emphasis && view.winner === 'opponent';
      label('你', x - gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label('SMILE', x + gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label(String(view.player), x - gap, scoreY, you ? '#ffd28e' : INK, size, 700, 'center', gap * 1.65);
      label(String(view.opponentScore), x + gap, scoreY, computer ? '#ffd28e' : INK, size, 700, 'center', gap * 1.65);
      line([[x - 8, scoreY - size * 0.34], [x + 8, scoreY - size * 0.34]], '#d4bb95', 1.5);
      if (!panel && ready && view.phase === 'result') {
        const result = (view.winner === 'player' ? '你得分' : '电脑得分') + ' · ' + view.feedback;
        label(result, x, scoreY + 24, MUTED, 13, 650, 'center');
      } else if (!panel && ready && view.rally >= 2) {
        label(view.rally + ' 拍对拉', x, scoreY + 24, MUTED, 13, 600, 'center');
      }
    }

    function hud(view, ready, panel, inset, started) {
      label(view.beginner ? '新手训练' : view.timingTraining ? '时机训练' : view.guided ? '辅助对打' : '乒乓对打', inset + 18, 37, INK, 17, 700, 'left', Math.max(1, width - inset - 218));
      score(view, ready, panel);
      if (!panel) {
        if (view.phase === 'finished') {
          label(view.winner === 'player' ? '你赢了' : '电脑获胜', width / 2, scoreY + 48, '#ffd28e', 28, 750, 'center');
        } else if (ready && view.countdown) {
          label(String(view.countdown), width / 2, scoreY + 80, '#ffd28e', Math.min(60, height * 0.16), 750, 'center');
        } else if (!ready && started) {
          label('球拍未连接 · 比赛暂停', width / 2, scoreY + 28, MUTED, 13, 600, 'center');
        } else if (ready && view.swingCue) {
          label('挥拍', width / 2, scoreY + 46, '#ffd28e', 17, 700, 'center');
        } else if (ready && view.strokeFeedback) {
          label('已识别 · ' + view.strokeFeedback, width / 2, scoreY + 46,
            view.strokeFeedback === '击中' ? '#ffd28e' : INK, 14, 650, 'center');
        }
        if (view.beginner && ready && view.receiveSide && view.phase === 'flight') {
          const hint = {left:'左侧来球 · 反手示范', right:'右侧来球 · 正手示范', center:'中路来球 · 正反手任选'}[view.receiveSide];
          label(hint, width/2, scoreY + 65, INK, 13, 650, 'center');
        }
        if ((!started || ready && view.countdown) && view.phase !== 'finished') {
          label(view.guided ? '拍柄朝下持稳 · 看到提示就挥拍' : '先到 11 分获胜', width / 2, scoreY + 26, MUTED, 13, 600, 'center');
        }
        return;
      }

      const lines = panel.lines || (panel.meter ? [panel.meter] : []);
      const boxWidth = Math.min(width - 32, 370);
      const boxHeight = 108 + lines.length * 19;
      const left = (width - boxWidth) / 2;
      const top = Math.max(66, Math.min(height * 0.36, height - boxHeight - 12));
      ctx.fillStyle = '#262e2afa';
      ctx.fillRect(left, top, boxWidth, boxHeight);
      ctx.strokeStyle = '#7f8c78';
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
      ctx.save();
      if (view.impact && view.impact.progress < .62 && !reduceMotion?.matches && !panel) {
        const p = view.impact.progress, fade = 1-p/.62;
        ctx.translate(Math.cos(p*32)*3.6*fade,Math.sin(p*42)*2.4*fade);
      }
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
      smile(opponent);
      racket(opponent);
      if (farBall && ball.depth < depthAt(opponent.center[2])) drawBall(ball);
      net();
      drawTrail(trail, false);
      if (nearBall && ball.depth >= depthAt(player.center[2])) drawBall(ball);
      racket(player);
      if (nearBall && ball.depth < depthAt(player.center[2])) drawBall(ball);
      if (!panel) drawImpact(view.impact);
      ctx.restore();
      hud(view, ready, panel, inset, started);
    }
    draw.trace = function (overlay, inset = 0) {
      if (!overlay) return;
      const x = inset + 10, y = Math.min(155, height * .27), row = 14;
      ctx.save();
      ctx.fillStyle = 'rgba(16,32,20,.50)';
      ctx.fillRect(x, y, Math.min(252, width-x-8), overlay.lines.length*row+12);
      overlay.lines.forEach((text,i) => label(text,x+8,y+17+i*row,'#9eff64dd',10,550,'left',Math.min(236,width-x-24)));
      ctx.restore();
    };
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
