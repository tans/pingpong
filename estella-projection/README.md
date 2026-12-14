# Pingpong / Estella
这是现有侧面投影乒乓的整局迁移，不是把旧 Canvas 页面套进另一个壳。旧版还可独立使用。

- **场景、渲染、循环、碰撞**：Estella 场景和 ECS。原黑白人物的矢量线稿用 Estella Graphics 绘制；球、球台、球网与地板是 Box2D 刚体，不逐帧修改飞行轨迹。
- **规则**：保留 Smile、Peco、轻挥对拉和重挥火球。挥早或挥晚都能回当前球，不替玩家挥。Smile 每五次回球有一颗超级球；重挥接回后继续普通对拉。死球期间挥拍不会带到下一球。
- **输入**：浏览器 Web Bluetooth 适配 WT901 系列的游戏模式，不写入设备设置；也可用空格轻挥或 Shift+空格重挥。无需摄像头。网页版优先，不更改原生包。
- **构建验收**：本目录 `npm test` 测规则与输入。仓库的 Estella Web Preview 工作流构建实际引擎与网页，并用 Chromium 打开导出物、测试回合和台面/地面碰撞。模拟验收不是实体蓝牙球拍验收。
- **打开编辑器**：用 Estella 0.132.0 打开 `project.esproject`。Web CLI 使用相同版本引擎及其锁文件，详见工作流。

上游引擎：[esengine/estella](https://github.com/esengine/estella/tree/v0.132.0)（Apache-2.0，使用时保留上游声明）。未使用 Spine 资源或运行时。
