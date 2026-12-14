'use strict';

window.bindBrowserPaddle = function (button, {onStatus, onDevice, onNotification, onFrame, onOffline, onManualConnect, onQuaternion, onFusionMode, onMagnetic, recordMagnetic, rate, sampleClock}) {
  const {createNotificationReader, pollQuaternion, BLE_SERVICE, BLE_NOTIFY, BLE_WRITE, MOTION_TIMEOUT_MS} = PingpongSensor;
  const bluetooth = navigator.bluetooth;
  const key = 'pingpong.paddle-device';
  let selected = null, connection = null, retryTimer = null;
  let retryDelay = 1500, wanted = false, suspended = false;

  function status(phase, message, busy = false) {
    button.disabled = busy || !bluetooth;
    button.textContent = phase === 'retry' ? '停止重连' : busy ? '连接中…' : connection ? '断开球拍' : '连接蓝牙球拍';
    onStatus(message, phase);
  }

  function remember(id) {
    try {
      if (id) localStorage.setItem(key, id);
      else localStorage.removeItem(key);
    } catch (_) {}
  }

  function rememberedDeviceId() {
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function stopRetry() {
    clearTimeout(retryTimer);
    retryTimer = null;
  }

  function close(session, message, retry = false) {
    if (connection !== session) return;
    connection = null;
    clearTimeout(session.watchdog);
    session.stopQuaternion?.();
    const {device, stream, receive, disconnected} = session;
    if (stream) stream.removeEventListener('characteristicvaluechanged', receive);
    if (device) {
      device.removeEventListener('gattserverdisconnected', disconnected);
      if (device.gatt.connected) device.gatt.disconnect();
    }
    const reconnect = retry && wanted && !suspended && !!selected;
    rate?.reset();
    onOffline(reconnect || suspended);
    if (!reconnect) {
      status('idle', message);
      return;
    }
    status('retry', message + ' 正在自动重连…');
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (wanted && !suspended && !connection) connect();
    }, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 10000);
  }

  async function connect() {
    const session = {device: null, stream: null, watchdog: null, live: false, receive, disconnected};
    connection = session;
    rate?.reset(true);
    sampleClock?.reset();
    let buffered=null;
    if (!selected) status('connecting', '请选择蓝牙球拍…', true);
    const read = createNotificationReader((motion, time, packet) => {
      if (motion) {
        retryDelay = 1500;
        watch();
        if (!session.live) {
          session.live = true;
          status('live', (session.device.name || '蓝牙球拍') + ' · 正在收包');
        }
      }
      if (sampleClock && motion && buffered) buffered.push({motion,packet});
      else onFrame(motion, time, packet,time);
    }, onQuaternion, onFusionMode, onMagnetic, rate?.register);

    function disconnected() {
      close(session, '球拍暂时断开。', true);
    }

    function watch() {
      clearTimeout(session.watchdog);
      session.watchdog = setTimeout(() => close(session, '未收到球拍数据。', true), MOTION_TIMEOUT_MS);
    }

    function receive(event) {
      if (connection !== session) return;
      const now = performance.now();
      onNotification?.(event.target.value, now);
      if(sampleClock)buffered=[];
      const [motionFrames] = read(event.target.value, now);
      if (motionFrames) rate?.packet(now, motionFrames);
      if(!sampleClock)return;
      const batch=buffered;buffered=null;
      if(!batch.length)return;
      sampleClock.confirmRate(rate?.confirmedHz);
      const times=sampleClock.assign(now,batch.length);
      for(let i=0;i<batch.length&&connection===session;i++){
        const {motion,packet}=batch[i],sampleAt=times[i];
        // Do not borrow an attitude register sampled after this older motion frame.
        if(motion.attitudeReply){
          const ageMs=motion.attitudeReply.ageMs-(now-sampleAt);
          if(ageMs<0){delete motion.attitudeReply;delete motion.quaternion;}
          else motion.attitudeReply={...motion.attitudeReply,ageMs};
        }
        onFrame(motion,sampleAt,packet,now);
      }
    }

    async function readAttitude(service) {
      try {
        const writer = await service.getCharacteristic(BLE_WRITE);
        if (connection !== session) return;
        const properties = writer.properties;
        const write = properties?.write ? writer.writeValueWithResponse || writer.writeValue :
          properties?.writeWithoutResponse ? writer.writeValueWithoutResponse || writer.writeValue : null;
        if (write) {
          const send = bytes => write.call(writer, bytes);
          if (rate) await rate.prepare(send, () => connection === session);
          if (connection === session) session.stopQuaternion = pollQuaternion(send, {probeFusion:!!onFusionMode,recordMagnetic});
        } else if (connection === session) rate?.unavailable();
      } catch (_) {
        if (connection === session) rate?.unavailable();
        // The normal motion stream also carries an attitude when register reads are unavailable.
      }
    }

    try {
      const device = selected || await bluetooth.requestDevice({
        filters: [{namePrefix: 'WT901BLE'}, {namePrefix: 'WT9011DCL'}],
        optionalServices: [BLE_SERVICE]
      });
      if (connection !== session) return;
      session.device = selected = device;
      remember(device.id);
      onDevice(device);
      status('connecting', '正在连接 ' + (device.name || '蓝牙球拍') + '…', true);
      const gatt = await device.gatt.connect();
      if (connection !== session) {
        if (connection?.device?.id !== device.id) gatt.disconnect();
        return;
      }
      device.addEventListener('gattserverdisconnected', disconnected);
      const service = await gatt.getPrimaryService(BLE_SERVICE);
      if (connection !== session) return;
      const stream = await service.getCharacteristic(BLE_NOTIFY);
      if (connection !== session) return;
      session.stream = stream;
      status('waiting', '等待球拍数据…', true);
      stream.addEventListener('characteristicvaluechanged', receive);
      watch();
      await stream.startNotifications();
      if (connection !== session) return;
      if (!session.live) status('waiting', '等待球拍数据…');
      readAttitude(service);
    } catch (error) {
      if (connection !== session) return;
      const permanent = !session.device || error.name === 'SecurityError' || error.name === 'NotSupportedError' ||
        (session.device.gatt.connected && error.name === 'NotFoundError');
      if (permanent) {
        wanted = false;
        selected = null;
        remember(null);
      }
      close(session, '连接未完成 · ' + error.message, !permanent);
    }
  }

  async function restore() {
    if (!bluetooth) return;
    const id = rememberedDeviceId();
    if (!id) return;
    let device;
    try {
      const devices = await bluetooth.getDevices?.();
      device = devices?.find(device => device.id === id);
    } catch (_) {}
    if (wanted || connection || suspended || rememberedDeviceId() !== id) return;
    if (!device) {
      status('idle', '浏览器无法恢复上次的球拍授权，请重新选择球拍。');
      return;
    }
    selected = device;
    wanted = true;
    connect();
  }

  button.addEventListener('click', () => {
    if (connection || retryTimer !== null) {
      wanted = false;
      selected = null;
      remember(null);
      stopRetry();
      if (connection) close(connection, '球拍已断开。');
      else {
        onOffline(false);
        status('idle', '已停止自动重连');
      }
      return;
    }
    wanted = true;
    retryDelay = 1500;
    onManualConnect?.();
    connect();
  });
  window.addEventListener('pagehide', () => {
    suspended = true;
    stopRetry();
    if (connection) close(connection, '球拍已断开。');
  });
  window.addEventListener('pageshow', event => {
    suspended = false;
    if (!event.persisted || connection) return;
    if (wanted && selected) connect();
    else restore();
  });
  status(bluetooth ? 'idle' : 'unsupported', bluetooth ? '等待连接' : '当前浏览器不支持 Web Bluetooth，请使用 Chrome。');
  restore();
};

