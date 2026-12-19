'use strict';

const {createSampleClock,createPaddleRate}=require('./motion-stream');
const {createNotificationReader, pollQuaternion, MOTION_TIMEOUT_MS} = require('./wt9011dcl');

function shortUuid(value) {
  const text = String(value || '').toLowerCase();
  const match = /^0000([a-f0-9]{4})-0000-1000-8000-00805f9[ab]34fb$/.exec(text);
  return match ? match[1] : text;
}

function selectStream(services, characteristics) {
  const service = services.find(x => shortUuid(x.uuid) === 'ffe5');
  const characteristic = characteristics.find(x => shortUuid(x.uuid) === 'ffe4' &&
    x.properties && (x.properties.notify || x.properties.indicate));
  return service && characteristic ? {serviceId: service.uuid, characteristicId: characteristic.uuid} : null;
}

function createProbe(wx, render, now = Date.now) {
  let running = false, interruption = null, cancelWait = null, selectedId = null;
  const call = (name, args = {}) => new Promise((resolve, reject) => {
    if (typeof wx[name] !== 'function') { reject(new Error('当前微信环境不支持 ' + name)); return; }
    wx[name]({...args, success: resolve, fail: reject});
  });
  const quiet = (name, args) => call(name, args).catch(() => {});
  const wait = ms => new Promise(resolve => {
    const done = () => { clearTimeout(timer); cancelWait = null; resolve(); };
    const timer = ms === undefined ? null : setTimeout(done, ms);
    cancelWait = done;
  });
  function emit(phase, message) { render({phase, message}); }
  function end(reason, message, phase = 'error') {
    if (interruption) return;
    interruption = {phase, reason, message, at: now()};
    if (cancelWait) cancelWait();
    render(interruption);
  }
  function check() { if (interruption) throw new Error('已停止'); }
  function logFailure(stage, err) {
    console.warn('[球拍]', stage, err.errCode ?? err.errno ?? err.code, err.errMsg || err.message || String(err));
  }

  function privacyError(err, stage) {
    const message = err.errMsg || err.message || String(err);
    logFailure(stage, err);
    if (/not declared|not configured|未声明|未配置/i.test(message)) {
      end('privacy-required', '隐私指引配置异常，球拍暂不可用');
    } else if (/deny|denied|reject|cancel|disagree|拒绝|取消/i.test(message)) {
      end('privacy-required', '未授权连接球拍，可继续用触屏');
    } else if (/open official popup/i.test(message)) {
      end('privacy-required', '微信隐私弹窗未启用，请检查后台配置');
    } else {
      end('privacy-required', '隐私授权未完成，请重试');
    }
  }

  async function authorizePaddle(interactive) {
    let stage;
    try {
      if (!interactive) {
        stage = 'getSetting';
        const {authSetting} = await call(stage);
        check();
        if (authSetting && authSetting['scope.bluetooth'] === false) {
          end('bluetooth-denied', '请在设置中允许蓝牙访问');
          return false;
        }
        if (!authSetting || !authSetting['scope.bluetooth']) {
          end('privacy-required', '请点击连接球拍，确认蓝牙权限');
          return false;
        }
      }
      if (typeof wx.getPrivacySetting === 'function') {
        stage = 'getPrivacySetting';
        const setting = await call(stage);
        check();
        if (setting.needAuthorization === false) return true;
        if (typeof wx.requirePrivacyAuthorize !== 'function') {
          end('privacy-required', '请更新微信后再连接球拍');
          return false;
        }
      }
      // Only an explicit tap may start an authorization dialog.
      if (!interactive) {
        end('privacy-required', '连接球拍需要授权，可继续用触屏');
        return false;
      }
      if (typeof wx.requirePrivacyAuthorize === 'function') {
        emit('privacy', '等待确认隐私指引');
        stage = 'requirePrivacyAuthorize';
        await call(stage);
        check();
        emit('authorized', '正在连接球拍…');
      }
      return true;
    } catch (err) {
      if (interruption) return false;
      if (stage === 'getSetting') {
        logFailure(stage, err);
        end('privacy-required', '无法确认蓝牙权限，请重新连接');
      } else {
        privacyError(err, stage);
      }
      return false;
    }
  }

  async function scan(scanMs) {
    const found = new Map();
    function remember({devices = []}) {
      for (const dev of devices) {
        const name = [dev.localName, dev.name].find(label => /^WT901(?:BLE|1DCL)/i.test(label || ''));
        if (dev.deviceId && name) found.set(dev.deviceId, {deviceId: dev.deviceId, name, rssi: dev.RSSI});
      }
    }
    wx.onBluetoothDeviceFound(remember);
    try {
      await call('startBluetoothDevicesDiscovery', {allowDuplicatesKey: false});
      check();
      await wait(scanMs);
    } finally {
      wx.offBluetoothDeviceFound(remember);
      await quiet('stopBluetoothDevicesDiscovery');
    }
    return [...found.values()].sort((a,b) => (b.rssi || -110) - (a.rssi || -110));
  }

  async function start({interactive = true, scanMs = 4500, receiveMs = 8000, onMotion, onRate, onNotification, device, onDevice} = {}) {
    if (running) return null;
    running = true;
    interruption = null;
    let opened = false, connected = false, onValue = null, onConnection = null, disconnected = false;
    let motionTimer = null, stopQuaternion = null;
    function watchMotion() {
      clearTimeout(motionTimer);
      motionTimer = setTimeout(() => end('motion-timeout', '连续 3 秒未收到有效运动帧'), MOTION_TIMEOUT_MS);
    }
    try {
      for (const name of ['BluetoothDeviceFound', 'BLEConnectionStateChange', 'BLECharacteristicValueChange']) {
        if (typeof wx['on' + name] !== 'function' || typeof wx['off' + name] !== 'function') {
          throw new Error('当前微信不支持完整蓝牙监听，请更新微信后用真机测试。');
        }
      }
      if (!(await authorizePaddle(interactive))) return null;
      check();
      try {
        await call('openBluetoothAdapter');
      } catch (err) {
        // DevTools may initialize the adapter before its native picker is cancelled.
        const message = err.errMsg || err.message || '';
        if (/cancel/i.test(message)) opened = true;
        if (!/\balready opened\b/i.test(message)) throw err;
      }
      opened = true;
      check();
      if (!device) {
        emit('scan','正在找 WT901BLE…');
        const found = await scan(scanMs);
        check();
        if (!found.length) throw new Error('未找到球拍，请开机并靠近手机后重试');
        const {tapIndex} = await call('showActionSheet', {itemList: found.slice(0,6).map(x => x.name)});
        check();
        device = found[tapIndex];
        if (!device) throw new Error('未选中传感器');
      }
      const deviceId = device.deviceId;
      selectedId = deviceId;
      if (onDevice) onDevice(device);
      emit('connect','正在连接 ' + device.name + '…');
      onConnection = event => {
        if (event.deviceId !== selectedId || event.connected) return;
        disconnected = true;
        end('ble-disconnect', '蓝牙已断开');
      };
      wx.onBLEConnectionStateChange(onConnection);
      await call('createBLEConnection', {deviceId, timeout: 8000});
      connected = true;
      check();
      const {services} = await call('getBLEDeviceServices', {deviceId});
      check();
      const service = services.find(x => shortUuid(x.uuid) === 'ffe5');
      if (!service) throw new Error('找不到 FFE5 服务');
      const serviceId = service.uuid;
      const {characteristics} = await call('getBLEDeviceCharacteristics', {deviceId, serviceId});
      check();
      const stream = selectStream(services, characteristics);
      if (!stream) throw new Error('找不到可订阅的 FFE4');
      let frames = 0, invalid = 0, first = 0, last = 0, normSum = 0, lastUpdate = -Infinity;
      const report = () => ({frames, invalid, hz: frames > 1 && last > first ? 1000 * (frames - 1) / (last - first) : null,
        estimatedG: frames ? normSum / frames : null});
      const batch=[],clock=createSampleClock(),rate=createPaddleRate(text=>onRate?.(text));
      const read = createNotificationReader((motion, t, packet) => {
        if (!motion) { invalid += 1; return; }
        if (onMotion) {
          if (!frames++) emit('ready', '蓝牙已连接 · 等球靠近后挥拍');
          watchMotion();
          batch.push({motion,packet});
          return;
        }
        if (!frames) first = t;
        last = t; frames += 1;
        const a = motion.accelerationG;
        normSum += Math.hypot(a.x, a.y, a.z);
        if (t - lastUpdate >= 250) { lastUpdate = t; render({phase:'sample', message:'静放球拍，正在收包…', ...report()}); }
      },undefined,undefined,undefined,rate.register);
      onValue = event => {
        if (interruption || event.deviceId !== deviceId ||
          shortUuid(event.serviceId) !== 'ffe5' || shortUuid(event.characteristicId) !== 'ffe4') return;
        const time = now();
        onNotification?.(event.value, time);
        read(event.value, time);
        if(batch.length){
          rate.packet(time,batch.length);
          clock.confirmRate(rate.confirmedHz);
          const times=clock.assign(time,batch.length);
          for(const [i,{motion,packet}] of batch.splice(0).entries()){
            if(motion.attitudeReply){
              motion.attitudeReply.ageMs-=time-times[i];
              if(motion.attitudeReply.ageMs<0){delete motion.attitudeReply;delete motion.quaternion;}
            }
            onMotion(motion,times[i],packet);
          }
        }
      };
      wx.onBLECharacteristicValueChange(onValue);
      emit('sample', onMotion ? '等待球拍数据…' : '静放球拍，正在收包…');
      if (onMotion) watchMotion();
      await call('notifyBLECharacteristicValueChange', {deviceId, ...stream, state: true});
      check();
      if (onMotion) {
        const writer = characteristics.find(characteristic => shortUuid(characteristic.uuid) === 'ffe9' &&
          (characteristic.properties?.write || characteristic.properties?.writeDefault || characteristic.properties?.writeNoResponse));
        if (writer) {
          const writeType = writer.properties.writeDefault ? 'write' :
            writer.properties.writeNoResponse ? 'writeNoResponse' : undefined;
          const send=bytes=>call('writeBLECharacteristicValue', {
            deviceId, serviceId, characteristicId: writer.uuid, value: bytes.buffer, writeType
          });
          await rate.prepare(send,()=>!interruption);
          check();
          stopQuaternion=pollQuaternion(send);
        }
      }
      await wait(onMotion ? undefined : receiveMs);
      check();
      if (!frames) throw new Error('已订阅，但没有收到符合格式的 20 字节运动帧。');
      const data = report();
      render({phase:'done', message:'收包完成；请核对静止时约 1 g', ...data});
      return data;
    } catch (err) {
      const message = err.errMsg || err.message || '蓝牙连接失败';
      if (interruption) return null;
      if (/privacy|open official popup|api scope is not declared/i.test(message)) {
        privacyError(err, 'bluetooth');
      } else if (!device && /cancel/i.test(message)) {
        end('selection-cancelled', '已取消选择球拍', 'stopped');
      } else if (/auth deny|auth denied|scope\.bluetooth|permission denied/i.test(message)) {
        logFailure('bluetooth', err);
        end('bluetooth-denied', '请在设置中允许蓝牙访问');
      } else if (Number(err.errCode) === 10001) {
        logFailure('bluetooth', err);
        end('bluetooth-unavailable', '蓝牙不可用，请检查蓝牙开关后重试');
      } else {
        end('connection-error', message);
      }
      return null;
    } finally {
      clearTimeout(motionTimer);
      if (stopQuaternion) stopQuaternion();
      if (onValue) wx.offBLECharacteristicValueChange(onValue);
      if (onConnection) wx.offBLEConnectionStateChange(onConnection);
      if (connected && !disconnected) await quiet('closeBLEConnection', {deviceId: selectedId});
      if (opened) await quiet('closeBluetoothAdapter');
      selectedId = null;
      running = false;
    }
  }
  function stop(reason = 'manual-stop') {
    if (!running) return;
    end(reason, reason === 'background' ? '小游戏切到后台' : '球拍已断开，训练暂停。', 'stopped');
  }
  return {start, stop, isRunning: () => running};
}

module.exports = {createProbe, selectStream, shortUuid};
