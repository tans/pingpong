'use strict';

const {createNotificationReader} = require('./wt9011dcl');
const {packetHex} = require('./motion-records');

const FORMAT = 'pingpong-ble-capture';
const CONFIGURED_RATES = [10, 50, 20];
const WINDOW_MS = 4000;
const PREP_MS = 3000;
const STILL_MS = 30000;
const MAX_BYTES = 780000;
const KINDS = {still: '静止', forehand: '普通正手', short: '短快挥拍', adjustment: '非挥拍调整'};

const windows = [{id: 'S00', kind: 'still', label: KINDS.still, startMs: PREP_MS, endMs: PREP_MS + STILL_MS}];
for (const [kind, prefix] of [['forehand', 'F'], ['short', 'Q'], ['adjustment', 'A']]) {
  for (let i = 0; i < 10; i++) {
    const startMs = windows[windows.length - 1].endMs;
    const label = kind === 'adjustment' ? ['翻拍', '轻挪', '调整握拍'][i % 3] : KINDS[kind];
    windows.push({id: prefix + String(i + 1).padStart(2, '0'), kind, label, startMs, endMs: startMs + WINDOW_MS});
  }
}
const duration = windows[windows.length - 1].endMs;

function createCapture(startedAt, configuredHz, environment) {
  const read = createNotificationReader(() => {});
  const notifications = [];
  let lastMs = 0, bytes = 0, motionFrames = 0;

  function receive(packet, now) {
    const receivedMs = now - startedAt;
    if (receivedMs < lastMs) return 'receiver-clock';
    const hex = packetHex(packet);
    bytes += hex.length + 32;
    if (bytes > MAX_BYTES) return 'capture-limit';
    const counts = read(packet, receivedMs);
    motionFrames += counts[0];
    notifications.push([receivedMs, hex, ...counts]);
    lastMs = receivedMs;
    return null;
  }

  function panel(now) {
    const elapsed = now - startedAt;
    const window = windows.find(item => elapsed >= item.startMs && elapsed < item.endMs);
    const remaining = Math.max(0, Math.ceil(((window?.endMs ?? PREP_MS) - elapsed) / 1000));
    const detail = window ? window.id + ' · ' + window.label : '准备持拍';
    return {title: '收包录制 · 配置 ' + configuredHz + ' Hz', detail: detail + ' · ' + remaining + ' 秒',
      meter: '有效运动帧 ' + motionFrames + '　原始通知 ' + notifications.length,
      hint: window && window.kind !== 'still' ? '每项只做一次，结束后停稳等待下一项' : '照平时握拍并持稳'};
  }

  function finish(now, interruption = null) {
    const durationMs = Math.min(duration, Math.max(now - startedAt, lastMs));
    return {format: FORMAT, version: 1, startedAt, configuredHz, environment, durationMs,
      completed: !interruption, interruption, windows, notifications};
  }

  return {receive, panel, finish, endAt: startedAt + duration};
}

module.exports = {createCapture, FORMAT, KINDS, CONFIGURED_RATES};
