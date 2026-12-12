'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {createNotificationReader, createPaddleControl, validCenter} = require('../src/hardware/wt9011dcl');
const {bytesFromHex} = require('../src/hardware/motion-records');
const {FORMAT, KINDS} = require('../src/hardware/paddle-capture');

const round = value => Math.round(value * 10) / 10;
const sum = values => values.reduce((total, value) => total + value, 0);

function readRecording(file) {
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (record?.format !== FORMAT || record.version !== 1 || !Number.isFinite(record.durationMs) || record.durationMs < 0 ||
      !Array.isArray(record.notifications) || !Array.isArray(record.windows)) throw new Error('无法读取收包录制');
  let previous = 0;
  for (const [time, hex, ...counts] of record.notifications) {
    if (!Number.isFinite(time) || time < previous || time > record.durationMs || typeof hex !== 'string' ||
        !/^(?:[0-9a-f]{2})*$/i.test(hex) || counts.length !== 3 ||
        counts.some(count => !Number.isSafeInteger(count) || count < 0)) throw new Error('原始通知数据格式有误');
    previous = time;
  }
  const seen = new Set();
  previous = 0;
  for (const window of record.windows) {
    if (typeof window?.id !== 'string' || !window.id || seen.has(window.id) || !Object.hasOwn(KINDS, window.kind) ||
        !Number.isFinite(window.startMs) || !Number.isFinite(window.endMs) ||
        window.startMs < previous || window.endMs <= window.startMs) throw new Error('动作窗口格式有误');
    seen.add(window.id);
    previous = window.endMs;
  }
  return record;
}

function sampling(notifications, frames, durationMs) {
  const intervals = frames.slice(1).map(({time}, i) => time - frames[i].time).sort((a, b) => a - b);
  const last = intervals.length - 1;
  const middle = last / 2;
  const span = frames.length > 1 ? frames.at(-1).time - frames[0].time : 0;
  return {notifications: notifications.length, motion: frames.length, quaternion: sum(notifications.map(row => row[3])),
    invalid: sum(notifications.map(row => row[4])), effectiveHz: durationMs > 0 ? round(frames.length * 1000 / durationMs) : null,
    spanHz: span > 0 ? round(intervals.length * 1000 / span) : null,
    medianMs: last >= 0 ? round((intervals[Math.floor(middle)] + intervals[Math.ceil(middle)]) / 2) : null,
    p95Ms: intervals[Math.ceil(intervals.length * 0.95) - 1] ?? null, maxMs: intervals[last] ?? null};
}

function longGaps(frames, durationMs, threshold) {
  const times = [0, ...frames.map(frame => frame.time), durationMs];
  return times.slice(1).flatMap((toMs, i) => {
    const fromMs = times[i];
    return toMs - fromMs > threshold ? [{fromMs, toMs, durationMs: toMs - fromMs}] : [];
  });
}

function replay(frames, windows, stride, phase, reference, calibration) {
  const track = createPaddleControl();
  if (validCenter(calibration)) track.center(calibration);
  const events = [];
  for (let i = phase; i < frames.length; i += stride) {
    const {motion, time} = frames[i];
    const {stroke} = track(motion, time);
    if (stroke) events.push({peakMs: time - stroke.ageMs, triggerMs: time});
  }
  const actions = windows.map(window => {
    const matched = events.filter(event => window.startMs <= event.peakMs && event.peakMs < window.endMs);
    const baseline = reference?.get(window.id);
    return {id: window.id, kind: window.kind, eligible: window.eligible, events: matched,
      triggerShiftMs: baseline?.length === 1 && matched.length === 1 ? matched[0].triggerMs - baseline[0].triggerMs : null};
  });
  const counts = Object.fromEntries(Object.keys(KINDS).map(kind => [kind, {zero: 0, one: 0, repeated: 0}]));
  for (const action of actions) {
    if (!action.eligible) continue;
    const count = action.events.length;
    counts[action.kind][count === 0 ? 'zero' : count === 1 ? 'one' : 'repeated']++;
  }
  return {stride, phase, counts, actions, outsideWindows: events.filter(event =>
    !windows.some(window => window.startMs <= event.peakMs && event.peakMs < window.endMs))};
}

