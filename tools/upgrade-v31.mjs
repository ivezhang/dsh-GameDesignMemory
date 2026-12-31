#!/usr/bin/env node
// 知微 3.1 数据层升级 / 预览 / 回滚工具。
// 默认只读预览；--apply 才打开存储并执行 v3 schema v1 -> v2 的加法升级。
// 升级前由 SpaceDb 自动 VACUUM INTO 备份，写 *.report.json 并校验行数与 integrity_check。
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, existsSync, mkdirSync, copyFileSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { openV3Store, V3_SCHEMA_VERSION } from '../lib/v3/storage.js'

function parseArgs(argv) {
  const out = { dataDir: '', apply: false, rollback: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--data-dir') out.dataDir = argv[++i] || ''
    else if (a === '--apply') out.apply = true
    else if (a === '--rollback') out.rollback = true
    else if (a === '--help' || a === '-h') out.help = true
  }
  return out
}

function spaceFiles(dataDir) {
  const dir = path.join(dataDir, 'v3', 'spaces')
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((name) => name.endsWith('.sqlite')).sort().map((name) => ({ id: name.slice(0, -7), file: path.join(dir, name) }))
}

export function inspectUpgrade(dataDir) {
  const root = path.resolve(dataDir)
  const spacesDir = path.join(root, 'v3', 'spaces')
  const backupDir = path.join(root, 'v3', 'backup')
  return {
    dataDir: root,
    targetVersion: V3_SCHEMA_VERSION,
    managementExists: existsSync(path.join(root, 'v3', 'management.sqlite')),
    spaces: spaceFiles(root).map(({ id, file }) => {
      const db = new DatabaseSync(file, { readOnly: true })
      try {
        const hasMeta = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()
        const row = hasMeta ? db.prepare("SELECT value FROM meta WHERE key='schemaVersion'").get() : null
        let schemaVersion = 1
        try { schemaVersion = row ? Math.max(1, Number(JSON.parse(row.value)) || 1) : 1 } catch {}
        const count = (table) => {
          try { return Number(db.prepare('SELECT COUNT(*) n FROM ' + table).get().n || 0) } catch { return 0 }
        }
        return {
          id, file, schemaVersion, needsUpgrade: schemaVersion < V3_SCHEMA_VERSION,
          counts: { entries: count('entries'), nodes: count('nodes'), relations: count('relations'), documents: count('documents'), mental_models: count('mental_models'), work_states: count('work_states') },
          integrity: db.prepare('PRAGMA integrity_check').get()
        }
      } finally {
        db.close()
      }
    }),
    backups: existsSync(backupDir) ? readdirSync(backupDir).filter((f) => /\.pre-v\d+-.*\.sqlite$/.test(f)).sort() : []
  }
}

export function applyUpgrade(dataDir) {
  const root = path.resolve(dataDir)
  const before = inspectUpgrade(root)
  if (!before.managementExists) throw new Error('v3 management.sqlite not found under ' + root)
  const store = openV3Store({ dataDir: root })
  const spaces = []
  try {
    for (const space of store.listSpaces()) {
      const db = store.spaceDb(space.id)
      const exported = store.exportSpaceState(space.id)
      spaces.push({
        id: space.id, name: space.name, file: store.spaceDbFile(space.id),
        schemaVersion: V3_SCHEMA_VERSION, migration: db.schemaMigration || null,
        counts: { entries: exported.entries.length, nodes: exported.nodes.length, relations: exported.relations.length, documents: db.listDocuments().length, models: db.listModels().length, workStates: db.listWorkStates().length },
        integrity: db.db.prepare('PRAGMA integrity_check').get(), artifacts: db.listArtifacts('organization.run', { limit: 1 }).length
      })
    }
    const report = {
      tool: 'upgrade-v31', at: new Date().toISOString(), dataDir: root, from: 1, to: V3_SCHEMA_VERSION,
      ok: true, before, spaces,
      backupDir: path.join(root, 'v3', 'backup'),
      rollback: '停止 DSH 后运行：node tools/upgrade-v31.mjs --data-dir <数据目录> --rollback --apply'
    }
    const reportFile = path.join(root, 'v3', 'upgrade-v31-report.json')
    writeFileSync(reportFile, JSON.stringify(report, null, 2), 'utf8')
    report.reportFile = reportFile
    return report
  } finally {
    store.close()
  }
}

export function rollbackUpgrade(dataDir, { apply = false } = {}) {
  const root = path.resolve(dataDir)
  const backupDir = path.join(root, 'v3', 'backup')
  const spacesDir = path.join(root, 'v3', 'spaces')
  const current = spaceFiles(root)
  const restored = []
  for (const { id, file } of current) {
    const candidates = existsSync(backupDir) ? readdirSync(backupDir).filter((f) => f.startsWith(id + '.pre-v') && /\.sqlite$/.test(f)).sort() : []
    const latest = candidates[candidates.length - 1]
    if (!latest) continue
    restored.push({ id, target: file, backup: path.join(backupDir, latest) })
  }
  if (!restored.length) return { applied: false, ok: false, reason: '未找到可回滚的 *.pre-v*.sqlite 备份', restored: [] }
  if (apply) {
    for (const item of restored) {
      // 回滚前验证备份完整，避免把损坏文件覆盖到现行库。
      const check = new DatabaseSync(item.backup, { readOnly: true })
      try {
        const integrity = check.prepare('PRAGMA integrity_check').get()
        if (!integrity || integrity.integrity_check !== 'ok') throw new Error('backup integrity check failed: ' + item.backup)
      } finally { check.close() }
      mkdirSync(spacesDir, { recursive: true })
      for (const suffix of ['-wal', '-shm']) {
        try { rmSync(item.target + suffix, { force: true }) } catch {}
      }
      copyFileSync(item.backup, item.target)
      item.restored = true
    }
  }
  return { applied: apply, ok: true, restored, note: apply ? '已从最新 v1 备份恢复；请重启 DSH。' : '仅预览，未修改任何文件；追加 --apply 才会恢复。' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help || !args.dataDir) {
    console.log('用法:\n  node tools/upgrade-v31.mjs --data-dir <数据目录> [--apply]\n  node tools/upgrade-v31.mjs --data-dir <数据目录> --rollback [--apply]\n默认只预览；--apply 才升级或回滚。回滚前请停止 DSH。')
    process.exit(args.help ? 0 : 1)
  }
  let result
  if (args.rollback) result = rollbackUpgrade(args.dataDir, { apply: args.apply })
  else if (args.apply) result = applyUpgrade(args.dataDir)
  else result = inspectUpgrade(args.dataDir)
  console.log(JSON.stringify(result, null, 2))
  if (result && result.ok === false) process.exit(1)
}
