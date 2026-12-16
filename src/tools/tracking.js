const $ = (id) => document.getElementById(id);
const { apply, fromEuler, trackPose } = PingpongOrientation;
const neutral = fromEuler({ x: 0, y: 0, z: 0 });
const feed = $('feed'),
  ctx = feed.getContext('2d');
const scene = $('scene').getContext('2d');
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
const headers = { 'X-Paddle-Recording': '1' };
const vector = ({ x, y, z }) => [x, y, z];
const format = (v, d = 1) => v.map((x) => x.toFixed(d)).join(' / ');
let last = -Infinity,
  wrongMode = false,
  job,
  clip,
  index = 0,
  playing = false,
  speed = 0.5,
  viewDistance = 100;
let frameRequest,
  previewTime = -1,
  paintId = 0,
  busy = false;
const rate = PingpongStream.createPaddleRate((s) => ($('rate').textContent = s));
const register = rate.register;
rate.register = (reg, value) => {
  if (reg === 0x96) wrongMode = value !== 0;
  return register(reg, value);
};
bindBrowserPaddle($('connect'), {
  rate,
  sampleClock: PingpongStream.createSampleClock(),
  onDevice() {
    wrongMode = false;
  },
  onStatus(s) {
    $('status').textContent = s;
  },
  onOffline() {
    last = -Infinity;
    if (job) job.interrupted = true;
  },
  onFrame(m, t, packet, received) {
    if (!m || wrongMode) return;
    last = received;
    if (!job || t < job.start || t > job.end) return;
    const { accelerationG, angularVelocityDps, eulerDeg, quaternion, attitudeReply } = m;
    job.samples.push({
      t: t - job.start,
      received: received - job.start,
      packet: Array.from(packet),
      accelerationG,
      angularVelocityDps,
      eulerDeg,
      quaternion,
      quaternionAge: attitudeReply?.ageMs,
    });
  },
});

function closeCamera() {
  if (frameRequest != null) video.cancelVideoFrameCallback(frameRequest);
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  $('camera').textContent = '开启相机';
  if (!job && !clip) {
    ctx.clearRect(0, 0, feed.width, feed.height);
    $('hint').hidden = false;
  }
}
window.addEventListener('pagehide', closeCamera);
function capture(now, meta) {
  if (!video.srcObject || video.readyState < 2 || video.currentTime === previewTime) return;
  previewTime = video.currentTime;
  ctx.drawImage(video, 0, 0, feed.width, feed.height);
  if (!job || now < job.start || now > job.end) return;
  const t = now - job.start;
  if (t - (job.frames.at(-1)?.t ?? -Infinity) < 14) return;
  job.frames.push({
    t,
    mediaTime: meta?.mediaTime ?? video.currentTime,
    jpeg: feed.toDataURL('image/jpeg', 0.8),
  });
}
$('camera').onclick = async () => {
  if (video.srcObject) {
    closeCamera();
    if (clip) showClip(clip);
    return;
  }
  pause();
  busy = true;
  $('camera').disabled = true;
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: 960, frameRate: 60 },
    });
    await video.play();
    paintId++;
    feed.width = 640;
    feed.height = Math.round((640 * video.videoHeight) / video.videoWidth);
    $('hint').hidden = true;
    $('controls').hidden = true;
    $('camera').textContent = '关闭相机';
    $('vision').textContent = '预览';
    $('cue').textContent = '等待蓝牙数据';
    $('data').textContent = '等待录制';
    $('pose').textContent = '录完后生成';
    $('xyz').textContent = '';
    draw([0, 0, 0], neutral, false);
    if (video.requestVideoFrameCallback) {
      function frame(now, meta) {
        capture(now, meta);
        frameRequest = video.requestVideoFrameCallback(frame);
      }
      frameRequest = video.requestVideoFrameCallback(frame);
    }
  } catch (e) {
    closeCamera();
    $('cue').textContent = '相机未启动 · ' + e.name;
  } finally {
    busy = false;
    $('camera').disabled = false;
  }
};
$('record').onclick = () => {
  if (job || busy || !video.srcObject || wrongMode || performance.now() - last > 300) return;
  const start = performance.now() + 3000;
  job = {
    format: 'stroke-v1',
    start,
    end: start + 5000,
    width: feed.width,
    height: feed.height,
    frames: [],
    samples: [],
  };
  $('record').disabled = $('camera').disabled = $('connect').disabled = true;
  setTimeout(finish, 8000);
};
function tick(now) {
  if (video.srcObject && !video.requestVideoFrameCallback) capture(now);
  const ready = !wrongMode && now - last < 300;
  $('record').disabled = busy || !!job || !video.srcObject || !ready;
  if (job) {
    const t = now - job.start;
    $('cue').textContent =
      t < 0
        ? '准备 ' + Math.ceil(-t / 1000)
        : t < 1000
          ? '录制中 · 正对镜头静止'
          : t < 4000
            ? '现在做一次动作'
            : '停稳，马上结束';
  } else if (video.srcObject && !busy) {
    $('cue').textContent = wrongMode ? '设备模式错误' : ready ? '准备好了，点击录一次' : '等待蓝牙数据';
  }
  requestAnimationFrame(tick);
}

