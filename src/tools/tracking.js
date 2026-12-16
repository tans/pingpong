import { detector } from './marker.js';

const $ = (id) => document.getElementById(id);
const { apply, fromEuler, trackPose } = PingpongOrientation;
const neutral = fromEuler({ x: 0, y: 0, z: 0 });
const feed = $('feed'),
  ctx = feed.getContext('2d', { willReadFrequently: true });
const raw = document.createElement('canvas');
const cameraContext = raw.getContext('2d', { willReadFrequently: true });
const scene = $('scene').getContext('2d');
const video = document.createElement('video');
video.muted = true;
video.playsInline = true;
const imu = trackPose();
let sample,
  pose,
  synced = false,
  lastPacket = -Infinity,
  lastFrame = -Infinity;
let pixels,
  calibration,
  marker,
  position,
  lastSeen = -Infinity;
const vector = ({ x, y, z }) => [x, y, z];
const format = (values, digits = 1) => values.map((n) => n.toFixed(digits)).join(' / ');

let wrongMode = false;
const rate = PingpongStream.createPaddleRate((s) => ($('rate').textContent = s));
bindBrowserPaddle($('connect'), {
  rate: {
    ...rate,
    get confirmedHz() {
      return rate.confirmedHz;
    },
    register(reg, value) {
      if (reg === 0x96) {
        wrongMode = value !== 0;
        if (wrongMode) {
          sample = pose = null;
          synced = false;
          lastPacket = -Infinity;
        }
      }
      return rate.register(reg, value);
    },
  },
  sampleClock: PingpongStream.createSampleClock(),
  onDevice() {
    wrongMode = false;
  },
  onStatus(s) {
    $('status').textContent = s;
  },
  onOffline() {
    sample = pose = null;
    synced = false;
    imu.reset();
    lastPacket = -Infinity;
  },
  onFrame(m, t, packet, received) {
    if (!m || wrongMode) return;
    lastPacket = received;
    // Prefer same-frame ZYX angles to asynchronous register replies.
    sample = m;
    pose = imu.sample(m, t);
  },
});

function clearCalibration() {
  calibration = position = marker = null;
  synced = false;
  lastSeen = -Infinity;
}
for (const id of ['diameter', 'distance']) $(id).oninput = clearCalibration;
let frameCallback;
function stop() {
  if (frameCallback != null) video.cancelVideoFrameCallback(frameCallback);
  lastFrame = -Infinity;
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
  pixels = null;
  clearCalibration();
  ctx.clearRect(0, 0, feed.width, feed.height);
  $('camera').textContent = '开启相机';
  $('hint').hidden = false;
  $('vision').textContent = '相机未开启';
}
window.addEventListener('pagehide', stop);
$('camera').onclick = async () => {
  if (video.srcObject) return stop();
  $('camera').disabled = true;
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 960, frameRate: 60 } });
    video.srcObject.getVideoTracks()[0].onended = stop;
    await video.play();
    feed.width = 720;
    feed.height = Math.round((720 * video.videoHeight) / video.videoWidth);
    raw.width = feed.width;
    raw.height = feed.height;
    feed.style.width = Math.min(100, (75 * feed.width) / feed.height) + '%';
    if (video.requestVideoFrameCallback) {
      function receiveFrame(now) {
        capture(now);
        frameCallback = video.requestVideoFrameCallback(receiveFrame);
      }
      frameCallback = video.requestVideoFrameCallback(receiveFrame);
    }
    $('hint').hidden = true;
    $('camera').textContent = '关闭相机';
    $('tip').textContent = '正对镜头，拍柄朝下。确认尺寸和距离后点击圆贴中心。';
  } catch (e) {
    stop();
    $('tip').textContent = '无法开启相机，请检查权限及安全连接。' + e.name;
  } finally {
    $('camera').disabled = false;
  }
};

