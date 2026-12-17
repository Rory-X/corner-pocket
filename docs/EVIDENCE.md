# 依据、复验与已知边界

Corner Pocket · M0 技术设计 v0.2 · 2026-12-18 · [资料索引](INDEX.md)

## 原有 82 项独立复验

下方仅为项目参考函数的验证，**不包括** [新增的两套专用引擎对照与复验方法](ENGINE_TRIAL.md)。引擎结果见 [result.json](../experiments/physics/result.json)。

在项目根目录执行以下命令。只运行本地 TypeScript 参考函数，无网络、无游戏资源依赖，不启动浏览器。

```powershell
fnm.exe exec --using=24.18.0 node.exe docs/spec/verify.mts
```

机器上默认 `node.exe` 是 `v22.6.0`，本轮用已有 `fnm` 的 `v24.18.0`，不改全局版本。已经使用 Node 24 的环境可直接 `node docs/spec/verify.mts`。`Node` 内置执行仅擦除类型；另以隔离的 TypeScript `5.9.3` 做严格检查，未在项目安装依赖。已有 `tsc` 时可用以下参数复测：

```text
tsc --noEmit --allowImportingTsExtensions --strict --target es2022 --module nodenext --erasableSyntaxOnly docs/spec/verify.mts
```

本轮实际输出（任一断言失败即返回非零退出码）：

```text
PASS { rules: 58, input: 8, physics: 16 } total 82
Analytic 1D, runout in mm: -120.87, 0.15, 480.90
```

| 参考件 | 验证了什么 | 还没验证什么 |
| --- | --- | --- |
| [单杆裁判](spec/rules.mts) | 10 条开球、9 条开放台、20 条普通球、14 条黑八、5 条坏数据，输入为合成的已整理事件。 | 连续球局、球体何时触库、实际复位与摆球、输入申报、僵局检测与真人判罚一致性。 |
| [输入契约](architecture/contract.mts) | 锁定入参、循环曲线、同指针只释放一次、取消、采样时机等。 | 真鼠标、Pointer Lock、系统焦点和镜头动画。30/60/144 Hz 仅模拟蓄力取样次数。 |
| [物理试算](physics/probes.mts) | 正碰、单库、直线首碰几何和守恒约束；见[参数与公式](PHYSICS_V01.md)。 | 多体连续碰撞、门槛校准、真实掉袋、正式光道渲染、帧率和跨设备结果。 |

## 规则和几何

- [WPA 规则发布页](https://wpapool.com/rules/) → [Rules of Play，2026-10-21 生效](https://wpapool.com/wp-content/uploads/2026/10/WPA-Rules-2026-10-21-211.pdf)。从协会网站直接读取 PDF 并核对正文，45 页，736759 字节，SHA-256 `f14d534853f613f54375d3a3516a36005f3817cb1cfd968e65c9c3097cecf1f0`。文档版本取自文件首页，不以搜索摘要的旧版日期代替。
  - §1.5–1.7 复位、手中球、指球指袋；§1.13 僵局；§2.1–2.2 位置和落袋；§2.7 贴库；§3.1–3.3 首碰和碰后碰库；§3.7–3.11 贴球、推杆、球未停、开球区。§4.1–4.11 八球（第 18–21 页）。
  - 球馆变体放弃普通球申报，因此双组同进选组不是 WPA 原规则。开局选人、开球处理优先级、开放台某组已空的处理、防守可选时机、僵局触发和输入拦截均按[游戏规则表](RULES_V01.md)执行，不能据此宣称竞技认证。
- [WPA Recommended Equipment Specifications](https://wpapool.com/wp-content/uploads/2024/01/RECOMMENDED-EQUIPMENT-SPECIFICATIONS.pdf)：§5、7、9、16 用于台面、库鼻、袋口和球。九英尺有效台面 2.54 × 1.27 m，球径 57.15 mm、质量范围 156–170 g。`165 g` 与各袋口选择是本项目取值。摩擦、恢复系数及力度曲线均非 WPA 实测。

## 物理和运行环境

- [Dr. Dave · TP 4.1](https://drdavepoolinfo.com/technical_proofs/TP_4-1.pdf) 与 [Stop Shot](https://drdavepoolinfo.com/faq/stun/stop/)：滑动转滚动与定杆的影响因素。参考函数按均匀实心球冲量和分段摩擦关系写成，只用于验证建模假设。
- [Pooltool · Modular Physics](https://pooltool.readthedocs.io/en/stable/resources/custom_physics.html) 与 [事件演化](https://pooltool.readthedocs.io/en/v0.5.0/_modules/pooltool/evolution/event_based/simulate.html)：比较事件与接触模型的职责；不直接部署其 Python 运行时。新增试验的两个候选库均声明了与 Pooltool 的代码或模型渊源，分发应保留相应许可与声明。
- Three.js [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) 使用 WebGL2；[WebGPURenderer 迁移说明](https://threejs.org/manual/pages/webgpurenderer) 提醒检查自定义材质和后处理差异；[KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html) 的 Basis 转码使用 WASM。这里不从 API 名称推断配置要求或帧率。
- [Vite 开发前提](https://vite.dev/guide/)：Node `20.19+` 或 `22.12+`，具体模板另核；[Node 24 TypeScript 支持](https://nodejs.org/docs/latest-v24.x/api/typescript.html)：使用可擦除的 `.mts` 类型语法，不等于静态检查。
- MDN：[Worker 消息](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)、[指针锁](https://developer.mozilla.org/en-US/docs/Web/API/Pointer_Lock_API)、[渲染调度](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)、[音频最佳实践](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices)。用于主线程分工、焦点丢失、后台恢复和声音初始化，不代替兼容性测试。
