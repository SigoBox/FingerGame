# FingerGame

基于 Small Magic **MIT v2.2.1** 的浏览器魔法沙盒，加入本地摄像头手势控制、程序化玩家手套、实时 FPS 和自适应画质。

## 启动

需要 Node.js 22.12 或更高版本，以及支持硬件加速的现代浏览器。

```sh
npm ci
npm run build
npm run serve
```

打开终端显示的本地地址，并使用 `?sandbox&nowizard&first` 进入沙盒。构建产物在 `dist/`。

首次构建会从 Google 官方下载固定版本的完整手部模型，并校验 SHA-256。之后模型和运行库从站点本地加载。摄像头图像不上传服务器；游戏、物理和手势识别都在浏览器中运行。公网部署摄像头功能需要 HTTPS，localhost 开发不受此限制。

## 操作

| 输入 | 行为 |
| --- | --- |
| 拇指与食指捏合 | 开始施法；松开释放，切割法术可直接画线 |
| 握拳后移动手掌 | 相对手势开始位置前进、后退或横移 |
| 其余四指收起，大拇指指向上下左右 | 抬头、低头、左转、右转 |
| 数字 2 | 手势 / 键鼠操作双向切换，不改变暂停状态 |
| 数字 3 | 确认 0.3 秒后切换法术，保持手势则每隔 1 秒继续切换；支持食指+中指+无名指，或拇指+食指+中指 |
| 数字 4 | 关闭摄像头并返回鼠标模式 |
| WASD / 鼠标右键拖动 | 原有移动 / 转向 |
| P / R | 暂停 / 重置场景 |

先张手，再捏合，避免启动摄像头时误施法。握拳不算捏合。施法丢帧有短暂容错，但移动和转向在失去识别时停止。

数字 2 切到键鼠后，摄像头保持低频识别，以便再次用 2 切回；数字 4 才会彻底关闭摄像头。两种切换均取消当前手势施法，防止交接时误释放。

左下角面板可收起；设置包含画质、草花细节范围、FOV、识别分辨率和手部模型显示。右上角显示实际游戏 FPS，启用摄像头后并列显示识别频率。

**鼠标模拟**不访问摄像头、不加载识别模型，也不创建玩家手部模型。按住鼠标左键画线；B 模拟握拳移动，V 配合鼠标所在方向模拟拇指视角，Z/C/X 分别模拟 2/3/4。

## 测试

地图包含新增的谷仓、铁匠铺、钟楼和集市廊棚。位置、实现和建筑验证说明见 `BUILDINGS.md`。
屋顶和草堆等构件使用角色胶囊碰撞；支持屋顶落脚、头顶阻挡、小高度跨越以及快速移动的分段检测。已经移位的破坏碎块不会在原位置留下隐形碰撞。

```sh
npm test
```

浏览器回归使用 `playwright-core`。先启动本地服务，再通过 `CHROME` 环境变量指定本机 Chromium / Chrome / Edge 的可执行文件：

```sh
node tools/thumb-smoke.mjs
node tools/gesture-tuning-smoke.mjs
node tools/input-toggle-smoke.mjs
node tools/gesture-repeat-smoke.mjs
node tools/collision-smoke.mjs
node tools/buildings-smoke.mjs --url http://127.0.0.1:5550
```

除建筑检查通过 `--url` 指定地址外，其余检查可通过 `GAME_URL` 指向测试站点。历史 `gesture-smoke.mjs` 仍含旧版“2 暂停”的断言；当前操作行为由上述专项脚本验证。

测试用合成关键点和合成视频，不打开真实摄像头。通过这些测试不代表已经验证所有真实手型、光线和运动模糊情况。

扩大地图和双人联机的设计见 [docs/MAP_MULTIPLAYER_PLAN.md](docs/MAP_MULTIPLAYER_PLAN.md)，目前只完成规划，尚未实现。

## 发布与隐私

- 将 `dist/` 发布到 HTTPS 静态站点即可；当前构建不生成 gzip/Brotli 副本。
- 可对内容哈希命名的脚本及带版本的模型资源设置长期缓存；HTML、worker 和资源清单应及时重新验证。
- 不提交 `.env`、证书/私钥、部署配置、服务器地址、账号资料、截图、运行日志或构建产物。
- `public/hand-tracking/` 下生成的模型和依赖不进入 Git，由构建脚本重新准备。
- 项目代码不提供多人联网后端。上游的在线对战依赖 Patch 环境；当前重点是单人沙盒。

## 来源与许可

上游为 Small Magic，固定基线 `v2.2.1`，提交 `5a8fc4bbdfa75313a2bbb36ab4ffc66a2df4c1a7`，使用该基线的 MIT 许可，未合入之后的限制性许可版本。

- [LICENSE](LICENSE)：保留上游和本项目的版权声明。
- [LICENCE-NOTES.md](LICENCE-NOTES.md) 和 [public/CREDITS.md](public/CREDITS.md)：代码、依赖及资源来源。
- [MISSING_ASSETS.md](MISSING_ASSETS.md)：上游没有公开分发的 Mixamo 角色和 Sonniss 录音不包含在仓库内。
- MediaPipe Tasks Vision 使用 Apache-2.0；构建时附带运行库 LICENSE/NOTICE 和模型来源。
- 玩家手套为原创程序化网格，不含其他商业游戏提取的模型、纹理或标识。

手势实现细节见 [HAND_GESTURE.md](HAND_GESTURE.md)，上游说明保留在 [docs/UPSTREAM_README.md](docs/UPSTREAM_README.md)。