function analyze(file) {
  const capture = readRecording(file);
  const frames = [];
  const read = createNotificationReader((motion, time) => { if (motion) frames.push({motion, time}); });
  let changedRows = 0;
  const notifications = capture.notifications.map(([time, hex, ...stored]) => {
    const counts = read(bytesFromHex(hex), time);
    if (counts.some((count, i) => count !== stored[i])) changedRows++;
    return [time, hex, ...counts];
  });
  const receipt = sampling(notifications, frames, capture.durationMs);
  const baseRate = [20, 50, 100].find(rate => Math.abs(receipt.spanHz - rate) <= rate * 0.1) || null;
  const usualInterval = receipt.medianMs || (receipt.spanHz > 0 ? 1000 / receipt.spanHz : null);
  const gapThresholdMs = usualInterval === null ? null : round(usualInterval * 1.5);
  const gaps = gapThresholdMs === null ? [] : longGaps(frames, capture.durationMs, gapThresholdMs);
  const windows = capture.windows.map(window => {
    const inWindow = time => time >= window.startMs && time < window.endMs;
    const eligible = window.endMs <= capture.durationMs && !window.skipped;
    return {...window, eligible, sampling: sampling(notifications.filter(([time]) => inWindow(time)),
      frames.filter(({time}) => inWindow(time)), Math.max(0, Math.min(window.endMs, capture.durationMs) - window.startMs)),
      gaps: gaps.filter(gap => gap.fromMs < window.endMs && gap.toMs > window.startMs)};
  });
  const calibration = capture.environment?.paddleCalibration;
  const full = replay(frames, windows, 1, 0, null, calibration);
  const reference = new Map(full.actions.map(action => [action.id, action.events]));
  const variants = [{approxHz: receipt.spanHz, ...full}];
  for (const targetHz of baseRate === 100 ? [50, 10] : baseRate ? [10] : []) {
    const stride = baseRate / targetHz;
    for (let phase = 0; phase < stride; phase++) {
      variants.push({approxHz: round(receipt.spanHz / stride), ...replay(frames, windows, stride, phase, reference, calibration)});
    }
  }
  const fullRateMisses = full.actions.filter(action => action.eligible &&
    (action.kind === 'forehand' || action.kind === 'short') && action.events.length === 0).map(action => action.id);
  return {file: path.basename(file), configuredHz: capture.configuredHz, environment: capture.environment,
    completed: capture.completed, interruption: capture.interruption, changedRows, receipt, windows,
    gapThresholdMs, fullRateMisses, variants};
}

const format = value => value ?? '—';
const resultCount = ({zero, one, repeated}) => zero + '/' + one + '/' + repeated;

function markdown(reports) {
  const lines = [
    '| 录制 | 配置 Hz | 通知 | 运动帧 | 四元数 | 无效 | 有效 Hz | 间隔中位数 ms | P95 ms | 最大 ms |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'
  ];
  for (const {file, configuredHz, receipt: r} of reports) {
    lines.push('| ' + [file, configuredHz, r.notifications, r.motion, r.quaternion, r.invalid, r.effectiveHz,
      r.medianMs, r.p95Ms, r.maxMs].map(format).join(' | ') + ' |');
  }
  for (const report of reports) {
    lines.push('', '### ' + report.file, '', report.completed ? '录制完成。' :
      '录制中断。' + (report.interruption?.message || ''),
    '全速漏检的挥拍窗口 ' + (report.fullRateMisses.join('、') || '无') + '。');
    if (report.changedRows) lines.push('当前解码分类与录制时不同的通知 ' + report.changedRows + ' 条。');
    lines.push('', '| 回放 | 约 Hz | 静止 | 普通正手 | 短快挥拍 | 非挥拍调整 |', '| --- | ---: | --- | --- | --- | --- |');
    for (const variant of report.variants) {
      const name = variant.stride === 1 ? '全速' : '每 ' + variant.stride + ' 帧取 1，起始相位 ' + variant.phase;
      lines.push('| ' + [name, format(variant.approxHz), ...Object.keys(KINDS).map(kind => resultCount(variant.counts[kind]))].join(' | ') + ' |');
    }
    lines.push('', '每格依次为 0 次 / 1 次 / 重复触发的窗口数。未完成或标记为跳过的窗口不计入。');
    const flagged = report.windows.filter(window => window.gaps.length);
    if (flagged.length) lines.push('长间隔超过 ' + report.gapThresholdMs + ' ms。涉及窗口 ' + flagged.map(window =>
      window.id + '（' + Math.max(...window.gaps.map(gap => gap.durationMs)) + ' ms）').join('、') + '。');
  }
  return lines.join('\n');
}

const args = process.argv.slice(2);
const files = args.filter(arg => arg !== '--json');
if (!files.length || args.includes('--help')) {
  console.log('用法  npm run analyze:paddle -- [--json] capture10.json [capture50.json]');
  if (!args.includes('--help')) process.exitCode = 1;
} else {
  try {
    const reports = files.map(analyze);
    console.log(args.includes('--json') ? JSON.stringify(reports, null, 2) : markdown(reports));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
