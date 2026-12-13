# Pingpong 桌面版

Tauri 2 桌面游戏，复用仓库的第一视角人机对打、球路和音效。桌面端以 btleplug 直接连接系统蓝牙，用 witmotion 0.9.0 在 Rust 解码 WT9011DCL。界面、现有挥拍识别、位移估计与碰撞仍复用游戏代码；不依赖 Chrome 或原厂 App。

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
