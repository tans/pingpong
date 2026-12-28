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

  const CLOUDS = Array.from({length: 5}, (_, i) => Array.from({length: 65}, (_, j) => {
    const u = j / 32 - 1;
    const rise = (1-u*u)*(.17+.061*Math.sin(u*8+i*4)+.027*Math.cos(u*21+i)
      +.009*Math.sin(u*57+i));
    return [u, rise];
  }));

  // 4 × 2, 256 px per frame. Measured red paddle-face center in each cell.
  // Align this point to the actual projected physics blade, not to the torso.
  const SMILE_ANCHORS = [[118,180.5],[104,184.5],[68.5,194],[119,143.5],[124,136.5],[154,130],[117.5,179],[118,181]];
  const SMILE_CELL = 256;

  function renderer(ctx, createBackdrop, surface = ctx.canvas, opponentSprite = null) {
    let width, height, portrait, table, horizon, baseline, scoreY;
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

    let backdrop, tableLayer, netLayer, surfaceWidth, surfaceHeight;
    let elapsed = 0, breeze = 0, lastClock = 0, motion = 1;

    function fill(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    }

    function landscape(cached = false) {
      const w = width, h = height, lake = h * .34;
      // Repeatable silhouettes across resizes and cache rebuilds.
      let seed = 51;
      const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
      const unit = Math.min(w,h);
      const relief = portrait ? Math.min(h, w * 1.28) : h;
      // Cool foothills fade into warm haze over the lake.
      const ridges = [
        ['#938da7','#f7cfa9'], ['#74879e','#dcc7b7'],
        ['#557888','#b4bdaf'], ['#426b70','#829c91']
      ];
      const steps = cached ? 320 : 84;
      for (const [layer, colors] of ridges.entries()) {
        const ridge = [[0,lake+1]];
        for (let i=0;i<=steps;i++) {
          const u = i/steps, slope = Math.abs(u-.51);
          const wave = .065*Math.sin(u*22+layer*4)+.022*Math.sin(u*71+layer)
            +.008*Math.cos(u*165)+.009*random();
          const elevation = .087-layer*.024+slope*(.21-layer*.045+wave);
          ridge.push([u*w,lake-relief*elevation]);
        }
        polygon([...ridge,[w,lake+1]],linear(lake-relief*(.18-layer*.03),lake,...colors));
      }
      fill(0,lake,w,h*.19,linear(lake,lake+h*.19,'#a9c8bb','#386f79'));
      // A broken treeline and its quieter inverted reflection.
      for (const side of [-1,1]) {
        const count = cached ? 260 : 48;
        for (let i=0;i<count;i++) {
          const u = i/count, x = w*(side<0 ? u*.37 : 1-u*.37);
          const size = unit*(1-u)*(.015+.043*random()+.012*Math.sin(19*u));
          const spread = Math.max(w*.37/count,size*.18);
          const pine = [[x,lake-size]];
          for (const sign of [1,-1]) {
            const edge = [];
            for (let tier=1;tier<=4;tier++) {
              const y = lake-size*(1-tier/4), dx = sign*spread*(.3+tier*.175);
              edge.push([x+dx,y],[x+dx*.49,y-size*.035]);
            }
            pine.push(...(sign>0 ? edge : edge.reverse()));
          }
          polygon(pine,i%3?'#466d69':'#507672');
          fill(x-spread,lake,spread*2,size*.56,'#34596913');
        }
      }
      fill(0,lake,w,1,'#ffe7b89c');
      for (let i=0;i<(cached ? 540 : 76);i++) {
        const x = random(), y = random();
        if (Math.abs(x-.5)<.16) continue;
        const len = unit*(.003+random()*.056)*(.5+y);
        fill(w*x,lake+h*y*.14,len,.4+y*.9,i%3?'#fff1c942':'#305b7330');
      }
      for (let i=0;i<(cached ? 140 : 22);i++) {
        const t = random(), y = lake+t*h*.093;
        const length = unit*(.004+random()*.043);
        const x = w*.67+(random()+random()-1)*unit*(.04+t*.091);
        fill(x-length*.5,y,length,.5+random(),i%3?'#ffdea07a':'#fff5cead');
      }
      fill(0,h*.49,w,h*.105,linear(h*.49,h*.595,'#abb36b','#57764f'));
      fill(0,h*.59,w,h*.41,linear(h*.59,h,'#b99378','#554750'));
      for (let i=-6;i<=6;i++) line([[w*(.5+i*.11),h*.59],[w*(.5+i*.28),h]],'#503d4533',1);
      for (const y of [.63,.70,.82,.99]) fill(0,h*y,w,1,'#ffdbab44');
      // The table casts a broad, stationary shadow towards the viewer.
      for (let i=0;i<6;i++) {
        const spread = i*.014;
        polygon([p(-1.15-spread,1+spread,court.floor),p(.9+spread,1+spread,court.floor),
          p(.9+spread,-spread,court.floor),p(-1.15-spread,-spread,court.floor)],'#28233e10');
      }
      for (const side of [-1,1]) {
        const X = u => w*(side<0 ? u : 1-u);
        // Thin shadows and scattered sunlight on the path stay static in play.
        if (cached) {
          polygon([[X(0),h*.59],[X(.083),h*.59],[X(.29),h],[X(0),h]],'#302e4326');
          for (let i=0;i<540;i++) {
            const t = random(), x = X(random()*(.11+t*.18)), y = h*(.59+t*.41);
            const r = unit*(.001+random()**3*.011);
            ellipse(x,y,r*2,r*.55,i%4 ? '#3428410b' : '#ffdb8c16');
          }
        }
        // Lakeside railing, low shrubs and a slatted park bench.
        const rail = portrait ? w*.095 : h*.079;
        const railTop = h*.512-rail;
        for (let i=0;i<8;i++) fill(X(.045*i),railTop,3,rail,'#43565a');
        for (const y of [-.038,.38]) fill(X(0),railTop+rail*y,-side*w*.32,3,'#495a59');
        fill(X(0),railTop-rail*.038,-side*w*.32,1,'#ffc7869c');
        for (let i=0;i<58;i++) {
          const r = unit*(.017+.037*random());
          const x = X(i*.0048), y = h*.518-r*.57;
          ellipse(x,y,r,r,linear(y-r,y+r,'#849957','#366351'));
          for (let j=0;j<(cached ? 6 : 1);j++) {
            ellipse(x+r*(random()-.5)*1.45,y-r*random()*.8,r*.15,r*.09,'#bdd07752');
          }
        }
        if (side<0) {
          const bench = portrait ? w*.87 : h;
          const back = h*.576-bench*.096;
          ellipse(X(.18),h*.575,w*.092,bench*.009,'#34483c66');
          for (const u of [.13,.222]) fill(X(u),back,Math.max(2,unit*.007),bench*.096,'#393f42');
          for (let i=0;i<4;i++) {
            const y = back+bench*i*.012;
            fill(X(.115),y,w*.125,bench*.011,'#754c40');
            fill(X(.115),y,w*.125,bench*.007,'#d78d55');
            fill(X(.115),y,w*.125,1,'#ffd493');
            for (const u of [.132,.224]) ellipse(X(u),y+bench*.004,1,1,'#674a3b');
          }
          fill(X(.108),back+bench*.052,w*.14,bench*.012,'#704639');
          fill(X(.108),back+bench*.052,w*.14,2,'#eba362');
        }
        if (cached) {
          for (let i=0;i<430;i++) {
            const u = random()*.295, x = X(u), y = h*(.577+random()*.014);
            const blade = unit*(.003+random()*.016);
            line([[x,y],[x+blade*(random()-.5),y-blade]],i%2?'#acc16a7a':'#34594a75',1);
          }
          // Wildflowers grow in small patches, leaving the centre open.
          for (const u of (side<0 ? [.09,.26] : [.11,.15,.195,.25])) {
            for (let i=0;i<38;i++) {
              const x = X(u+.043*(random()-.5)), y = h*(.564+random()*.017);
              const stem = unit*(.012+random()*.046);
              line([[x,y],[x+stem*.18,y-stem]],'#4b704b',1);
              ellipse(x+stem*.18,y-stem,unit*.0036,unit*.0024,
                ['#fbc474','#efe2b3','#d88760','#b3bd64'][i%4]);
            }
          }
        }
        ellipse(X(.055),h*.60,w*.14,h*.018,'#35333d55');
        const bark = linear(0,h*.61,'#283c3d','#58433d');
        polygon([[X(.012),h*.61],[X(.045),h*.56],[X(.061),h*.27],[X(.04),0],
          [X(.09),0],[X(.083),h*.31],[X(.085),h*.56],[X(.105),h*.61]],bark);
        polygon([[X(.083),h*.31],[X(.074),h*.48],[X(.085),h*.56],[X(.105),h*.61],
          [X(.085),h*.60]],'#b7835255');
        for (const u of [.015,.15,.20]) {
          polygon([[X(.065),h*.34],[X(u),h*.116],[X(u+.008),h*.12],[X(.08),h*.295]],bark);
        }
        if (cached) {
          for (let i=0;i<48;i++) {
            const v = random(), x = X(.064+.016*v), y = h*(.29+random()*.26);
            line([[x,y],[x+side*w*.002,y+h*.018],[x,y+h*(.026+.04*random())]],
              i%2?'#251e292b':'#b9845a30',.5+random());
          }
        }
        // Irregular boughs with smaller leaf clusters on the sunlit edges.
        for (let j=0;j<3;j++) {
          const colors = [['#234a44','#315f4b'],['#386849','#55834a'],['#648949','#8fa853']][j];
          for (let i=0;i<45;i++) {
            const u = random(), x = X(.248*u);
            const y = (.208-j*.063)*(1-u*u)+.068*(random()-.65);
            const r = unit*(.025+.059*random());
            ellipse(x,h*y,r*1.2,r,linear(h*y-r,h*y+r,colors[1],colors[0]));
            for (let k=0;k<(cached ? 12 : 2);k++) {
              const angle = random()*Math.PI*2, size = r*(.055+random()*.175);
              ellipse(x+Math.cos(angle)*r*1.12,h*y+Math.sin(angle)*r*.91,size*1.3,size,
                random()<.62 ? colors[0] : colors[1]);
            }
            if (cached) {
              for (let k=0;k<42;k++) {
                const a = random()*Math.PI*2, offset = Math.sqrt(random())*r;
                const lx = x+Math.cos(a)*offset*1.26, ly = h*y+Math.sin(a)*offset;
                const size = r*(.033+random()*.12), tilt = size*(random()-.5)*1.4;
                polygon([[lx-size,ly-tilt],[lx,ly-size*.47],[lx+size,ly+tilt],[lx,ly+size*.42]],
                  k%3 ? '#183f382e' : ['#83ae705e','#b1c76466','#f2d77d63'][j]);
              }
            }
          }
        }
      }
    }

    function skyTraffic(t) {
      const unit = Math.min(width,height);
      const wing = Math.max(3,unit*.009);
      // Wrap the whole formation beyond both edges, including the trailing bird.
      const margin = wing*10;
      const lead = ((t/33+.36)%1)*(width+2*margin)-margin;
      for (const [i,offset] of [0,-1.3,1.4,-2.6,2.8].entries()) {
        const x = lead-Math.abs(offset)*wing*2.8;
        const y = Math.max(height*.158,scoreY+21+wing*3.5) + wing*(offset+Math.sin(t*.6+i*.4)*.6);
        const flap = wing*(.32+.52*Math.sin(t*4+i*1.7));
        line([[x-wing,y-flap],[x-wing*.42,y-flap*.75],[x,y],
          [x+wing*.42,y-flap*.75],[x+wing,y-flap]],'#3c5362c4',Math.max(1,wing*.23));
      }

      // Opposite heading, with enough offscreen travel for both vapour trails.
      const size = Math.max(8,unit*.021);
      const progress = (t/47+.37)%1;
      const x = width+size*1.3-progress*(width+size*10);
      const climb = height*.023;
      const y = Math.max(height*.082,scoreY+20+size*.78)+climb*(1-progress);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(climb,width+size*10));
      ctx.scale(size,size);
      for (const offset of [-.13,.13]) {
        for (let j=0;j<12;j++) {
          const start = .65+j*.6;
          ctx.globalAlpha = .44*(1-j/12);
          line([[start,offset],[start+.6,offset]],'#fff7e5',.07+j*.012);
        }
      }
      ctx.globalAlpha = 1;
      polygon([[-1,0],[-.76,-.12],[-.24,-.12],[.39,-.73],[.54,-.73],
        [.16,-.1],[.71,-.07],[.94,-.32],[1,-.32],[.92,0],[1,.19],
        [.75,.08],[.12,.11],[.52,.58],[.35,.58],[-.32,.12],[-.8,.09]],'#526a7b');
      polygon([[-1,0],[-.73,-.11],[.77,-.07],[.88,0]],'#fff4da');
      ctx.restore();
    }

    let lastFrame = Date.now();
    function park(view, started) {
      const w = width, h = height;
      const now = Date.now();
      const dt = started ? Math.max(0,(view.clock-lastClock)/1000) : Math.min(.05,(now-lastFrame)/1000);
      lastFrame = now;
      lastClock = view.clock;
      if (started) elapsed += dt;
      motion += ((view.rally >= 2 && view.phase !== 'result' ? .22 : 1)-motion)*Math.min(1,dt);
      if (!reduceMotion?.matches) breeze += dt*motion;
      const t = breeze, dusk = Math.min(1,elapsed/1800);
      if (dusk < .5) fill(0,0,w,h*.35,linear(0,h*.32,'#69aac7','#ffe5b4'));
      if (dusk > 0 && dusk < 1) {
        ctx.globalAlpha = Math.min(1,dusk*2);
        fill(0,0,w,h*.35,linear(0,h*.32,'#819ec0','#ffbe72'));
      }
      if (dusk > .5) {
        ctx.globalAlpha = dusk*2-1;
        fill(0,0,w,h*.35,linear(0,h*.32,'#625d90','#ff967c'));
      }
      ctx.globalAlpha = 1;
      const r = Math.min(w,h)*.044;
      const sunrise = portrait ? Math.max(h*.15, Math.min(h*.23, scoreY+62+r)) : h*.137;
      const sun = sunrise + (h*.277-sunrise)*dusk;
      for (let i=12;i>0;i--) ellipse(w*.67,sun,r*(1+i*.13),r*(1+i*.13),'#ffe69612');
      ellipse(w*.67,sun,r,r,'#fff5ca');
      for (let i=0;i<CLOUDS.length;i++) {
        const x = w*((i*.29+t/155)%1.4-.2), y = h*(.066+.042*(i%3));
        const span = Math.min(w*.095,h*.14)*(1+i*.07);
        if (x + span <= 0 || x - span >= w) continue;
        const cloud = linear(y-span*.33,y+span*.04,'#fff8dd','#f1d7be');
        ctx.globalAlpha = .67;
        ctx.beginPath();
        for (const [u, rise] of CLOUDS[i]) ctx.lineTo(x+span*u,y-span*rise);
        ctx.lineTo(x-span*.2,y+span*.034);
        ctx.fillStyle = cloud;
        ctx.fill();
        ellipse(x-span*.12,y+span*.066,span*.62,span*.009,'#fff4de9e');
        ctx.globalAlpha = 1;
      }
      if (!reduceMotion?.matches) skyTraffic(t);
      drawLayer(backdrop, landscape);
      if (dusk>0) {
        ctx.globalAlpha = dusk*.28;
        fill(0,h*.09,w,h*.91,linear(h*.09,h*.46,'#ff966900','#583853'));
        ctx.globalAlpha = 1;
      }
      // Warm windows along the far shore emerge in the final ten minutes.
      for (let i=0;i<21;i++) {
        const x = w*(.145+i*.009), y = h*.34-(portrait ? w : h)*(.005+.014*(1+Math.sin(i*5)));
        fill(x,y,w*.009,h*.34-y,'#556b77');
        if (dusk > 2/3) fill(x,y+2,2,2,'rgba(255,209,129,'+(dusk*3-2)+')');
      }
      if (!reduceMotion?.matches && (!started || view.phase === 'result')) {
        const fall = (t%7)/2;
        if (fall < 1) ellipse(w*(.09+.02*Math.sin(fall*8)),h*(.18+.34*fall),4,2,'#c69b53');
      }
      for (const side of [-1,1]) {
        for (let i=0;i<18;i++) {
          const u = i*.012, y = .17*(1-u*u*15)+.038*Math.sin(i*43+side);
          ellipse(w*(.5+side*(.5-u)),h*(y+.004*Math.sin(t*1.1+i)),Math.min(w,h)*.009,Math.min(w,h)*.004,'#a1bd6690');
        }
        for (let i=0;i<6;i++) {
          const phase = (t/11+i*.31)%1;
          const x = w*(.5+side*(.37-i*.022));
          fill(x-w*.034*phase,h*(.352+i*.011),w*.068*phase,1.5,'rgba(255,234,192,'+Math.sin(phase*Math.PI)*.65+')');
        }
      }
    }

    function cacheLayer(paint, left, top, right, bottom, maxScale = Infinity) {
      if (!surfaceWidth || !surfaceHeight || (!surface.ownerDocument && !createBackdrop)) return null;
      const w = right - left, h = bottom - top;
      const sx = Math.min(maxScale, surfaceWidth / width);
      const sy = Math.min(maxScale, surfaceHeight / height);
      let canvas, layerContext;
      try {
        canvas = createBackdrop ? createBackdrop() : surface.ownerDocument.createElement('canvas');
        canvas.width = Math.ceil(w * sx);
        canvas.height = Math.ceil(h * sy);
        layerContext = canvas.getContext('2d');
      } catch (_) {
        return null;
      }
      if (!layerContext) return null;
      const screen = ctx;
      ctx = layerContext;
      try {
        ctx.scale(canvas.width / w, canvas.height / h);
        if (left || top) ctx.translate(-left, -top);
        paint();
      } finally {
        ctx = screen;
      }
      return {canvas, left, top, w, h};
    }

    function drawLayer(layer, paint) {
      if (layer) ctx.drawImage(layer.canvas, layer.left, layer.top, layer.w, layer.h);
      else paint();
    }

    function cacheScene() {
      backdrop = cacheLayer(() => landscape(true), 0, 0, width, height, 2);
      // Leave room for the table legs, shadows, and the net posts' strokes.
      tableLayer = cacheLayer(tableTop, Math.floor(width/2-table)-4, Math.floor(p(0, 1)[1])-4,
        Math.ceil(width/2+table)+4, Math.ceil(p(0, .15, court.floor)[1]+table*.025)+4);
      const [left, top] = p(-NET_WIDTH, NET_DEPTH, court.netHeight + .008);
      const [right, bottom] = p(NET_WIDTH, NET_DEPTH, -court.tableThickness);
      netLayer = cacheLayer(net, Math.floor(left)-2, Math.floor(top)-2,
        Math.ceil(right)+2, Math.ceil(bottom)+2);
    }

    function tableTop() {
      for (const depth of [.88,.15]) {
        const brace = [p(-.76,depth,-.47),p(.76,depth,-.47)];
        const weight = Math.max(2,table*perspective(depth)*.025);
        line(brace,'#263b42',weight);
        for (const side of [-1,1]) {
          const x = side*.76;
          const foot = p(x,depth,court.floor);
          ellipse(...foot,weight*2,weight*.42,'#201d285c');
          line([p(x,depth),foot],'#25363b',weight*1.6);
          line([p(x+.012,depth),p(x+.012,depth,court.floor)],'#60716c',weight*.3);
          line([p(x-.34*side,depth),p(x,depth,-.4)],'#30454b',weight*.75);
          fill(foot[0]-weight,foot[1]-weight*.7,weight*2,weight*.85,'#19292e');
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
      const depth = Math.max(0, Math.min(1,ball.depth));
      const scale = depth < .5 ? 1.25 + depth*.5 : 1.5 + (depth-.5)*.4;
      return scale * Math.max(4, 1.36 * court.radius * table / court.halfWidth * perspective(ball.depth));
    }

    function overTable(ball) {
      return Math.abs(ball.x) <= 1 && ball.depth >= 0 && ball.depth <= 1;
    }

    function bounceMark(bounce) {
      if (!bounce || reduceMotion?.matches) return;
      const {position, progress} = bounce;
      const [x, y] = p(position.x, position.depth);
      const r = ballRadius(position) * (1 + progress * 1.8);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (height / table > 2 ? 0.43 : 0.31), 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(250, 224, 157, ' + (1 - progress) * 0.42 + ')';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    function ballShadow(ball) {
      if (!overTable(ball) || ball.y < 0) return;
      const [x, y] = p(ball.x, ball.depth);
      const base = ballRadius(ball);
      const lift = Math.min(1, Math.max(0,ball.y-court.radius)*2);
      for (let i=0;i<5;i++) {
        const radius = base*(.86+lift*(i-1)*.23);
        ellipse(x,y,radius,radius*.34,'rgba(6,24,23,'+(.155-.12*lift)+')');
      }
    }

    function flame(view, x, y, r) {
      ellipse(x,y,r*1.24,r*1.24,'#f96b26');
      if (reduceMotion?.matches) return;
      // Use recent projected travel so the flame turns with the shot and bounce.
      let dx = 0, dy = 0;
      for (let i=view.trail.length-1; i>=0; i--) {
        const sample = view.trail[i];
        if (view.bounce && sample.time < view.bounce.time) break;
        const a = sample.position, point = p(a.x,a.depth,a.y);
        dx = point[0]-x;
        dy = point[1]-y;
        if (Math.hypot(dx,dy) >= r*1.6) break;
      }
      const distance = Math.hypot(dx,dy);
      if (distance < .1) return;
      const length = Math.min(5.4,distance/r*3);
      const wave = Math.sin(view.clock*.035);
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate(Math.atan2(dy,dx));
      ctx.scale(r,r);
      for (const [scale,color] of [[1,'#e94b21df'],[.79,'#ff9428'],[.52,'#ffe478']]) {
        const tip = length*scale, edge = scale*1.22;
        polygon([[0,-edge],[tip*.35,-edge*.73],[tip*(.66+.1*wave),-edge*.85],
          [tip*.47,-edge*.35],[tip,edge*.19*wave],[tip*.42,edge*.32],
          [tip*(.7-.1*wave),edge*.84],[tip*.25,edge*.79],[0,edge]],color);
      }
      ctx.restore();
    }

    function lakeBalls(view) {
      // Scatter 48 stable positions across the two strips of open water.
      const slots = 48;
      const drop = view.lakeDrop;
      const age = reduceMotion?.matches ? Infinity : view.pointAge;
      const size = Math.min(width, height);
      for (let i = Math.max(0, view.lakeCount - slots); i < view.lakeCount; i++) {
        const slot = (i * 17 + 14) % slots;
        const row = Math.floor(slot / 12);
        const side = slot % 2 ? 1 : -1;
        const column = Math.floor(slot % 12 / 2);
        const x = width * (.5 + side * (.18 + column * .037 + .009 * Math.sin(slot * 7)));
        const y = height * (.366 + row * .028 + .006 * Math.cos(slot * 3)) +
          Math.sin(breeze * 2 + slot) * size * .002;
        const r = size * (.005 + row * .0012);
        if (drop && i === view.lakeCount - 1 && age < 960) {
          if (age < 540) {
            const [sx, sy] = p(drop.x, drop.depth, drop.y);
            const flight = t => [sx + (x - sx) * t,
              sy + (y - sy) * t - size * .52 * t * (1 - t)];
            const t = Math.max(0, age / 540);
            for (let j = 5; j >= 0; j--) {
              const [tx, ty] = flight(Math.max(0, t - j * .025));
              const radius = (ballRadius(drop) * (1 - t) + r * t) * (1 - j * .14);
              ellipse(tx, ty, radius, radius, j ? '#ff8827cb' : '#fff4b8');
            }
            continue;
          }
          const t = (age - 540) / 420;
          ctx.save();
          ctx.globalAlpha = 1 - t;
          const spread = size * (.012 + .063 * t);
          ctx.beginPath();
          ctx.ellipse(x, y, spread, spread * .24, 0, 0, Math.PI * 2);
          ctx.strokeStyle = '#fffde2';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          for (let j = -3; j <= 3; j++) {
            const rise = size * (.26 - .045 * Math.abs(j)) * t * (1 - t);
            ellipse(x + spread * j / 4, y - rise, 1, 2, '#e2fff9');
          }
          ctx.restore();
        }
        ellipse(x, y + r * .55, r * 1.6, r * .4, '#234f5766');
        ellipse(x, y, r, r, '#ffd283');
        ellipse(x - r * .16, y - r * .24, r * .82, r * .68, '#fff6d7');
        fill(x - r * 1.4, y + r * .56, r * 2.8, 1, '#d1eee5');
      }
    }

    function drawBall(ball, view) {
      const [x, y] = p(ball.x, ball.depth, ball.y);
      const r = ballRadius(ball);
      if (view.fire) flame(view,x,y,r);
      ctx.beginPath();
      ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
      ctx.fillStyle = linear(y-r,y+r,'#fff9d7','#ffe69a');
      ctx.fill();
      ctx.strokeStyle = '#53382a';
      ctx.lineWidth = Math.max(.72, r * .11);
      ctx.stroke();
      ellipse(x-r*.28,y-r*.35,r*.32,r*.23,'#ffffffde');
    }

    function drawTrail(view, farSide) {
      const {ball,trail,speed,bounce} = view;
      if (!ball || view.fire || speed <= 3 || reduceMotion?.matches) return;
      // Smooth transitions prevent the tail popping as the ball loses speed.
      const ramp = (start, end) => Math.max(0,Math.min(1,(speed-start)/(end-start)));
      const slow = ramp(3,4.3), fast = ramp(4.3,5.6), smash = ramp(5.6,7);
      const length = .8*slow + .7*fast + smash;
      const opacity = .15*slow + .10*fast + .05*smash;
      const radius = ballRadius(ball), limit = radius*(1+2*length);
      let b = ball, end = p(b.x,b.depth,b.y), distance = 0;
      for (let i=trail.length-1;i>=0 && distance<limit;i--) {
        const a = trail[i].position, start = p(a.x,a.depth,a.y);
        const dx = start[0]-end[0], dy = start[1]-end[1], span = Math.hypot(dx,dy);
        if (span && (b.depth >= NET_DEPTH) === farSide && !(overTable(a) && a.y < 0)) {
          const fraction = Math.min(1,(limit-distance)/span);
          const fade = 1-Math.max(0,distance+fraction*span*.5-radius)/(limit-radius);
          const old = bounce && trail[i].time < bounce.time;
          const alpha = opacity*fade*(old ? Math.max(0,1-bounce.progress*4) : 1);
          line([end,[end[0]+dx*fraction,end[1]+dy*fraction]],'rgba(255,230,154,'+alpha+')',radius*1.65*fade);
        }
        distance += span;
        b = a;
        end = start;
      }
    }

    function drawSmileSprite(shape, frame) {
      if (!opponentSprite?.ready || !opponentSprite.image) return false;
      const n = Number.isInteger(frame) && frame >= 0 && frame < SMILE_ANCHORS.length ? frame : 0;
      const unit = Math.max(24, portrait ? table * .49 : Math.min(width * .20, height * .215));
      const size = unit * 1.36, scale = size / SMILE_CELL;
      const [px, py] = worldPoint(shape.center);
      const [ax, ay] = SMILE_ANCHORS[n];
      ctx.save();
      try {
        // Only hide the lower body behind the far edge. Preserve ball/net ordering.
        ctx.beginPath();
        ctx.rect(0, 0, width, p(0, 1)[1]);
        ctx.clip();
        ctx.drawImage(opponentSprite.image, n % 4 * SMILE_CELL, Math.floor(n / 4) * SMILE_CELL,
          SMILE_CELL, SMILE_CELL, px - ax * scale, py - ay * scale, size, size);
        return true;
      } catch (_) {
        // A failed or unavailable texture must never leave the opponent invisible.
        opponentSprite.ready = false;
        return false;
      } finally { ctx.restore(); }
    }

    function smile(shape) {
      const [cx, anchorY] = worldPoint([shape.center[0] + .14, 0, shape.center[2]]);
      const unit = Math.max(24, portrait ? table * .49 : Math.min(width * .20, height * .215));
      const cy = portrait ? Math.min(anchorY, p(0, 1)[1] - unit * .14) : anchorY;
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

    function pill(x, y, span) {
      const radius = 17, half = span/2-radius;
      ctx.beginPath();
      ctx.arc(x+half,y,radius,-Math.PI/2,Math.PI/2);
      ctx.arc(x-half,y,radius,Math.PI/2,Math.PI*1.5);
      ctx.closePath();
      ctx.fillStyle = '#17383aeb';
      ctx.fill();
    }

    function scoreboard(view) {
      const x = width/2;
      pill(x,scoreY,176);
      label('你',x-62,scoreY+5,MUTED,14,600,'center');
      label(String(view.player),x-24,scoreY+6,INK,18,700,'center',32);
      label('–',x,scoreY+5,MUTED,15,500,'center');
      label(String(view.opponentScore),x+24,scoreY+6,INK,18,700,'center',32);
      label('电脑',x+62,scoreY+5,MUTED,14,600,'center');
    }

    function hud(view, ready, panel, started) {
      if (started) scoreboard(view);
      if (!panel) {
        function notice(text, span = 128, size = 15) {
          // Keep the central sightline clear on short landscape screens.
          const beside = ready && height < 480 && width >= 208+2*span;
          const x = width/2 + (beside ? 98+span/2 : 0);
          const y = !ready ? Math.max(102, scoreY + 40) : scoreY + (!beside ? 40 : 0);
          pill(x,y,span);
          label(text,x,y+size*.35,INK,size,650,'center',span-20);
        }
        if (!ready) {
          if (started) notice('球拍未连接 · 已暂停',174,14);
        } else if (view.countdown) {
          notice((view.guided ? '拍柄朝下持稳' : '11 分赛')+'   ·   '+view.countdown,164,17);
        } else if (view.lakeDrop) {
          const result = view.phase === 'finished' ? '你赢了' : '火球得分';
          notice(result + ' · 湖中 ' + view.lakeCount + ' 球', 186, 15);
        } else if (view.phase === 'finished') {
          notice(view.winner === 'player' ? '你赢了' : '电脑获胜');
        } else if (view.swingCue) {
          notice('挥拍',84,18);
        } else if (view.phase === 'result' && view.rally >= 2) {
          notice(view.rally+' 拍对拉');
        } else if (view.strokeFeedback) {
          notice(view.strokeFeedback);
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
    function draw(w, h, view, ready, panel, hudTop = 0, started = ready) {
      aimDepth = view.aimDepth;
      if (width !== w || height !== h || surfaceWidth !== surface?.width || surfaceHeight !== surface?.height) {
        width = w;
        height = h;
        surfaceWidth = surface?.width;
        surfaceHeight = surface?.height;
        portrait = height > width;
        table = Math.min(width * (portrait ? .445 : .407), height * .83);
        baseline = height * (portrait ? .705 : .81);
        // Cap the projected depth on tall phones. aimAt uses the same projection.
        horizon = portrait ? baseline - Math.min(height * .41, width * .76) : height * .31;
        cacheScene();
      }
      scoreY = Math.max(hudTop + 23,Math.min(35,height*.08));
      park(view, started);
      if (view.lakeCount) lakeBalls(view);
      ctx.save();
      const {ball, opponent, racket: player} = view;
      const below = ball && ball.y < -court.radius && overTable(ball);
      if (below) drawBall(ball, view);
      drawLayer(tableLayer, tableTop);
      bounceMark(view.bounce);
      if (ball && !below) ballShadow(ball);
      const nearBall = ball && !below && ball.depth < NET_DEPTH;
      const farBall = ball && !below && !nearBall;
      drawTrail(view, true);
      const behindOpponent = farBall && view.phase !== 'waiting' && ball.depth >= depthAt(opponent.center[2]);
      if (behindOpponent) drawBall(ball, view);
      // The atlas includes the one held paddle. Never paint a second one on top.
      if (!drawSmileSprite(opponent, view.opponentFrame)) {
        smile(opponent);
        racket(opponent);
      }
      if (farBall && !behindOpponent) drawBall(ball, view);
      drawLayer(netLayer, net);

      // Keep incoming balls readable even when the player is lined up perfectly.
      const incoming = nearBall && view.phase === 'flight';
      if (!incoming) drawTrail(view, false);
      if (nearBall && !incoming && ball.depth >= depthAt(player.center[2])) drawBall(ball, view);
      racket(player);
      if (incoming) drawTrail(view, false);
      if (nearBall && (incoming || ball.depth < depthAt(player.center[2]))) drawBall(ball, view);

      ctx.restore();
      hud(view, ready, panel, started);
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
