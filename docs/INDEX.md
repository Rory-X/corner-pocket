# Corner Pocket · 设计资料索引

2026-12-18　｜　**1.0.0 · 街角八球**　｜　[离线游戏](../CornerPocket.html) · [操作与验收](../README.md)

[发行记录](../CHANGELOG.md) · [实机测量与边界](PERFORMANCE.md) · [复测命令](../tools/bench/README.md)

实际验收请打开根目录 `CornerPocket.html`。以下设计资料保留了此前阶段的目标与取舍，不代表成品功能。[内核对比](ENGINE_TRIAL.md) · [原始数据](../experiments/physics/result.json) · [资源来源](../public/licenses/CREDITS.md)。

## 已确认的产品基准

- [决策记录](DECISIONS.md)：键鼠、蓄力、双边光道、事件播报，以及通过的五个机位。
- [镜头表](ART_DIRECTION.md)：[球馆](art/hall-v01.png) → [走位](art/walk-v01.png) → [俯身瞄准](art/aiming-v02.png)；[临时俯视](art/overhead-v01.png) 与 [NPC 观战](art/opponent-v01.png)。[概念图制作记录](art/coverage-v01.prompt.md)。

## 工程提案与可执行样例

| 资料 | 用途 | 关联样例 |
| --- | --- | --- |
| [专用引擎选型](ENGINE_TRIAL.md) | OpenBilliards 优先试接，纯 TS 库作备选，不从零造求解器 | [复跑双引擎](../experiments/physics/compare.mjs) |
| [技术总览](TECH_PLAN.md) | 浏览器、线程、事件时序、资产、音效、NPC、预算及验收顺序 | [数据与输入](architecture/contract.mts) |
| [街角球馆规则](RULES_V01.md) | 开球、开放台、首碰、黑八、自由球和僵局；三项关键判例已确认 | [单杆判例裁判](spec/rules.mts) |
| [物理与光道](PHYSICS_V01.md) | 尺寸、旋转、连续碰撞、口袋和短预测 | [解析试算](physics/probes.mts) |
| [依据与复验](EVIDENCE.md) | 正式资料、运行命令、测试范围和限制 | [可执行用例](spec/verify.mts) |

**当前实装**：默认八球对抗，保留三套练习台。[骨骼角色及制作流程](../tools/characters/README.md)、[首碰金圈](../src/render/contact.ts)、[马克绕台](../src/render/navigation.ts)、[球馆夜景](../src/render/night.ts)、[自动跟拍](../src/render/camera.ts)、[两杆搜索](../src/game/npc.ts)、[本机续局](../src/game/journal.ts)和[逐杆回放](../src/review.ts)已接入。共用 OpenBilliards 内核、回合裁判、录音和[球馆点唱机](../src/game/jukebox.ts)，详见[游戏说明](../README.md)、[实装回归](../tests/first-shot.mjs)和[比赛回归](../tests/duel.mjs)。对手强度、音色与低配性能仍待真人验收。
