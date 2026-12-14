'use strict';
// Loaded only into the native bundle. The website continues to use browser-ble.js.
window.bindBrowserPaddle = function (button, hooks) {
  const tauri = window.__TAURI__;
  if (!tauri?.core?.invoke || !tauri?.event?.listen) {
    hooks.onStatus('桌面蓝牙桥未启动，仍可用鼠标对打。', 'unsupported');
    return;
  }
  const {invoke} = tauri.core;
  const devices = document.createElement('select');
  devices.setAttribute('aria-label', '选择蓝牙球拍');
  devices.className = 'native-paddle-picker';
  devices.hidden = true;
  button.after(devices);
  let choices = [], active = false, busy = false, queued = null, connecting = false;
  const describe = error => String(error?.message || error || '未知错误');
  function status(message, phase){
    button.disabled = busy;
    button.textContent = busy ? '请稍等…' : active ? '断开球拍' : choices.length ? '连接所选球拍' : '扫描蓝牙球拍';
    hooks.onStatus(message, phase);
  }
  let clockOffset = null, lastTime = 0;
  const pose=PingpongOrientation.trackPose(PingpongOrientation.savedMount());
  let history=[],meter=[],ready=false;
  function motion(payload){
    if (!active) {if(connecting && payload.frames.length) queued = payload;return;}
    const received = performance.now();
    // Align Rust monotonic times with the game clock without accumulating IPC delay.
    const candidate = received - payload.timeMs;
    clockOffset = Math.min(clockOffset ?? candidate, candidate);
    const now = Math.max(lastTime, Math.min(received, payload.timeMs + clockOffset));
    lastTime = now;
    hooks.onNotification?.(Uint8Array.from(payload.bytes), now);
    const times=hooks.sampleClock.assign(now,payload.frames.length);
    for(const [i,frame] of payload.frames.entries()){
      const t=times[i],control=frame.control;
      meter.push(t);
      while(meter.length>1&&t-meter[0]>2400)meter.shift();
      if(t-meter[0]>=1000)document.querySelector('#actual-rate').textContent=
        '实收 '+((meter.length-1)*1000/(t-meter[0])).toFixed(1)+' Hz · 目标 50 Hz';
      if(!control)ready=false;
      else{
        if(!ready){pose.center(frame.sample);history=[];ready=true;}
        const {diagnostic}=pose.sample(frame.sample,t);
        control.diagnostic=diagnostic;
        control.aim.nativeOffsetM=diagnostic.mappedM;
        history.push({t,p:diagnostic.mappedM});
        while(history.length>1&&t-history[0].t>400)history.shift();
        if(control.stroke){
          const peak=t-control.stroke.ageMs;
          control.stroke.nativeOffsetM=history.reduce((a,b)=>Math.abs(a.t-peak)<Math.abs(b.t-peak)?a:b).p;
        }
      }
      hooks.onFrame(frame.sample,t,Uint8Array.from(frame.raw),control);
    }
  }
  async function cleanup(message){
    active = false; connecting = false; queued = null; busy = true;
    hooks.onOffline?.(true);
    status(message,'offline');
    try { await invoke('paddle_disconnect'); }
    finally { busy = false; choices = []; devices.hidden = true; status(message,'offline'); }
  }
  Promise.all([
    tauri.event.listen('paddle-motion', ({payload}) => motion(payload)),
    tauri.event.listen('paddle-offline', ({payload}) => { if(active || connecting) cleanup(payload).catch(()=>{}); }),
  ]).then(() => {
    button.addEventListener('click', async () => {
      if (busy) return;
      if (active) {
        await cleanup('球拍已断开。').catch(error=>status(describe(error),'offline'));
        return;
      }
      busy = true;
      try{
        if(!choices.length){
          status('正在扫描附近的 WT 球拍…','scanning');
          choices = await invoke('paddle_scan');
          devices.replaceChildren();
          if(!choices.length){status('没找到球拍。请打开球拍和系统蓝牙，断开其他正在连接的程序。','idle');return;}
          for(const device of choices){
            const option = document.createElement('option');
            option.value = device.id; option.textContent = device.name; devices.append(option);
          }
          devices.hidden = false;
          if(choices.length>1){status('选中你的球拍，再点连接。','idle');return;}
        }
        connecting=true;queued=null;clockOffset=null;lastTime=0;
        hooks.onManualConnect?.();
        status('正在连接并确认游戏模式…','connecting');
        const device=await invoke('paddle_connect',{id:devices.value});
        if(!connecting)return;
        hooks.sampleClock.reset();meter=[];ready=false;hooks.onDevice(device);
        active=true;connecting=false;devices.hidden=true;
        const first=queued;queued=null;
        if(first)motion(first);
        status(device.name+' · 已连接','connected');
      }catch(error){
        active=false;connecting=false;queued=null;choices=[];devices.hidden=true;
        status('连接未完成 · '+describe(error),'offline');
      }finally{
        busy=false;button.disabled=false;
        button.textContent=active?'断开球拍':choices.length?'连接所选球拍':'扫描蓝牙球拍';
      }
    });
    status('打开球拍后点扫描。','idle');
  }).catch(error=>status('桌面蓝牙初始化失败 · '+describe(error),'unsupported'));
};
