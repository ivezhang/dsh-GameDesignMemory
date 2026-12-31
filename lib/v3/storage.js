// 知微 3.0：管理库 + 每空间独立 SQLite 数据库。
// 隔离边界在数据访问层：SpaceDb 只接收自己的 spaceId 与自己的 SQLite 文件，不存在跨空间查询入口。

import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, existsSync, realpathSync, copyFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { indexText, tokenize, ftsQuery } from './text.js'

export const V3_SCHEMA_VERSION = 2
export const BUILTIN_SPACES = [
  { id: 'plugin_dev', name: '知微插件开发', kind: 'plugin_dev', color: 'violet', description: '知微自身的开发、设计与发布资料' },
  { id: 'private', name: '私人空间', kind: 'private', color: 'rose', description: '默认不参与任何工作项目召回' },
  { id: 'global', name: '通用偏好', kind: 'global', color: 'amber', description: '只存用户明确允许跨项目共享的偏好' },
  { id: 'temp', name: '临时会话', kind: 'temp', color: 'slate', description: '无法识别项目或无记忆会话的隔离区，默认不自动记录' }
]

const BUILTIN_IDS = new Set(BUILTIN_SPACES.map((s) => s.id))

function nowIso() {
  return new Date().toISOString()
}

function safeId(value) {
  return String(value || 'space').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'space'
}

function json(value) {
  return JSON.stringify(value == null ? null : value)
}

function parse(value, fallback = null) {
  try {
    return value == null ? fallback : JSON.parse(value)
  } catch {
    return fallback
  }
}

function canonicalPath(value) {
  if (!value || !path.isAbsolute(String(value))) return ''
  let p = path.resolve(String(value))
  try {
    if (existsSync(p)) p = realpathSync.native(p)
  } catch {
    // junction / 权限问题时保留解析后的路径
  }
  const root = path.parse(p).root
  p = p === root ? root : p.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? p.toLowerCase() : p
}

function pathInside(child, root) {
  if (!child || !root) return false
  if (child === root) return true
  const sep = path.sep
  return child.startsWith(root + sep) || (root.endsWith(sep) && child.startsWith(root))
}

export function spaceForCwd(spaces, cwd) {
  const target = canonicalPath(cwd)
  if (!target) return null
  let best = null
  let bestLength = -1
  for (const space of spaces) {
    if (!space || !['project', 'plugin_dev'].includes(space.kind)) continue
    for (const raw of space.roots || []) {
      const root = canonicalPath(raw)
      if (!root) continue
      if (pathInside(target, root) && root.length > bestLength) {
        best = space
        bestLength = root.length
      }
    }
  }
  return best
}

const SPACE_SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  type TEXT NOT NULL,
  protection TEXT NOT NULL DEFAULT 'normal',
  scope TEXT NOT NULL DEFAULT 'project',
  project_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  brief TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  deep TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  domains_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  observed_at TEXT NOT NULL DEFAULT '',
  last_verified_at TEXT NOT NULL DEFAULT '',
  source_version TEXT NOT NULL DEFAULT '',
  supersedes TEXT NOT NULL DEFAULT '',
  superseded_by TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 0.5,
  importance REAL NOT NULL DEFAULT 0.5,
  pinned INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entries_status ON entries(status);
