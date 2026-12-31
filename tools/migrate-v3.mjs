#!/usr/bin/env node
// 知微 3.0 迁移工具：默认预览（临时目录），显式 --apply 才写入目标数据目录。
import { readFile, writeFile, mkdir, copyFile, stat } from 'node:fs/promises'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { openV3Store, checksumJson } from '../lib/v3/storage.js'

function argsOf(argv) {
  const out = { source: '', dataDir: '', apply: false, activate: false, report: '' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--source') out.source = argv[++i]
    else if (a === '--data-dir') out.dataDir = argv[++i]
    else if (a === '--apply') out.apply = true
    else if (a === '--activate') out.activate = true
    else if (a === '--report') out.report = argv[++i]
    else if (a === '--help' || a === '-h') out.help = true
  }
  return out
}

function v7ToV8Shape(state) {
  const now = new Date().toISOString()
  const projects = (state.projects || []).map((p) => ({ ...p, roots: Array.isArray(p.roots) ? p.roots : [] }))
  const entries = (state.entries || []).map((entry) => {
    if (Number(state.version) >= 8 || !['pending', 'review'].includes(entry.status)) return entry
    return {
      ...entry,
      status: 'inbox',
      expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      intake: { ...(entry.intake || {}), origin: 'legacy', basis: 'unknown', kind: 'durable', legacyStatus: entry.status, hits: 1, sessionIds: [] }
    }
  })
  return { ...state, version: 8, projects, entries }
}

export async function migrateV3({ source, dataDir, apply = false, activate = false }) {
  if (!source || !existsSync(source)) throw new Error('source memories.json not found: ' + source)
  const raw = await readFile(source, 'utf8')
  const parsed = JSON.parse(raw)
  const state = v7ToV8Shape(parsed)
  const sourceChecksum = checksumJson(parsed)
  const targetDir = dataDir ? path.resolve(dataDir) : ''
  const workDir = apply && targetDir ? targetDir : mkdtempSync(path.join(tmpdir(), 'zhiwei-v3-migrate-'))
  if (targetDir) await mkdir(targetDir, { recursive: true })
  if (apply && targetDir) {
    const backupDir = path.join(targetDir, 'v3', 'backup')
    await mkdir(backupDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    await copyFile(source, path.join(backupDir, 'memories-' + stamp + '.json'))
    const cfg = path.join(targetDir, 'config.json')
    if (existsSync(cfg)) await copyFile(cfg, path.join(backupDir, 'config-' + stamp + '.json'))
  }
  const store = openV3Store({ dataDir: workDir })
  const imported = store.importLegacyState(state)
  const expectedEntries = state.entries.length
  const spacesWithEntries = new Set(state.projects.map((p) => p.id))
  let exportedEntries = 0
  let exportedNodes = 0
  let exportedRelations = 0
  const missingIds = []
  const exportedIds = new Set()
  const sourceEntryIds = new Set(state.entries.map((e) => e.id))
  for (const project of state.projects) {
    const exported = store.exportSpaceState(project.id)
    exportedEntries += exported.entries.length
    exportedNodes += exported.nodes.length
    exportedRelations += exported.relations.length
    for (const entry of exported.entries) {
      exportedIds.add(entry.id)
      if (!sourceEntryIds.has(entry.id)) missingIds.push('unexpected:' + entry.id)
    }
  }
  for (const id of sourceEntryIds) if (!exportedIds.has(id)) missingIds.push('missing:' + id)
  const originalIds = state.entries.map((e) => e.id).sort()
  const roundtripIds = [...exportedIds].sort()
  const idsEqual = JSON.stringify(originalIds) === JSON.stringify(roundtripIds)
  const countsMatch = exportedEntries === expectedEntries && exportedNodes === state.nodes.length && exportedRelations === state.relations.length
  const report = {
    tool: 'migrate-v3', source, targetDir: workDir, applied: Boolean(apply), sourceVersion: parsed.version,
    sourceChecksum, sourceEntries: state.entries.length, exportedEntries,
    sourceNodes: (state.nodes || []).length, exportedNodes,
    sourceRelations: (state.relations || []).length, exportedRelations,
    countsMatch, idsEqual, missingIds: missingIds.slice(0, 20),
    spaces: store.listSpaces().map((s) => ({ id: s.id, name: s.name, kind: s.kind, roots: s.roots, stats: store.spaceDb(s.id).stats() })),
    importedCounts: imported.counts,
    backupDir: apply ? path.join(targetDir, 'v3', 'backup') : '',
    activated: Boolean(apply && activate && countsMatch && idsEqual)
  }
  store.close()
  if (apply && targetDir) {
    const cfgFile = path.join(targetDir, 'config.json')
    let cfg = {}
    try { cfg = JSON.parse(await readFile(cfgFile, 'utf8')) } catch {}
    if (countsMatch && idsEqual) {
      await writeFile(path.join(targetDir, 'v3', 'migration-report.json'), JSON.stringify(report, null, 2), 'utf8')
      if (activate) {
        const nextCfg = { ...cfg, storage: { ...(cfg.storage || {}), driver: 'sqlite' }, v3: { ...(cfg.v3 || {}), enabled: true, dataDir: targetDir, schemaVersion: 1 } }
        await writeFile(cfgFile, JSON.stringify(nextCfg, null, 2), 'utf8')
      }
    } else {
      report.configUpdated = false
    }
  }
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = argsOf(process.argv.slice(2))
  if (args.help || !args.source) {
    console.log('用法: node tools/migrate-v3.mjs --source <memories.json> [--data-dir <目标目录>] [--apply] [--activate] [--report <json>]')
    process.exit(args.help ? 0 : 1)
  }
  const report = await migrateV3({ source: args.source, dataDir: args.dataDir, apply: args.apply, activate: args.activate })
  if (args.report) await writeFile(args.report, JSON.stringify(report, null, 2), 'utf8')
  console.log(JSON.stringify(report, null, 2))
  if (!report.countsMatch || !report.idsEqual) process.exit(1)
}