// Preserve the independent video reference. Reconstruct only from the recorded IMU.
function reconstruct(record) {
  const imu = trackPose();
  const { base, heading, source } = PingpongOrientation.recordingReference(record.samples);
  record.reference = source;
  record.calibrated = source === 'still';
  if (base) imu.center(base, heading);
  for (const s of record.samples) {
    const p = imu.sample(s, s.t);
    s.rotation = p.rotation;
    s.position = p.diagnostic.beforeLimit.map((x) => x * 100);
    s.linearG = p.diagnostic.linearG;
    s.uncertain = p.diagnostic.uncertain;
  }
}
async function finish() {
  if (!job) return;
  const record = job;
  job = null;
  busy = true;
  closeCamera();
  $('camera').disabled = $('connect').disabled = false;
  $('cue').textContent = '录完了，可以放下球拍';
  reconstruct(record);
  showClip(record);
  $('saved').textContent = '正在保存…';
  try {
    const res = await fetch('/stroke', { method: 'POST', headers, body: JSON.stringify(record) });
    if (!res.ok) throw Error();
    $('saved').textContent = '已保存 · captures/' + (await res.json()).name;
  } catch {
    $('saved').textContent = '本机保存失败，请先导出完整记录再刷新。';
  } finally {
    busy = false;
  }
}
$('download').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(clip)], { type: 'application/json' }));
  link.download = 'stroke.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
};
let yaw = 0,
  pitch = 0;
$('reset').onclick = () => {
  yaw = 0;
  pitch = 0;
  redraw();
};
$('scene').onpointerdown = (e) => e.target.setPointerCapture(e.pointerId);
$('scene').onpointermove = (e) => {
  if (!e.target.hasPointerCapture(e.pointerId)) return;
  yaw += e.movementX * 0.55;
  pitch = Math.max(-85, Math.min(85, pitch + e.movementY * 0.55));
  redraw();
};

function path(context, points, stroke, width, fill) {
  context.beginPath();
  points.forEach(([x, y]) => context.lineTo(x, y));
  if (fill) {
    context.fillStyle = fill;
    context.fill();
  }
  context.strokeStyle = stroke;
  context.lineWidth = width;
  context.stroke();
}
const blade = Array.from({ length: 65 }, (_, i) => {
  const a = (i * Math.PI) / 32;
  return [7.5 * Math.cos(a), 8 * Math.sin(a), 0];
});
const grip = [
  [-1.5, -6, 0],
  [1.5, -6, 0],
  [1.8, -18, 0],
  [-1.8, -18, 0],
  [-1.5, -6, 0],
];
function paddle(context, project, rotation, overlay = false) {
  const point = (v) => project(apply(rotation, v));
  const front = point([0, 0, 0])[2] > point([0, 0, 1])[2];
  const edge = overlay ? '#73ffcf' : '#ffe1b2';
  path(context, grip.map(point), edge, 3, overlay ? null : '#bf8359');
  path(context, blade.map(point), edge, overlay ? 2 : 9, overlay ? null : front ? '#ea5348' : '#31404c');
  path(
    context,
    [
      [0, 0, 0],
      [0, 0, 10],
    ].map(point),
    '#79f6d3',
    3,
  );
  const [x, y] = point([0, 0, 0]);
  context.beginPath();
  context.arc(x, y, 5, 0, Math.PI * 2);
  context.fillStyle = '#79f6d3';
  context.fill();
}
function draw(position, rotation, active) {
  const view = fromEuler({ x: pitch, y: 0, z: 0 }),
    spin = fromEuler({ x: 0, y: yaw, z: 0 });
  const distance = viewDistance;
  function project(v) {
    const [x, y, z] = apply(view, apply(spin, v)),
      depth = distance - z;
    return [480 + (1160 * x) / depth, 325 - (1160 * y) / depth, depth];
  }
  scene.clearRect(0, 0, 960, 720);
  for (let i = -60; i <= 60; i += 10) {
    path(
      scene,
      [
        [-60, -22, i],
        [60, -22, i],
      ].map(project),
      '#26383e',
      1.5,
    );
    path(
      scene,
      [
        [i, -22, -60],
        [i, -22, 60],
      ].map(project),
      '#26383e',
      1.5,
    );
  }
  scene.font = '22px monospace';
  for (const [i, color] of ['#fd897c', '#8ce1b0', '#78b9ff'].entries()) {
    const tip = [0, 0, 0];
    tip[i] = 12;
    const [x, y] = project(tip),
      [u, v] = project([0, 0, 0]);
    path(
      scene,
      [
        [90, 607],
        [90 + x - u, 607 + y - v],
      ],
      color,
      3,
    );
    scene.fillStyle = color;
    scene.fillText('XYZ'[i], 90 + x - u, 607 + y - v);
  }
  scene.globalAlpha = active ? 1 : 0.35;
  path(scene, [position, [position[0], -22, position[2]]].map(project), '#64998c', 2);
  paddle(scene, (v) => project(v.map((x, i) => x + position[i])), rotation);
  scene.globalAlpha = 1;
}

