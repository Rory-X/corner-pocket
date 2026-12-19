# 为什么不从零做台球引擎

2026-12-18 · Corner Pocket · M0 引擎试验　｜　[方案 v0.2](TECH_PLAN.md) · [原始结果](../experiments/physics/result.json) · [本馆规则](RULES_V01.md)

**结论：M1-A 优先试接 OpenBilliards 的现成 Rust/WASM 物理内核，`billiards-physics` 保留作轻量对照。** 不并行造两套物理、不捆绑现成游戏、不按设备切换物理。我们做的是瞄准和运杆体验、规则、显示、声音、NPC、回放与引擎的接口。模拟慢或打出来不像，先找出失败球位，按参数 → 适配 → 上游补丁 → 换库的顺序处理；只有明确缺口无法解决才讨论自写局部模型。

## 1. 为什么改变决定

上一轮查过 Pooltool 的算法资料，写了 1D 正碰、单库和扫掠简算；这能帮助理解低杆和建立测试，但没有证明必须自写求解器。Pooltool 正式包依赖 Python、Numba、NumPy、Panda3D 等，不打算为此引入网页 Python 环境或远端计算服务。此次找到两个已经提供 Web 可用形式的候选：两者都注明使用或借鉴了 Pooltool 的模型。它们并非完全独立的实物验证来源。

