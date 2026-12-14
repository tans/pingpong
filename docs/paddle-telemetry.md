# 球拍数据采集（私测部署）

1. 玩家在经典网页版点「上传球拍数据」才开始。浏览器继续按原始频率收球拍数据，每 5 秒只发一次非空批次，不逐帧请求。大批用浏览器 gzip 无损压缩；小批或不支持 gzip 的浏览器发原 JSON。不降采样、不删静止帧，便于排查静止抖动。两组模拟 250 帧：JSON 约 39–53 KB，压成约 5–17 KB；真拍数据会浮动。停止时尽力送出尾批；断网缓存最多 6 批，无法送达会提示。原有的「运动记录」仍然只在本机保存。
2. 每批包含随机会话 ID、序号、相对浏览器收包时间、三轴加速度（g）、角速度（度/秒）、姿态（度），以及可用时的游戏位置和挥拍力度。不上传蓝牙 ID、名称、账号或 IP；同一批重试不会重复保存。当前 PR 只把按钮接到仓库默认的经典 H5，两个独立 Estella 试玩不受影响。Estella 可复用 `createPaddleUploader({view, status})`，view 取 `first-person` 或 `side`；把各自解码后的有效帧传入 `push(motion, performance.now(), offset, power)`，不要传 device 对象。
3. 服务器只监听本机：用专用低权限账户，创建网站目录之外的卷（推荐 0700），配置并运行：
   ```sh
   TELEMETRY_ORIGIN=https://pingpong.example.com \
   TELEMETRY_DIR=/srv/private/pingpong-telemetry npm run start:telemetry
   ```
   仓库默认关闭上传入口。后端和权限配置就绪后，只在私测站的部署副本中把 HTML 的 `paddle-telemetry` 设置为 `enabled`。只给已登录且允许参与采集的玩家开放同源 `POST /api/paddle-telemetry/v1/batches`，在 HTTPS 反向代理层复用站点登录、加请求限流并转到 `127.0.0.1:8788`。Origin 校验不是身份认证，不要把这个端口或原始目录公开，不配跨域。只运行一个实例写该目录。
4. 数据以 `<session>.<seq>.json.gz` 留在私有卷，包含 `receivedAt` 和 `batch`；分析时按会话及数字序号排序，不提供公开读取接口。用 `gzip -dc 批次文件.json.gz` 得到原 JSON。默认 512 MiB 达上限即暂停接收；定期移出或删除旧数据并重启服务重新计数。建议首轮私测只保留 30 天。要我分析时，只分享相关会话的文件，不需要公开服务器或整个目录。
5. 本机验收：`node --test test/paddle-telemetry.test.cjs`；部署后开启采集，确认开发者工具约每 5 秒一条请求、关掉即停止、磁盘批次数和时间顺序一致。
