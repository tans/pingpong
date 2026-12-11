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

Mac Chrome 已在独立测试页验证实际 BLE 收包。微信手机和投屏另外验收。


## 游戏内连接

浏览器和微信小游戏都通过「连接蓝牙球拍」选择 WT901BLE 设备。微信使用小游戏 AppID 在开发者工具生成真机预览，扫码打开。若厂商 App 正连接设备，先断开。

游戏持续订阅 FFE5 下的 FFE4 通知，按默认模式解码。默认运动帧没有设备时间戳，游戏使用接收时刻估算挥拍时机。WitMotion 标注默认输出 10 Hz，本机的收包验证约为 9.9 Hz。

连接后朝向球台中央并持稳，完成四种热身动作后开始。虚拟拍面跟随相对航向角与俯仰角，训练用热身得到的峰值、方向和扫过角度识别挥拍。连续 3 秒没有有效帧时，训练暂停并尝试重连原设备。
