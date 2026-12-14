#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod control;

use btleplug::{
    api::{Central, Characteristic, Manager as _, Peripheral as _, ScanFilter, ValueNotification, WriteType},
    platform::{Manager, Peripheral},
};
use futures::{Stream, StreamExt};
use serde::Serialize;
use std::{collections::HashMap, pin::Pin, sync::{Arc, atomic::{AtomicBool, Ordering}}, time::{Duration, Instant}};
use tauri::{AppHandle, Emitter, State};
use tokio::{sync::{oneshot, Mutex}, task::JoinHandle, time::{sleep, timeout}};
use uuid::Uuid;
use witmotion::protocol::{self as wt, Parser, StreamPayload, StreamTail, WitPacket};

const SERVICE: Uuid = Uuid::from_u128(0x0000ffe5_0000_1000_8000_00805f9a34fb);
const LIMIT: Duration = Duration::from_secs(8);
const DEAD_LINE: Duration = Duration::from_secs(3);

type Notifications = Pin<Box<dyn Stream<Item = ValueNotification> + Send>>;
type AnyResult<T> = Result<T, String>;
fn err(error: impl std::fmt::Display) -> String { error.to_string() }

#[derive(Clone, Serialize)]
struct OptionRow { id: String, name: String }
#[derive(Clone, Serialize)]
struct Axes { x: f32, y: f32, z: f32 }
impl From<[f32;3]> for Axes {
    fn from([x,y,z]: [f32;3]) -> Self { Self { x,y,z } }
}

#[derive(Clone, Serialize)]
#[serde(rename_all="camelCase")]
struct Sample {
    acceleration_g: Axes,
    angular_velocity_dps: Axes,
    euler_deg: Axes,
    #[serde(skip_serializing_if="Option::is_none")]
    quaternion: Option<Quaternion>,
}

fn decode(words: &[i16;9], mode: u8) -> Option<Sample> {
    let frame = wt::decode_stream(words, mode);
    match (frame.payload, frame.tail) {
        (StreamPayload::AccelGyro { accel, gyro }, StreamTail::Angles { angle_x, angle_y }) =>
            Some(Sample { acceleration_g: accel.into(), angular_velocity_dps: gyro.into(),
                euler_deg: [angle_x,angle_y,frame.angle_z].into(), quaternion: None }),
        _ => None,
    }
}

fn raw(words: &[i16;9]) -> Vec<u8> {
    let mut bytes=vec![0x55,0x61];
    for word in words { bytes.extend(word.to_le_bytes()); }
    bytes
}

#[derive(Clone, Copy, Serialize)]
struct Quaternion { w: f32, x: f32, y: f32, z: f32 }
fn quaternion(words: &[u16]) -> Option<Quaternion> {
    let mut q = [0.0_f32;4];
    for (i, v) in q.iter_mut().enumerate() { *v = *words.get(i)? as i16 as f32 / 32768.0; }
    let n = q.iter().map(|v|v*v).sum::<f32>().sqrt();
    if !(0.85..=1.15).contains(&n) { return None; }
    Some(Quaternion { w:q[0]/n, x:q[1]/n, y:q[2]/n, z:q[3]/n })
}
#[derive(Clone, Serialize)]
struct Motion { sample: Sample, raw: Vec<u8>, control: Option<control::Control> }
#[derive(Serialize, Clone)]
#[serde(rename_all="camelCase")]
struct Batch { time_ms: f64, bytes: Vec<u8>, frames: Vec<Motion> }
struct Session { peripheral: Peripheral, task: JoinHandle<()>, recenter: Arc<AtomicBool> }

#[derive(Default)]
struct Native {
    devices: HashMap<String, Peripheral>,
    session: Option<Session>,
    _manager: Option<Manager>,
}

impl Native {
    async fn disconnect(&mut self) {
        if let Some(Session { peripheral, task, .. }) = self.session.take() {
            task.abort();
            let _ = timeout(Duration::from_secs(2),peripheral.disconnect()).await;
        }
    }
}

