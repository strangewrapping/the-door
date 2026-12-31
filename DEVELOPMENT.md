# SECTOR 8×12 (`wasteland-grid-8x12`) 开发规范

本规范基于整理后的当前代码库（`E:\door`）提炼，适用于所有后续功能迭代、性能优化、美术升级与 AI 辅助开发会话。

---

## 1. 技术栈与本地开发环境

- **核心技术栈**：Vite 6 (`^6.0.0`) + Three.js (`^0.170.0`) + 原生 JavaScript (ES Modules) + Web Audio API + Canvas 2D 程序化贴图。
- **零外部重资产原则**：贴图、法线、粗糙度、工业 IBL 环境光与全部音效均在客户端程序化离线生成，不依赖外部 CDN 或大型音频/模型文件。
- **常用命令**：
  - `npm run dev`：启动本地开发服务（固定监听 `http://127.0.0.1:5173`）。
  - `npm run build`：生产构建验证（**每次提交前必须通过**）。
  - `npm run preview`：预览构建产物（`http://127.0.0.1:4173`）。
  - `node scripts/simulate_escape.mjs`：运行迷雾逃生与辐射扩散平衡性仿真校验。

---

## 2. 目录结构与模块职责边界

保持扁平清晰的职责分层，**禁止循环依赖**，`src/game/config.js` 为全局数值与枚举的唯一真理源（Single Source of Truth）：

| 路径 | 职责边界 | 禁止事项 |
| --- | --- | --- |
| `index.html` | HUD、头盔面罩、战术背包、暂停菜单与 F9 控制台 DOM 结构 | 禁止内联业务逻辑脚本；文案中的数值须与 `CONFIG` 保持一致 |
| `src/style.css` | 全局 CSS 变量、冷峻工业风 UI、HUD 与面罩裂纹视觉样式 | 禁止硬编码脱离色板的杂色 |
| `src/main.js` | 主循环、后处理管线、状态机、UI/背包事件绑定、控制台逻辑与模块编排 | 禁止在此处堆砌 3D 几何体构建或底层网格拓扑算法 |
| `src/game/config.js` | 全局数值 `CONFIG`、方向枚举 `DIR`、房型 `ROOM_ARCHETYPES`、翼区 `FACILITY_SECTORS` | 禁止引入 Three.js 或 DOM 依赖（保证 Node 仿真脚本可直接导入） |
| `src/game/layoutGenerator.js` | Mulberry32 种子 PRNG、8×12 连通拓扑、安全主路线、特殊房概率生成、辐射沿门蔓延算法 | 禁止依赖渲染层或 DOM |
| `src/game/worldBuilder.js` | 3D 舱室建筑、家具骨架变体、门洞与碰撞体、炮塔 2D 射线裁剪、光源池、Room Portal Culling 与 GPU 预热 | 禁止直接操作 HUD DOM |
| `src/game/textures.js` | 程序化 PBR 贴图（漫反射 / Sobel 法线 / 粗糙度）与 `PMREMGenerator` 工业 IBL 烘焙 | 禁止在帧循环内重复创建 CanvasTexture |
| `src/game/inventory.js` | 统一道具目录 `ITEM_CATALOG` 与 `InventoryManager`（左手/右手/背包槽位调度） | 禁止为单个道具写死全局快捷键 |
| `src/game/handheldMap.js` | 第一人称双持 3D 视模（手持装备、动态战术地图 Canvas、录像机 LCD） | 禁止维护与 `InventoryManager` 重复的库存真相 |
| `src/game/playerController.js` | 第一人称移动、疾跑、Pointer Lock、视角脉冲/受击僵直、手电筒与快捷键分发 | 禁止直接修改游戏胜负或背包数据 |
| `src/game/sound.js` | Web Audio 程序化工业音效、盖革计数器、开门泄压与提示音合成 | 禁止加载外部音频文件 |
| `src/game/telemetry.js` | 局内遥测数据统计、`localStorage` 历史持久化与 JSON 导出 | 禁止阻塞主渲染循环 |

---

## 3. 核心架构红线（严禁违背）

