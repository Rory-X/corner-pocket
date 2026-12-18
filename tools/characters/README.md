# 角色制作与复核 · 1.2

游戏从 [src/characters](../../src/characters/) 读取打包后的米制 GLB。运行、测试和发布不需要 Blender、Python、模型插件、远程服务或本地模型目录。每位主角只有一套骨架；模型朝 −Z，+Y 向上。角色属于原创街角球馆设定，基于 MakeHuman 社区的 CC0 图形数据改制，非照片扫描或其他游戏资产。

| 角色 | 近景三角形 | 关节 | 脸部形态键 | GLB 字节 |
| --- | ---: | ---: | ---: | ---: |
| 马克 | 89,077 | 55 | 30 | 4,460,188 |
| 玩家 | 69,192 | 55 | 30 | 3,653,392 |

- **建模**：[build.py](build.py) 混合年龄、体型、颧骨、下颌、鼻部和颈部参数，用 MHCLO 重算拟合。去掉衣服下方的面，按四骨权重和 UV 缝拆点。[studio.py](studio.py) 沿切平面细分手、领口和上装，并保留接触地标；鼻梁、眼窝、额纹、胡须边界、鬓角和毛孔按两人不同的造型绘制。上衣保留布料明暗和缝线，帽、眼镜、手表见 [wardrobe.ts](../../src/render/wardrobe.ts)。
- **材质**：两人各 9 种材质、11 张贴图。皮肤和衣物各有 2048 × 2048 的底色贴图与 1536 × 1536 的切线法线图，皮肤另有粗糙度图。[occlusion.py](occlusion.py) 在 Blender 离线后台对皮肤和衣物用 BVH 半球采样烘焙接触阴影。头身共用贴图及切缝法线；只在脸、眉、睫毛、牙齿写入相应的稀疏形态键，眼球单独绑定两个关节。远景复用骨架、贴图、顶点，切回细分前的手和衣物索引，不渲染牙齿和睫毛。以眼到头骨的距离 `3.48 / 3.06 m` 做切换滞回，减少来回闪动。
- **表演**：[performance.py](performance.py) 在 Blender 给 23 条控制曲线打关键帧，生成 [motion.ts](../../src/game/motion.ts)。这些是动作节奏，**不是 23 条全身动捕**。动画将步态、重心、观察、俯身、运杆、停顿、收杆、情绪等组合，再由 [rig.ts](../../src/render/rig.ts) 逐帧对具体球位重定向。脚由 [footwork.ts](../../src/render/footwork.ts) 在世界坐标锁定；若是跳过走位或切到另一个球位则重置。左手位置和握把的回拉量跟随原有物理轴线，不修改击球输入。
- **近景手**：[bridge.ts](../../src/render/bridge.ts) 从各自真人比例模型一次提取手臂、遮蔽顶点色、指甲区和肌腱，在镜头近景增加手套纹理、缝线和表盘。常规出杆使用全身，贴库和特殊球位沿用手部特写或架杆器，不假造不可达的整人伸展动作。
- **对白**：[voice.py](voice.py) 从本地 16 条马克录音提取低、中、高频能量，采样率 25 Hz，每帧 3 个 4 位值；[expression.ts](../../src/render/expression.ts) 对齐配音播放速率与启动延时，叠加唇形、左右眉眼、眨眼、颌部和微笑。音量不影响口型。没有运行时麦克风输入或音素识别。自动跟拍开启、未要求减少动态效果时，在回合间允许短暂反应近景，走位、瞄准、指袋或回看优先。
- **背景**：店员 `host.glb`、卡座 `regular.glb` 和副桌 `visitor.glb` 保留原来的 53 关节、5 种材质、5,771 / 6,193 / 6,699 个三角形，按视锥及 20 Hz 限频更新。

## 握杆与手架复核 · 1.2.0

[手部姿势](../../src/render/handPose.ts)将两套骨架分别适配到 32、40、56 mm 的开放式支撑高度和 16 mm 的贴库侧托。数值是本项目从台面或库顶量到杆轴的动画控制点，不是台球规则。普通球位的杆身从食指、拇指之间经过，掌根和指腹留在台面；低杆必要时把支撑点向后移。玩家近景复用相同骨骼的四套手型，加载时提取，镜头内按高度混合，不靠压扁手掌调高低。前手出入、杆身降落和抬起错开。后手用握杆和后摆两套关节角插值，手腕绕握把转动。