#[tauri::command]
async fn paddle_scan(state: State<'_, Mutex<Native>>) -> AnyResult<Vec<OptionRow>> {
    let mut state = state.lock().await;
    if state.session.is_some() { return Err("请先断开当前球拍。".into()); }
    let manager = Manager::new().await.map_err(err)?;
    let adapters = manager.adapters().await.map_err(err)?;
    let adapter = adapters.into_iter().next().ok_or("没有找到蓝牙适配器，请打开系统蓝牙。")?;
    adapter.start_scan(ScanFilter::default()).await.map_err(err)?;
    sleep(Duration::from_millis(2600)).await;
    let listed = adapter.peripherals().await;
    let _ = adapter.stop_scan().await;
    let mut found = Vec::new();
    state.devices.clear();
    for peripheral in listed.map_err(err)? {
        if let Ok(Some(info)) = peripheral.properties().await {
            let name = info.local_name.unwrap_or_default();
            if !name.starts_with("WT") && !info.services.contains(&SERVICE) { continue; }
            let id = peripheral.id().to_string();
            found.push(OptionRow { id: id.clone(), name: if name.is_empty() {"WitMotion 球拍".into()} else {name} });
            state.devices.insert(id, peripheral);
        }
    }
    state._manager = Some(manager);
    found.sort_by(|a,b|a.name.cmp(&b.name).then_with(||a.id.cmp(&b.id)));
    Ok(found)
}

async fn subscribe(peripheral: &Peripheral) -> AnyResult<(Notifications,Parser,Characteristic,WriteType)> {
    peripheral.connect().await.map_err(err)?;
    peripheral.discover_services().await.map_err(err)?;
    let chars=peripheral.characteristics();
    let read=chars.iter().find(|c|c.uuid==wt::WIT_READ_CHAR_UUID).ok_or("没有找到 WT 数据通道")?;
    let write=chars.iter().find(|c|c.uuid==wt::WIT_WRITE_CHAR_UUID).ok_or("没有找到 WT 配置读取通道")?;
    let mut notifications=peripheral.notifications().await.map_err(err)?;
    peripheral.subscribe(read).await.map_err(err)?;
    let query = wt::cmd_read_register(wt::reg::OUTPUT_MODE);
    // Use the characteristic's advertised write type. No register settings are changed.
    let write_type=if write.properties.contains(btleplug::api::CharPropFlags::WRITE) {
        WriteType::WithResponse
    } else { WriteType::WithoutResponse };
    peripheral.write(write,&query,write_type).await.map_err(err)?;
    let mut parser=Parser::new();
    loop {
        let notice=notifications.next().await.ok_or("读模式时蓝牙已断开")?;
        if notice.uuid!=wt::WIT_READ_CHAR_UUID {continue;}
        let mut packets=Vec::new();
        parser.feed(&notice.value,&mut packets);
        for packet in packets {
            if let WitPacket::Register { addr, words }=packet {
                if addr==wt::reg::OUTPUT_MODE {
                    return if words.first()==Some(&0) { Ok((notifications,parser,write.clone(),write_type)) } else {
                        Err("球拍不在游戏模式，请先在位移测试页恢复游戏模式。".into())
                    };
                }
            }
        }
    }
}