function cameraPoint(m, c) {
  const scale = c.cm / m.d;
  return [(m.x - feed.width / 2) * scale, (feed.height / 2 - m.y) * scale, -c.focal * scale];
}
feed.onclick = (event) => {
  if (!pixels || performance.now() - lastFrame > 250 || !document.querySelector('form').reportValidity())
    return;
  const rect = feed.getBoundingClientRect();
  const find = detector(
    pixels,
    Math.floor((event.offsetX * feed.width) / rect.width),
    Math.floor((event.offsetY * feed.height) / rect.height),
  );
  const m = find?.(pixels, null, true);
  if (!m) {
    $('tip').textContent = '请点选完整、鲜艳且直径至少 16 像素的圆贴。原有校准保持不变。';
    return;
  }
  const live = sample && performance.now() - lastPacket < 250;
  if (
    live &&
    (Math.hypot(...vector(sample.angularVelocityDps)) > 12 ||
      Math.abs(fromEuler(sample.eulerDeg)[2][2]) > 0.35)
  ) {
    $('tip').textContent = '请竖直持拍，等手腕停稳再点击。';
    return;
  }
  const cm = +$('diameter').value;
  calibration = { find, cm, focal: (m.d * +$('distance').value) / cm };
  calibration.origin = cameraPoint(m, calibration);
  marker = m;
  position = [0, 0, 0];
  lastSeen = lastFrame;
  synced = !!live;
  if (synced) {
    imu.center(sample);
    pose = null;
  }
  $('tip').textContent = '已设原点。青色轮廓为虚拟拍面，重新点击圆贴即可校准。';
};

let previousTime = -1;
function capture(now) {
  if (!video.srcObject || video.readyState < 2 || video.currentTime === previousTime) return;
  previousTime = video.currentTime;
  cameraContext.drawImage(video, 0, 0, feed.width, feed.height);
  lastFrame = now;
  pixels = cameraContext.getImageData(0, 0, feed.width, feed.height);
  if (!calibration) return;
  const m = calibration.find(pixels, marker);
  if (!m || Math.hypot(m.x - marker.x, m.y - marker.y) > feed.width * 0.32) return;
  // Reduce depth jitter without filtering the image centroid.
  if (now - lastSeen < 150) {
    const weight = Math.min(1, 0.24 + (Math.abs(m.d - marker.d) / marker.d) * 6);
    m.d = marker.d + (m.d - marker.d) * weight;
  }
  marker = m;
  lastSeen = now;
  position = cameraPoint(m, calibration).map((v, i) => v - calibration.origin[i]);
}

let yaw = -25,
  pitch = 15;
$('reset').onclick = () => {
  yaw = -25;
  pitch = 15;
};
$('scene').onpointerdown = (e) => e.target.setPointerCapture(e.pointerId);
$('scene').onpointermove = (e) => {
  if (!e.target.hasPointerCapture(e.pointerId)) return;
  yaw += e.movementX * 0.55;
  pitch = Math.max(-85, Math.min(85, pitch + e.movementY * 0.55));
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
  const distance = Math.max(100, Math.hypot(...position) * 2.4 + 50);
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

function tick(now) {
  if (!video.requestVideoFrameCallback) capture(now);
  const live = now - lastPacket < 250,
    visible = now - lastSeen < 130;
  const rotation = synced && pose ? pose.predict(now)?.rotation || pose.rotation : neutral;
  if (pixels) {
    ctx.drawImage(raw, 0, 0);
    if (visible)
      paddle(
        ctx,
        ([x, y, z]) => {
          const [u, v, w] = cameraPoint(marker, calibration),
            depth = Math.max(1, -w - z);
          return [
            feed.width / 2 + ((u + x) * calibration.focal) / depth,
            feed.height / 2 - ((v + y) * calibration.focal) / depth,
            depth,
          ];
        },
        rotation,
        true,
      );
  }
  draw(position || [0, 0, 0], rotation, visible);
  if (pixels)
    $('vision').textContent =
      now - lastFrame > 250
        ? '画面中断'
        : !calibration
          ? '点击圆贴'
          : visible
            ? '已锁定 · ' + Math.round(marker.d) + ' px'
            : '圆贴丢失 · 位置冻结';
  $('pose').textContent = !synced
    ? live
      ? '点击圆贴同步姿态'
      : calibration
        ? '仅视觉定位'
        : '等待校准'
    : live
      ? '姿态同步中'
      : '姿态冻结';
  $('xyz').textContent = visible
    ? position.map((v, i) => 'XYZ'[i] + ' ' + v.toFixed(1)).join('　')
    : 'X —　 Y —　 Z —';
  $('data').textContent = wrongMode
    ? '设备模式不匹配，请切回默认加速度模式并重连。'
    : live && pose
      ? '欧拉角 °　' +
        format(vector(sample.eulerDeg)) +
        '　　角速度 °/s　' +
        format(vector(sample.angularVelocityDps)) +
        '\n加速度 g　' +
        format(vector(sample.accelerationG), 3) +
        '　　去重力模长　' +
        (pose.linearG * 9.80665).toFixed(2) +
        ' m/s²　　距收包 ' +
        Math.max(0, Math.round(now - lastPacket)) +
        ' ms'
      : '等待运动数据';
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
