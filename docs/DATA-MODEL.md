# 知微 3.1 数据模型

## 存储布局

```
<dataDir>/
  memories.json                 兼容投影（旧经典界面读写）
  config.json                   v3.enabled / dataDir / 策略
  observation-queue.json        自动观察短句缓冲（本地）
  v3/
    management.sqlite           空间、roots、会话绑定、设置、migration_log
    spaces/<spaceId>.sqlite     每空间独立库（含 FTS5）
    backup/*.pre-v2-*.sqlite    升级前快照 + .report.json
    upgrade-v31-report.json     最近一次升级报告
```

## 每空间表（3.1 / schema v2）

- `entries`：现行与历史记忆；payload 内新增 `subjectKey / decisionState / intakeKind / recordPolicy / supersedesByDecision`；`intake` 保存决策分类、上下文、隐私过滤后的原话、合并次数、会话。
- `nodes`：知识对象；自动节点带 `origin:'auto'`、`autoKey`、`status:'inferred'|'active'`、`structureState`、`evidence[]`、`locked/manual*`、版本。AI 推断不进入 `entry.nodeIds`，仅在其 `relatedMemoryIds` 表示归类；用户确认/手工关联才写入两端。
- `relations`：带状态的带类型关系；`evidenceDetails`/`verifiedReferences` 保存可复核依据；`decidedAt/decidedEvidenceHash` 支持「拒绝且无新证据不重复出现」；`origin` 区分用户与 AI。
- `records`：collections / frames / proposals / recalls（经典桥重建）。
- `artifacts`（新增）：v3 原生对象。常用 kind：`organization.run`(id=last，含 runId)、`organization.undo`、`relations.report`、`mental.changes`、`learning.changes`、`learning.git`。
- `knowledge_events`（新增）：真实知识事件：`entry_added/updated/replaced/retired/deleted`、`relation_confirmed/rejected/auto_confirmed`、`conflict_detected`、`system_added/updated`、`structure_built/accepted`、`cognition_updated`、`work_*`、`files_changed`、`learning_completed`。时间轴首次访问从真实 `createdAt/versions/decidedAt/...` 幂等派生基线，不补造。
- `documents/document_chunks/chunk_fts`：来源、Hash、分块与行/工作表定位；学习任务表 `learning_jobs` 的 `payload.phases` 保存七阶段。
- `mental_models/mental_model_versions`：14 个项目问题 + 系统页；`payload.sections` 保存每节指纹、内容、依据、人工覆盖与时间；`payload.unverified/comparison/implementationGaps` 支撑真实性与对照展示。
- `work_states/work_state_history`：六状态、当前目标/进度/已确认/待解决/下一步/资料/会话，快照历史。
- `ingestion_queue`：被动观察持久队列。

## 数据升级

- schema v1→v2 为纯加法：新增两表，不重写旧表行。
- `SpaceDb` 首次打开旧库：`VACUUM INTO` 备份 → 建新表 → 写 `schemaVersion=2` → 对比 entries/nodes/relations/documents/mental_models/work_states/records 行数并做 `PRAGMA integrity_check`；不一致会关闭并恢复备份后抛错。
- 回滚会再次校验备份 integrity，清理 `-wal/-shm` 后恢复。回滚前必须停止 DSH。

## 空间与隐私

- 空间种类：project / plugin_dev / private / global / temp。
- 解析优先级：显式 spaceId → 会话绑定 → roots 最长前缀 → temp；私人/通用不因 cwd 自动命中。
- 所有新模块只通过 `store.spaceDb(currentSpaceId)` 访问，不提供跨空间查询。
