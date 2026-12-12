# 蓝牙球拍采样与挥拍识别研究

> 下文录制入口是研究版本的操作记录；当前游戏界面只保留校正拍面。已有 JSON 和合成样本仍可离线回放。

冻结项目基线 `81fc3d8` 回放 1,725 段公开正手动作，50 Hz 的单次触发率为 71.6%，10 Hz 为 38.7%。在都只触发一次的配对样本中，50 Hz 的触发时刻相对 100 Hz 中位数晚 10 ms，10 Hz 晚 110 ms。先验证 WT9011DCL 在安卓微信实际收到的帧率和间隔，再用同批实收样本判定是否需要调整识别器。安卓 10 / 50 Hz 收包数据、短快挥拍及非挥拍验收待实测。 [研究范围与验收条件](https://github.com/tans/pingpong/issues/13)

## WT9011DCL 和微信的可观测数据

- 原厂数据表默认回传 10 Hz，也提供 20 Hz、50 Hz 等配置。配置代表设备档位。接收端应按有效运动帧和实际到达时刻计算帧率及帧间隔分布。拍面安装位置和设备外壳标示轴向需要在两档之间固定。 [原厂规格与轴向说明](https://witmotion-sensor.com/products/wt9011dcl-bluetooth5-0-compact-size-accelerometer-inclinometer-sensor) · [WitMotion 数据表 §6.2.4](https://www.sensor-test.de/assets/Fairs/2025/ProductNews/PDFs/WT9011DCL-Datasheet.pdf#page=20)
- `FFE5` 服务的 `FFE4` 推送默认 `55 61` 运动帧，每帧 20 字节。九个有符号小端 `int16` 依次为加速度、角速度、欧拉角的三轴读数，分别乘以 `16 / 32768` g、`2000 / 32768` °/s、`180 / 32768` °。通过 `FFE9` 读取 `0x51` 得到 `55 71` 四元数回复，独立计数。项目只在回复足够新且估计转过角度较小时将该回复用于运动帧姿态。 [WitMotion BLE SDK](https://github.com/WITMOTION/WitBluetooth_BWT901BLE5_0/blob/9efaab0fdd6a06dc807bf80402e58aa91b431c6f/Python/BWT901BLE5.0_python_sdk/device_model.py#L112-L177) · [项目解码约定](WT9011DCL.md) · [基线解析器](https://github.com/tans/pingpong/blob/81fc3d80711f27fde095598807efd71daf5b4155/src/hardware/wt9011dcl.js#L34-L101)
- 运动帧未携带设备时间戳或帧序号，微信 BLE 通知回调提供设备、服务、特征标识和 `ArrayBuffer`。帧间隔衡量小游戏 JS 层何时收到有效数据。一个通知可以包含多帧，收到的几帧可能共享同一时刻。长间隔需要结合通知内容、连接状态和前后台事件解释，无法单凭间隔推算设备丢包、绝对延迟或关机。 [微信小游戏通知回调](https://developers.weixin.qq.com/minigame/dev/api/device/bluetooth-ble/wx.onBLECharacteristicValueChange.html) · [腾讯 BLE 接口字段](https://www.tencentcloud.com/document/product/1219/57729#onblecharacteristicvaluechange)
- `wx.onBLEConnectionStateChange` 单独报告链路状态。项目的 3 秒无有效运动帧计时器反映应用数据超时。出现异常时以首次观察到的无有效帧、断链或切后台事件和时刻为依据。 [微信小游戏链路状态回调](https://developers.weixin.qq.com/minigame/dev/api/device/bluetooth-ble/wx.onBLEConnectionStateChange.html) · [基线数据超时](https://github.com/tans/pingpong/blob/81fc3d80711f27fde095598807efd71daf5b4155/src/hardware/wechat-ble.js#L56-L69)

## 可用公开样本

| 数据 | 公开内容 | 用途 |
| --- | --- | --- |
| TTSwing | 93 名球员，拍柄内置传感器以 80 Hz 采集。Dryad 发布的 CSV 包含逐挥拍均值、方差、频域等特征，许可为 CC0 1.0。 [论文](https://pmc.ncbi.nlm.nih.gov/articles/PMC11865293/) · [数据说明](https://datadryad.org/dataset/doi:10.5061/dryad.0zpc8677f) · [许可元数据](https://api.datacite.org/dois/10.5061/dryad.0zpc8677f) | 可参考固定安装、重复动作和离线分段方法。公开特征无法恢复运动帧时间序列。 |
| Tabrizi 等人的 100 Hz 正手数据 | 16 名球员用安装 BNO055 的球拍完成 Basic、Topspin 和 Push。v3 的 `Raw.zip` 有逐动作的欧拉角、加速度和角速度 CSV，动作标签可按片段编号关联，许可为 CC BY 4.0。 [数据 v3](https://data.mendeley.com/datasets/b7bc9y232m/3) · [采集方法和字段](https://pmc.ncbi.nlm.nih.gov/articles/PMC7683218/) | 可在相同片段中比较抽样相位。样本已按正手动作分段，无法估计自然对拉中的误触率、安卓收包时序或实际触球时间。 |

## 公开正手数据的配对回放

采用基线的 `createPaddleControl` 和 `paddle-orientation.js`，识别参数固定。相同片段在 100 Hz 回放一次，50 Hz 回放两个相位，10 Hz 回放十个相位。`Top` 和 `Push` 是资料原有动作标签，安卓验收的短快挥拍和非挥拍动作仍需单独采集。 [基线识别器](https://github.com/tans/pingpong/blob/81fc3d80711f27fde095598807efd71daf5b4155/src/hardware/wt9011dcl.js#L120-L164) · [公开数据说明](https://data.mendeley.com/datasets/b7bc9y232m/3)

| 动作标签 | 回放帧率 | 动作窗口 × 相位 | 0 次 | 1 次 | ≥2 次 | 单次触发率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 全部 | 100 Hz | 1,725 | 467 | 1,254 | 4 | 72.7% |
| 全部 | 50 Hz | 3,450 | 973 | 2,470 | 7 | 71.6% |
| 全部 | 10 Hz | 17,250 | 10,554 | 6,679 | 17 | 38.7% |
| Basic | 100 Hz | 788 | 159 | 626 | 3 | 79.4% |
| Basic | 50 Hz | 1,576 | 342 | 1,229 | 5 | 78.0% |
| Basic | 10 Hz | 7,880 | 4,568 | 3,298 | 14 | 41.9% |
| Top | 100 Hz | 421 | 124 | 296 | 1 | 70.3% |
| Top | 50 Hz | 842 | 254 | 586 | 2 | 69.6% |
| Top | 10 Hz | 4,210 | 2,504 | 1,703 | 3 | 40.5% |
| Push | 100 Hz | 516 | 184 | 332 | 0 | 64.3% |
| Push | 50 Hz | 1,032 | 377 | 655 | 0 | 63.5% |
| Push | 10 Hz | 5,160 | 3,482 | 1,678 | 0 | 32.5% |

100 Hz 已漏检的 467 段单列。50 Hz 下这组 934 次相位回放有 931 次仍为 0 触发、3 次为 1 触发。10 Hz 下这组 4,670 次相位回放有 4,666 次仍为 0 触发、4 次为 1 触发。50 Hz 两个相位都单次触发的片段有 1,219 段，10 Hz 十个相位均单次触发的片段有 385 段。只保留至少 20 行、每个 10 Hz 相位都能选出至少两行的 1,136 段，50 Hz 和 10 Hz 单次触发率仍分别为 70.0% 和 52.2%。

下表只统计原速和抽样后均恰好触发一次的配对。正值表示抽样版报得更晚。峰值时刻取识别器的 `当前帧时刻 - ageMs`，偏移基准是 100 Hz 版识别器的估计。真实击球时刻仍需同步视频或单独的触球标注。

| 回放帧率 | 配对数 | 触发时刻偏移中位数 | 触发偏移绝对值 P95 | 峰值时刻偏移中位数 | 峰值偏移绝对值 P95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 50 Hz | 2,466 | +10 ms | 20 ms | +10 ms | 30 ms |
| 10 Hz | 6,653 | +110 ms | 170 ms | +80 ms | 160 ms |

### 复现方法

1. 取 Mendeley v3 的 `Raw.zip`。出版方补件 `mmc2.zip` 实测内容相同，SHA-256 均为 `b4a6b66c0ad4f15f8fcc480230ac2f091058b7adca7a02cfbf7e224bccc1b066`。用 `Raw/Samples-Scores/Samples-Scores.csv` 的 `#` 与 `Stroke` 关联 `Raw/Sensory-Data/<编号>.csv`，标签去掉首尾空格并统一大写。排除仅有表头的 294、931、1131 三个片段。 [Mendeley v3](https://data.mendeley.com/datasets/b7bc9y232m/3) · [出版方补件](https://ars.els-cdn.com/content/image/1-s2.0-S235234092031386X-mmc2.zip)
2. 将 `#` 减去每个片段的首行 `#` 再乘以 10 ms。`Time/Date` 只有粗粒度日期时间。保留连续重复行，直接按论文列定义将 Roll/Pitch/Yaw 映射到 X/Y/Z，mg 除以 1,000 转成 g，角速度用 °/s。按标称序列重放并复用基线的欧拉角姿态路径。传感器的安装与姿态约定可能影响绝对触发结果。 [CSV 字段定义](https://www.sciencedirect.com/science/article/pii/S235234092031386X/pdf#page=4)
3. 每片段每相位新建一个基线 `createPaddleControl()`。从第 `phase` 行起每隔 `step` 行取一行，保留该行的相对时刻。100、50、10 Hz 的 `step` 分别为 1、2、10，`phase` 从 0 到 `step - 1`。将帧传入识别器，按 `stroke` 出现次数分组。用配对偏移的有序数据中第 `ceil(0.95 × n)` 项计算 P95。 [冻结的项目基线](https://github.com/tans/pingpong/commit/81fc3d80711f27fde095598807efd71daf5b4155)

## 时机判定和空间定位

基线位置估算从去重力加速度积分并施加衰减，静止一段时间后估算位置回中。姿态偏差会使去重力留下残差并在积分后累积，球拍保持同一朝向静止在桌边不同位置时也会给出近似相同的惯性读数。时机训练用游戏中来球时刻和已识别挥拍来判定回球，空间模式可继续观察实体移动和虚拟拍接触球的关系。 [基线位置估算](https://github.com/tans/pingpong/blob/81fc3d80711f27fde095598807efd71daf5b4155/src/hardware/paddle-orientation.js#L68-L91) · [剑桥惯性导航报告](https://www.cl.cam.ac.uk/techreports/UCAM-CL-TR-696.html)

若后续需要稳定的桌边位置，可先离线用固定相机估计已知尺寸 AprilTag 的六自由度位姿。相机内参 `fx`、`fy`、`cx`、`cy` 和标签边长是求解输入。用球桌建立固定参考，记录已知位置的静止偏差、左右平移、标签遮挡及重新可见后的延迟。 [AprilTag 位姿估计接口](https://github.com/AprilRobotics/apriltag#pose-estimation)

## 安卓微信实测方法

1. 在有真机预览权限的小游戏构建中连接同一支 WT9011DCL。固定球拍安装位置、传感器标示轴向、安卓手机和小游戏构建，记录球拍固件（如原厂工具可读）、安装照片或文字、小游戏版本或提交号。录制会读取手机型号、系统和微信版本。
2. 原厂工具先设为 10 Hz，退出原厂工具的连接，再在微信保持前台。打开「球拍工具」→「录制收包」，选 10 Hz。3 秒准备后静止 30 秒，接着按提示做 10 次普通正手、10 次短快挥拍，再做 10 次翻拍、轻挪或调整握拍。每个编号窗口为 4 秒，每次只做一个动作，期间停稳。有视频时每次说出编号，便于事后复核。设置 50 Hz 后按同一流程再录一次；若收包不稳定，可加录 20 Hz。
3. 每轮结束后从「球拍工具」复制该档「收包记录」，保存到 `captures/` 下的独立 JSON。每个档位保留最近一轮，复测前先导出上一轮。用录像或现场记录确认每项动作，如跳过或做错，可在 JSON 的对应 `windows` 项设 `"skipped": true`。保留原始文件，公开 Issue 只填写汇总。
4. 断线或切到后台会提前结束录制。结合 `interruption` 中的首个原因和录制时长，区分连续 3 秒无有效运动帧、BLE 链路断开和应用切后台。仅在需要排除硬件时，用电量充足的同一支球拍单独做原厂 App 前台对照。

```sh
npm run --silent analyze:paddle -- captures/10hz.json captures/50hz.json
npm run --silent analyze:paddle -- --json captures/50hz.json
```

每条通知保存 `[接收毫秒, 原始十六进制, 运动帧数, 四元数帧数, 无效帧数]`。时间相对录制开始的手机回调时间，拆包与拼包沿用游戏的解码器。有效 Hz 按有效运动帧数除以录制时长计算；识别回放用首末帧之间的实际跨度判断近似采样档位。JSON 报告含每个窗口的帧间隔、长间隔起止、估计峰值、实际触发时刻和相对全速的触发偏移。长间隔阈值为全程有效帧间隔中位数的 1.5 倍。峰值决定事件归属哪个窗口；触发偏移仅在全速和抽样后均恰好触发一次时计算。

受控回放保留原始接收时间和各选中帧已匹配的姿态回复。约 50 Hz 实收流每 5 帧取一帧，按五种起点各跑一遍；约 100 Hz 实收流还会按两种起点抽到约 50 Hz，按十种起点抽到约 10 Hz。先核对实收间隔再比较识别率。另留一组安卓动作复测，普通正手、短快挥拍各至少 9/10 次单触发，30 秒静止零误触，10 次非挥拍调整最多一次误触。

时机训练由来球通过接球深度的预测时刻定位虚拟拍。当前实现以接球时刻前后各 100 ms 作为初始窗口，要求球已经有效落到玩家半台并进入接球区。识别到的挥拍可早到、晚到或命中。空间对打沿用原有物理，并可提示已识别但拍面没碰到球。安卓验收还要记录至少三次连续回球和一次断线重连后继续训练。100 ms 为软件起点，实测后再评估窗口大小。

## 可复跑样本及当前验收

```sh
npm run --silent analyze:paddle -- docs/samples/paddle-capture.synthetic.json
```

合成样本含静止、普通正手、短快挥拍、翻拍的标注窗口，也包含四元数、无效通知、跨通知拼帧和一处长间隔。全速识别普通正手和短快挥拍各一次；抽为约 10 Hz 后，五个相位都只识别普通正手。软件模拟覆盖未挥拍、过早、正时、过晚、同一来球只回一次、连续三次回球和中断后重新接球。

| 来源 | 配置 | 通知 / 运动 / 四元数 / 无效 | 有效 Hz | 中位数 / P95 / 最大间隔 | 安卓识别与时机训练验收 |
| --- | --- | --- | ---: | --- | --- |
| 合成样本 | 50 Hz | 198 / 195 / 1 / 1 | 48.8 | 20 / 20 / 120 ms | 待真机 |
| 安卓微信 | 10 Hz | 待录制 | — | — | 待真机 |
| 安卓微信 | 50 Hz | 待录制 | — | — | 待真机 |

公开正手回放支持优先测 50 Hz 的安卓实收。若高档实收不稳，先定位通知和连接异常；若实收连续而全速识别仍有漏检，再根据标注片段检查连续活跃帧、短动作窗口或峰值估算。识别率达标而空间对打仍挥空时，对照时机训练，判断是否需要改命中条件或补外部定位。当前实现保留基线识别参数。
