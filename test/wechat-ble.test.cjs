'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createProbe, selectStream} = require('../src/hardware/wechat-ble');
const ffe5 = '0000FFE5-0000-1000-8000-00805F9B34FB';
const ffe4 = '0000FFE4-0000-1000-8000-00805F9A34FB';

function mock(disconnect) {
  const subscribed = new Set(), listeners = {}, calls = [];
  const api = {};
  for (const name of ['BluetoothDeviceFound','BLEConnectionStateChange','BLECharacteristicValueChange']) {
    api['on' + name] = fn => { listeners[name] = fn; subscribed.add(fn); };
    api['off' + name] = fn => subscribed.delete(fn);
  }
  for (const [name, output] of Object.entries({
    openBluetoothAdapter: {}, stopBluetoothDevicesDiscovery: {}, showActionSheet: {tapIndex: 0},
    createBLEConnection:{}, closeBLEConnection:{}, closeBluetoothAdapter:{},
    getBLEDeviceServices:{services:[{uuid:ffe5}]},
    getBLEDeviceCharacteristics:{characteristics:[{uuid:ffe4,properties:{notify:true}}]},
  })) api[name] = opts => { calls.push(name); opts.success(output); };
  api.startBluetoothDevicesDiscovery = opts => {
    listeners.BluetoothDeviceFound({devices:[{deviceId:'wrong',name:'Speaker'},{deviceId:'imu',localName:'WT901BLE68'}]});
    opts.success({});
  };
  api.notifyBLECharacteristicValueChange = opts => {
    assert.equal(opts.deviceId, 'imu');
    assert.equal(opts.serviceId, ffe5);
    assert.equal(opts.characteristicId, ffe4);
    const value = new ArrayBuffer(20), write = new DataView(value);
    write.setUint8(0,0x55); write.setUint8(1,0x61); write.setInt16(6,2048,true);
    const event = {deviceId:'imu', serviceId:'FFE5', characteristicId:'FFE4', value};
    listeners.BLECharacteristicValueChange({...event, deviceId:'elsewhere'});
    listeners.BLECharacteristicValueChange(event);
    listeners.BLECharacteristicValueChange(event);
    opts.success({});
    if (disconnect) listeners.BLEConnectionStateChange({deviceId:'imu',connected:false});
  };
  return {api, calls, subscribed};
}

test('only selects the expected notify or indicate characteristic', () => {
  assert.equal(selectStream([{uuid:ffe5}],[{uuid:ffe4,properties:{read:true}}]), null);
  assert.deepEqual(selectStream([{uuid:ffe5}],[{uuid:ffe4,properties:{indicate:true}}]), {serviceId:ffe5,characteristicId:ffe4});
});
test('scans, subscribes, measures the correct device and closes after sampling', async () => {
  const {api,calls,subscribed}=mock(false);
  const stages=[];
  let t=100;
  const p=createProbe(api,s=>stages.push(s.phase),()=>t+=20);
  const data=await p.start({scanMs:1,receiveMs:1});
  assert.deepEqual(data,{frames:2,invalid:0,hz:50,estimatedG:1});
  assert.equal(stages.at(-1),'done');
  assert.equal(subscribed.size,0);
  assert.ok(calls.includes('closeBLEConnection') && calls.includes('closeBluetoothAdapter'));
});
test('disconnect reports failure and removes all listeners', async () => {
  const {api,subscribed}=mock(true);
  const stages=[];
  const p=createProbe(api,s=>stages.push(s.phase));
  assert.equal(await p.start({scanMs:1,receiveMs:1}), null);
  assert.equal(stages.at(-1),'error');
  assert.equal(subscribed.size,0);
});
