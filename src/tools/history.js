'use strict';
(function () {
  const byId = id => document.getElementById(id);
  const storage = PingpongMotionStorage;
  const {analyze, differences, labels, bundle, readBundle} = PingpongMotionRecords;
  const list = byId('history-list');
  const empty = byId('history-empty');
  const status = byId('history-status');
  const more = byId('load-older');
  const onlyDifferences = byId('show-differences');
  const exportAll = byId('export-all');
  const detail = byId('record-detail');
  const seek = byId('seek-record');
  const play = byId('play-record');
  const actual = byId('actual-action');
  const chart = byId('record-chart');
  const ctx = chart.getContext('2d');
  const racket = detail.querySelector('.racket');
  const entries = new Map();
  const pageSize = 24;
  const dateFormat = new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  let before = null, loading = false, activeEntry = null, replay = null, animation = null;

  for (const label of labels) actual.add(new Option(label, label));

  function recordTime(record) { return dateFormat.format(record.at); }

  function signed(value) { return (value > 0 ? '+' : '') + Math.round(value); }

  function gameText(events) {
    const results = events.filter(event => event.game).map(({game}) => game.outcome +
      (Number.isFinite(game.timingMs) ? '（' + signed(game.timingMs) + ' ms）' : ''));
    return results.join('、') || '—';
  }

  function updateEntry(entry) {
    const {record, report, item, result, description} = entry;
    entry.notes = differences(record, report);
    result.textContent = record.expected && record.expected !== report.estimate ?
      record.expected + ' · ' + report.estimate : report.estimate;
    description.textContent = entry.notes[0] || record.events[0]?.action || record.device.name;
    description.classList.toggle('history-difference', !!entry.notes.length);
    item.hidden = onlyDifferences.checked && !entry.notes.length;
  }

  function addEntry(record) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const timestamp = document.createElement('small');
    const result = document.createElement('strong');
    const description = document.createElement('small');
    button.type = 'button';
    button.className = 'history-item';
    button.setAttribute('aria-pressed', 'false');
    timestamp.textContent = recordTime(record) + ' · ' + record.source;
    button.append(timestamp, result, description);
    item.append(button);
    list.append(item);
    const entry = {record, report: analyze(record), item, button, result, description};
    entries.set(record.id, entry);
    updateEntry(entry);
    button.addEventListener('click', () => {
      select(entry);
      if (matchMedia('(max-width: 760px)').matches) detail.scrollIntoView({block: 'start'});
    });
    return entry;
  }

  function emptyMessage() {
    empty.hidden = [...entries.values()].some(entry => !entry.item.hidden);
    empty.textContent = onlyDifferences.checked && entries.size ? '当前加载的记录暂无差异条目。' :
      '还没有动作记录。在训练、虚拟球拍或设备检测里连上球拍做一个动作后再查看。';
  }

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    more.disabled = true;
    try {
      const records = await storage.recent(reset ? null : before, pageSize);
      if (reset) {
        entries.clear();
        list.replaceChildren();
        stop();
        activeEntry = null;
        detail.hidden = true;
        before = null;
      }
      const newEntries = records.map(addEntry);
      before = records.at(-1)?.id || before;
      more.hidden = records.length < pageSize;
      exportAll.disabled = !entries.size;
      emptyMessage();
      if (!activeEntry) {
        const first = newEntries.find(entry => !entry.item.hidden);
        if (first) select(first);
      }
    } catch (_) {
      status.textContent = '无法读取本机动作记录，请检查浏览器存储。';
      empty.hidden = true;
    } finally {
      loading = false;
      more.disabled = false;
    }
  }

  function conclusions(entry) {
    const {record, report, notes} = entry;
    byId('record-expected').textContent = record.expected || '自由动作';
    byId('record-estimated').textContent = report.estimate;
    byId('record-detected').textContent = record.events.map(event => event.action).join('、') ||
      (record.recognitionActive ? '未触发' : '当时未运行识别');
    byId('record-game').textContent = gameText(record.events);
    const outcomes = notes.length ? notes : ['暂无差异条目'];
    byId('record-differences').replaceChildren(...outcomes.map(note => {
      const item = document.createElement('li');
      item.textContent = note;
      return item;
    }));
    const {samples, gap, hz, peak, linearPeak, sweep, flip} = report;
    const contact = record.events.find(event => Number.isFinite(event.game?.contact?.relativeSpeedMps))?.game.contact;
    const metrics = [samples.length + ' 帧', hz === null ? null : hz.toFixed(1) + ' Hz',
      gap > 0 ? '最长帧间隔 ' + Math.round(gap) + ' ms' : null, peak ? '峰值 ' + Math.round(peak.speed) + ' °/s' : null,
      samples.length ? '去重力加速度峰值 ' + linearPeak.toFixed(2) + ' g' : null,
      samples.length > 1 ? '累计转角 ' + Math.round(sweep) + '°' : null,
      samples.length > 1 ? '拍面最大偏转 ' + Math.round(flip) + '°' : null,
      contact ? '相对触球速度 ' + contact.relativeSpeedMps.toFixed(2) + ' m/s' : null];
    byId('record-metrics').textContent = metrics.filter(Boolean).join(' · ');
    const reference = byId('record-reference');
    reference.hidden = !report.reference || !report.activeFrames;
    if (!reference.hidden) {
      const {action, difference, directionDeg} = report.reference;
      reference.textContent = '对照「' + action + '」校准，峰值差 ' + signed(difference) + ' °/s，转动方向差 ' + Math.round(directionDeg) + '°。';
    }
  }

  function select(entry) {
    stop();
    if (activeEntry) activeEntry.button.setAttribute('aria-pressed', 'false');
    activeEntry = entry;
    entry.button.setAttribute('aria-pressed', 'true');
    const {record, report} = entry;
    byId('record-title').textContent = recordTime(record) + ' 的动作';
    const drill = record.events.find(event => event.game)?.game.drill;
    byId('record-context').textContent = [record.source, record.type === 'check' ? '自检' : '', record.device.name, drill]
      .filter(Boolean).join(' · ');
    byId('label-status').textContent = '';
    actual.value = record.actual || '';
    conclusions(entry);
    detail.hidden = false;
    const first = report.samples[0];
    replay = first ? PingpongOrientation.referenceFor(first.turn) : null;
    byId('record-replay').hidden = !replay;
    seek.max = Math.max(1, Math.ceil(record.durationMs));
    seek.disabled = !replay || record.durationMs <= 0;
    play.disabled = seek.disabled;
    seekTo(first?.time || 0);
  }

  function drawTimeline(time) {
    const {record, report} = activeEntry;
    const width = chart.clientWidth, height = chart.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 3);
    chart.width = Math.round(width * ratio);
    chart.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const end = Math.max(record.durationMs, 1);
    const max = Math.max(50, report.peak?.speed || 0);
    const x = t => 8 + Math.min(end, Math.max(0, t)) * (width - 16) / end;
    const y = speed => height - 12 - speed * (height - 23) / max;
    function line(x1, y1, x2, y2, color) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    line(8, y(0), width - 8, y(0), '#52716a');
    line(8, y(max / 2), width - 8, y(max / 2), '#344d48');
    ctx.beginPath();
    let previous = -Infinity;
    for (const sample of report.samples) {
      if (sample.time - previous > 450) ctx.moveTo(x(sample.time), y(sample.speed));
      else ctx.lineTo(x(sample.time), y(sample.speed));
      previous = sample.time;
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#9ae1b8';
    ctx.stroke();
    ctx.lineWidth = 1;
    for (const event of record.events) line(x(event.atMs), 5, x(event.atMs), height - 8, '#ffbc87');
    line(x(time), 3, x(time), height - 6, '#f6f2e6');
  }

  function seekTo(time) {
    if (!replay) return;
    seek.value = String(Math.round(time));
    const {record, report} = activeEntry;
    const frame = report.samples.findLast(sample => sample.time <= time) || report.samples[0];
    racket.style.transform = PingpongPaddlePose.matrixCss(replay.rotation(frame.turn));
    byId('record-cursor').textContent = Math.round(time) + ' / ' + Math.round(record.durationMs) + ' ms · 最近帧 ' + frame.time +
      ' ms' + (record.events.length ? ' · 橙线为识别到的动作峰值' : '');
    const {x, y, z} = frame.motion.angularVelocityDps;
    byId('record-frame').textContent = 'XYZ ' + [x, y, z].map(value => value.toFixed(1)).join(' / ') +
      ' °/s · 姿态来自' + (frame.motion.quaternion ? '四元数' : '运动帧');
    drawTimeline(time);
  }

  function stop() {
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    play.textContent = '播放';
  }

  play.addEventListener('click', () => {
    if (animation !== null) { stop(); return; }
    const end = activeEntry.record.durationMs;
    const current = Number(seek.value);
    const start = performance.now() - (current >= end ? 0 : current);
    play.textContent = '暂停';
    function advance(now) {
      const time = Math.min(end, now - start);
      seekTo(time);
      if (time < end) animation = requestAnimationFrame(advance);
      else stop();
    }
    animation = requestAnimationFrame(advance);
  });
  seek.addEventListener('input', () => { stop(); seekTo(Number(seek.value)); });
  new ResizeObserver(() => { if (replay) drawTimeline(Number(seek.value)); }).observe(chart);

  actual.addEventListener('change', async () => {
    const entry = activeEntry;
    const message = byId('label-status');
    actual.disabled = true;
    try {
      const updated = await storage.confirm(entry.record.id, actual.value || null);
      if (updated) {
        entry.record = updated;
        entry.report = analyze(updated);
        updateEntry(entry);
        emptyMessage();
        if (activeEntry === entry) { conclusions(entry); message.textContent = '标注已保存'; }
      }
    } catch (_) {
      if (activeEntry === entry) {
        actual.value = entry.record.actual || '';
        message.textContent = '标注保存失败';
      }
    } finally { actual.disabled = false; }
  });

  function download(records, name) {
    const json = JSON.stringify(bundle(records), null, 2);
    const url = URL.createObjectURL(new Blob([json], {type: 'application/json'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name + '.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  byId('export-one').addEventListener('click', () => download([activeEntry.record], 'pingpong-motion-' + activeEntry.record.at));
  exportAll.addEventListener('click', async () => {
    try { download(await storage.all(), 'pingpong-motion-history'); }
    catch (_) { status.textContent = '无法导出动作记录。'; }
  });
  const file = byId('import-file');
  byId('import-records').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    if (!file.files.length) return;
    try {
      const records = readBundle(JSON.parse(await file.files[0].text()));
      const added = await storage.importRecords(records);
      status.textContent = '导入了 ' + added + ' 条新记录';
      await load(true);
    } catch (_) { status.textContent = '导入失败，请选择从动作记录导出的 JSON。'; }
    finally { file.value = ''; }
  });
  onlyDifferences.addEventListener('change', () => {
    for (const entry of entries.values()) updateEntry(entry);
    emptyMessage();
  });
  more.addEventListener('click', () => load());
  load();
})();
