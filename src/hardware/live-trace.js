(function(root, make) {
  if (typeof module !== 'undefined' && module.exports) module.exports = make(require('./motion-records').packetHex);
  else root.PingpongLiveTrace = make(root.PingpongMotionRecords.packetHex);
})(typeof globalThis !== 'undefined' ? globalThis : this, function(packetHex) {
  'use strict';
  const FORMAT = 'pingpong-live-paddle';
  const KEY = 'pingpong.live-paddle.v1';
  const SLICE_MS = 10000, KEEP = 6, MAX_ROWS = 5400, MAX_HEX = 160000;
  const vec = v => v ? [v.x,v.y,v.z].map(num) : null;
  function num(x) { return Number.isFinite(x) ? Math.round(x*10000)/10000 : null; }
  const fmt = array => array ? array.map(x=>x === null ? '—' : x.toFixed(2)).join(' ') : '—';
  return function makeTrace({storage, clock, wall = Date.now, source, build = 'live-trace-v1'}) {
    let enabled = false, first, chunkStart, rows = [], hexSize = 0, dropped = 0, lastView = -Infinity;
    let latestMotion = null, latestFrame = null, lastNotice = null, interval = null, storageFailed = false, latestMagnetic = null;
    let meta = null, seq = 0, session = null;
    let saved = [], serial = 0;
    for (let i=0;i<KEEP;i++) {
      try {const c=JSON.parse(storage.get(KEY+'.'+i)||'null');
        if(c && Number.isSafeInteger(c.serial) && Array.isArray(c.rows))saved.push(c);
      } catch (_) {}
    }
    saved.sort((a,b)=>a.serial-b.serial);
    if(saved.length)serial=saved[saved.length-1].serial+1;

    function save(now = clock()) {
      if (!rows.length) { chunkStart = now; return; }
      const segment={serial:serial++, session, seq:seq++, startedAtMs:chunkStart-first, durationMs:Math.max(0,Math.round(now-chunkStart)),
        dropped, meta, rows};
      saved.push(segment);
      saved = saved.slice(-KEEP);
      rows=[]; dropped=hexSize=0; chunkStart=now;
      try { storage.set(KEY+'.'+segment.serial%KEEP, JSON.stringify(segment)); storageFailed=false; }
      catch (_) { storageFailed=true; }
    }

    function add(now, type, data) {
      if (!enabled || !Number.isFinite(now)) return;
      if (now-chunkStart >= SLICE_MS) save(now);
      if (rows.length >= MAX_ROWS) { dropped++; return; }
      rows.push([Math.max(0,Math.round(now-first)),type,data]);
    }

    function start(options = {}) {
      if (enabled) return;
      first=chunkStart=clock(); session=String(wall())+'-'+Math.random().toString(36).slice(2,8);
      seq=0; lastView=-Infinity; latestMotion=latestFrame=lastNotice=latestMagnetic=null; interval=null;
      meta={source,build,magneticSampling:'separate host-receive rows, not synchronized to motion',...options};
      rows=[]; hexSize=dropped=0; enabled=true;
      add(first,'event',{name:'start'});
    }

    function stop(reason='stop') {
      if (!enabled) return;
      const now=clock();
      add(now,'event',{name:reason}); save(now); enabled=false;
    }

    function notification(packet, now) {
      if (!enabled) return;
      interval=lastNotice===null?null:num(now-lastNotice);
      lastNotice=now;
      if (now-chunkStart>=SLICE_MS) save(now);
      const bytes=packetHex(packet);
      if (hexSize + bytes.length > MAX_HEX) { dropped++; return; }
      hexSize+=bytes.length;
      add(now,'rx',{hex:bytes, gapMs:interval});
    }

    function magnetic(reading, now) {
      if (!enabled || now < first) return;
      latestMagnetic={raw:reading.raw, microtesla:reading.microtesla.map(num), at:now};
      add(now,'magnetometer',{raw:latestMagnetic.raw,microtesla:latestMagnetic.microtesla});
    }

    function motion(m, now, control, result) {
      if (!enabled || !m) return;
      latestMotion={accelG:vec(m.accelerationG), gyroDps:vec(m.angularVelocityDps), eulerDeg:vec(m.eulerDeg),
        attitudeReplyAgeMs:num(m.attitudeReply?.ageMs), attitudeSource:m.quaternion?'device-quaternion':'device-euler',
        tracking:control?.diagnostic ? {...control.diagnostic,dtMs:num(control.diagnostic.dtMs), linearG:control.diagnostic.linearG.map(num),
          beforeLimit:control.diagnostic.beforeLimit?.map(num) ?? null, velocityMps:(control.diagnostic.velocity??control.diagnostic.velocityMps)?.map(num) ?? null, still:control.diagnostic.still,
          uncertain:control.diagnostic.uncertain} : null, offset:control?.aim?.offset?.map(num) ?? null, nativeOffsetM:control?.aim?.nativeOffsetM?.map(num) ?? null,
        rotation:control?.aim?.rotation?.map(row=>row.map(num)) ?? null,
        stroke:control?.stroke ? {ageMs:num(control.stroke.ageMs), power:num(control.stroke.power)} : null,
        decision:result?.outcome ?? null, timingMs:num(result?.timingMs)};
      add(now,'motion',latestMotion);
    }

    function frame(now, view, state) {
      if (!enabled) return;
      if (now-chunkStart>=SLICE_MS) save(now);
      if (now-lastView<45) return;
      lastView=now;
      latestFrame={positionM:view?.racket?.center?.map(num) ?? null, ball:view?.ball ? {x:num(view.ball.x),
        y:num(view.ball.y),depth:num(view.ball.depth)} : null, mode:state.mode, connected:state.connected,
        phase:view.phase, feedback:view.strokeFeedback || null, impact:!!view.impact};
      add(now,'view',latestFrame);
    }

    function event(name, data) { add(clock(),'event',{name,...data}); }

    function exportText() {
      if(enabled)save();
      return JSON.stringify({format:FORMAT,version:1,timebase:'relative host receive time, not sensor clock',chunks:saved});
    }

    function overlay(now=clock()) {
      if(!enabled)return null;
      return {lines:[
        'LIVE · '+(latestFrame?.mode||'等待输入')+' · '+((now-first)/1000).toFixed(1)+' s',
        '加速度 g  '+fmt(latestMotion?.accelG),
        '角速度 °/s '+fmt(latestMotion?.gyroDps),
        '磁力计 μT '+(latestMagnetic && now-latestMagnetic.at<1800 ? fmt(latestMagnetic.microtesla) : '等待回包'),
        '姿态角 °  '+fmt(latestMotion?.eulerDeg),
        '估算位移  '+fmt(latestMotion?.tracking?.beforeLimit??latestMotion?.nativeOffsetM??latestMotion?.offset),
        '扣重力 g  '+fmt(latestMotion?.tracking?.linearG)+' · '+(latestMotion?.tracking?.uncertain?'姿态不确定':latestMotion?.tracking?.still?'已停稳':latestMotion?.attitudeSource==='device-quaternion'?'四元数':'设备角度'),
        '画面拍位 m '+fmt(latestFrame?.positionM),
        '收包间隔 '+(interval===null?'—':interval.toFixed(0)+' ms')+' · '+(latestMotion?.decision||latestFrame?.feedback||'—'),
        storageFailed?'仅内存 · 请导出':'本机 '+saved.length+' 段 · 每 10 秒'
      ]};
    }

    return {start,stop,notification,motion,magnetic,frame,event,exportText,overlay,
      get active(){return enabled;},get hasData(){return saved.length>0||rows.length>0;}};
  };
});
