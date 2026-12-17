# 角色美术与骨骼

`src/characters/player.glb` 和 `mark.glb` 是已入库的成品。正常运行、测试和打包不需要 Python、Blender、源贴图或远程模型服务。两人各有一套 53 关节骨骼；体型、发型、脸、服装与鞋不同。玩家为 29,366 个三角形，马克为 39,900 个。两位主角的 GLB 各有一个内联缓冲区，包含 7 组材质、贴图、网格和反向绑定矩阵。单位为米，Y 朝上，人物朝 −Z。

另外三份背景模型各带 5 组材质，保留相同的骨架约定。店员 `host.glb` 为 5,771 个三角形，卡座客人 `regular.glb` 为 6,193 个，副桌球手 `visitor.glb` 为 6,699 个。它们使用不同的体型、衣着或发型，在 20 Hz 内按需更新背景动作，不影响球员的动画时钟。

## 重建（仅美术修改时）

在仓库根目录使用 Python 3.12、NumPy 1.26 和 PATH 中的 FFmpeg、Node 24。先按项目说明安装锁定的 Three.js，背景网格会由 [lod.mjs](lod.mjs) 调用 Three.js 内附的 MeshoptSimplifier 按位置与 UV 简化。首次运行 `python tools/characters/build.py --fetch` 会按 [来源清单](sources.json) 下载约 281 MB 的 MakeHuman / MPFB2 CC0 图形数据到 `.scratch/model`，逐项校验 SHA-256。只读取压缩包中的指定文件，不执行第三方插件。已有本地缓存时用 `python tools/characters/build.py`，仅需背景角色时增加 `--background`。成品的 JPEG / PNG 压缩结果可能随 FFmpeg 版本变化。源资产和许可见[署名](../../public/licenses/CREDITS.md)。

[构建脚本](build.py) 混合体型、年龄与肌肉参数，以 MHCLO 顶点映射贴合服装和头发，裁剪被服装遮挡的面，转换坐标、计算法线并按 UV 拆点。每个顶点最多保留四根骨骼的权重，归一化到字节和 255。按主骨骼分类的手指和 `extras.tipOffset` 会用于[架杆手](../../src/render/bridge.ts)和[动作解算](../../src/render/rig.ts)。俱乐部印花、帽子、眼镜、腕表和手套由游戏绘制，不随 GLB 单独导出。

## 验收

- `node tests/characters.mjs`：检查 GLB 数据、绑定、距离与骨长、极限目标，以及常规站姿的手腕、袖口和膝盖间隙。Node 不解码图片，真实纹理和透明边缘需在 WebGL 中查看。
- `npm run build`：托管版按地址加载；单文件版会校验五份 GLB 全量内联。运行时只读当前球位和球杆，姿态不能改变球路或判罚。
- 试玩：首局比球观察两套手架，切换 `1` 对照站姿和俯身，轮到马克出杆时从侧面看左手与右手。特别留意贴库、密集球位和远台架杆，不将常规姿势抽样当作所有球位的防穿模保证。
