# PR #43 审阅与协作方案（王杰，2026-12-18）

PR：<https://github.com/XiaoBaner/Computer_Version/pull/43>
作者：郭子毅（G-nian）；基线 `cbd716a`；head `4c05d74`；2 个提交，19 个文件，+2290/−1314。
状态：`mergeable_state=clean`，但 **CI 状态 pending（0 个 check）**，PR 自述“待远程 CI 与非作者人工复核”。

## 1. PR43 到底交了什么

| 部分 | 内容 |
| --- | --- |
| 时序分类 | `vision/runtime/emotion/temporal.js`：相对个人静息的 onset/apex/offset、协同动作、面积/速度/重叠；`scoreEmotions` 增加 `temporalEvidence` 参数 |
| 分类器封装 | `vision/runtime/emotion/classifier.mjs`：把规则/外部分类器统一成可注入接口 |
| 运行时接线 | `emotion.js` 重写（约 700 行差异）：`temporal` 选项、`temporal_events`、断帧/discontinuity 重置、`speaking` 时暂停口部增强 |
| 默认值 | 网页 `emotionTemporal: false`；直接 `createEmotionTracker` 可传 `temporal:false` 关闭 |
| Worker | 重建 `worker.classic.js`；`build_worker.mjs` 增加 `emotion/temporal.js` 等模块 |
| 证据 | CREMA-D 六类 72/24/24；E0–E4 宏 F1；E0/E3 测试 5/24；**仅一名演员、未上传视频/特征/权重**，克隆无法复现真人指标 |
| 测试 | 本地 Node 26 `189` 项通过（PR 自述） |

**已明确的撤回**：旧版“5/24→6/24 收益”不再成立；新回放规则与时序在验证集均 6/24、测试集均 4/24。
**未做**：实时摄像头光流、跨设备、非作者签核、全仓 Python 测试。

## 2. 与我的分支的冲突（实测）

在 `pr-43` 上 merge `feat/vision-session-state-v2`，5 个文件整体冲突：

| 文件 | 冲突规模 | 原因 |
| --- | --- | --- |
| `vision/runtime/emotion.js` | 1 处整文件（1–895） | 双方都重写了主流程 |
| `vision/runtime/index.js` | 1 处小冲突（185–190） | `temporal` 选项与 `speechPolicy`/六参数 |
| `vision/runtime/worker.classic.body.js` | 1 处整文件 | PR43 重排 + 我的 `speechPolicy`/错误回调 |
| `vision/tools/build_worker.mjs` | 1 处整文件 | 模块列表 vs 版本哈希/`--check` |
| `vision/runtime/worker.classic.js` | 生成物 | 重建即可 |

**语义冲突（比文本冲突更重要）**：我的分支里 `temporal` 是“外部适配器对象”（§05 接线），PR43 里 `temporal` 是布尔开关 + 内置时序证据。两个同名不同义，必须先定一个。

## 3. 建议的合并顺序

**推荐 A：PR43 先合，我的分支 rebase 到它上面。**

1. 郭先让 PR43 的 CI 真正跑起来（当前 0 个 check）；
2. 我建 `integration/pr43-session`，以 `pr-43` 为基，逐个重放我的整改提交；
3. 解决 5 个文件：
   - `emotion.js`：以 PR43 结构为底，按顺序补：静息参考前移 → 标签过滤/效价冲突/低质封顶 → `speechPolicy` → 事件冷却/抬眉阈值/视线来源 → 帧率语义；
   - `index.js`：保留 PR43 的 `temporal: config.emotionTemporal === true`，再加 `speechPolicy`、六参数、`onClassifierError`；
   - `worker.classic.body.js`：PR43 结构 + 我的错误回调/`speechPolicy`/`emotionTemporal` 透传；
   - `build_worker.mjs`：PR43 模块列表 + 我的 `WORKER_VERSION` 哈希与 `--check`（#40 相关）；
   - `worker.classic.js`：只重新生成，不手改；
4. 跑：`node --test vision/tests/*.test.mjs`（两边并集）、pytest、`replay_contract.py`、`build_worker --check`；
5. 合同检查：`temporal` / `temporal_events` 是否会进入 `emit.toVisionFrame`；若会，需陈尧武确认契约。

**不推荐 B**：我先合、郭再 rebase——PR43 是结构性重写，冲突会更难。

## 4. 分工

| 人 | 负责 |
| --- | --- |
| 郭子毅 | 时序/分类器/LK 证据与测试；确认 `temporal` 语义、字段、默认值；跑 CI；非作者复核 |
| 王杰 | 集成分支、5 个文件合并、重放整改、重建 Worker、全量回归、证据/文档 |
| 陈尧武 | `temporal`/`temporal_events` 是否进契约；transport 是否丢弃未知字段 |
| 施孔烨 | 时序事件在对话里怎么用、是否越界 |

## 5. 要问郭子毅的问题（可直接发）

