// Connected components in chromaticity space. Ignore brightness changes.
function color(data, i) {
  const r = data[i],
    g = data[i + 1],
    b = data[i + 2];
  const sum = r + g + b;
  if (sum < 90 || Math.max(r, g, b) - Math.min(r, g, b) < 40) return null;
  return [r / sum, g / sum, b / sum];
}

export function detector({ width: w, height: h, data }, x, y) {
  const target = color(data, 4 * (y * w + x));
  if (!target) return null;
  const mask = new Uint8Array(w * h),
    queue = new Int32Array(w * h);
  return function find(frame, prior, picking = false) {
    const pixels = frame.data;
    for (let i = 0; i < mask.length; i++) {
      const c = color(pixels, 4 * i);
      mask[i] = c && (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2 < 0.012;
    }
    let best = null,
      score = Infinity;
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start]) continue;
      let n = 0,
        sx = 0,
        sy = 0,
        xx = 0,
        yy = 0,
        xy = 0,
        edge = false,
        selected = false;
      function add(i) {
        if (mask[i]) {
          mask[i] = 0;
          queue[n++] = i;
        }
      }
      add(start);
      for (let j = 0; j < n; j++) {
        const i = queue[j],
          u = i % w,
          v = Math.floor(i / w);
        sx += u;
        sy += v;
        xx += u * u;
        yy += v * v;
        xy += u * v;
        if (i === y * w + x) selected = true;
        if (!u || u === w - 1 || !v || v === h - 1) edge = true;
        if (u) add(i - 1);
        if (u < w - 1) add(i + 1);
        add(i - w);
        add(i + w);
      }
      if (edge || n < 65 || (picking && !selected)) continue;
      sx /= n;
      sy /= n;
      xx = xx / n - sx * sx;
      yy = yy / n - sy * sy;
      xy = xy / n - sx * sy;
      // A uniform filled ellipse has variance radius² / 4 along each principal axis.
      const diff = Math.hypot(xx - yy, 2 * xy);
      const d = Math.sqrt(8 * (xx + yy + diff)),
        minor = Math.sqrt(8 * (xx + yy - diff));
      if (minor / d < (picking ? 0.82 : 0.32) || n < 0.64 * d * minor || d < (picking ? 16 : 10)) continue;
      const ratio = prior ? d / prior.d : 1;
      if (ratio < 0.65 || ratio > 1.5) continue;
      const cost = prior ? Math.hypot(sx - prior.x, sy - prior.y) + 100 * Math.abs(Math.log(ratio)) : 0;
      if (cost < score) {
        score = cost;
        best = { x: sx, y: sy, d };
      }
    }
    return best;
  };
}
