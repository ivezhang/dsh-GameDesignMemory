# 知微 3.1.0 架构说明

## 1. 分层

- `index.js`：DSH 插件入口。保留经典 2.14 功能与 HTTP 准入；在 `v3.enabled` 时动态加载 `lib/v3/runtime.js`，把 `v3.*` 动作路由到 V3Runtime；实现 `absorbV3Runtime` 兼容投影；自动观察在 v3 启用时改走本地被动学习通道（保留全部短句与最近上下文，不再要求累计 80 字）。
- `client.js`：宿主面板与 `V3WorkbenchHost` iframe；经典面板只作为回退入口。
- `lib/v3/runtime.js`：统一门面。聚合空间、条目、关系、项目大脑、工作、学习、召回、组织、洞察动作，并负责事件记录、派生刷新、后台学习完成回写。
- `lib/v3/storage.js`：每个空间独立 SQLite，管理库保存空间/会话绑定/设置/迁移日志。schema v2 新表：`artifacts`（v3 原生对象，避免被旧 `records` 桥清空）与 `knowledge_events`（真实事件时间轴）；升级前自动备份、迁移前后计数校验、失败恢复。
- `lib/v3/organization.js`：自动结构（领域门槛≥2、集合≥2、高信号标签≥2；无效/生成/脚手架标签不建对象）、关系整理与批量决策、三级分诊、可撤销栈（最多 10）。
- `lib/v3/learning.js`：三模式、七阶段、增量扫描与配置字段差异、Git 增量、系统定向、预算/断点、后台 job 结构；XLSX 抽样；排除敏感/构建/生成元数据。
- `lib/v3/passive.js`：短句决策语义分类、指代恢复、同主题键、隐私过滤；ObservationQueue 持久化。
- `lib/v3/cognition.js`：六状态工作、自动合并、续接、`inferWorkSuggestion`/`applyWorkConversation`、完成后压缩。
- `lib/v3/mental.js`：章节指纹增量、人工修订/锁定保护、认知变化 artifact、事实/确认/未验证标签、设计-实现对照。
- `lib/v3/recall.js`：任务策略、三代分层展开、显式反馈衰减加权、按需展开、已确认关系扩展。
- `lib/v3/insight.js`：确定性项目问答、时间轴基线（只由真实时间戳派生）、发现（path/orphans/blindspots/hotspots）、系统上下文/策划案骨架/交接。
- `lib/v3/workbench/`：原生无构建工作台；`galaxy.js/.css` 为独立 Canvas 3D 星系组件；`app.js` 负责三模式地图、统一输入、系统级操作、学习向导、分诊与认知变化展示。

## 2. 双写桥的关键修复

经典状态持久化 `save()` 会调用 `replaceLegacyState(state)`，此前 `normalizeKnowledgeNode`、`normalizeEntry`、`normalizeIntake`、`normalizeRelation` 白名单会丢掉 3.1 新字段并截断大节点/大空间。3.1 已：

- 保留节点的 `structureState/inferred/autoKey/locked/manualTitle/manualParent/manualMembers/evidence/lastBuiltAt/acceptedAt/archived*`；
- 保留条目的 `subjectKey/decisionState/intakeKind/recordPolicy/supersededByDecision/supersedes` 与 intake 决策字段；
- 保留关系的 `origin/validFrom/validTo/decidedAt/decidedEvidenceHash/evidenceDetails/verifiedReferences/autoConfirm*/dedupe*/theme/importantReason/reopened*`；
- 放宽经典上限：条目 20000、知识对象 4000、节点成员 20000、集合成员 20000、关系 50000、提案 1000，避免 10k 规模被静默截断。

## 3. 自动观察 v3 通道

`session/event` 逐条累积 user/assistant 原始文本到 slot 的 `v3Pending` 与最近 `v3Context`（落盘到本地 observation-queue），在 turn/end 后延迟约 3.5 秒本地处理，失败保留并退避重试。按「会话绑定 → 项目 id → cwd 最长前缀」解析空间；不匹配任何项目不写 temp。每轮调用 `v3.passive.extract` 与 `v3.work.auto`，随后回写兼容投影。旧版模型分诊在 v3 启用时不再重复运行。

## 4. 数据访问与安全

所有读写经 `store.spaceDb(spaceId)`；洞察、组织、学习、工作、召回模块只拿当前空间 db。项目资料不外发；HTTP 保留 owner 准入、同源和 JSON 校验，静态白名单只提供 `index.html/app.js/style.css/galaxy.js/galaxy.css`。

## 5. 3D 星系

Canvas + 透视投影，无 WebGL/外部库。`window.ZhiweiGalaxy.model(data)` 投影当前/回放时刻星图：用户确认归属优先，其次推断结构深层子系统（优先于宽泛领域系统），再集合、领域临时分组、未归类；每条现行记忆只归一个星团。时间轴事件来自 `knowledge_events` 与真实版本时间戳；10000 条时以真实总数 + 采样代表绘制 + 目录/搜索全量可达。

## 6. 升级与回滚

`tools/upgrade-v31.mjs`：默认只读预览；`--apply` 打开存储并执行升级；回滚验证备份完整性后恢复。运行目录被清成 3.1.0 最新内容，不带旧版文档/原型/发布包。