1. `state.temporal` / `temporal_events` 目前会不会被 `emit.toVisionFrame` 带进服务端？如果会，契约要不要加字段（陈 owner）？
2. `emotionTemporal` 的语义最终定为**布尔开关**吗？我分支里同名变量是“外部适配器对象”，我按布尔改，是否可以？
3. `speaking=true` 时 PR43 会暂停口部时序增强；我另有一个 `speechPolicy`（mask/downweight jaw）。两者保留哪个、还是并存（默认 off）？
4. Worker 由谁最终重建？我这边有 `WORKER_VERSION` 哈希与 `--check`（#40），需要合进你的 build 脚本。
5. PR43 的 `temporal_events` 里 `area/overlap_ms` 等字段是稳定输出吗？下游要不要消费？
6. CI 目前是 pending，能否先让 workflow 跑一次？否则“189 项通过”只是本地数字。
7. LK/A1 明确不部署，对吗？我会在文档里标“探索性、不可复现真人指标”，不写成产品能力。

## 6. 集成验收清单

- [ ] PR43 CI 通过（或至少 workflow 跑过一次）
- [ ] 集成分支 node 测试全绿（并集，预计 ≥273）
- [ ] pytest 35 项全绿
- [ ] `replay_contract.py` 5 场景通过
- [ ] `build_worker --check` 一致
- [ ] 真机 59 窗指标不被时序改动打回（head/mouth/smile）
- [ ] 文档区分：可复现的代码测试 vs 不可复现的 CREMA-D 指标
- [ ] 非作者（我）复核并留记录

---

## 7. 补充：12-16《LK 光流与细微面部动作图解》的要求

来源：普绪喀的回信-LK光流与细微面部动作图解.html（2026-12-16 修订，12-20 验收）。

### 7.1 我和郭各自的交付（原文分工）

| 人 | 任务 | 交付 |
| --- | --- | --- |
| **王杰（视觉运行时）** | 修采样、校准、迟到回调；**原始灰度帧提取、坐标转换、有效点过滤、相似变换与重置**；查 Pyramidal LK、forward-backward error | 四段最小回放、前后位移图、帧率与耗时 |
| **郭子毅（视觉算法）** | 独立输出动作事件，保留 #43 协同时差；补嘴角与面颊曲线、讲话条件对照、224 维反例测试 | A0–A3 逐片表、两个失败例 |

### 7.2 与 PR43 的差距（关键）

- PR43 的 LK 是 **Python/OpenCV 离线**：lk_extract.py 用 calcOpticalFlowPyrLK + 前后向误差 + RANSAC，lk_eval.py 跑 CREMA-D；**浏览器运行时没有 LK**；
- 图解要求里的 A1（原始光流）/A2（补偿光流）目前也是离线实验，PR43 自述“未部署浏览器光流”；
- 所以“王杰负责运行时”这块是**缺口**：灰度帧、关键点区域、坐标变换、有效点过滤、相似变换/重置都还没有运行时代码；
- 图解明确“先离线短片验证，收益明确再移到独立 Worker”，这与 PR43“A1 为离线实验”一致，不应在 20 日前硬上实时。

### 7.3 A0–A3 与 PR43 E0–E4 的对应

| 图解 | 含义 | PR43 里最接近的 |
| --- | --- | --- |
| A0 | 现有基线（形变系数 + 参考/事件） | E0（ONNX）或规则版 |
| A1 | 原始 LK 位移 | E1（LK） |
| A2 | 补偿 LK（参考点拟合 + 质量检查） | E4（补偿位移） |
| A3 | 融合（方向/协同时差/起始次数 + 说话衰减） | E3（协同/时差，A1） |

两边命名和特征不完全一致，**不能直接拼表**；要统一成 A0–A3 一套，并在图/表里注明差异。

### 7.4 时间表（原文）

| 日期 | 我 |
| --- | --- |
| 12.17 晚 | 看补偿能否减少误报，决定是否联调 |
| 12.18 | 盲标 + A0–A3 同片对照 |
| 12.19 | Windows/macOS 各跑正常/低光/关镜/断网/插话 |
| 12.20 | 冻结版本：提交号、配置、样本清单、命令、结果、局限 |

### 7.5 我现在缺的

1. 运行时灰度帧/关键点区域的入口（现有 startVision 只给 blendshape/landmarks，没给灰度图）；
2. 有效点过滤与相似变换的**运行时代码**（Python 侧已有类似逻辑，不能直接复用）；
3. 四段最小回放素材（静止/只头动/只嘴角/同时）——需要真人录制；
4. 前后位移图与帧率/耗时记录（工具可先做）。

### 7.6 要补问郭的两条

8. 运行时 LK 是否由我实现、你只提供离线 A0–A3 与事件算法？还是你希望运行时也复用你的 Python 逻辑（浏览器不可用）？
9. A0–A3 与 E0–E4 怎么统一命名？验收表用哪套？能否把你已有的逐片结果按 A0–A3 重排一版？

## 8. 2026-12-19 更新（PR43 文档提交 75eba4e）

- 郭新增 members/guoziyi/logs/pr43-session-checklist.csv 与 handoff；**只改文档，代码与 7e3213 相同**；
- 75eba4e 的远程 contract、ision-node 均 success；我的 APPROVED review 仍有效；
- 唯一 review 阻塞：XiaoBaner 2026-12-17 的 CHANGES_REQUESTED，需 owner 在 75eba4e 上 dismiss/approve；
- 合并后验收清单：members/wangjie/plans/2026-12-19-pr43-postmerge-checklist.md（默认关闭/丢脸/低质/讲话/双路径/协议/构建/回归/真机）。