// Correlate frame-to-frame luminance changes and gyro speed. This estimates
// relative stream latency only, and must never delay gameplay.
async function matchTime(record) {
  if (record.frames.length < 20 || record.samples.length < 20) return 0;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 54;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const changes = [];
  let prior, previousTime;
  for (const frame of record.frames) {
    if (clip !== record || video.srcObject) return 0;
    const image = new Image();
    image.src = frame.jpeg;
    await image.decode();
    context.drawImage(image, 0, 0, 96, 54);
    const rgb = context.getImageData(0, 0, 96, 54).data;
    const gray = new Uint8Array(96 * 54);
    let delta = 0;
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (77 * rgb[i * 4] + 150 * rgb[i * 4 + 1] + 29 * rgb[i * 4 + 2]) >> 8;
      if (prior) delta += Math.abs(gray[i] - prior[i]);
    }
    const dt = frame.t - previousTime;
    if (dt > 0 && dt < 100 && previousTime > 250 && frame.t < 4750)
      changes.push({ t: (frame.t + previousTime) / 2, change: delta / dt });
    previousTime = frame.t;
    prior = gray;
  }
  const rates = record.samples.map((s) => ({ t: s.t, speed: Math.hypot(...vector(s.angularVelocityDps)) }));
  let best = 0,
    offset = 0,
    baseline = 0;
  for (let lag = -200; lag <= 200; lag += 10) {
    let j = 0,
      n = 0,
      x = 0,
      y = 0,
      xx = 0,
      yy = 0,
      xy = 0;
    for (const { t, change } of changes) {
      const target = t - lag;
      while (j + 1 < rates.length && rates[j].t + rates[j + 1].t < 2 * target) j++;
      if (Math.abs(rates[j].t - target) > 60) continue;
      const v = rates[j].speed;
      n++;
      x += change;
      y += v;
      xx += change * change;
      yy += v * v;
      xy += change * v;
    }
    if (n < 20) continue;
    const correlation = (n * xy - x * y) / Math.sqrt((n * xx - x * x) * (n * yy - y * y));
    if (lag === 0) baseline = correlation;
    if (correlation > best) {
      best = correlation;
      offset = lag;
    }
  }
  return best > 0.5 && best > baseline + 0.1 && Math.abs(offset) < 200 ? offset : 0;
}

function syncLabel() {
  $('alignment').textContent = clip.lag ? '视频相对蓝牙估算偏移 ' + clip.lag + ' ms' : '按原始时间对照';
}
$('sync').onchange = redraw;