CREATE INDEX IF NOT EXISTS idx_entries_updated ON entries(updated_at);
CREATE VIRTUAL TABLE IF NOT EXISTS entry_fts USING fts5(entry_id UNINDEXED, text, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  node_type TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  title TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS relations (
  id TEXT PRIMARY KEY,
  source_type TEXT NOT NULL DEFAULT 'memory',
  source_id TEXT NOT NULL DEFAULT '',
  target_type TEXT NOT NULL DEFAULT 'memory',
  target_id TEXT NOT NULL DEFAULT '',
  relation_type TEXT NOT NULL DEFAULT 'references',
  status TEXT NOT NULL DEFAULT 'suggested',
  confidence REAL NOT NULL DEFAULT 0.5,
  valid_from TEXT NOT NULL DEFAULT '',
  valid_to TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relations_status ON relations(status);
CREATE INDEX IF NOT EXISTS idx_relations_source ON relations(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_relations_target ON relations(target_type, target_id);
CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, payload_json TEXT NOT NULL, PRIMARY KEY(kind, id));
CREATE TABLE IF NOT EXISTS lexicon (term TEXT NOT NULL, alias TEXT NOT NULL, weight REAL NOT NULL DEFAULT 1, PRIMARY KEY(term, alias));
CREATE TABLE IF NOT EXISTS recall_signals (
  id TEXT PRIMARY KEY, entry_id TEXT NOT NULL, signal TEXT NOT NULL, query TEXT NOT NULL DEFAULT '',
  task TEXT NOT NULL DEFAULT '', session_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY, path TEXT NOT NULL, rel_path TEXT NOT NULL DEFAULT '', ext TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '', size INTEGER NOT NULL DEFAULT 0, mtime_ms INTEGER NOT NULL DEFAULT 0,
  system TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ready', parse_error TEXT NOT NULL DEFAULT '',
  index_version INTEGER NOT NULL DEFAULT 1, git_commit TEXT NOT NULL DEFAULT '', last_learned_at TEXT NOT NULL DEFAULT '',
  source_version TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_path ON documents(path);
CREATE TABLE IF NOT EXISTS document_chunks (
  id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, ordinal INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'text', locator TEXT NOT NULL DEFAULT '',
  system TEXT NOT NULL DEFAULT '', valid_to TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks(doc_id);
CREATE VIRTUAL TABLE IF NOT EXISTS chunk_fts USING fts5(chunk_id UNINDEXED, doc_id UNINDEXED, text, tokenize='unicode61');
CREATE TABLE IF NOT EXISTS learning_jobs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL DEFAULT 'learn_project', status TEXT NOT NULL DEFAULT 'pending',
  root TEXT NOT NULL DEFAULT '', cursor INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  processed INTEGER NOT NULL DEFAULT 0, changed INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
  model_calls INTEGER NOT NULL DEFAULT 0, tokens_used INTEGER NOT NULL DEFAULT 0, checkpoint_json TEXT NOT NULL DEFAULT '{}',
  error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '',
  finished_at TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS mental_models (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'project', target_id TEXT NOT NULL DEFAULT '', question TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', locked INTEGER NOT NULL DEFAULT 0,
  coverage REAL NOT NULL DEFAULT 0, evidence_ids_json TEXT NOT NULL DEFAULT '[]', evidence_count INTEGER NOT NULL DEFAULT 0,
  gaps_json TEXT NOT NULL DEFAULT '[]', conflicts_json TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', last_verified_at TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS mental_model_versions (
  id TEXT PRIMARY KEY, model_id TEXT NOT NULL, version INTEGER NOT NULL, answer TEXT NOT NULL,
  evidence_ids_json TEXT NOT NULL DEFAULT '[]', gaps_json TEXT NOT NULL DEFAULT '[]', conflicts_json TEXT NOT NULL DEFAULT '[]',
  reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_states (
  id TEXT PRIMARY KEY, task_key TEXT NOT NULL DEFAULT 'current', state_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  session_id TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_state_history (
  id TEXT PRIMARY KEY, state_id TEXT NOT NULL, state_json TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ingestion_queue (
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'queued',
  idempotency_key TEXT NOT NULL, raw_text TEXT NOT NULL DEFAULT '', payload_json TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0, lease_until TEXT NOT NULL DEFAULT '', next_attempt_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ingestion_idem ON ingestion_queue(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_ingestion_status ON ingestion_queue(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS artifacts (
  kind TEXT NOT NULL, id TEXT NOT NULL, payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(kind, id)
);
CREATE INDEX IF NOT EXISTS idx_artifacts_kind ON artifacts(kind, updated_at);
CREATE TABLE IF NOT EXISTS knowledge_events (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, at TEXT NOT NULL, system TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '', ref_type TEXT NOT NULL DEFAULT '',
  ref_id TEXT NOT NULL DEFAULT '', detail_json TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_knowledge_events_at ON knowledge_events(at);
CREATE INDEX IF NOT EXISTS idx_knowledge_events_kind ON knowledge_events(kind);
`

class SpaceDb {
  constructor(spaceId, file) {
    this.spaceId = spaceId
    this.file = file
    mkdirSync(path.dirname(file), { recursive: true })
    const existed = existsSync(file)
    this.db = new DatabaseSync(file)
    let previousVersion = existed ? 1 : V3_SCHEMA_VERSION
    if (existed) {
      try {
        const hasMeta = this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='meta'").get()
        const row = hasMeta ? this.db.prepare("SELECT value FROM meta WHERE key='schemaVersion'").get() : null
        if (row) previousVersion = Math.max(1, Number(parse(row.value, 1)) || 1)
      } catch {
        previousVersion = 1
      }
    }
    const migrating = existed && previousVersion < V3_SCHEMA_VERSION
    let backupFile = ''
    let before = null
    if (migrating) {
      const backupDir = path.join(path.dirname(file), '..', 'backup')
      mkdirSync(backupDir, { recursive: true })
      const stamp = nowIso().replace(/[:.]/g, '-')
      backupFile = path.join(backupDir, safeId(spaceId) + '.pre-v' + V3_SCHEMA_VERSION + '-' + stamp + '.sqlite')
      try {
        before = this._schemaCounts()
        const target = backupFile.replace(/\\/g, '/').replace(/'/g, "''")
        this.db.exec("VACUUM INTO '" + target + "'")
      } catch (error) {
        this.db.close()
        throw new Error('v3 schema backup failed before migration: ' + (error && error.message ? error.message : error))
      }
    }
    try {
      this.db.exec(SPACE_SCHEMA)
      this.db.prepare("INSERT INTO meta(key,value) VALUES ('schemaVersion',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(json(V3_SCHEMA_VERSION))
      if (migrating) {
        const after = this._schemaCounts()
        for (const key of Object.keys(before || {})) {
          if (Number(after[key]) !== Number(before[key])) throw new Error('migration count mismatch: ' + key + ' ' + before[key] + ' -> ' + after[key])
        }
        const report = { spaceId, from: previousVersion, to: V3_SCHEMA_VERSION, at: nowIso(), backupFile, before, after, ok: true, integrity: this.db.prepare('PRAGMA integrity_check').get() }
        writeFileSync(backupFile + '.report.json', JSON.stringify(report, null, 2), 'utf8')
        this.schemaMigration = report
      }
    } catch (error) {
      // 自动回到升级前快照，避免半迁移数据库继续服务。
      try { this.db.close() } catch {}
      if (migrating && backupFile && existsSync(backupFile)) {
        for (const suffix of ['-wal', '-shm']) {
          try { rmSync(file + suffix, { force: true }) } catch {}
        }
        copyFileSync(backupFile, file)
      }
      throw new Error('v3 schema migration failed and was rolled back: ' + (error && error.message ? error.message : error))
    }
  }

  _schemaCounts() {
    const count = (table) => {
      try { return Number(this.db.prepare('SELECT COUNT(*) n FROM ' + table).get().n || 0) } catch { return 0 }
    }
    return { entries: count('entries'), nodes: count('nodes'), relations: count('relations'), documents: count('documents'), mental_models: count('mental_models'), work_states: count('work_states'), records: count('records') }
  }

  close() {
    try { this.db.close() } catch {}
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      try { this.db.exec('ROLLBACK') } catch {}
      throw error
    }
  }

  putMeta(key, value) {
    this.db.prepare('INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, json(value))
  }

  getMeta(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM meta WHERE key=?').get(key)
    return row ? parse(row.value, fallback) : fallback
  }

  _entryRow(entry, spaceId) {
    const e = entry || {}
    const status = e.status || 'draft'
    const validFrom = e.validFrom || e.createdAt || nowIso()
    const terminal = ['archived', 'deprecated'].includes(status) || e.supersededBy
    const validTo = e.validTo !== undefined ? e.validTo : terminal ? (e.updatedAt || validFrom) : ''
    const payload = {
      ...e,
      status,
      validFrom,
      validTo,
      observedAt: e.observedAt || e.updatedAt || e.createdAt || validFrom,
      lastVerifiedAt: e.lastVerifiedAt || (status === 'active' ? (e.updatedAt || validFrom) : ''),
      sourceVersion: e.sourceVersion || e.source_version || '',
      spaceId: spaceId
    }
    return {
      payload,
      params: [
        payload.id || ('mem_' + createHash('sha1').update(JSON.stringify(payload)).digest('hex').slice(0, 12)),
        status,
        payload.type || 'rule',
        payload.protectionLevel || 'normal',
        payload.scope || 'project',
        payload.projectId || spaceId,
        payload.title || '',
        payload.brief || '',
        payload.content || '',
        payload.deep || '',
        json(payload.tags || []),
        json(payload.domains || []),
        payload.createdAt || validFrom,
        payload.updatedAt || validFrom,
        validFrom,
        validTo,
        payload.observedAt,
        payload.lastVerifiedAt,
        payload.sourceVersion,
        typeof payload.supersedes === 'string' ? payload.supersedes : json(payload.supersedes || ''),
        typeof payload.supersededBy === 'string' ? payload.supersededBy : '',
        Number.isFinite(Number(payload.confidence)) ? Number(payload.confidence) : 0.5,
        Number.isFinite(Number(payload.importance)) ? Number(payload.importance) : 0.5,
        payload.pinned ? 1 : 0,
        json(payload)
      ]
    }
  }

  putEntry(entry, { rebuildFts = true } = {}) {
    const row = this._entryRow(entry, this.spaceId)
    const p = row.params
    this.db.prepare(`
      INSERT INTO entries(id,status,type,protection,scope,project_id,title,brief,content,deep,tags_json,domains_json,created_at,updated_at,valid_from,valid_to,observed_at,last_verified_at,source_version,supersedes,superseded_by,confidence,importance,pinned,payload_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET
        status=excluded.status,type=excluded.type,protection=excluded.protection,scope=excluded.scope,project_id=excluded.project_id,
        title=excluded.title,brief=excluded.brief,content=excluded.content,deep=excluded.deep,tags_json=excluded.tags_json,domains_json=excluded.domains_json,
        created_at=excluded.created_at,updated_at=excluded.updated_at,valid_from=excluded.valid_from,valid_to=excluded.valid_to,
        observed_at=excluded.observed_at,last_verified_at=excluded.last_verified_at,source_version=excluded.source_version,
        supersedes=excluded.supersedes,superseded_by=excluded.superseded_by,confidence=excluded.confidence,importance=excluded.importance,
        pinned=excluded.pinned,payload_json=excluded.payload_json
    `).run(...p)
    if (rebuildFts) {
      this.db.prepare('DELETE FROM entry_fts WHERE entry_id=?').run(p[0])
      this.db.prepare('INSERT INTO entry_fts(entry_id,text) VALUES (?,?)').run(p[0], this._indexTextFor(row.payload))
    }
    return row.payload
  }

  _indexTextFor(entry) {
    return indexText(entry.title, entry.brief, entry.content, entry.deep, entry.tags || [], entry.domains || [], entry.type || '', entry.sourceVersion || '')
  }

  reindexEntry(id) {
    const entry = this.getEntry(id)
    if (!entry) return
    this.db.prepare('DELETE FROM entry_fts WHERE entry_id=?').run(id)
    this.db.prepare('INSERT INTO entry_fts(entry_id,text) VALUES (?,?)').run(id, this._indexTextFor(entry))
  }

  getEntry(id) {
    const row = this.db.prepare('SELECT payload_json FROM entries WHERE id=?').get(String(id))
    return row ? parse(row.payload_json) : null
  }

  listEntries({ includeInactive = true } = {}) {
    const rows = this.db.prepare('SELECT payload_json FROM entries ORDER BY updated_at DESC').all()
    const list = rows.map((r) => parse(r.payload_json)).filter(Boolean)
    return includeInactive ? list : list.filter((e) => e.status === 'active')
  }

  deleteEntry(id) {
    this.db.prepare('DELETE FROM entries WHERE id=?').run(String(id))
    this.db.prepare('DELETE FROM entry_fts WHERE entry_id=?').run(String(id))
  }

  ftsSearch(query, { limit = 50, includeInactive = false, now = nowIso(), extraTerms = [] } = {}) {
    const match = ftsQuery(query, extraTerms)
    if (!match) return []
    const today = String(now)
    const rows = this.db.prepare(`
      SELECT f.entry_id AS entry_id, bm25(entry_fts) AS score
      FROM entry_fts f JOIN entries e ON e.id = f.entry_id
      WHERE entry_fts MATCH ?
      ORDER BY score ASC LIMIT ?
    `).all(match, Math.max(1, Math.min(200, Number(limit) || 50)))
    const out = []
    for (const row of rows) {
      const entry = this.getEntry(row.entry_id)
      if (!entry) continue
      const active = entry.status === 'active' && (!entry.validTo || entry.validTo > today)
      if (!includeInactive && !active) continue
      out.push({ entry, bm25: Number(row.score) || 0 })
    }
    return out
  }

  putNode(node) {
    const n = node || {}
    this.db.prepare('INSERT INTO nodes(id,node_type,status,title,payload_json) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET node_type=excluded.node_type,status=excluded.status,title=excluded.title,payload_json=excluded.payload_json')
      .run(n.id, n.nodeType || '', n.status || 'active', n.title || '', json(n))
  }

  listNodes() {
    return this.db.prepare('SELECT payload_json FROM nodes').all().map((r) => parse(r.payload_json)).filter(Boolean)
  }

  putRelation(relation) {
    const r = relation || {}
    const payload = { ...r, validFrom: r.validFrom || r.createdAt || nowIso(), validTo: r.validTo || (r.status === 'rejected' ? (r.updatedAt || r.createdAt || nowIso()) : '') }
    this.db.prepare(`INSERT INTO relations(id,source_type,source_id,target_type,target_id,relation_type,status,confidence,valid_from,valid_to,payload_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET source_type=excluded.source_type,source_id=excluded.source_id,target_type=excluded.target_type,target_id=excluded.target_id,relation_type=excluded.relation_type,status=excluded.status,confidence=excluded.confidence,valid_from=excluded.valid_from,valid_to=excluded.valid_to,payload_json=excluded.payload_json`)
      .run(payload.id, payload.sourceType || 'memory', payload.sourceId || '', payload.targetType || 'memory', payload.targetId || '', payload.relationType || 'references', payload.status || 'suggested', Number(payload.confidence) || 0.5, payload.validFrom || '', payload.validTo || '', json(payload))
    return payload
  }

  listRelations({ status, includeAll = true } = {}) {
    const rows = status ? this.db.prepare('SELECT payload_json FROM relations WHERE status=?').all(String(status)) : this.db.prepare('SELECT payload_json FROM relations').all()
    return rows.map((r) => parse(r.payload_json)).filter(Boolean)
  }

  confirmedRelationsOf(id) {
    const rows = this.db.prepare("SELECT payload_json FROM relations WHERE status='confirmed' AND ((source_type='memory' AND source_id=?) OR (target_type='memory' AND target_id=?))").all(String(id), String(id))
    return rows.map((r) => parse(r.payload_json)).filter(Boolean)
  }

  putRecord(kind, record) {
    if (!record || !record.id) return record
    this.db.prepare('INSERT INTO records(kind,id,payload_json) VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET payload_json=excluded.payload_json').run(String(kind), String(record.id), json(record))
    return record
  }

  listRecords(kind) {
    return this.db.prepare('SELECT payload_json FROM records WHERE kind=?').all(String(kind)).map((r) => parse(r.payload_json)).filter(Boolean)
  }

  deleteRecord(kind, id) {
    return this.db.prepare('DELETE FROM records WHERE kind=? AND id=?').run(String(kind), String(id)).changes > 0
  }

  // 3.1 专用对象不放进 records：旧版双写桥会清空 records 再按旧 JSON 重建，
  // 自动结构、整理历史、时间轴事件等 v3 原生数据必须独立持久化。
  putArtifact(kind, record) {
    if (!record || !record.id) return record
    const now = nowIso()
    const existing = this.getArtifact(kind, record.id)
    const createdAt = record.createdAt || (existing && existing.createdAt) || now
    const payload = { ...record, createdAt, updatedAt: record.updatedAt || now }
    this.db.prepare(`INSERT INTO artifacts(kind,id,payload_json,created_at,updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET payload_json=excluded.payload_json,updated_at=excluded.updated_at`).run(String(kind), String(record.id), json(payload), createdAt, payload.updatedAt)
    return payload
  }

  getArtifact(kind, id) {
    const row = this.db.prepare('SELECT payload_json FROM artifacts WHERE kind=? AND id=?').get(String(kind), String(id))
    return row ? parse(row.payload_json) : null
  }

  listArtifacts(kind, { limit = 500 } = {}) {
    return this.db.prepare('SELECT payload_json FROM artifacts WHERE kind=? ORDER BY updated_at DESC LIMIT ?').all(String(kind), Math.max(1, Math.min(10000, Number(limit) || 500))).map((r) => parse(r.payload_json)).filter(Boolean)
  }

  deleteArtifact(kind, id) {
    return this.db.prepare('DELETE FROM artifacts WHERE kind=? AND id=?').run(String(kind), String(id)).changes > 0
  }

  recordKnowledgeEvent(event = {}) {
    const at = event.at || nowIso()
    const id = event.id || ('evt_' + createHash('sha1').update([event.kind || 'change', event.refId || '', at, event.title || '', Math.random()].join('|')).digest('hex').slice(0, 16))
    const detail = event.detail && typeof event.detail === 'object' ? event.detail : {}
    this.db.prepare(`INSERT INTO knowledge_events(id,kind,at,system,title,summary,ref_type,ref_id,detail_json,source)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET at=excluded.at,system=excluded.system,title=excluded.title,summary=excluded.summary,ref_type=excluded.ref_type,ref_id=excluded.ref_id,detail_json=excluded.detail_json,source=excluded.source`)
      .run(id, String(event.kind || 'change'), at, String(event.system || ''), String(event.title || '').slice(0, 240), String(event.summary || '').slice(0, 1200), String(event.refType || ''), String(event.refId || ''), json(detail), String(event.source || ''))
    return this.db.prepare('SELECT * FROM knowledge_events WHERE id=?').get(id)
  }

  listKnowledgeEvents({ since = '', until = '', kind = '', system = '', limit = 2000 } = {}) {
    const where = []
    const args = []
    if (since) { where.push('at >= ?'); args.push(String(since)) }
    if (until) { where.push('at <= ?'); args.push(String(until)) }
    if (kind) { where.push('kind = ?'); args.push(String(kind)) }
    if (system) { where.push('system = ?'); args.push(String(system)) }
    const sql = 'SELECT * FROM knowledge_events ' + (where.length ? 'WHERE ' + where.join(' AND ') : '') + ' ORDER BY at ASC LIMIT ?'
    args.push(Math.max(1, Math.min(20000, Number(limit) || 2000)))
    return this.db.prepare(sql).all(...args).map((r) => ({ id: r.id, kind: r.kind, at: r.at, system: r.system, title: r.title, summary: r.summary, refType: r.ref_type, refId: r.ref_id, detail: parse(r.detail_json, {}), source: r.source }))
  }

  putLexicon(term, alias, weight = 1) {
    const t = String(term || '').trim().toLowerCase()
    const a = String(alias || '').trim().toLowerCase()
    if (!t || !a || t === a) return false
    this.db.prepare('INSERT INTO lexicon(term,alias,weight) VALUES (?,?,?) ON CONFLICT(term,alias) DO UPDATE SET weight=excluded.weight').run(t, a, Number(weight) || 1)
    return true
  }

  listLexicon() {
    return this.db.prepare('SELECT term,alias,weight FROM lexicon ORDER BY term,alias').all().map((r) => ({ term: r.term, alias: r.alias, weight: r.weight }))
  }

  removeLexicon(term, alias) {
    this.db.prepare('DELETE FROM lexicon WHERE term=? AND alias=?').run(String(term || '').toLowerCase(), String(alias || '').toLowerCase())
  }

  recordRecallSignal(entryId, signal, meta = {}) {
    const id = 'sig_' + createHash('sha1').update([entryId, signal, nowIso(), Math.random()].join('|')).digest('hex').slice(0, 16)
    this.db.prepare('INSERT INTO recall_signals(id,entry_id,signal,query,task,session_id,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, String(entryId), String(signal), String(meta.query || ''), String(meta.task || ''), String(meta.sessionId || ''), nowIso())
    return id
  }

  listRecallSignals(entryId) {
    return entryId
      ? this.db.prepare('SELECT * FROM recall_signals WHERE entry_id=? ORDER BY created_at DESC').all(String(entryId))
      : this.db.prepare('SELECT * FROM recall_signals ORDER BY created_at DESC LIMIT 500').all()
  }

  putDocument(doc) {
    const d = doc || {}
    this.db.prepare(`INSERT INTO documents(id,path,rel_path,ext,content_hash,size,mtime_ms,system,status,parse_error,index_version,git_commit,last_learned_at,source_version,summary,payload_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET id=excluded.id,rel_path=excluded.rel_path,ext=excluded.ext,content_hash=excluded.content_hash,size=excluded.size,mtime_ms=excluded.mtime_ms,system=excluded.system,status=excluded.status,parse_error=excluded.parse_error,index_version=excluded.index_version,git_commit=excluded.git_commit,last_learned_at=excluded.last_learned_at,source_version=excluded.source_version,summary=excluded.summary,payload_json=excluded.payload_json`)
      .run(d.id, d.path, d.relPath || '', d.ext || '', d.contentHash || '', Number(d.size) || 0, Number(d.mtimeMs) || 0, d.system || '', d.status || 'ready', d.parseError || '', Number(d.indexVersion) || 1, d.gitCommit || '', d.lastLearnedAt || '', d.sourceVersion || '', d.summary || '', json(d.payload || {}))
    return d
  }

  getDocumentByPath(filePath) {
    const row = this.db.prepare('SELECT * FROM documents WHERE path=?').get(String(filePath))
    return row || null
  }

  getDocument(id) {
    return this.db.prepare('SELECT * FROM documents WHERE id=?').get(String(id)) || null
  }

  updateDocumentSummary(id, summary) {
    const row = this.db.prepare('SELECT payload_json FROM documents WHERE id=?').get(String(id))
    if (!row) return
    const payload = parse(row.payload_json, {})
    payload.summary = summary
    this.db.prepare('UPDATE documents SET summary=?, payload_json=? WHERE id=?').run(String(summary || '').slice(0, 1000), json(payload), String(id))
  }

  listDocuments({ status } = {}) {
    return status ? this.db.prepare('SELECT * FROM documents WHERE status=? ORDER BY rel_path').all(String(status)) : this.db.prepare('SELECT * FROM documents ORDER BY rel_path').all()
  }

  deleteDocument(id) {
    this.db.prepare('DELETE FROM documents WHERE id=?').run(String(id))
  }

  replaceChunks(docId, chunks) {
    const old = this.db.prepare('SELECT id FROM document_chunks WHERE doc_id=?').all(String(docId))
    this.db.prepare('DELETE FROM document_chunks WHERE doc_id=?').run(String(docId))
    for (const row of old) this.db.prepare('DELETE FROM chunk_fts WHERE chunk_id=?').run(row.id)
    for (const chunk of chunks || []) {
      this.db.prepare('INSERT INTO document_chunks(id,doc_id,ordinal,title,content,kind,locator,system,valid_to,payload_json) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(chunk.id, docId, Number(chunk.ordinal) || 0, chunk.title || '', chunk.content || '', chunk.kind || 'text', chunk.locator || '', chunk.system || '', chunk.validTo || '', json(chunk.payload || {}))
      this.db.prepare('INSERT INTO chunk_fts(chunk_id,doc_id,text) VALUES (?,?,?)').run(chunk.id, docId, indexText(chunk.title, chunk.content, chunk.locator, chunk.system))
    }
  }

  listChunks(docId) {
    return this.db.prepare('SELECT * FROM document_chunks WHERE doc_id=? ORDER BY ordinal').all(String(docId))
  }

  chunkSearch(query, { limit = 20, extraTerms = [] } = {}) {
    const match = ftsQuery(query, extraTerms)
    if (!match) return []
    return this.db.prepare('SELECT c.*, bm25(chunk_fts) AS score FROM chunk_fts JOIN document_chunks c ON c.id=chunk_fts.chunk_id WHERE chunk_fts MATCH ? ORDER BY score ASC LIMIT ?').all(match, Math.max(1, Math.min(100, Number(limit) || 20)))
  }

  saveJob(job) {
    const j = job || {}
    this.db.prepare(`INSERT INTO learning_jobs(id,type,status,root,cursor,total,processed,changed,failed,model_calls,tokens_used,checkpoint_json,error,created_at,updated_at,finished_at,payload_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET type=excluded.type,status=excluded.status,root=excluded.root,cursor=excluded.cursor,total=excluded.total,processed=excluded.processed,changed=excluded.changed,failed=excluded.failed,model_calls=excluded.model_calls,tokens_used=excluded.tokens_used,checkpoint_json=excluded.checkpoint_json,error=excluded.error,updated_at=excluded.updated_at,finished_at=excluded.finished_at,payload_json=excluded.payload_json`)
      .run(j.id, j.type || 'learn_project', j.status || 'pending', j.root || '', Number(j.cursor) || 0, Number(j.total) || 0, Number(j.processed) || 0, Number(j.changed) || 0, Number(j.failed) || 0, Number(j.modelCalls) || 0, Number(j.tokensUsed) || 0, json(j.checkpoint || {}), j.error || '', j.createdAt || nowIso(), j.updatedAt || nowIso(), j.finishedAt || '', json(j.payload || {}))
    return j
  }

  _jobFromRow(row) {
    if (!row) return null
    return {
      ...row,
      modelCalls: row.model_calls,
      tokensUsed: row.tokens_used,
      finishedAt: row.finished_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      checkpoint: parse(row.checkpoint_json, {}),
      payload: parse(row.payload_json, {})
    }
  }

  getJob(id) {
    return this._jobFromRow(this.db.prepare('SELECT * FROM learning_jobs WHERE id=?').get(String(id)))
  }

  listJobs() {
    return this.db.prepare('SELECT * FROM learning_jobs ORDER BY created_at DESC LIMIT 50').all().map((row) => this._jobFromRow(row))
  }

  saveModel(model) {
    const m = model || {}
    this.db.prepare(`INSERT INTO mental_models(id,scope,target_id,question,answer,status,locked,coverage,evidence_ids_json,evidence_count,gaps_json,conflicts_json,version,created_at,updated_at,last_verified_at,payload_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET scope=excluded.scope,target_id=excluded.target_id,question=excluded.question,answer=excluded.answer,status=excluded.status,locked=excluded.locked,coverage=excluded.coverage,evidence_ids_json=excluded.evidence_ids_json,evidence_count=excluded.evidence_count,gaps_json=excluded.gaps_json,conflicts_json=excluded.conflicts_json,version=excluded.version,updated_at=excluded.updated_at,last_verified_at=excluded.last_verified_at,payload_json=excluded.payload_json`)
      .run(m.id, m.scope || 'project', m.targetId || '', m.question || '', m.answer || '', m.status || 'open', m.locked ? 1 : 0, Number(m.coverage) || 0, json(m.evidenceIds || []), Number(m.evidenceCount) || 0, json(m.gaps || []), json(m.conflicts || []), Number(m.version) || 1, m.createdAt || nowIso(), m.updatedAt || nowIso(), m.lastVerifiedAt || m.updatedAt || nowIso(), json(m.payload || {}))
    return m
  }

  _modelFromRow(row) {
    if (!row) return null
    return {
      id: row.id, scope: row.scope, targetId: row.target_id, question: row.question, answer: row.answer,
      status: row.status, locked: Boolean(row.locked), coverage: row.coverage, evidenceIds: parse(row.evidence_ids_json, []),
      evidenceCount: row.evidence_count, gaps: parse(row.gaps_json, []), conflicts: parse(row.conflicts_json, []),
      version: row.version, createdAt: row.created_at, updatedAt: row.updated_at, lastVerifiedAt: row.last_verified_at,
      payload: parse(row.payload_json, {})
    }
  }

  getModel(id) {
    return this._modelFromRow(this.db.prepare('SELECT * FROM mental_models WHERE id=?').get(String(id)))
  }

  listModels() {
    return this.db.prepare("SELECT * FROM mental_models ORDER BY CASE scope WHEN 'project' THEN 0 ELSE 1 END, created_at, id").all().map((r) => this._modelFromRow(r))
  }

  addModelVersion(modelId, version, reason) {
    const m = this.getModel(modelId)
    if (!m) return null
    this.db.prepare('INSERT INTO mental_model_versions(id,model_id,version,answer,evidence_ids_json,gaps_json,conflicts_json,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run('mmv_' + createHash('sha1').update([modelId, version, nowIso()].join('|')).digest('hex').slice(0, 12), modelId, version, m.answer, json(m.evidenceIds), json(m.gaps), json(m.conflicts), reason || '', nowIso())
  }

  listModelVersions(modelId) {
    return this.db.prepare('SELECT * FROM mental_model_versions WHERE model_id=? ORDER BY version DESC').all(String(modelId)).map((r) => ({ id: r.id, modelId: r.model_id, version: r.version, answer: r.answer, evidenceIds: parse(r.evidence_ids_json, []), gaps: parse(r.gaps_json, []), conflicts: parse(r.conflicts_json, []), reason: r.reason, createdAt: r.created_at }))
  }

  saveWorkState(state, { reason = '' } = {}) {
    const s = state || {}
    const id = s.id || 'work_current'
    const now = s.updatedAt || nowIso()
    const existing = this.db.prepare('SELECT state_json FROM work_states WHERE id=?').get(id)
    if (existing && parse(existing.state_json)?.updatedAt !== now) {
      this.db.prepare('INSERT INTO work_state_history(id,state_id,state_json,reason,created_at) VALUES (?,?,?,?,?)').run('wsh_' + createHash('sha1').update(id + now + Math.random()).digest('hex').slice(0, 12), id, existing.state_json, reason || 'snapshot', now)
    }
    const row = { ...s, id, updatedAt: now, createdAt: s.createdAt || now }
    this.db.prepare('INSERT INTO work_states(id,task_key,state_json,status,session_id,updated_at,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET task_key=excluded.task_key,state_json=excluded.state_json,status=excluded.status,session_id=excluded.session_id,updated_at=excluded.updated_at')
      .run(id, row.taskKey || 'current', json(row), row.status || 'open', row.sessionId || '', row.updatedAt, row.createdAt)
    return row
  }

  getWorkState(id = 'work_current') {
    const row = this.db.prepare('SELECT state_json FROM work_states WHERE id=?').get(String(id))
    return row ? parse(row.state_json) : null
  }

  listWorkStates() {
    return this.db.prepare('SELECT state_json FROM work_states ORDER BY updated_at DESC').all().map((r) => parse(r.state_json)).filter(Boolean)
  }

  enqueueObservation(input) {
    const raw = String(input.rawText || '')
    const key = input.idempotencyKey || createHash('sha1').update([input.sessionId || '', raw].join('|')).digest('hex')
    const existing = this.db.prepare('SELECT * FROM ingestion_queue WHERE idempotency_key=?').get(key)
    if (existing) return { inserted: false, item: existing }
    const id = input.id || ('obs_' + createHash('sha1').update(key + nowIso()).digest('hex').slice(0, 14))
    const now = nowIso()
    this.db.prepare('INSERT INTO ingestion_queue(id,session_id,status,idempotency_key,raw_text,payload_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(id, input.sessionId || '', 'queued', key, raw, json(input.payload || {}), now, now)
    return { inserted: true, item: this.db.prepare('SELECT * FROM ingestion_queue WHERE id=?').get(id) }
  }

  listObservations({ status } = {}) {
    return status ? this.db.prepare('SELECT * FROM ingestion_queue WHERE status=? ORDER BY created_at').all(status) : this.db.prepare('SELECT * FROM ingestion_queue ORDER BY created_at').all()
  }

  claimObservation({ leaseMs = 60000 } = {}) {
    const now = nowIso()
    const row = this.db.prepare("SELECT * FROM ingestion_queue WHERE status='queued' ORDER BY created_at LIMIT 1").get() || this.db.prepare("SELECT * FROM ingestion_queue WHERE status='processing' AND lease_until != '' AND lease_until < ? ORDER BY created_at LIMIT 1").get(now)
    if (!row) return null
    const until = new Date(Date.now() + leaseMs).toISOString()
    this.db.prepare("UPDATE ingestion_queue SET status='processing', lease_until=?, attempts=attempts+1, updated_at=? WHERE id=?").run(until, now, row.id)
    return { ...row, status: 'processing', lease_until: until, attempts: (row.attempts || 0) + 1 }
  }

  completeObservation(id, payload = {}) {
    this.db.prepare("UPDATE ingestion_queue SET status='done', payload_json=?, lease_until='', last_error='', updated_at=? WHERE id=?").run(json(payload), nowIso(), id)
  }

  failObservation(id, error, { retryAt = '' } = {}) {
    this.db.prepare("UPDATE ingestion_queue SET status='queued', lease_until='', next_attempt_at=?, last_error=?, updated_at=? WHERE id=?").run(retryAt || nowIso(), String(error || '').slice(0, 500), nowIso(), id)
  }

  recoverStaleObservations() {
    this.db.prepare("UPDATE ingestion_queue SET status='queued', lease_until='', updated_at=? WHERE status='processing' AND lease_until != '' AND lease_until < ?").run(nowIso(), nowIso())
  }

  stats() {
    const count = (sql) => Number(this.db.prepare(sql).get().n || 0)
    return {
      spaceId: this.spaceId,
      entries: count('SELECT COUNT(*) n FROM entries'),
      entriesActive: count("SELECT COUNT(*) n FROM entries WHERE status='active'"),
      nodes: count('SELECT COUNT(*) n FROM nodes'),
      relations: count('SELECT COUNT(*) n FROM relations'),
      documents: count('SELECT COUNT(*) n FROM documents'),
      chunks: count('SELECT COUNT(*) n FROM document_chunks'),
      jobs: count('SELECT COUNT(*) n FROM learning_jobs'),
      models: count('SELECT COUNT(*) n FROM mental_models'),
      workStates: count('SELECT COUNT(*) n FROM work_states'),
      observations: count('SELECT COUNT(*) n FROM ingestion_queue')
    }
  }
}

export class V3Store {
  constructor({ dataDir }) {
    this.dataDir = path.resolve(dataDir)
    this.v3Dir = path.join(this.dataDir, 'v3')
    this.spacesDir = path.join(this.v3Dir, 'spaces')
    mkdirSync(this.spacesDir, { recursive: true })
    this.managementFile = path.join(this.v3Dir, 'management.sqlite')
    this.mgmt = new DatabaseSync(this.managementFile)
    this.mgmt.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS spaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, roots_json TEXT NOT NULL DEFAULT '[]',
        description TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'blue', order_no INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS session_bindings (
        session_id TEXT PRIMARY KEY, space_id TEXT NOT NULL, cwd TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT 'auto', last_seen TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS migration_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, info_json TEXT NOT NULL);
    `)
    this._spaces = new Map()
    this.ensureBuiltinSpaces()
  }

  close() {
    for (const db of this._spaces.values()) db.close()
    this._spaces.clear()
    try { this.mgmt.close() } catch {}
  }

  ensureBuiltinSpaces() {
    for (const space of BUILTIN_SPACES) {
      if (!this.getSpace(space.id)) this.createSpace({ ...space, roots: [] })
    }
  }

  _spaceFromRow(row) {
    if (!row) return null
    return { id: row.id, name: row.name, kind: row.kind, roots: parse(row.roots_json, []), description: row.description, color: row.color, order: row.order_no, createdAt: row.created_at, updatedAt: row.updated_at }
  }

  listSpaces() {
    return this.mgmt.prepare('SELECT * FROM spaces ORDER BY order_no, created_at').all().map((r) => this._spaceFromRow(r))
  }

  getSpace(id) {
    return this._spaceFromRow(this.mgmt.prepare('SELECT * FROM spaces WHERE id=?').get(String(id)))
  }

  createSpace({ id, name, kind = 'project', roots = [], description = '', color = 'blue', order } = {}) {
    const sid = safeId(id || name)
    const existing = this.getSpace(sid)
    if (existing) return { space: existing, created: false }
    const now = nowIso()
    const cleanRoots = Array.from(new Set((Array.isArray(roots) ? roots : []).map((r) => String(r || '').trim()).filter((r) => r && path.isAbsolute(r)).map((r) => path.resolve(r).replace(/[\\/]+$/, '')))).slice(0, 16)
    const orderNo = Number.isFinite(Number(order)) ? Number(order) : BUILTIN_SPACES.length + this.mgmt.prepare('SELECT COUNT(*) n FROM spaces').get().n
    this.mgmt.prepare('INSERT INTO spaces(id,name,kind,roots_json,description,color,order_no,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(sid, String(name || sid), String(kind), json(cleanRoots), String(description || ''), String(color || 'blue'), orderNo, now, now)
    return { space: this.getSpace(sid), created: true }
  }

  updateSpace(id, patch = {}) {
    const space = this.getSpace(id)
    if (!space) return null
    const roots = patch.roots !== undefined ? patch.roots : space.roots
    const cleanRoots = Array.from(new Set((Array.isArray(roots) ? roots : []).map((r) => String(r || '').trim()).filter((r) => r && path.isAbsolute(r)).map((r) => path.resolve(r).replace(/[\\/]+$/, '')))).slice(0, 16)
    this.mgmt.prepare('UPDATE spaces SET name=?, kind=?, roots_json=?, description=?, color=?, order_no=?, updated_at=? WHERE id=?')
      .run(patch.name || space.name, patch.kind || space.kind, json(cleanRoots), patch.description !== undefined ? String(patch.description) : space.description, patch.color || space.color, patch.order !== undefined ? Number(patch.order) : space.order, nowIso(), id)
    return this.getSpace(id)
  }

  spaceDbFile(spaceId) {
    return path.join(this.spacesDir, safeId(spaceId) + '.sqlite')
  }

  spaceDb(spaceId) {
    const id = String(spaceId || '')
    if (!id) throw new Error('spaceId is required')
    if (!this.getSpace(id)) throw new Error('space not found: ' + id)
    if (!this._spaces.has(id)) this._spaces.set(id, new SpaceDb(id, this.spaceDbFile(id)))
    return this._spaces.get(id)
  }

  getSetting(key, fallback = null) {
    const row = this.mgmt.prepare('SELECT value_json FROM settings WHERE key=?').get(String(key))
    return row ? parse(row.value_json, fallback) : fallback
  }

  setSetting(key, value) {
    this.mgmt.prepare('INSERT INTO settings(key,value_json,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at').run(String(key), json(value), nowIso())
    return value
  }

  resolveSpace({ explicitSpaceId = '', sessionId = '', cwd = '' } = {}) {
    if (explicitSpaceId && this.getSpace(explicitSpaceId)) return { space: this.getSpace(explicitSpaceId), reason: 'explicit' }
    if (sessionId) {
      const binding = this.getSessionBinding(sessionId)
      if (binding && binding.mode !== 'off' && this.getSpace(binding.spaceId)) {
        if (binding.mode === 'paused') return { space: this.getSpace(binding.spaceId), reason: 'session-paused', paused: true }
        return { space: this.getSpace(binding.spaceId), reason: 'session-binding' }
      }
      if (binding && binding.mode === 'off') return { space: this.getSpace('temp'), reason: 'session-off' }
    }
    const matched = spaceForCwd(this.listSpaces(), cwd)
    if (matched) return { space: matched, reason: 'cwd-longest-prefix' }
    return { space: this.getSpace('temp'), reason: 'fallback-temp' }
  }

  bindSession(sessionId, { spaceId, cwd = '', mode = 'auto' } = {}) {
    if (!sessionId) throw new Error('sessionId required')
    if (!this.getSpace(spaceId)) throw new Error('space not found: ' + spaceId)
    this.mgmt.prepare('INSERT INTO session_bindings(session_id,space_id,cwd,mode,last_seen) VALUES (?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET space_id=excluded.space_id,cwd=excluded.cwd,mode=excluded.mode,last_seen=excluded.last_seen')
      .run(String(sessionId), String(spaceId), String(cwd || ''), ['auto', 'paused', 'off'].includes(mode) ? mode : 'auto', nowIso())
    return this.getSessionBinding(sessionId)
  }

  getSessionBinding(sessionId) {
    const row = this.mgmt.prepare('SELECT * FROM session_bindings WHERE session_id=?').get(String(sessionId))
    return row ? { sessionId: row.session_id, spaceId: row.space_id, cwd: row.cwd, mode: row.mode, lastSeen: row.last_seen } : null
  }

  setSessionMode(sessionId, mode) {
    const binding = this.getSessionBinding(sessionId)
    if (!binding) return null
    return this.bindSession(sessionId, { ...binding, mode })
  }

  logMigration(info) {
    this.mgmt.prepare('INSERT INTO migration_log(at,info_json) VALUES (?,?)').run(nowIso(), json(info || {}))
  }

  importLegacyState(state, { projectSpaceRows = [] } = {}) {
    const input = state || {}
    const projects = Array.isArray(input.projects) ? input.projects : []
    const entries = Array.isArray(input.entries) ? input.entries : []
    const nodes = Array.isArray(input.nodes) ? input.nodes : []
    const relations = Array.isArray(input.relations) ? input.relations : []
    const allEntryIds = new Set(entries.map((e) => e.id))
    const allNodeIds = new Set(nodes.map((n) => n.id))
    const projectIds = projects.map((p) => p.id)
    const fallbackProject = projectIds[0] || 'prj_default'
    const spaceForProject = (projectId) => projectId && projectIds.includes(projectId) ? projectId : (projectId || fallbackProject)
    const summary = { spaces: [], counts: {} }
    for (const project of projects) {
      const existing = this.getSpace(project.id)
      if (!existing) this.createSpace({ id: project.id, name: project.name || project.id, kind: 'project', roots: project.roots || [], description: project.description || '', color: project.color || 'blue', order: project.order })
      else if (project.roots && project.roots.length) this.updateSpace(project.id, { roots: project.roots, description: project.description || existing.description })
    }
    if (!projects.length) {
      if (!this.getSpace(fallbackProject)) this.createSpace({ id: fallbackProject, name: '默认项目', kind: 'project' })
    }
    const groupedEntries = new Map()
    for (const entry of entries) {
      const sid = spaceForProject(entry.projectId || fallbackProject)
      if (!groupedEntries.has(sid)) groupedEntries.set(sid, [])
      groupedEntries.get(sid).push(entry)
    }
    for (const [spaceId, list] of groupedEntries) {
      const db = this.spaceDb(spaceId)
      db.transaction(() => {
        for (const entry of list) db.putEntry(entry, { rebuildFts: false })
        for (const entry of list) db.reindexEntry(entry.id)
      })
      summary.counts[spaceId] = { ...(summary.counts[spaceId] || {}), entries: list.length }
    }
    // 节点与项目元数据
    for (const project of projects) {
      const db = this.spaceDb(project.id)
      db.putMeta('project', project)
    }
    for (const node of nodes) {
      const projectId = projectIds.includes(node.projectId) ? node.projectId : fallbackProject
      const db = this.spaceDb(projectId)
      db.putNode(node)
      summary.counts[projectId] = { ...(summary.counts[projectId] || {}), nodes: (summary.counts[projectId]?.nodes || 0) + 1 }
    }
    for (const relation of relations) {
      const sourceType = relation.sourceType || (allNodeIds.has(relation.sourceId) ? 'node' : 'memory')
      const targetType = relation.targetType || (allNodeIds.has(relation.targetId) ? 'node' : 'memory')
      const sourceId = relation.sourceId || relation.sourceMemoryId || ''
      const targetId = relation.targetId || relation.targetMemoryId || ''
      const src = sourceType === 'node' ? allNodeIds.has(sourceId) : allEntryIds.has(sourceId)
      const dst = targetType === 'node' ? allNodeIds.has(targetId) : allEntryIds.has(targetId)
      if (!src || !dst) continue
      const srcSpace = sourceType === 'node' ? nodes.find((n) => n.id === sourceId)?.projectId : entries.find((e) => e.id === sourceId)?.projectId
      const dstSpace = targetType === 'node' ? nodes.find((n) => n.id === targetId)?.projectId : entries.find((e) => e.id === targetId)?.projectId
      const srcSid = projectIds.includes(srcSpace) ? srcSpace : fallbackProject
      const dstSid = projectIds.includes(dstSpace) ? dstSpace : fallbackProject
      if (srcSid !== dstSid) continue
      const sid = srcSid
      this.spaceDb(sid).putRelation({ ...relation, sourceType, sourceId, targetType, targetId, sourceMemoryId: sourceType === 'memory' ? sourceId : relation.sourceMemoryId, targetMemoryId: targetType === 'memory' ? targetId : relation.targetMemoryId })
      summary.counts[sid] = { ...(summary.counts[sid] || {}), relations: (summary.counts[sid]?.relations || 0) + 1 }
    }
    // 集合、框、提案、召回、视图等挂到相关项目空间
    for (const kind of ['collections', 'frames', 'proposals', 'recalls', 'views']) {
      for (const item of Array.isArray(input[kind]) ? input[kind] : []) {
        let sid = item.projectId && projectIds.includes(item.projectId) ? item.projectId : ''
        if (!sid && kind === 'proposals') {
          const entry = entries.find((e) => e.id === item.memoryId)
          sid = entry && projectIds.includes(entry.projectId) ? entry.projectId : ''
        }
        if (!sid) sid = fallbackProject
        this.spaceDb(sid).putRecord(kind, item)
        summary.counts[sid] = { ...(summary.counts[sid] || {}), [kind]: (summary.counts[sid]?.[kind] || 0) + 1 }
      }
    }
    const layout = input.layout || { positions: {}, hidden: [], updatedAt: '' }
    for (const sid of new Set([...groupedEntries.keys(), ...projects.map((p) => p.id)])) {
      const db = this.spaceDb(sid)
      const ids = new Set(db.listEntries().map((e) => e.id))
      const positions = {}
      for (const [id, pos] of Object.entries(layout.positions || {})) if (ids.has(id)) positions[id] = pos
      const hidden = (layout.hidden || []).filter((id) => ids.has(id))
      db.putMeta('layout', { positions, hidden, updatedAt: layout.updatedAt || '' })
    }
    summary.spaces = this.listSpaces()
    this.logMigration({ kind: 'import-legacy-v8', summary })
    return summary
  }

  exportSpaceState(spaceId) {
    const space = this.getSpace(spaceId)
    if (!space) throw new Error('space not found: ' + spaceId)
    const db = this.spaceDb(spaceId)
    const entries = db.listEntries({ includeInactive: true })
    const nodes = db.listNodes()
    const relations = db.listRelations()
    const project = db.getMeta('project') || { id: space.id, name: space.name, description: space.description, color: space.color, roots: space.roots, createdAt: space.createdAt }
    const layout = db.getMeta('layout') || { positions: {}, hidden: [], updatedAt: '' }
    return {
      version: 9,
      projects: [{ ...project, roots: project.roots || space.roots || [] }],
      entries, nodes, relations,
      collections: db.listRecords('collections'), views: db.listRecords('views'),
      proposals: db.listRecords('proposals'), recalls: db.listRecords('recalls'),
      frames: db.listRecords('frames'), layout
    }
  }

  exportLegacyState(projectId) {
    const spaces = this.listSpaces().filter((s) => {
      if (!['project', 'plugin_dev'].includes(s.kind)) return false
      if (s.kind === 'plugin_dev') return this.spaceDb(s.id).stats().entries > 0 || Boolean(this.spaceDb(s.id).getMeta('project'))
      return true
    })
    const pick = projectId ? spaces.filter((s) => s.id === projectId) : spaces
    const out = { version: 9, projects: [], entries: [], nodes: [], relations: [], collections: [], views: [], proposals: [], recalls: [], frames: [], layout: { positions: {}, hidden: [], updatedAt: '' } }
    for (const space of pick) {
      const state = this.exportSpaceState(space.id)
      out.projects.push(...state.projects)
      out.entries.push(...state.entries)
      out.nodes.push(...state.nodes)
      out.relations.push(...state.relations)
      for (const kind of ['collections', 'views', 'proposals', 'recalls', 'frames']) out[kind].push(...state[kind])
      Object.assign(out.layout.positions, state.layout.positions || {})
      out.layout.hidden.push(...(state.layout.hidden || []))
    }
    return out
  }

  // 3.0 双写桥：把旧 JSON 状态中每个项目空间完整替换进 SQLite，同时保留文档/学习任务/项目大脑/工作状态等 v3 专有表。
  replaceLegacyState(state) {
    const input = state || {}
    const projects = Array.isArray(input.projects) ? input.projects : []
    const entries = Array.isArray(input.entries) ? input.entries : []
    const nodes = Array.isArray(input.nodes) ? input.nodes : []
    const relations = Array.isArray(input.relations) ? input.relations : []
    const projectIds = projects.map((p) => p.id)
    const fallbackProject = projectIds[0] || 'prj_default'
    const projectFor = (value) => projectIds.includes(value) ? value : fallbackProject
    const entrySpace = new Map()
    const nodeSpace = new Map()
    for (const entry of entries) entrySpace.set(entry.id, projectFor(entry.projectId || fallbackProject))
    for (const node of nodes) nodeSpace.set(node.id, projectFor(node.projectId || fallbackProject))
    for (const project of projects) {
      if (!this.getSpace(project.id)) this.createSpace({ id: project.id, name: project.name || project.id, kind: 'project', roots: project.roots || [], description: project.description || '', color: project.color || 'blue', order: project.order })
      else this.updateSpace(project.id, { name: project.name || project.id, roots: project.roots || [], description: project.description || '', color: project.color || 'blue', order: project.order })
    }
    if (!projects.length && !this.getSpace(fallbackProject)) this.createSpace({ id: fallbackProject, name: '默认项目', kind: 'project' })
    const touchSpaces = new Set([...projectIds, fallbackProject])
    for (const sid of touchSpaces) {
      const db = this.spaceDb(sid)
      db.transaction(() => {
        db.db.exec('DELETE FROM entry_fts; DELETE FROM entries; DELETE FROM nodes; DELETE FROM relations; DELETE FROM records;')
      })
    }
    for (const project of projects) this.spaceDb(project.id).putMeta('project', project)
    for (const entry of entries) {
      const sid = projectFor(entry.projectId || fallbackProject)
      this.spaceDb(sid).putEntry({ ...entry, projectId: sid }, { rebuildFts: true })
    }
    for (const node of nodes) {
      const sid = projectFor(node.projectId || fallbackProject)
      this.spaceDb(sid).putNode({ ...node, projectId: sid })
    }
    for (const relation of relations) {
      const sourceType = relation.sourceType || 'memory'
      const targetType = relation.targetType || 'memory'
      const sourceId = relation.sourceId || relation.sourceMemoryId || ''
      const targetId = relation.targetId || relation.targetMemoryId || ''
      const srcSid = sourceType === 'node' ? nodeSpace.get(sourceId) : entrySpace.get(sourceId)
      const dstSid = targetType === 'node' ? nodeSpace.get(targetId) : entrySpace.get(targetId)
      if (srcSid && dstSid && srcSid !== dstSid) continue
      const sid = srcSid || dstSid || fallbackProject
      this.spaceDb(sid).putRelation({ ...relation, sourceType, sourceId, targetType, targetId, sourceMemoryId: sourceType === 'memory' ? sourceId : relation.sourceMemoryId, targetMemoryId: targetType === 'memory' ? targetId : relation.targetMemoryId })
    }
    for (const kind of ['collections', 'frames', 'proposals', 'recalls', 'views']) {
      for (const item of Array.isArray(input[kind]) ? input[kind] : []) {
        let sid = item.projectId && projectIds.includes(item.projectId) ? item.projectId : ''
        if (!sid && kind === 'proposals') {
          const entry = entries.find((e) => e.id === item.memoryId)
          sid = entry ? projectFor(entry.projectId) : ''
        }
        if (!sid) sid = fallbackProject
        this.spaceDb(sid).putRecord(kind, item)
      }
    }
    const layout = input.layout || { positions: {}, hidden: [], updatedAt: '' }
    for (const sid of touchSpaces) {
      const db = this.spaceDb(sid)
      const ids = new Set(db.listEntries().map((e) => e.id))
      const positions = {}
      for (const [id, pos] of Object.entries(layout.positions || {})) if (ids.has(id)) positions[id] = pos
      const hidden = (layout.hidden || []).filter((id) => ids.has(id))
      db.putMeta('layout', { positions, hidden, updatedAt: layout.updatedAt || '' })
    }
    return { spaces: touchSpaces.size, entries: entries.length, nodes: nodes.length, relations: relations.length }
  }
}

export function openV3Store(options) {
  return new V3Store(options)
}

export function checksumJson(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}
