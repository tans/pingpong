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

游戏持续订阅 FFE5 下的 FFE4 通知，按默认模式解码。支持写入的 FFE9 用官方读取命令 `FF AA 27 51 00` 请求姿态四元数。`55 71` 的 `0x0051` 回复按 `w, x, y, z` 解码，检测页单独计数。运动帧同时提供加速度、角速度和欧拉角。默认运动帧没有设备时间戳，游戏使用接收时刻估算挥拍时机。WitMotion 标注默认输出 10 Hz，本机的收包验证约为 9.9 Hz。[官方 Python SDK](https://github.com/WITMOTION/WitBluetooth_BWT901BLE5_0/blob/9efaab0fdd6a06dc807bf80402e58aa91b431c6f/Python/BWT901BLE5.0_python_sdk/device_model.py#L112-L177)

同型号、同输出模式的模块使用相同的帧格式和单位。三轴读数跟随传感器外壳标示的轴向，因此传感器在球拍上的安装方向会影响同一挥拍的三轴分量。挥拍速度和扫过角度也因人而异。

传感器平贴拍面、装有传感器的一面朝玩家。连接后自动建立参考，不需要任何校准动作。游戏使用三维姿态和短时位置估计。无外部定位时，去重力的加速度只用来估算短程移动，快速挥拍时衰减速度，停稳后保留估算位置。连接后一开始就竖直持稳可自动对齐，开始运动后可用「校正拍面」手动重设基准。官方 Unity 示例也会把设备角度转换到模型坐标。[官方 Unity 示例](https://github.com/WITMOTION/WitBluetooth_BWT901BLE5_0/blob/9efaab0fdd6a06dc807bf80402e58aa91b431c6f/Unity_C%23/Android/Assets/Scenes/Bwt901ble5/UI/Scripts/Box.cs#L34-L53)

连续 3 秒没有有效运动帧时，比赛暂停并尝试重连原设备；恢复后自动继续。

## 原厂 SDK 里可用的部分

- [原厂 SDK 索引](https://wit-motion.yuque.com/wumwnr/ltst03/stpd3x5zp7075l8g)的手机示例可用来核对拆包和寄存器读写，Unity 示例可参考姿态坐标转换。浏览器和微信已有各自的 BLE 接入，不需要移植原生 SDK。
- [蓝牙 5.0 协议说明](https://wit-motion.yuque.com/wumwnr/ltst03/vzgagcihb0yrg2t4)给出了 `55 61` 运动帧、`0x51` 四元数读取及回传频率配置。前两项已使用。下一步可在实体设备上试 50 Hz，再用设备检测页对比实际收包频率、帧间隔和挥拍漏采；协议列出的档位不等于该型号能稳定达到的 BLE 吞吐。本次不向设备写配置。
- 设角度参考和 Z 轴归零只改变姿态基准，不提供屏幕坐标。型号手册的位移/速度模式同样不能当作外部绝对定位；若要球拍停在实体位置时仍保持准确画面位置，需要摄像头等外部参考。