function showClip(record) {
  pause();
  clip = record;
  const { samples, frames } = record;
  $('controls').hidden = false;
  $('hint').hidden = !!frames.length;
  $('hint').textContent = '未收到视频';
  feed.width = record.width;
  feed.height = record.height;
  viewDistance = Math.max(100, ...samples.map((s) => Math.hypot(...s.position) * 3.8 + 45));
  const gap = (rows) => Math.max(0, ...rows.slice(1).map((v, i) => v.t - rows[i].t));
  $('summary').textContent =
    '视频 ' +
    frames.length +
    ' 帧 · 蓝牙 ' +
    samples.length +
    ' 条 · 最大间隔 ' +
    Math.round(gap(frames)) +
    ' / ' +
    Math.round(gap(samples)) +
    ' ms' +
    (record.interrupted ? ' · 蓝牙中断' : '') +
    (record.reference === 'flip'
      ? ' · 根据翻面估算朝向，假定红面在前'
      : !record.calibrated
        ? ' · 起始姿态不稳，方向仅供参考'
        : ' · 静止校准');
  $('sync').checked = true;
  syncLabel();
  if (record.lag === undefined) {
    $('alignment').textContent = '正在估算视频时间差…';
    matchTime(record)
      .catch(() => 0)
      .then((lag) => {
        if (record !== clip || video.srcObject) return;
        record.lag = lag;
        syncLabel();
        redraw();
      });
  }
  $('seek').max = Math.max(0, timeline().length - 1);
  seek(0);
}
function timeline() {
  return clip.frames.length ? clip.frames : clip.samples;
}
function redraw() {
  if (!clip || video.srcObject) return draw([0, 0, 0], neutral, false);
  const t = (timeline()[index]?.t ?? 0) - ($('sync').checked ? clip.lag || 0 : 0);
  const s = clip.samples.reduce((a, b) => (!a || Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), null);
  const good = s && Math.abs(s.t - t) < 80;
  $('pose').textContent = good ? (s.uncertain ? '估算不稳' : 'IMU 回放') : '蓝牙缺帧';
  draw(good ? s.position : [0, 0, 0], good ? s.rotation : neutral, good);
  $('xyz').textContent = good ? 'X / Y / Z　' + format(s.position) : '—';
  $('data').textContent = good
    ? '采样 ' +
      Math.round(s.t) +
      ' ms · 收包 ' +
      Math.round(s.received) +
      ' ms\n欧拉角 °　' +
      format(vector(s.eulerDeg)) +
      '\n角速度 °/s　' +
      format(vector(s.angularVelocityDps)) +
      '\n加速度 g　' +
      format(vector(s.accelerationG), 3) +
      '\n去重力 m/s²　' +
      format(
        s.linearG.map((v) => v * 9.80665),
        2,
      )
    : '该时刻没有可用运动数据';
}
function seek(i) {
  index = Math.min(Math.max(i, 0), Math.max(0, timeline().length - 1));
  $('seek').value = index;
  const id = ++paintId,
    frame = clip.frames[index];
  const paint = () => {
    if (id !== paintId) return;
    $('vision').textContent = frame ? '第 ' + (index + 1) + ' 帧' : '无视频';
    $('time').textContent = ((timeline()[index]?.t ?? 0) / 1000).toFixed(3) + ' s';
    redraw();
  };
  if (!frame) return paint();
  const img = new Image();
  img.onload = () => {
    if (id === paintId) {
      ctx.drawImage(img, 0, 0);
      paint();
    }
  };
  img.src = frame.jpeg;
}
function pause() {
  cancelAnimationFrame(playing);
  playing = false;
  $('play').textContent = '播放';
}
$('seek').oninput = (e) => {
  pause();
  seek(+e.target.value);
};
$('prev').onclick = () => {
  pause();
  seek(index - 1);
};
$('next').onclick = () => {
  pause();
  seek(index + 1);
};
$('speed').onclick = () => {
  pause();
  speed = speed === 1 ? 0.25 : speed * 2;
  $('speed').textContent = speed + '×';
};
$('play').onclick = () => {
  if (playing) return pause();
  const rows = timeline();
  if (!rows.length) return;
  if (index === rows.length - 1) seek(0);
  const start = performance.now(),
    offset = rows[index].t;
  $('play').textContent = '暂停';
  function advance(now) {
    let i = index;
    while (rows[i + 1]?.t <= offset + (now - start) * speed) i++;
    if (i !== index) seek(i);
    if (index === rows.length - 1) return pause();
    playing = requestAnimationFrame(advance);
  }
  playing = requestAnimationFrame(advance);
};
draw([0, 0, 0], neutral, false);
requestAnimationFrame(tick);
fetch('/stroke', { headers })
  .then(async (res) => {
    if (res.status !== 200) return;
    const record = await res.json();
    if (!busy && !video.srcObject && !clip && !job) {
      reconstruct(record);
      showClip(record);
      $('cue').textContent = '上次录制 · 开启相机可重录';
      $('saved').textContent = '已从本机恢复';
    }
  })
  .catch(() => {});
