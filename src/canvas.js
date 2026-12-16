(function (root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./physics/court').COURT);
  else root.PingpongCanvas = make(root.PingpongCourt.COURT);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (court) {
  'use strict';

  const NET_DEPTH = 0.5;
  const NET_WIDTH = court.netHalfWidth / court.halfWidth;
  const INK = '#fcf2dd';
  const MUTED = '#e2d6bb';
  const PADDLE = {face: ['#e15d49', '#a22f38'], back: ['#3d403b', '#292c29'], rim: '#b99467'};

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

    function sunset(w, h) {
      // The sky and water share a level horizon behind the angled window frame.
      const right = w * .335, top = h * .144, bottom = h * .485;
      const span = bottom-top, sx = right*.396, sy = top+span*.55;
      const radius = Math.min(span*.125,right*.095);
      const water = top+span*.69;
      const fill = (x,y,a,b,color) => {ctx.fillStyle=color;ctx.fillRect(x,y,a,b);};
      const sky = linear(top,water,'#7978a0','#ffce82');
      if (sky.addColorStop) {
        sky.addColorStop(.42,'#d88189');
        sky.addColorStop(.75,'#ff9965');
      }
      fill(0,top,right,water-top,sky);
      for (const [x,y,len] of [[0,.26,.28],[.13,.29,.24],[.62,.35,.38],[.53,.38,.26],[.10,.43,.16],[.73,.22,.24]]) {
        const a=x*right,b=top+span*y,d=len*right;
        polygon([[a,b],[a+d*.42,b-span*.026],[a+d*.67,b-span*.02],[a+d,b],[a+d*.32,b+span*.01]],'#ffcf9e88');
      }
      for (const k of [1.8,1.4,1.15]) ellipse(sx,sy,radius*k,radius*k,'#ffcd7730');
      ellipse(sx,sy,radius,radius,'#fff3b9');
      const ridge = (points,color) => polygon([[0,water+1],...points.map(([x,y])=>[x*right,top+y*span]),[right,water+1]],color);
      ridge([[0,.42],[.08,.45],[.13,.43],[.21,.50],[.28,.51],[.4,.62],[.49,.6],[.57,.53],[.61,.54],[.73,.44],[.78,.46],[.89,.39],[1,.46]],'#bb6974');
      ridge([[0,.51],[.11,.55],[.16,.54],[.28,.62],[.38,.66],[.48,.64],[.58,.6],[.64,.61],[.79,.49],[.83,.5],[.92,.43],[1,.41]],'#805775');
      ridge([[0,.57],[.1,.59],[.17,.63],[.3,.65],[.41,.689],[.57,.66],[.68,.61],[.73,.61],[.85,.55],[1,.52]],'#524865');
      fill(0,water,right,bottom-water,linear(water,bottom,'#f99a77','#615979'));
      for(let i=0;i<18;i++){
        const y=water+i*span*.015;
        const d=radius*(1.3+.62*Math.sin(i*7.1));
        fill(sx-d/2+radius*.25*Math.sin(i*2),y,d,Math.max(1,span*.006),'#ffe19bce');
        fill(((i*.167) % .78)*right,y,right*.15,1,'#ffd79e72');
      }
      polygon([[0,bottom],[0,water-4],[right*.19,water+span*.06],[right*.6,bottom],[right*.74,water+span*.09],[right,water+span*.025],[right,bottom]],'#363853');
      for (const direction of [-1,1]) {
        for(let i=0;i<12;i++){
          const x=direction<0 ? i*right*.016 : right*(1-i*.019);
          const y=water+span*(.055+i*.011);
          const size=span*(.27-i*.018)*(.75+.23*Math.cos(i*5));
          fill(x-1,y-size*.5,2,size*.6,'#35354c');
          for(let j=0;j<3;j++){
            const a=y-size*(1-j*.23),d=size*(.11+j*.041);
            polygon([[x,a],[Math.min(right,x+d),a+size*.55],[Math.max(0,x-d),a+size*.55]],'#35354c');
          }
        }
      }
      for(const [x,y] of [[.55,.27],[.61,.22],[.65,.29]]){
        const a=x*right,b=top+y*span,d=radius*.25;
        line([[a-d,b-d*.4],[a,b],[a+d,b-d*.65]],'#61445c',1.4);
      }
      const upper=x=>top+span*.135*x, lower=x=>bottom-span*.10*x;
      polygon([[0,top],[right,top],[right,upper(1)]],'#554458');
      polygon([[0,bottom],[right,lower(1)],[right,bottom]],'#674958');
      const frame=Math.max(3,Math.min(w,h)*.009);
      for(const x of [.255,.54,.79,1]){
        line([[x*right,upper(x)],[x*right,lower(x)]],'#302e40',frame);
        line([[x*right-frame*.5,upper(x)],[x*right-frame*.5,lower(x)]],'#ffc58a',1.3);
      }
      for (const y of [upper,lower]) line([[0,y(0)],[right+frame*.5,y(1)]],'#312d40',frame);
      line([[0,lower(0)-frame*.57],[right,lower(1)-frame*.57]],'#ffc47e',2);
      line([[0,top+span*.21],[right,top+span*.29]],'#383145',frame*.5);
    }

    // Render the static scenery once per viewport, outside the physics loop.
    let backdrop;
    function drawRoom() {
      const surface = ctx.canvas;
      if (!surface?.ownerDocument || !surface.width || !surface.height) return room();
      if (!backdrop || backdrop.width !== surface.width || backdrop.height !== surface.height) {
        backdrop = surface.ownerDocument.createElement('canvas');
        backdrop.width = surface.width;
        backdrop.height = surface.height;
        const screen = ctx;
        ctx = backdrop.getContext('2d');
        try {
          ctx.scale(surface.width / width, surface.height / height);
          room();
        } finally {
          ctx = screen;
        }
      }
      ctx.drawImage(backdrop, 0, 0, width, height);
    }

    function room() {
      const w=width,h=height;
      const seam=Math.min(p(0,1,court.floor)[1],h*.67);
      ctx.fillStyle=linear(0,seam,'#41394e','#b57768');ctx.fillRect(0,0,w,h);
      polygon([[0,0],[w,0],[w,h*.126],[w*.34,h*.175],[0,h*.12]],linear(0,h*.18,'#242335','#45374a'));
      for (const x of [.075,.205,.87,.98]) {
        line([[x*w,0],[(x+.07)*w,h*.15]],'#2e293b',h*.013);
      }
      line([[0,h*.12],[w*.34,h*.175],[w,h*.126]],'#2b293a',h*.014);
      line([[0,h*.13],[w*.34,h*.185],[w,h*.136]],'#f0ac8255',2);
      ctx.fillStyle=linear(h*.46,seam,'#654653','#473748');ctx.fillRect(0,h*.46,w,seam-h*.46);
      for(let i=0;i<36;i++)line([[i*w/35,h*.46],[i*w/35,seam]],'#382d4166',1);
      line([[0,h*.46],[w,h*.46]],'#473549',h*.009);
      line([[0,h*.455],[w,h*.455]],'#ebb18388',1.5);
      ctx.fillStyle=linear(seam,h,'#986058','#392e41');ctx.fillRect(0,seam,w,h-seam);
      for(let i=-8;i<=8;i++)line([[w*(.5+i*.087),seam],[w*(.5+i*.18),h]],'#34253777',1);
      for(let i=1;i<7;i++){
        const y=seam+(h-seam)*(i/7)**1.55;
        line([[0,y],[w,y]],'#efaa7733',1);
      }
      line([[0,seam],[w,seam]],'#332b3d',h*.016);
      // Pane highlights continue across the varnished floor.
      for(let i=0;i<4;i++){
        const x=i*w*.105;
        polygon([[x,seam],[x+w*.095,seam],[x+w*.53,h],[x+w*.37,h]],linear(seam,h,'#ffa76075','#ffba7012'));
      }
      const door=w*.81,dw=w*.142,dh=Math.min(h*.317,dw*1.65),dy=seam-dh;
      ctx.fillStyle='#342d40';ctx.fillRect(door-4,dy-5,dw+8,dh+5);
      for(let i=0;i<2;i++){
        const x=door+i*dw*.5;
        ctx.fillStyle=linear(dy,seam,'#504559','#393547');ctx.fillRect(x+1,dy,dw*.5-2,dh);
        ctx.fillStyle='#292a3d';ctx.fillRect(x+dw*.09,dy+dh*.12,dw*.32,dh*.32);
        ctx.fillStyle=linear(dy,dy+dh*.44,'#b38479','#67546d');ctx.fillRect(x+dw*.09+2,dy+dh*.12+2,dw*.32-4,dh*.32-4);
        ctx.fillStyle='#e5b384';ctx.fillRect(x+dw*(i ? .06 : .41),dy+dh*.54,2,dh*.12);
      }
      ctx.fillStyle='#eec28b';ctx.fillRect(door+dw*.32,dy-dh*.105,dw*.36,dh*.045);
      sunset(w,h);
      polygon([[0,h*.485],[w*.335,h*.451],[w*.70,seam],[w*.04,seam]],'#ffc77b2a');
      const shadow=p(0,.27,court.floor);
      ellipse(shadow[0],Math.min(h-3,shadow[1]),table*.94,table*.073,'#241e336b');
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
      polygon([nearLeft, nearRight, p(1, 0, -court.tableThickness), p(-1, 0, -court.tableThickness)], '#142e40');
      polygon([farLeft, farRight, nearRight, nearLeft], linear(farLeft[1],nearLeft[1],'#497d83','#1e485c'));
      polygon([p(-1,.79),p(-1,.56),p(-.07,.14),p(.14,.16)],'#ffcd8d0e');
      polygon([p(-1,.50),p(-1,.39),p(-.24,.11),p(-.14,.12)],'#ffcd8d0c');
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
      const wood = shape.handle.map(worldPoint);
      polygon(wood, '#bc895b');
      for (const t of [.16,.5,.84]) {
        const stripe = (a,b) => a.map((v,i) => v + t*(b[i]-v));
        line([stripe(wood[0],wood[1]), stripe(wood[3],wood[2])],
          t === .5 ? '#744039' : '#f5ca8d', Math.max(1,table*.005));
      }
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
      return Math.max(4, 1.36 * court.radius * table / court.halfWidth * perspective(ball.depth));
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
      ctx.fillStyle = linear(y-r,y+r,'#fffef3','#ffcb79');
      ctx.fill();
      ctx.strokeStyle = '#402f37';
      ctx.lineWidth = Math.max(.72, r * .11);
      ctx.stroke();
      ellipse(x-r*.28,y-r*.35,r*.32,r*.23,'#ffffffde');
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
      const unit = Math.max(24, Math.min(width * .20, height * .215));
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
      const size = Math.min(height * .063, 44);
      const gap = Math.min(width * .127, 55);
      const emphasis = view.phase === 'finished' || view.pointAge < 650;
      const you = emphasis && view.winner === 'player';
      const computer = emphasis && view.winner === 'opponent';
      ctx.fillStyle='#252435ea';
      ctx.fillRect(x-gap*1.86,scoreY-size-17,gap*3.72,size+29);
      ctx.fillStyle='#ffa879';
      ctx.fillRect(x-gap*1.86,scoreY+10,gap*1.86,2);
      ctx.fillStyle='#71c6c3';
      ctx.fillRect(x,scoreY+10,gap*1.86,2);
      label('你', x - gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label('电脑', x + gap, scoreY - size + 2, MUTED, 12, 600, 'center');
      label(String(view.player), x - gap, scoreY, you ? '#ffd28e' : INK, size, 700, 'center', gap * 1.65);
      label(String(view.opponentScore), x + gap, scoreY, computer ? '#ffd28e' : INK, size, 700, 'center', gap * 1.65);
      line([[x - 8, scoreY - size * 0.34], [x + 8, scoreY - size * 0.34]], '#d4bb95', 1.5);
      if (!panel && ready && view.phase === 'result') {
        const result = (view.winner === 'player' ? '你得分' : '电脑得分') + ' · ' + view.feedback;
        label(result, x, scoreY + 30, MUTED, 13, 650, 'center');
      } else if (!panel && ready && view.rally >= 2) {
        label(view.rally + ' 拍对拉', x, scoreY + 30, MUTED, 13, 600, 'center');
      }
    }

    function hud(view, ready, panel, inset, started) {
      if (width >= 620) label(view.beginner ? '新手训练' : view.timingTraining ? '时机训练' : view.guided ? '辅助对打' : '乒乓对打', inset + 18, 37, INK, 17, 700, 'left', Math.max(1, width - inset - 218));
      score(view, ready, panel);
      if (!panel) {
        if (view.phase === 'finished') {
          label(view.winner === 'player' ? '你赢了' : '电脑获胜', width / 2, scoreY + 48, '#ffd28e', 28, 750, 'center');
        } else if (ready && view.countdown) {
          label(String(view.countdown), width / 2, scoreY + (height < 510 ? 48 : 74), '#ffd28e', Math.min(60, height * 0.16), 750, 'center');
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
          if (height >= 510 || !ready) label(view.guided ? '拍柄朝下持稳 · 看到提示就挥拍' : '先到 11 分获胜', width / 2, scoreY + 30, MUTED, 13, 600, 'center');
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
      scoreY = Math.min(102, Math.max(48, height * .124)) + (width < 620 ? (height < 510 ? 16 : 36) : 0);
      drawRoom();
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
      const behindOpponent = farBall && view.phase !== 'waiting' && ball.depth >= depthAt(opponent.center[2]);
      if (behindOpponent) drawBall(ball);
      smile(opponent);
      racket(opponent);
      if (farBall && !behindOpponent) drawBall(ball);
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