真人参考：Dr. Dave 与 Mason King 的 [Stroke Tuneup](https://drdavepoolinfo.com/bd_articles/BD_StrokeChecklist.pdf#page=2)（《Billiards Digest》2008 年 5 月，第 47–48 页，含开放式手架及正、侧面照片）以及 Dr. Dave 的 [Pool Grip Technique Advice](https://drdavepoolinfo.com/faq/grip/technique/)。三维动作调研：[Snooker 19 1.03](https://store.steampowered.com/news/posts/?appgroupname=Snooker+19&appids=887800&enddate=1573059453&feed=steam_community_announcements) 的人物与手势更新说明，WondAR Studios 的 [Billiards shot](https://www.fab.com/listings/dd6416d8-44c9-4d9e-b072-e7c51db400a2?lang=en) 素材说明。仅作动作研究，未购买或打包其资产。

用“完整出杆 → 触球帧”停在 2.34 秒，按“沿杆”查视线，“俯看”查左肘和肩线，“握把”查拇指和后两指，“手架”查虎口和指腹。切换角色或机位不重置这一帧。拖动进度条、左右键每次 1/60 秒，空格暂停/继续；“架杆手”与“贴库”另看游戏的手部特写。测试中代表性中杆握点在杆尖后 1.174 m，前臂与杆轴夹角马克 86.5°、主角 89.4°。指腹、掌根和杆身距离按蒙皮顶点测量，并不是连续三角形碰撞证明。

## 仅修改美术时重建

在仓库根目录使用 Node 24、Python 3.12、NumPy、Pillow、FFmpeg 和 Blender 5.2 LTS。先按仓库说明 `npm ci`。`CP_BLENDER` 可以指定其他本机 Blender 程序路径。仅用内置 glTF 导入器；不执行下载包里的程序。首次运行 `python tools/characters/build.py --leads --fetch` 按 [来源清单](sources.json) 下载固定版数据到 `.scratch/model` 并逐项校验 SHA-256；约 281 MB。缓存完整时不加 `--fetch`，仅重做背景加 `--background` 代替 `--leads`。FFmpeg、Pillow、Blender 等版本会影响二进制产物。许可见 [署名](../../public/licenses/CREDITS.md)。

```powershell
$env:CP_BLENDER='E:\tools\Blender\blender-5.2.6-windows-x64\blender.exe'
python.exe tools/characters/build.py --leads
python.exe tools/characters/voice.py
$bg=@('--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1','--python')
Start-Process -FilePath $env:CP_BLENDER -WindowStyle Hidden -Wait -ArgumentList ($bg + 'tools/characters/performance.py')
node.exe tools/characters/rehearsal.mjs
Start-Process -FilePath $env:CP_BLENDER -WindowStyle Hidden -Wait -ArgumentList ($bg + 'tools/characters/workshop.py')
node.exe tools/characters/viewer.mjs
```

- [rehearsal.mjs](rehearsal.mjs) 采样真实运行时骨架和脸部控制器，另出编辑用 GLB；[workshop.py](workshop.py) 导入、保存、重开，比较 790 个关节点、4,740 项表情值和 158 次杆头位置。默认目录 `.scratch/rehearsal/workshop` 必须不存在，可在脚本参数后 `-- 新目录` 指定独立版本，**不覆盖已有工程**。Blender 时间轴为 60 fps，隔帧采样，标记处是不同原地动作的剪辑点。眼镜、帽、表、球杆可单独编辑。材质、手套为近似预览；游戏灯光、印花和镜头着色以 WebGL 为准。工作副本不会自动回写到游戏。
- [viewer.mjs](viewer.mjs) 另外生成 `.scratch/rehearsal/CornerPocket-Cast.html`，与对局存档隔离。用实装球馆、角色和手部模块演示固定片段，球路由本项目 WASM 在打包时采样。切双人近景、走位、擦巧克、完整出杆、手部、贴库和马克的 16 句对白；可拖动环视、滚轮缩放、双击复位、暂停、半速和重播。验收台不会混进游戏加载预算或发行 ZIP。
- [tests/characters.mjs](../../tests/characters.mjs) 用真实 GLB 检查贴图、形态键、双眼、脚锁、袖口、两只手的定位及代表性球位净空。Node 不解码图片；另在真实 WebGL 页面检查近景、口型、脚步、穿插和切镜。抽样通过不代表四肢在全部极端球位上都无穿模。

## 1.2.0 变更

- 站立持杆改为独立的肩—肘—腕目标：球杆沿身体侧前方自然下垂，握点、皮把和巧克位置同一局部杆架，不再用水平手掌追竖杆。
- 角袋/贴库增加 5 个库边高度过渡键，手指跨过杆身、拇指侧导，手掌与至少两个指腹投影到木库；架杆器阴影按指腹分别裁切。
- 角色 GLB 增加前臂肌肉和腕褶塑形、衣领/袖口滚边和衣料张力；WebGL 增加皮肤微法线、毛孔/雀斑、指甲高光、手背静脉、布料织纹、帽子斜纹和眼睛虹膜细节。
- 本轮仍是程序化原创角色，不是照片扫描或 GTA 资产，不承诺照片级 3A 复刻；超极端球位和低端 GPU 仍需继续验收。
