# WT9011DCL-BT5.0 真机接入
原厂入口：[WitMotion WT9011DCL](https://witmotion-sensor.com/products/wt9011dcl-bluetooth5-0-compact-size-accelerometer-inclinometer-sensor)

- [用户手册](https://drive.google.com/file/d/1G8-P0BSSp6FkIEV_24hnnB2ZsghnHEud/view)
- [数据表](https://drive.google.com/file/d/1AxmTbTuXw8_NP4Mh0OYpcFTQ0xdI8MXm/view)
- [通信协议](https://drive.google.com/file/d/1B9DnN8VF9V6bu5-Kj6VurdZEEwGH5m0k/view)
- [产品规格](https://drive.google.com/file/d/1xitqpbJOniwdcTdHHhSgZxnEtVvFp2fQ/view)
- [手机 App 手册](https://drive.google.com/file/d/1zCY81Fl_EQAvY1s6gN9f0MtKeDfRpBr_/view)
- [WitMotion BLE 5.0 SDK](https://github.com/WITMOTION/WitBluetooth_BWT901BLE5_0)

五份原厂 PDF 已单独打包，不纳入小游戏包。协议 1.1 的默认通知为 20 字节，开头 `55 61`，随后是九项有符号小端 int16：加速度 XYZ、角速度 XYZ、姿态 XYZ，满量程系数分别为 16 g、2000 °/s、180°，除数均为 32768。寄存器 0x96=1 时，同一包头承载位移/速度/角度，因此仅看包头无法区分；首次不写配置，先确认模式。55 71 是寄存器读取应答，不当作实时动作包。

## 到货后的第一轮验收
1. 真机用微信扫描并确认设备，再记录发现的 BLE 服务和可通知特征；不假设手机蓝牙配对就等于小游戏已收到数据。
2. 保持默认配置，录一段静止数据，核对加速度模长约 1 g，测通知实际频率；挥拍核对角速度变化，并记录传感器在球拍上的轴向。
3. 先接入挥拍时机，再做正反手和方向映射。先不把 IMU 积分当作可靠的绝对球拍位置，也不宣称已实测旋转或落点。

当前原型由键盘/触控模拟输入；手机微信环境、投屏和实际 BLE 待验收。


## 微信小游戏收包探针

安卓微信先验收，iOS 用同一份代码，暂不承诺未测兼容性。使用小游戏 AppID 在微信开发者工具生成真机预览，扫码后保持球拍静止，点右上角「蓝牙测试」，从列表选择 WT901BLE 设备。若厂商 App 正连接设备，先断开。
探针只订阅 FFE5 下可通知的 FFE4，记录约 8 秒合规帧数、观察到的通知速率和按默认模式解码的加速度模长。接近 1 g 是静止检查线索，不是模式鉴定；再用一段手动转动与静放样本核对。结束后自动断开。不写传感器配置，不上传数据，这一步不会触发击球。若已订阅但没有合规帧，先记设备名和错误，不改协议或放宽帧解析。真实手机尚未验收。