### 3.1 地图拓扑与玩法规则红线
1. **网格与尺寸固定**：`8×12`（96 间）全封闭舱室，单间尺寸 `16.0m × 16.0m × 5.4m`，墙厚 `0.56m`，编号 `A-01` ~ `H-12`。
2. **单门权限控制**：全设施同一时间仅允许 **1 扇气密门**处于开启状态；开启新门时自动闭合上一扇门。
3. **真假出口与连通性**：必须保证 96 间房 100% 连通；每局严格生成 **1 间真出口 (`EXIT`，且仅允许 1 扇连接门)** + **2 间假出口 (`FALSE_EXIT`)**，并保证 `ENTRY → EXIT` 最短主路线无原生辐射源。
4. **特殊房间概率生成**：所有特殊房统一走 `CONFIG.SPECIAL_ROOM_RULES` 独立投骰生成（允许 0 间、1 间或多间，不强制每局全出）。
5. **绝对安全区约束**：`SAFE`（安全屋）与 `TOYROOM`（玩具屋）**严禁刷出炮塔等危险实体**；`SAFE` 房免疫辐射且不与另一间 `SAFE` 房直接相邻。

### 3.2 零跨墙渗光与渲染性能红线
1. **严禁全图实时阴影点光源**：场景主照明严格使用房间级活跃光源池，且 `CONFIG.ACTIVE_LIGHT_POOL_SIZE` 必须保持为 **`2`**（精准对应当前房 + 开门相邻房，杜绝空转僵尸光源）。
2. **强制接入 Shader 光照裁剪**：所有新增的室内墙体、地面、顶面、覆层与道具材质，**必须调用 `_applyRoomLightClamping(mat)`** 注入 `lightClipUniforms`（Room-AABB 裁剪），否则会出现跨墙渗光。
3. **强制接入 Room Portal Culling**：所有按房间归属的 3D 对象（家具、表皮覆层、顶灯、顶管、门牌、积水贴片、封堵条等）**必须挂载到 `roomInteriorGroups[r][c]`**，禁止直接散挂在 `this.root`。
4. **杜绝首次开门卡顿与贴脸 Overdraw**：
   - 新增房型材质、贴图或粒子必须确保能被 `world.warmupGpuResources(renderer, camera)` 在开局一次性预编译（`renderer.compile`）并预上传显存（`renderer.initTexture`）。
   - 门洞附近的半透明粒子特效（如泄压蒸汽、辐射尘）必须严格控制粒子数量、最大膨胀半径与存活时长，避免贴脸触发全屏像素填充率暴跌。

### 3.3 炮塔视线与物理碰撞红线
1. **所见即所打**：炮塔地面红光扇区渲染与开火命中判定，必须共用同一传感器原点 `(ox, oz)` 及 `_castTurretRay` / `_rayVsRoomColliders` 门洞级 2D 射线裁剪逻辑。
2. **严禁跨房跳过遮挡**：跨房判定必须校验射线同时穿过开启门洞的入墙面与出墙面有效宽度，并检测**炮塔房与玩家房两侧**的室内掩体/墙体遮挡；开关门动画期间实时刷新扇区几何。
3. **无穿模寻位**：所有动态生成或控制台刷出的地板/墙面实体，必须统一通过 `_findFreeFloorSpot` / `_findFreeWallSpot` 寻位。

### 3.4 道具、背包与交互红线
1. **严禁为新道具堆砌独立快捷键**：所有工具与消耗品必须统一注册在 `src/game/inventory.js` 的 `ITEM_CATALOG` 中，走左手（1 格）/ 右手（5 格，滚轮或 `1–5` 切换）/ 4×4 战术背包（16 格）体系。
2. **严格 1 格 1 物（不堆叠）**：所有道具 `stackable: false`。新获得物品统一优先放入**右手空槽位**（工具：`右 → 左 → 包`；消耗品：`右 → 包 → 左`）。
3. **输入与 Pointer Lock 规范**：
   - 面板级退出键（背包、F9 控制台、暂停菜单）统一支持 `Esc` 返回。
   - `PlayerController` 保留 250ms 指针解锁防抖，并在 `lock()` 上做异常保护，避免与浏览器 Pointer Lock 冷却策略冲突。

---

## 4. 视觉美学与 UI 设计规范

整体严格遵循 **冷峻野兽派工业科幻（Cold-Brutalist Industrial Sci-Fi）** 视觉语言：

### 4.1 标准色板（`src/style.css`）
- **基底暗色**：虚空黑 `--bg-void: #090c0f`、冷石墨混凝土 `#252a2e`、曜石磨砂面板 `--bg-obsidian: rgba(11, 15, 18, 0.84)`。
- **功能强调色**：
  - 磷琥珀（交互/电力/警告）：`--amber: #e5a445`
  - 冰青（科研/安全/封堵/数据）：`--teal: #59c4d4`
  - 朱红（危险/生命/炮塔/故障）：`--danger: #e04a3a`
  - 切伦科夫酸绿（辐射/泄漏）：`--rad-lime: #7be04a`
  - 地表安全绿（真出口）：`--rad-safe: #59d68e`