| 选项 | 这次验证 | 决策 |
| --- | --- | --- |
| [Pooltool 原包](https://github.com/ekiefl/pooltool/blob/b0d23067c9eb6002397da577217f83af9a1b9bc3/pyproject.toml) | 阅读包依赖，未跑 Python 基准 | 供算法、离线对照参考，非网页直接依赖。 |
| [OpenBilliards](https://github.com/facebookexperimental/openbilliards/tree/d91013e479272f65533b508a4c851b549659a3b1) | 直接加载上游发布的 WASM 和 JS 胶水，版本标识 `0.1.0+snapshot`，固定提交和文件 SHA-256 | 原型首选。提供桌面几何、出杆、碰撞、旋转、轨迹采样和杆身净空接口。快照不作长期兼容承诺。 |
| [billiards-physics](https://github.com/IgorFroehner/billiards-physics/tree/aaee86b89fe2d2b33fcf67cef1d9ba587b8df9d3) | 实测对象是 [npm 0.2.0](https://www.npmjs.com/package/billiards-physics/v/0.2.0)，零运行依赖，包由锁文件确认，不以仓库 HEAD 替代 | 小而快。当前对称夹球有球号敏感性；同一事件未提供具体库段 ID，贴库需要另核。暂不作为正式比赛引擎。 |

## 2. 可重复的差异

### 只交换号码，白球会不会跑偏？

白球 `(0, −0.50)` 沿 `+y` 以 `2 m/s` 直击左右对称的 3 与 12 号球，球心横坐标为 `±0.6 × 球径`，黑八在旁。只交换两颗目标球的编号和组别，不改变位置与材料。按球号升序给 TS 库建立内部索引，正好暴露顺序依赖。

| 观测 | OpenBilliards | billiards-physics |
| --- | ---: | ---: |
| 3 号在左，白球横向终点 | −0.000149 mm | +176.319737 mm |
| 3 号在右，白球横向终点 | −0.000149 mm | −176.319737 mm |
| 两次终点横向差值 | 小于 0.001 mm | **352.639474 mm** |

这是一个刻意构造的同时接触边界，不代表平常每次击球的误差。对单杆可复盘的游戏，**相同输入能重跑**与**同材质球换编号不改球路**是两项不同的验收。TS 库在前一项表现良好，后一项在此球位不通过。WASM 适合优先试接的主要理由是这个反例，而不是语言本身更快。

### 为何仍需要本馆适配层

- 对称夹球时，OpenBilliards 返回的一条 `BallBall` 只点名白球和 3 号，`post` 却包含 0、3、12。若只读点名，会把花色一方判成首碰错误；若把 `post` 全算首碰，又会错判 0 → 3 → 12 的贴球传递。试验从第一事件**之前**的球心距离和接近方向复核，前者得 `{3,12}`、后者仅 `{3}`。将白球起点左右偏 `0.1 mm` 后，两个运行库都能分出先碰 3 或 12，花色方得到相应的犯规或正常换手判定。
- 这是静止起球、水平杆对照中的有限修正，**不是**对所有碰撞簇的通用证明。试验在碰前 `10⁻⁸ s` 采样，距离容差 `2×10⁻⁷ m`，批次时间窗 `10⁻⁷ s`。极薄擦边、贴库、贴母球、连续多库、离台和非零仰角都需再验。若无法可靠取得直接接触，优先要求引擎暴露接触边，不用猜测发判罚。
- 同样打 `±0.28 R` 的侧旋杆，两个库碰库后左右结果均镜像；WASM 方案初始方向偏离杆轴约 `±1.188°`，TS 方案本次为 `0°`。对玩家的意义是光道不能只延长球杆轴线。三档低杆（`2 m/s`，`−0.25 R`，沿桌面对角线打）碰前分别行进 `20 / 39 / 90 cm`，白球相对碰撞点的纵向净位移：WASM `−37.73 / +0.74 / +391.00 mm`，TS `−37.17 / +0.94 / +390.91 mm`。两者均有回拉、近停、跟进；与不含切向作用的[一维简算](PHYSICS_V01.md)量值不同，未据此判定哪个更接近实球。
- 六个袋逐一用同一轨迹检查“指对胜 / 指错负”，两库都通过。12 号挡住 3 号仍判实际首碰为 12。另验证了黑八先落、母球随后落，整杆判负而非提前胜利。

### 三条已确认判例与实际模拟事件

| 规则 | 从模拟到项目裁判 |
| --- | --- |
| CP-08 开放台合法进两组 | 两个库均实际打进 12 和 3，输出 `choose-group`。原判例 O03–O05 另覆盖顺序调换与同刻入袋。选组后续杆是正式状态机的任务，非本次 UI。 |
| CP-09 开球落八 | 独立侧开球样例：WASM 种子 21 落 1、15、8；TS 种子 95 落 8、15；各自触发复位续打或重开。两例刻意筛选，双方均运行这两杆，但不同模型不要求同杆同结果。开球进八伴随犯规另以 B05 验证。 |
| CP-10 最后本组球和八同入 | 两个库均实际先落 8 后落 3，输出 `early-eight`；参考判例 E04 覆盖 3 先入、8 后入，同样输局。 |

## 3. 体积与计算成本

Windows · Ryzen 7 7840H · Node `24.18.0` · 同机串行交替调用，预热后取三轮各自 p95 的范围。`result.json` 的 `ob` 指 WASM，`bp` 指 TS。单位为毫秒，p95 用排序后上取整分位。

| 指标 | OpenBilliards | billiards-physics |
| --- | ---: | ---: |
| 实际运行文件原始字节 | 1,173,114 | 35,014 |
| 逐文件 gzip-9 合计 | 359,722 B（351.3 KiB） | 11,767 B（11.5 KiB） |
| 2 球整杆，200 次/轮，p95 | 0.735–0.845 ms | 0.107–0.178 ms |
| 16 球开球，100 次/轮，p95 | 13.028–14.177 ms | 2.929–3.086 ms |
| 同一运行时、重复两遍的中心开球 | 100/100 组到达终态且摘要一致 | 100/100 组到达终态且摘要一致 |

- **相同部分**：台面 `1.27×2.54 m`、半径 `0.028575 m`、滑动 `0.20`、滚阻 `0.012`、球球恢复 `0.93`。把同一份摆球坐标与微小间隙传给双方，统一球号、袋号、球心坐标、击点与出球速率。WASM 输入为杆速和杆头中心，TS 输入为球速和归一化旋转，测量时核对实际初速、前旋和侧旋。只在本次水平杆简化条件下换算，不能照搬到非零仰角。
- **不同部分**：两库保留各自袋角、库边几何、侧向偏移、旋转及多体模型，不能据速度判断语言优劣。计时包含输入适配与公开模拟调用（含 WASM 端的 JSON 往返），不含场景生成、首次编译、回放采样、裁判、浏览器 Worker 和渲染。体积只算 WASM＋胶水或三个 JS 文件，不含 SDK、通知文件、我们自己的代码或美术资源；不是整款游戏包大小。
- **开球口径**：固定种子 `1–100`，其中 84 个不同的有序几何坐标序列，不称作 100 种独立球形。微隙沿用 `fifteen`；必要时交换编号使两底角分属不同组。白球 `(0,−0.68)`、正向 `8 m/s`，每个种子运行两次，比较终点、归一化轨迹事件及首碰等摘要，非逐帧跨平台证明。WASM 的种子 `50`、`96` 各报告一次 `cluster_compliant_fallbacks`，都能结算并复跑；需保留回归，不等于两杆都错误或已证明真实。TS 没有对应计数，不比较回退率。

## 4. M1-A 接入前的三道检查

1. **球桌和球杆**：从 `table_geometry_json` 提取实际库段、袋角和袋口，逐项与本馆尺寸复核，视觉模型以同一份几何建模。不要把两套默认球桌当成完全一样。净空接口是单独调用的，`simulate_json` 成功不代表球杆放得下。[独立检查](../experiments/physics/clearance.mjs)用标准配置、中心击点朝远端，白球在 `y=-1.23 / -0.68 / 0 m` 时需要的最小仰角分别是 `31.300° / 2.696° / 1.472°`。本轮零仰角是求解器对照条件，不是对这些姿势的放行。正式杆应按净空与可达范围抬杆或换位，校准后重新核对光道与落球。
2. **时间与证据**：同版 WASM 在 Worker 输出一杆记录，按同一时间源取样驱动球桌、镜头和声音。首先量测真实浏览器加载/传输、光道延迟、触球对齐；再验贴库离库、同刻首碰、出界与复位。自带规则不替代本馆裁判；不能仅凭 `post`、袋口附近位置或画面帧号断案。只有同一次击球的最终证据可以结算。
3. **发行与维护**：只取选定物理文件，不复用游戏资产。固定提交和哈希，自托管。按上游 [LICENSE](https://github.com/facebookexperimental/openbilliards/blob/d91013e479272f65533b508a4c851b549659a3b1/LICENSE) 和 [第三方清单](https://github.com/facebookexperimental/openbilliards/blob/d91013e479272f65533b508a4c851b549659a3b1/THIRD_PARTY_NOTICES.md) 保留 MIT、Apache-2.0、Pooltool 署名、Rust 第三方通知等；若改源码则单列改动。TS 候选包附 Apache-2.0 和 NOTICE。正式发布前再次核对实际分发内容。引擎版本要进入回放记录，不得热切换。

## 5. 复验

[适配器](../experiments/physics/adapters.mjs) · [球位与断言](../experiments/physics/compare.mjs) · [上游固定版本、哈希及下载器](../experiments/physics/prepare.mjs) · [TS 包锁](../experiments/physics/package-lock.json) · [本机数据](../experiments/physics/result.json) · [WASM 接口](https://github.com/facebookexperimental/openbilliards/blob/d91013e479272f65533b508a4c851b549659a3b1/web/dist/pool-wasm/pool_wasm.d.ts)

项目根目录、Node 24。已有缓存可直接执行以下离线命令，比较器只输出 JSON，不覆盖记录；耗时随机器负载变化：

```powershell
fnm.exe exec --using=24.18.0 node.exe docs/spec/verify.mts
fnm.exe exec --using=24.18.0 node.exe --permission --allow-fs-read=. --no-addons experiments/physics/compare.mjs
fnm.exe exec --using=24.18.0 node.exe --permission --allow-fs-read=. --no-addons experiments/physics/clearance.mjs
```

新检出若没有 `node_modules` 和 `.cache/open`，先联网准备，禁用安装脚本；只有固定文件校验通过才运行。当前目录已准备，无须重装。两个依赖目录都不入库，网页客户端不引用它们。

```powershell
npm ci --prefix experiments/physics --ignore-scripts --no-audit --no-fund
fnm.exe exec --using=24.18.0 node.exe experiments/physics/prepare.mjs
```
