# 本地性能与交付验收

这是显式运行的开发工具。常规 `npm test` 不启动浏览器；打包时不会把测试入口带进游戏。使用项目指定的 Node 24.18.0。在项目根目录执行。测试依赖及其浏览器可以放在 `.scratch/`，不安装到游戏的依赖中。`CP_PLAYWRIGHT` 指向 `playwright-core/index.mjs` 的绝对路径，不设置则使用本地可解析的 `playwright-core`。

## WebGL 性能（Windows）

```sh
node tools/bench/run.mjs chrome-low --quick
node tools/bench/run.mjs chrome-low
node tools/bench/run.mjs edge-high
```

- 分别使用标准安装路径的 Chrome / Edge，独立临时配置、无界面、关闭扬声器输出但保留 Web Audio 处理。不要同时跑两个配置。`--quick` 是每场景 3 秒的小样，不用于报分。整轮每个配置约 13 分钟，报告逐场更新到 `.scratch/perf/<配置>-<时间>/report.json`。以 `complete: true` 且 `errors` 为空为准。
- 在内存中构建与托管版相同的代码，仅向测试页暴露帧采集所需对象和 renderer。服务只监听回环地址上的随机端口，gzip 压缩 HTML/JS/CSS/WASM/SVG。`walkBytes` 和 `loadedBytes` 是从导航到首次可走位、以及再等 1.8 秒的响应体字节，包括 Worker 子请求，不含 HTTP 头和首次交互后才拉取的歌曲。冷启动和复访各一次，不代表公网耗时。
- 检查实际 WebGL 上下文与绘图缓冲区，不用请求的电源偏好推断显卡；若显示软件渲染器、页面被隐藏、缺少关键状态或出现脚本异常，停止验收。`chrome-low` 为 1280×720，`edge-high` 为 1920×1080，DPR 1。确认报告里的实际 GPU 再比较目标。
- 每轮包含横向绕台、对着 3 号球连续微调、反复近满力散球、开球后马克搜索普通球并走位出杆。每场景先预热，再采集 60 秒，共 3 轮。`frame` 是相邻动画帧时间戳之差，单位毫秒，`long` 为 >50 ms 次数；`visible` 和 `marked` 为光道与首碰圈实际开启的帧数，不是屏幕逐像素判读。`preview`、`plan`、`submit` 含主线程到 Worker 再返回主线程的时间，完整杆返回整段采样；不要把这些数当成纯 WASM 计算耗时。样本数少时最近秩 p95 可能就是最大值。
- 重摆跳过前 4 次，核对随后 20 次的几何、纹理、GPU 程序、单次音源及堆读数；不据此声称没有泄漏。此后在计时窗口之外再跑两组重摆，比较三次强制回收后的主页面 JS 堆。另用近球、有遮挡、贴库、整架四个球位，每个预热 5 杆后测 100 杆，逐杆比较预测与实打的完整辅助数据。此处的角度、力度是测试输入，不加入玩家操作。

## 成品冒烟

先 `npm run build`。用 `node tools/bench/smoke.mjs chrome` 或 `node tools/bench/smoke.mjs msedge` 验收托管子目录及断网单文件；第二参数 `web` 或 `offline` 可单跑一项。`firefox`、`webkit` 需要与测试依赖匹配的工具浏览器，WebKit 不是 Safari。工具没有 WebGL 2 时应记为未核实，不能当成游戏通过或浏览器不兼容。

这一步不注入游戏状态。使用键鼠操作确认：俯视和取消不出杆，调整击点、中键回正，比球触球后刷新，马克获得开球权并出杆，未结算时恢复，认输确认，跨杆回放不写存档，音乐换曲及暂停，切练习返回，胜方下一局开球。首杆覆盖有意轻推，不验证真人手感。每次独立配置，不能用已有玩家存档做测试。