### 4.2 四大设施翼区导视规范（`FACILITY_SECTORS`）
8×12 网格按四象限划分，非玩具屋房间在墙面 `1.18m` 高度绕墙（避开门洞）铺设翼区油漆腰带并同步至门牌：
- `SEC-A 隔离科研翼`（左上）：`#59c4d4`（冰青）
- `SEC-B 能源工业翼`（右上）：`#e5a445`（磷琥珀）
- `SEC-C 安保档案翼`（左下）：`#5b8fd9`（冷钢蓝）
- `SEC-D 深层坍塌翼`（右下）：`#d1573f`（锈红）

### 4.3 排版与字体
- 统一使用等宽工业字体栈 `--font-mono: 'JetBrains Mono', 'Cascadia Mono', 'Consolas', 'Segoe UI', 'Microsoft YaHei', monospace`，所有数字 HUD 强制启用 `font-variant-numeric: tabular-nums` 防止跳动。

---

## 5. 标准功能接入清单（How-To）

### 5.1 新增道具
1. `src/game/config.js`：添加数值常量（持续时间、回复量、范围等）。
2. `src/game/inventory.js`：在 `ITEM_CATALOG` 注册条目（含 `id`、`name`、`short`、`svg`、`category`、`stackable: false`、`desc` 及可选交互标记 `dragToBody` / `dragToCharge`）。
3. `src/game/handheldMap.js`：补充对应第一人称 3D 手持模型与握持姿态。
4. `src/main.js`：接入左右键使用回调、背包拖拽/身体使用逻辑、控制台「获取道具」下拉项与 Toast 提示。

### 5.2 新增房型或空间骨架变体
1. `src/game/config.js`：在 `ROOM_ARCHETYPES` 定义配色与灯光参数；若为特殊房，补充进 `SPECIAL_ROOM_RULES`。
2. `src/game/layoutGenerator.js`：处理生成约束（门数限制、安全区免疫等）。
3. `src/game/textures.js`：如需新材质，按程序化 Canvas + Sobel 法线方式生成并复用材质实例。
4. `src/game/worldBuilder.js`：
   - 所有新增材质调用 `_applyRoomLightClamping(mat)`；
   - 所有新增 Mesh 挂载至 `roomInteriorGroups[r][c]`；
   - 同步支持控制台实时热更新（`setRoomArchetypeLive` / `setRoomRadiationLive`）；
   - 确保碰撞盒注册进房间碰撞数组（同步作用于玩家移动与炮塔射线遮挡）。

### 5.3 数值平衡调整
1. 仅在 `src/game/config.js` 修改参数，禁止在逻辑代码中散落魔法数字。
2. 同步核对 `index.html` 与 `README.md` 中的文案（如扩散倒计时房数、按键提示等）。
3. 运行 `node scripts/simulate_escape.mjs` 验证逃生率与辐射扩散节奏。

---

## 6. 代码卫生与提交前检查清单

### 6.1 代码与仓库卫生
- 清理替代性重构遗留的死代码、未调用方法与废弃配置项，不在 `config.js` 保留僵尸键。
- `.gitignore` 必须持续忽略 `node_modules/`、`dist/`、`*.lnk`、`.DS_Store`、`Thumbs.db`、`.env*`、`.vscode/` 与 `.idea/`。
- 严禁在代码中硬编码任何密钥、令牌或本机绝对路径。

### 6.2 Commit / Push 前必检项
- [ ] `npm run build` 生产构建零错误通过。
- [ ] 关键文案与 `CONFIG` 常量一致（`index.html`、`README.md`、Toast 提示）。
- [ ] 新增室内材质已接入 `_applyRoomLightClamping`，新增物体已挂入 `roomInteriorGroups[r][c]`。
- [ ] 若改动光照、材质或门特效，已实测首次开门帧率无明显卡顿、无跨墙渗光。
- [ ] 若改动炮塔、门洞或室内掩体，已实测红光扇区与命中遮挡完全一致。
- [ ] `git status` 检查无本地快捷方式（`*.lnk`）或临时文件混入暂存区。
