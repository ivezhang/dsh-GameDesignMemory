# 知微 3.1.0 升级与回滚

## 变更范围

- 产品版本：3.0.0 / 3.1.0（本次唯一发布 3.1.0）；schema v1 → v2（加法）。
- 新表：`artifacts`、`knowledge_events`。旧表结构与数据保留。
- 修复经典 JSON 双写桥对 3.1 新字段与超过 400 条节点成员/4000 条空间数据的截断。
- 运行目录改成 3.1.0 最新文件集；旧版文档、原型、旧更新包不再保留。

## 自动升级

启动新版本后，任一空间库首次打开时会自动：

1. `VACUUM INTO` 生成 `v3/backup/<space>.pre-v2-<时间戳>.sqlite`；
2. 建新表并写 `meta.schemaVersion=2`；
3. 校验旧表行数与 `PRAGMA integrity_check`，写入 `<备份>.report.json`；
4. 失败自动关闭连接、恢复备份并抛出错误。

## 主动升级 / 回滚工具

```powershell
cd dsh-GameDesignMemory
# 只读预览（不写库）
node tools/upgrade-v31.mjs --data-dir <你的数据目录>
# 执行升级（所有空间 + 生成 v3/upgrade-v31-report.json）
node tools/upgrade-v31.mjs --data-dir <你的数据目录> --apply
# 仅预览回滚
node tools/upgrade-v31.mjs --data-dir <你的数据目录> --rollback
# 回滚（请先停止 DSH）
node tools/upgrade-v31.mjs --data-dir <你的数据目录> --rollback --apply
```

回滚恢复最新 `*.pre-v2-*.sqlite` 到对应空间文件，删除 `-wal/-shm`；不会删除备份。回滚后需使用旧版插件程序并重启 DSH。旧版程序不识别 3.1 新字段，但 v1 快照已还原。

## 升级报告

升级完成后报告写入 `<你的数据目录>/v3/upgrade-v31-report.json`，包含各空间迁移前后计数、备份路径、完整性校验与回滚命令。具体业务数据只保存在本机，不随仓库分发。
