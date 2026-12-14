# 球拍数据采集

经典版和两版 Estella 均可直接访问。连接球拍后，点击页面上的上传按钮开始采集。[经典版球拍日志](https://pingpong.minapp.xin/paddle-log/) · [Estella 第一视角](https://pingpong.minapp.xin/paddle-log/estella-first-person/) · [Estella 侧面投影](https://pingpong.minapp.xin/paddle-log/estella-projection/)

1. 玩家在经典网页版点「上传球拍数据」才开始。浏览器继续按原始频率收球拍数据，每 5 秒只发一次非空批次，不逐帧请求。大批用浏览器 gzip 无损压缩；小批或不支持 gzip 的浏览器发原 JSON。不降采样、不删静止帧，便于排查静止抖动。两组模拟 250 帧：JSON 约 39–53 KB，压成约 5–17 KB；真拍数据会浮动。停止时尽力送出尾批；断网缓存最多 6 批，无法送达会提示。原有的「运动记录」仍然只在本机保存。
2. 每批包含随机会话 ID、序号、相对浏览器收包时间、三轴加速度（g）、角速度（度/秒）、姿态（度），以及可用时的游戏位置和挥拍力度。不上传蓝牙 ID、名称、账号或 IP；同一批重试不会重复保存。经典 H5 继续发 v1。两版 Estella 使用兼容接收端的 v2，把运动行和少量游戏事件放入同一批。部署时先升级收集端，再启用网页；v2 发到旧接收端会报 422。
3. 服务器只监听本机：用专用低权限账户，创建网站目录之外的卷（推荐 0700），配置并运行：
   ```sh
   TELEMETRY_ORIGIN=https://pingpong.example.com \
   TELEMETRY_DIR=/srv/private/pingpong-telemetry npm run start:telemetry
   ```
   部署配置将采集页面的 `paddle-telemetry` 设置为 `enabled`，并用 `data-endpoint` 指定同源上传路径。`POST /paddle-log/api/paddle-telemetry/v1/batches` 支持匿名提交 JSON 或 gzip 批次。浏览器发起同源请求，命令行客户端可以直接发起 POST。服务端监听回环地址，运行单实例并将批次保存在站点目录之外。

   生产环境的 systemd 服务监听 `127.0.0.1:17888`，批次目录为 `/data/pingpong-telemetry/batches`（权限 `0700`）。OpenResty 在 `http` 层配置 `limit_req_zone $binary_remote_addr zone=pingpong_paddle_log:1m rate=60r/m;`，并在站点的 HTTPS `server` 中加载公开路由和上传限流。[systemd 服务](../server/deploy/paddle-telemetry.service) · [OpenResty 路由](../server/deploy/paddle-telemetry.nginx.inc)
4. 数据以 `<session>.<seq>.json.gz` 留在私有卷，包含 `receivedAt` 和 `batch`；分析时按会话及数字序号排序，不提供公开读取接口。用 `gzip -dc 批次文件.json.gz` 得到原 JSON。默认 512 MiB 达上限即暂停接收；定期移出或删除旧数据并重启服务重新计数。建议首轮私测只保留 30 天。要我分析时，只分享相关会话的文件，不需要公开服务器或整个目录。
5. 本机验收：`node --test test/paddle-telemetry.test.cjs`；部署后开启采集，确认开发者工具约每 5 秒一条请求、关掉即停止、磁盘批次数和时间顺序一致。

## Estella 排查时间线（v2）

- 同一个浏览器单调时钟，以点击开始录制为 0。运动行的 `t` 是单帧时间（批量时从接收端回推），`r` 是该通知到浏览器的时间。不要将同一个 `r` 的多帧当成同时采的，也不要把 `t` 当成实测硬件时间。
- `events` 和 `rows` 两个列表各自按时间排列，结合时按 `t`。`draw` 是侧面画球命令，`render_sample` 是正面渲染前采样的球体/球拍模型（最多约 32 次/秒，加状态切换）。不等同于屏幕像素实际出光时刻。`b` 是球位置、`p` 是事件的球拍模型位置；侧面坐标以画布像素为单位，`pKind: "cosmetic_handle"` 代表绘制的握柄原点而非碰撞区域；正面为游戏世界坐标。样本行的 `p` 仍是输入归一化偏移。
- `swing_start`（侧面）和 `swing_detected` 记录算法判定事件，`input_ready` 标出正面版已完成输入准备、能向玩法传递动作；`age` 是相对其估算动作时刻的时间差，不是玩家反应时间。`contact`、`reject` 和 `point` 记录游戏规则的已接触、未授权接触和回合结果。侧面判定原因分别记录来球/回球撞地（`incoming_floor` / `return_floor`）、来球/回球撞网（`incoming_net` / `return_net`）、重球制胜（`heavy_winner`）和反击力度不足（`weak_counter`）。没有 `contact` 时不凭空判定是谁失误，应对比球和球拍是否到过可触球位置。
- Estella 网页导出带有禁用采集的标记。将完整导出（含 WASM、资源和 HTML）部署到 `/paddle-log/estella-first-person/` 和 `/paddle-log/estella-projection/`。OpenResty 通过 `sub_filter` 打开这些页面的采集开关，并指定同源 `data-endpoint="/paddle-log/api/paddle-telemetry/v1/batches"`。玩家点击「开始上传试打数据」后开始采集，切到后台或离开页面时停止。批次包含球拍数据和游戏事件。
