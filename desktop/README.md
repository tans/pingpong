# Pingpong 桌面版

Tauri 2 桌面游戏，复用仓库的第一视角人机对打、球路和音效。桌面端以 btleplug 直接连接系统蓝牙，用 witmotion 0.9.0 在 Rust 解码 WT9011DCL。Rust 负责实时三轴相对控制和挥拍检测，原有球路、碰撞和界面继续复用；不依赖 Chrome 或原厂 App。

1. 关掉正在连接球拍的网页或 App，确保球拍不处于原厂位移模式。
2. 在桌面版点击「扫描蓝牙球拍」，必要时选择设备再连接。也可以直接用鼠标或键盘对打。
3. 桌面版只读取输出模式，不自动改写采样率、校准或输出模式。确认收到普通运动模式才开始解码；固件不回报时不会猜测。
4. 桌面端保留原始通知、单调接收时间和四元数后备逻辑；这版暂未接入额外磁力计轮询，也未验证实体球拍的位移和跟手性。

## 本地开发

在 macOS 或 Windows 准备 [Tauri 2 所需依赖](https://v2.tauri.app/start/prerequisites/)，安装 Node.js、Python 3 和 Rust。仓库根目录运行 `node desktop/bundle.mjs`，然后在 `desktop` 中运行：

```sh
python3 icon.py
npx --yes @tauri-apps/cli@2 icon icon.png
npx --yes @tauri-apps/cli@2 dev
```

GitHub Actions 验证 Rust 解码并生成 macOS Apple Silicon DMG 和 Windows x64 NSIS 安装器。预览版不提供 Apple 公证或可信发布者签名。

## 控制器参考与验收

- [维特 WT9011DCL 手册](https://device.report/manual/19281043) 与 [witmotion 协议代码](https://docs.rs/witmotion/latest/src/witmotion/protocol.rs.html)：连接确认运动模式，保留加速度、角速度和姿态。没有把互斥的固件位移帧误当原始数据。
- [Skog 等：零速检测比较](https://pubmed.ncbi.nlm.nih.gov/20667801/)、[x-io Gait-Tracking](https://github.com/xioTechnologies/Gait-Tracking)：借鉴加速度与角速度双判据；停稳时只归零速度，不把球拍拉回中心。不直接搬用步态阈值，也不等待未来的停稳数据才更新画面。
- [单 IMU 上肢位移与漂移校正](https://pmc.ncbi.nlm.nih.gov/articles/PMC9823748/) 与 [x-io Fusion](https://github.com/xioTechnologies/Fusion)：独立姿态与运动估计，并拒绝把小的旋转误差放大成位置。没有摄像头的单 IMU 不能保证持续三维绝对位置。
- 桌面控制采用统一三轴位移增益、球台范围限位、独立挥拍检测。使用传感器朝自己的姿势，拍柄向下持稳即可对齐；手动「校正拍面」可重设中心。浏览器仍使用原来的控制。
- Rust fixture 在 10/50 Hz 测六个方向、保持位置、静止加噪、纯翻拍、撞限和断包；模拟通过不等于实物球拍手感通过。

## 挥拍对打（0.4 Mac 测试版）

连接 WT9011DCL 并等待球拍就绪，来球在本方落台后，等球到身前再挥。只判定真实挥拍的时机，不要求空间瞄准、拍面朝向或手动移动虚拟拍。挥早、挥晚或不挥都不会自动回球。挥拍力度仍可改变回球速度。旧版浏览器、微信和 Windows 已发布安装包不受影响。

## 半辅助对打（0.3 Mac 预览）

连接实体球拍后启用。自己的挥拍、接球时机、拍面方向和力度决定回球。只放宽横向和高度的接触范围，不把 IMU 估出来的深度当成硬门槛。拍面太侧、挥拍过早或过晚、接错方向都会漏球。鼠标、键盘与浏览器玩法保持不变。CI 测试不等于实体球拍手感已验证。