#[tauri::command]
async fn paddle_connect(app: AppHandle, id: String, state: State<'_,Mutex<Native>>) -> AnyResult<OptionRow> {
    let mut state=state.lock().await;
    state.disconnect().await;
    let peripheral=state.devices.get(&id).cloned().ok_or("设备不在扫描列表中，请重新扫描。")?;
    let name=peripheral.properties().await.ok().flatten().and_then(|p|p.local_name).unwrap_or("蓝牙球拍".into());
    let mut accepted=Err("读不到球拍输出模式，请重新扫描并连接。".to_owned());
    if let Ok(result)=timeout(LIMIT,subscribe(&peripheral)).await {accepted=result;}
    let (mut notifications,mut parser,write,write_type)=match accepted {
        Ok(v)=>v,
        Err(e)=>{let _=timeout(Duration::from_secs(2),peripheral.disconnect()).await;return Err(e)}
    };
    let (ready_tx,ready_rx)=oneshot::channel::<()>();
    let stream_peripheral=peripheral.clone();
    let recenter=Arc::new(AtomicBool::new(false));
    let worker_recenter=Arc::clone(&recenter);
    let task=tokio::spawn(async move {
        let mut tracker=control::Tracker::default();
        let _=ready_rx.await;
        // subscribe() verified ordinary output mode. Volatile rate only.
        for (cmd,delay) in [([0xff,0xaa,0x69,0x88,0xb5],30),([0xff,0xaa,0x03,0x08,0],130)] {
            if !matches!(timeout(Duration::from_millis(250),stream_peripheral.write(&write,&cmd,write_type)).await,Ok(Ok(()))) {break;}
            sleep(Duration::from_millis(delay)).await;
        }
        let start=Instant::now();
        let mut expires=tokio::time::Instant::now()+DEAD_LINE;
        let mut poll=tokio::time::interval(Duration::from_millis(200));
        poll.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        let mut latest=None::<(Quaternion,f64)>;
        let mut previous_speed=0.0_f32;
        loop {
            let notice=tokio::select! {
                notice=notifications.next()=>match notice {Some(n)=>n,None=>break},
                _=tokio::time::sleep_until(expires)=>break,
                _=poll.tick()=>{
                    let query=wt::cmd_read_register(wt::reg::QUAT);
                    let _=timeout(Duration::from_millis(100),stream_peripheral.write(&write,&query,write_type)).await;
                    continue;
                }
            };
            let time_ms=start.elapsed().as_secs_f64()*1000.0;
            if notice.uuid!=wt::WIT_READ_CHAR_UUID {continue;}
            let mut packets=Vec::new();
            parser.feed(&notice.value,&mut packets);
            let mut frames=Vec::new();
            for packet in packets {
                match packet {
                    WitPacket::Stream(words)=>{
                        if let Some(mut sample)=decode(&words,0) {
                            let g=&sample.angular_velocity_dps;
                            let speed=(g.x*g.x+g.y*g.y+g.z*g.z).sqrt();
                            if let Some((q,qt))=latest {
                                let age=time_ms-qt;
                                if (0.0..=100.0).contains(&age) && speed.max(previous_speed) as f64*age/1000.0<=5.0 {
                                    sample.quaternion=Some(q);
                                }
                            }
                            previous_speed=speed;
                            expires=tokio::time::Instant::now()+DEAD_LINE;
                            if worker_recenter.swap(false,Ordering::Relaxed) {tracker.reset();}
                            let q=sample.quaternion.map(|q|[q.w,q.x,q.y,q.z]);
                            let vector=|axes:&Axes|[axes.x,axes.y,axes.z];
                            let control=tracker.sample(time_ms,vector(&sample.acceleration_g),
                                vector(&sample.angular_velocity_dps),vector(&sample.euler_deg),q);
                            frames.push(Motion{sample,raw:raw(&words),control});
                        }
                    }
                    WitPacket::Register{addr,words} if addr==wt::reg::QUAT=>{
                        if let Some(q)=quaternion(&words) {latest=Some((q,time_ms));}
                    }
                    WitPacket::Register{addr,words} if addr==wt::reg::OUTPUT_MODE && words.first()!=Some(&0)=>{
                        let _=app.emit("paddle-offline","球拍输出模式已变化，请恢复游戏模式并重连。");
                        return;
                    }
                    _=>{}
                }
            }
            let _=app.emit("paddle-motion",Batch{time_ms,bytes:notice.value,frames});
        }
        let _=app.emit("paddle-offline","3 秒没有有效球拍数据，请重新连接。");
    });
    state.session=Some(Session{peripheral,task,recenter});
    let _=ready_tx.send(());
    Ok(OptionRow{id,name})
}

#[tauri::command]
async fn paddle_disconnect(state: State<'_,Mutex<Native>>) -> AnyResult<()> {
    state.lock().await.disconnect().await;
    Ok(())
}

#[tauri::command]
async fn paddle_recenter(state: State<'_,Mutex<Native>>) -> AnyResult<()> {
    let state=state.lock().await;
    let session=state.session.as_ref().ok_or("请先连接球拍。")?;
    session.recenter.store(true,Ordering::Relaxed);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(Mutex::new(Native::default()))
        .invoke_handler(tauri::generate_handler![paddle_scan,paddle_connect,paddle_disconnect,paddle_recenter])
        .run(tauri::generate_context!())
        .expect("run Pingpong");
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn decodes_motion_not_vendor_displacement_or_timestamp() {
        let words=[-2048,0,2048,8192,0,-8192,-8192,0,8192];
        let sample=decode(&words,0).unwrap();
        assert_eq!(sample.acceleration_g.x,-1.0);
        assert_eq!(sample.angular_velocity_dps.x,500.0);
        assert_eq!(sample.euler_deg.x,-45.0);
        assert_eq!(decode(&words,1).map(|_|()),None);
        assert_eq!(decode(&words,2).map(|_|()),None);
        let mut parser=Parser::new();
        let frame=raw(&words);
        let mut decoded=vec![];
        parser.feed(&frame[..7],&mut decoded);
        parser.feed(&frame[7..],&mut decoded);
        assert_eq!(decoded,vec![WitPacket::Stream(words)]);
    }
}
