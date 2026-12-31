// 知微 3.0：主动学习。先本地扫描/指纹/解析，只有需要抽象总结时才调用可选模型并受预算控制。
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { existsSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { estimateTokens } from './text.js'

export const IGNORE_DIRS = new Set(['.git', 'node_modules', 'library', 'temp', 'logs', 'obj', 'objs', 'build', 'dist', 'bin', 'out', 'packages', 'packagecache', 'usersettings', '__pycache__', '.vs', '.idea', 'generated', 'gen', 'vendor'])
export const IGNORE_FILE_PATTERNS = [/(^|[\\/])\.env(\.|$)/i, /(^|[\\/])(id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.pfx|.*\.p12)$/i, /(^|[\\/])(secrets?|credentials?|tokens?)[^\\/]*\.(json|ya?ml|txt|ini|env)$/i, /(^|[\\/])\.npmrc$/i]
export const TEXT_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.csv', '.json', '.yaml', '.yml', '.lua', '.cs', '.xlsx', '.xls'])
const DOC_CONFIG_EXTENSIONS = ['.md', '.markdown', '.txt', '.csv', '.json', '.yaml', '.yml', '.xlsx', '.xls']
const CODE_EXTENSIONS = ['.lua', '.cs']
export const LEARNING_MODES = Object.freeze({
  quick: Object.freeze({
    key: 'quick', label: '快速学习',
    description: '只读项目文档、目录结构与主要配置定义，不扫描代码。',
    allowedExts: DOC_CONFIG_EXTENSIONS,
    maxFiles: 5000, maxFileBytes: 512 * 1024, deepHistory: false
  }),
  standard: Object.freeze({
    key: 'standard', label: '标准学习',
    description: '学习项目文档、主要配置定义与核心系统代码（Lua / C#）。',
    allowedExts: [...DOC_CONFIG_EXTENSIONS, ...CODE_EXTENSIONS],
    maxFiles: 12000, maxFileBytes: 512 * 1024, deepHistory: false
  }),
  deep: Object.freeze({
    key: 'deep', label: '深度学习',
    description: '在完整授权范围内学习全部支持的文本/配置/代码资料，并保留增量历史。',
    allowedExts: [...TEXT_EXTENSIONS],
    maxFiles: 50000, maxFileBytes: 1024 * 1024, deepHistory: true
  })
})
export const LEARNING_PHASES = Object.freeze([
  Object.freeze({ key: 'index', title: '建立文件索引' }),
  Object.freeze({ key: 'structure', title: '识别项目结构' }),
  Object.freeze({ key: 'systems', title: '建立系统与模块' }),
  Object.freeze({ key: 'facts', title: '提取关键事实' }),
  Object.freeze({ key: 'evidence', title: '建立依据和依赖' }),
  Object.freeze({ key: 'cognition', title: '更新系统认知' }),
  Object.freeze({ key: 'brain', title: '更新项目大脑' })
])
const SECRET_PATTERNS = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bsk-[A-Za-z0-9_-]{16,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{20,}\b/, /(?:\bapi[_-]?key|\bsecret|\bpassword|\bpasswd)\s*[:=]\s*['"]?[A-Za-z0-9_\-/+]{16,}/i, /\bBearer\s+[A-Za-z0-9._-]{20,}/]
const MAX_DEFAULT_FILE_BYTES = 512 * 1024
const MAX_XLSX_BYTES = 3 * 1024 * 1024
const DEFAULT_MAX_FACTS_PER_FILE = 6
const MAX_CHUNK_CHARS = 1800

function sha1(value) {
  return createHash('sha1').update(String(value)).digest('hex')
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

function nowIso() {
  return new Date().toISOString()
}

function safeRel(root, file) {
  return path.relative(root, file).replace(/\\/g, '/')
}

function extOf(file) {
  return path.extname(file).toLowerCase()
}

function normalizeExt(value) {
  const raw = String(value || '').trim().toLowerCase()
  if (!raw) return ''
  return raw.startsWith('.') ? raw : '.' + raw
}

function normalizeRel(value) {
  return String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

export function resolveLearningMode(mode = 'standard', options = {}) {
  const requested = String(mode || 'standard').trim().toLowerCase()
  const key = Object.prototype.hasOwnProperty.call(LEARNING_MODES, requested) ? requested : 'standard'
  const preset = LEARNING_MODES[key]
  const requestedExts = Array.isArray(options.includeExts) && options.includeExts.length
    ? new Set(options.includeExts.map(normalizeExt).filter(Boolean))
    : null
  const includeExts = preset.allowedExts.filter((ext) => !requestedExts || requestedExts.has(ext))
  const excludedExts = [...TEXT_EXTENSIONS].filter((ext) => !includeExts.includes(ext))
  const maxFiles = Math.max(1, Math.min(100000, Number(options.maxFiles) || preset.maxFiles))
  const maxFileBytes = Math.max(1024, Math.min(8 * 1024 * 1024, Number(options.maxFileBytes) || preset.maxFileBytes))
  const dailyModelCalls = Math.max(0, Number(options.dailyModelCalls) || 0)
  const dailyTokens = Math.max(0, Number(options.dailyTokens) || 0)
  const modelCallsPerFile = Math.max(0, Number(options.modelCallsPerFile) || 0)
  const externalRequested = options.allowExternalModel === true
  const scopeNote = preset.description + ' 始终跳过 Unity 生成目录（Library / Temp / Logs / obj 等）、依赖目录、二进制资源与敏感凭据文件。'
  return {
    key, mode: key, label: preset.label, description: preset.description,
    allowedExts: [...preset.allowedExts], includeExts: [...includeExts], excludedExts,
    maxFiles, maxFileBytes, deepHistory: preset.deepHistory,
    dailyModelCalls, dailyTokens, modelCallsPerFile, externalRequested,
    scopeNote
  }
}

function initialPhases() {
  return LEARNING_PHASES.map((p) => ({ key: p.key, title: p.title, status: 'pending', startedAt: '', finishedAt: '', detail: '' }))
}

function hydrateJob(job) {
  if (!job) return null
  const payload = job.payload && typeof job.payload === 'object' ? { ...job.payload } : {}
  const phases = Array.isArray(payload.phases) && payload.phases.length
    ? payload.phases.map((p) => ({ ...p }))
    : initialPhases()
  payload.phases = phases
  return { ...job, payload, phases }
}

const SYSTEM_ALIASES = {
  '战斗': ['战斗', 'combat', 'battle'],
  '战斗系统': ['战斗', 'combat', 'battle'],
  '成长': ['成长', '养成', 'growth', 'upgrade'],
  '养成': ['成长', '养成', 'growth', 'upgrade'],
  '养成系统': ['成长', '养成', 'growth', 'upgrade'],
  '经济': ['经济', 'economy', 'shop', 'price', 'weight'],
  '经济系统': ['经济', 'economy', 'shop', 'price', 'weight'],
  '运营': ['运营', '活动', 'event', 'activity'],
  '运营活动': ['运营', '活动', 'event', 'activity'],
  '商业化': ['商业化', '付费', 'monetization', 'price', 'shop', 'iap'],
  '技术': ['技术', 'tech', 'config', 'code'],
  '技术实现': ['技术', 'tech', 'config', 'code'],
  '关卡': ['关卡', 'level', 'wave', 'stage'],
  '界面': ['界面', 'uiux', 'ui', 'prefab'],
  '示例系统': ['示例系统', 'demoproject', 'hunter'],
  '示例港': ['示例港', 'stargate', 'harbor']
}

export function filterFilesBySystem(files, system) {
  const q = String(system || '').trim().toLowerCase()
  const list = Array.isArray(files) ? files : []
  if (!q) return list.slice()
  let group = SYSTEM_ALIASES[q]
  if (!group) group = Object.values(SYSTEM_ALIASES).find((terms) => terms.some((t) => String(t).toLowerCase() === q))
  const aliases = Array.from(new Set((group || [q]).map((x) => String(x).toLowerCase())))
  return list.filter((file) => {
    const hay = [file && file.relPath, file && file.path, file && file.system].filter(Boolean).join(' ').toLowerCase()
    return aliases.some((a) => hay.includes(a))
  })
}

export function gitSnapshot(root) {
  const cwd = path.resolve(String(root || '.'))
  try {
    const out = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel', 'HEAD', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 1024 * 1024
    }).trim().split(/\r?\n/)
    if (out.length < 3) return null
    const top = out[0]
    const head = out[1]
    const branch = out[2]
    if (!head) return null
    let commitTime = ''
    try {
      commitTime = execFileSync('git', ['-C', cwd, 'show', '-s', '--format=%cI', head], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 1024 * 1024
      }).trim()
    } catch {}
    return { root: cwd, repoRoot: top, head, branch, commitTime }
  } catch {
    return null
  }
}

function repoPathToScanRoot(root, repoRoot, file) {
  const canonical = (value) => {
    let p = path.resolve(String(value || '.'))
    try { p = realpathSync.native(p) } catch {}
    return p.replace(/\\/g, '/').replace(/\/+$/, '')
  }
  const relRoot = path.posix.relative(canonical(repoRoot), canonical(root)).replace(/\/+$/, '')
  const clean = String(file || '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (!relRoot) return clean
  if (clean === relRoot) return ''
  if (clean.startsWith(relRoot + '/')) return clean.slice(relRoot.length + 1)
  return ''
}

export function gitChangesSince(root, commit) {
  const cwd = path.resolve(String(root || '.'))
  const result = { root: cwd, sinceCommit: String(commit || ''), commits: [], files: [], error: '' }
  if (!commit || !/^[0-9a-fA-F]{4,64}$/.test(String(commit))) {
    result.error = 'invalid commit hash'
    return result
  }
  const snap = gitSnapshot(cwd)
  if (!snap) {
    result.error = 'not a git repository or git unavailable'
    return result
  }
  try {
    execFileSync('git', ['-C', cwd, 'rev-parse', '--verify', String(commit) + '^{commit}'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 1024 * 1024
    }).trim()
    const raw = execFileSync('git', ['-C', cwd, 'log', '--format=@@%H%x09%aI%x09%s', '--name-only', String(commit) + '..HEAD', '--'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, maxBuffer: 8 * 1024 * 1024
    })
    const files = new Set()
    let current = null
    for (const line of String(raw || '').split(/\r?\n/)) {
      if (!line.trim()) continue
      if (line.startsWith('@@')) {
        const [hash, date, ...subject] = line.slice(2).split('\t')
        current = { hash, date: date || '', subject: subject.join('\t') }
        result.commits.push(current)
        continue
      }
      if (!current) continue
      const rel = repoPathToScanRoot(cwd, snap.repoRoot, line.trim())
      if (rel) files.add(rel)
    }
    result.files = [...files].sort()
    result.head = snap.head
  } catch (error) {
    result.error = error && error.message ? error.message.slice(0, 260) : String(error)
  }
  return result
}

function looksSensitive(text) {
  return SECRET_PATTERNS.some((re) => re.test(text))
}

export function isIgnoredPath(file, root) {
  const rel = root ? safeRel(root, file) : String(file)
  const parts = rel.split('/')
  if (parts.some((part) => IGNORE_DIRS.has(part.toLowerCase()))) return 'ignored-directory'
  const base = path.basename(file)
  // Luban 等工具生成的 __beans__/__enums__ 元数据表与 Office 临时文件不是项目知识，不能污染事实层。
  if (/^(?:__|~\$)/.test(base)) return 'generated-metadata'
  if (IGNORE_FILE_PATTERNS.some((re) => re.test(file.replace(/\\/g, '/')))) return 'sensitive-file'
  return ''
}

export function inferDomain(text) {
  const s = String(text || '').toLowerCase()
  if (/抽卡|保底|掉落|奖励|数值|概率|权重|价格|经济|货币|商店|礼包|weight|price|cost|reward|drop|shop|item|rarity|prob/.test(s)) return 'economy'
  if (/战斗|伤害|血量|技能|攻击|护盾|怪物|关卡|波次|battle|skill|damage|enemy|wave/.test(s)) return 'combat'
  if (/活动|节日|运营|轮盘|转盘|积分|任务|event|activity/.test(s)) return 'event'
  if (/界面|交互|按钮|弹窗|升星窗|ui|dialog|button|prefab/.test(s)) return 'uiux'
  if (/代码|接口|函数|类|配置|字段|字段定义|表结构|服务|config|code|function|class|api/.test(s)) return 'tech'
  if (/成长|升星|等级|养成|解锁|growth|level|upgrade|exp/.test(s)) return 'growth'
  return 'tech'
}

async function walkFiles(root, options, out = []) {
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return out
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const full = path.join(root, entry.name)
    const rel = safeRel(options.rootReal || options.root, full)
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name.toLowerCase())) {
        options.ignored[full] = 'ignored-directory'
        continue
      }
      await walkFiles(full, { ...options, rootReal: options.rootReal || options.root }, out)
      continue
    }
    if (!entry.isFile()) continue
    if (out.length >= options.maxFiles) {
      options.truncated = true
      continue
    }
    const ext = extOf(entry.name)
    if (!TEXT_EXTENSIONS.has(ext)) {
      options.ignored[full] = 'unsupported-extension'
      continue
    }
    const skip = isIgnoredPath(full, options.rootReal || options.root)
    if (skip) {
      options.ignored[full] = skip
      continue
    }
    let info
    try { info = await stat(full) } catch { options.ignored[full] = 'stat-failed'; continue }
    const maxBytes = ext === '.xlsx' || ext === '.xls' ? Math.min(options.maxFileBytes * 4, MAX_XLSX_BYTES) : options.maxFileBytes
    if (info.size > maxBytes) {
      options.ignored[full] = 'too-large'
      continue
    }
    if (info.size === 0) {
      options.ignored[full] = 'empty'
      continue
    }
    out.push({ path: full, relPath: rel, ext, size: info.size, mtimeMs: info.mtimeMs })
  }
  return out
}

export async function scanProject(root, options = {}) {
  const rootAbs = path.resolve(String(root || ''))
  if (!rootAbs || !existsSync(rootAbs)) throw new Error('project root not found: ' + root)
  const state = {
    root: rootAbs,
    rootReal: rootAbs,
    ignored: {},
    maxFiles: Number(options.maxFiles) || 50000,
    maxFileBytes: Number(options.maxFileBytes) || MAX_DEFAULT_FILE_BYTES,
    truncated: false
  }
  const files = await walkFiles(rootAbs, state)
  const eligible = files.filter((f) => (options.includeExts ? options.includeExts.includes(f.ext) : true))
  const byExt = {}
  let totalBytes = 0
  for (const file of files) {
    byExt[file.ext] = (byExt[file.ext] || 0) + 1
    totalBytes += file.size
  }
  const estimatedModelCalls = options.modelCallsPerFile === undefined ? 0 : Math.ceil(eligible.length * Number(options.modelCallsPerFile))
  return {
    root: rootAbs,
    scannedAt: nowIso(),
    totalFiles: files.length,
    eligibleFiles: eligible.length,
    totalBytes,
    byExt,
    ignoredCount: Object.keys(state.ignored).length,
    ignoredReasons: Object.values(state.ignored).reduce((m, r) => { m[r] = (m[r] || 0) + 1; return m }, {}),
    truncated: state.truncated,
    estimatedModelCalls,
    estimatedInputTokens: eligible.reduce((sum, f) => sum + Math.ceil(f.size / 4.2), 0),
    estimatedOutputTokens: estimatedModelCalls * 600,
    files: eligible,
    ignoredSamples: Object.entries(state.ignored).slice(0, 20)
  }
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim()).slice(0, 200)
  const split = (line) => {
    const out = []
    let cur = ''
    let q = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (ch === '"') { q = !q; continue }
      if (ch === ',' && !q) { out.push(cur); cur = ''; continue }
      cur += ch
    }
    out.push(cur)
    return out.map((x) => x.trim())
  }
  return lines.map(split)
}

function flattenJson(value, prefix = '', out = [], depth = 0) {
  if (out.length >= 80 || depth > 4) return out
  if (value === null || typeof value !== 'object') {
    out.push([prefix || 'value', value])
    return out
  }
  if (Array.isArray(value)) {
    out.push([prefix || 'array', '[' + value.length + ' items]'])
    if (value.length && typeof value[0] === 'object') flattenJson(value[0], (prefix || '') + '[0]', out, depth + 1)
    return out
  }
  for (const [k, v] of Object.entries(value)) {
    if (out.length >= 80) break
    flattenJson(v, prefix ? prefix + '.' + k : k, out, depth + 1)
  }
  return out
}

function chunkText(text, title, kind, locator, maxChars = MAX_CHUNK_CHARS) {
  const clean = String(text || '').trim()
  if (!clean) return []
  const out = []
  for (let i = 0; i < clean.length; i += maxChars) {
    out.push({ title: title + (i ? '（续）' : ''), content: clean.slice(i, i + maxChars), kind, locator: locator + (i ? ' +' + i + '字' : '') })
  }
  return out.slice(0, 12)
}

async function parseXlsx(file, info) {
  let XLSX
  try {
    const mod = await import('xlsx')
    XLSX = mod.default || mod
  } catch {
    return { skipped: 'xlsx-parser-unavailable', error: 'XLSX 解析组件未安装（可选依赖 xlsx）' }
  }
  let workbook
  try {
    workbook = XLSX.readFile(file, { cellDates: false, cellText: true })
  } catch (error) {
    return { skipped: 'xlsx-parse-failed', error: error && error.message ? error.message : String(error) }
  }
  const chunks = []
  const facts = []
  const sheets = workbook.SheetNames || []
  for (const sheetName of sheets.slice(0, 12)) {
    const sheet = workbook.Sheets[sheetName]
    if (!sheet || !sheet['!ref']) continue
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })
    const header = (rows[0] || []).map((v) => String(v).trim())
    const sample = rows.slice(1, 21)
    const preview = [header, ...sample].slice(0, 14).map((row) => row.slice(0, 24).join(' | ')).join('\n')
    chunks.push({ title: info.relPath + ' · ' + sheetName, content: '工作表 ' + sheetName + ' 共 ' + Math.max(0, rows.length - 1) + ' 行数据；字段：' + header.join('、') + '\n抽样：\n' + preview, kind: 'table', locator: info.relPath + '#' + sheetName + '!' + sheet['!ref'] })
    for (let r = 0; r < Math.min(sample.length, 4); r++) {
      const row = sample[r]
      const pairs = []
      for (let c = 0; c < Math.min(header.length, row.length); c++) {
        const h = header[c]
        const v = String(row[c] == null ? '' : row[c]).trim()
        if (h && v) pairs.push(h + '=' + v)
      }
      if (pairs.length) facts.push({ title: info.relPath + ' · ' + sheetName + ' 第 ' + (r + 2) + ' 行', brief: pairs.slice(0, 6).join('；'), content: pairs.join('；'), type: 'metric', locator: info.relPath + '#' + sheetName + '!row' + (r + 2), quote: pairs.slice(0, 6).join('；') })
    }
  }
  return { chunks, facts, workbook: { sheets: sheets.length } }
}

function localFactsForFile(info, parsed) {
  const facts = []
  const push = (item) => { if (item && facts.length < DEFAULT_MAX_FACTS_PER_FILE) facts.push(item) }
  const ext = info.ext
  const rel = info.relPath
  if (ext === '.csv') {
    const rows = parsed.rows
    const header = rows[0] || []
    for (let r = 1; r < Math.min(rows.length, 5); r++) {
      const row = rows[r]
      if (!row || !row.length) continue
      const pairs = []
      for (let c = 0; c < Math.min(header.length, row.length); c++) if (header[c] && row[c] !== '') pairs.push(header[c] + '=' + row[c])
      if (pairs.length) push({ title: rel + ' · ' + (row[0] || '第 ' + r + ' 行'), brief: pairs.slice(0, 8).join('；'), content: pairs.join('；'), type: 'metric', locator: rel + ':row ' + (r + 1), quote: pairs.slice(0, 8).join('；') })
    }
  } else if (ext === '.json') {
    for (const [key, value] of parsed.flat.slice(0, 6)) {
      const text = String(value)
      if (text.length > 1 && text.length < 500 && !looksSensitive(text)) push({ title: rel + ' · ' + key, brief: key + ' = ' + text.slice(0, 100), content: key + ' 的值为 ' + text, type: /(num|count|max|min|rate|prob|price|id|保底|概率|数量)/i.test(key) ? 'metric' : 'reference', locator: rel + ': ' + key, quote: key + '=' + text })
    }
  } else if (ext === '.yaml' || ext === '.yml') {
    for (const [key, value] of parsed.kv.slice(0, 6)) push({ title: rel + ' · ' + key, brief: key + ' = ' + value.slice(0, 100), content: key + ' 的配置值为 ' + value, type: 'rule', locator: rel + ': ' + key, quote: key + ':' + value })
  } else if (ext === '.lua' || ext === '.cs') {
    for (const def of parsed.definitions.slice(0, 6)) push({ title: rel + ' · ' + def.name, brief: def.line.slice(0, 120), content: '实现入口：' + def.line, type: 'reference', locator: rel + ':' + def.lineNo, quote: def.line })
  }
  return facts
}

export async function parseProjectFile(info) {
  const ext = info.ext
  if (ext === '.xlsx' || ext === '.xls') return parseXlsx(info.path, info)
  const buf = await readFile(info.path)
  const text = buf.toString('utf8').replace(/^\uFEFF/, '')
  if (!text.trim()) return { chunks: [], facts: [], skipped: 'empty' }
  if (looksSensitive(text)) return { chunks: [], facts: [], skipped: 'sensitive-content' }
  if (ext === '.json') {
    let data
    try { data = JSON.parse(text) } catch { return { chunks: chunkText(text, info.relPath, 'text', info.relPath), facts: [] } }
    const flat = flattenJson(data)
    const chunks = chunkText(flat.slice(0, 40).map(([k, v]) => k + ': ' + String(v).slice(0, 160)).join('\n'), info.relPath, 'config', info.relPath)
    return { chunks, facts: localFactsForFile(info, { flat }), rows: null }
  }
  if (ext === '.csv') {
    const rows = parseCsv(text)
    const header = rows[0] || []
    const preview = rows.slice(0, 18).map((r) => r.slice(0, 20).join(' | ')).join('\n')
    return { chunks: chunkText('字段：' + header.join('、') + '\n' + preview, info.relPath, 'table', info.relPath + ':1-' + Math.min(rows.length, 18)), facts: localFactsForFile(info, { rows }) }
  }
  if (ext === '.yaml' || ext === '.yml') {
    const kv = []
    for (const line of text.split(/\r?\n/).slice(0, 250)) {
      const m = line.match(/^\s*([A-Za-z0-9_.\-]+)\s*:\s*(.+?)\s*$/)
      if (m && m[2] && !/^[{[]/.test(m[2])) kv.push([m[1], m[2]])
    }
    return { chunks: chunkText(text.slice(0, MAX_CHUNK_CHARS * 3), info.relPath, 'config', info.relPath), facts: localFactsForFile(info, { kv }) }
  }
  if (ext === '.lua' || ext === '.cs') {
    const definitions = []
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < Math.min(lines.length, 2500); i++) {
      const line = lines[i].trim()
      if (/^(?:local\s+)?function\s+[\w.:]+|^[\w.:]+\s*=\s*function|^(?:public|private|protected|internal)\s+(?:static\s+)?(?:class|interface|struct|enum)\s+\w+|^[\w.]+\s*=\s*\{/.test(line)) definitions.push({ name: (line.match(/(?:function|class|interface|struct|enum)\s+([\w.:]+)|^([\w.]+)\s*=/) || [])[1] || (line.match(/^([\w.]+)\s*=/) || [])[1] || 'entry', line: line.slice(0, 180), lineNo: i + 1 })
      if (definitions.length >= 30) break
    }
    const chunks = []
    for (let i = 0; i < text.length && chunks.length < 4; i += 6000) chunks.push({ title: info.relPath + (i ? '（续）' : ''), content: text.slice(i, i + 6000), kind: 'code', locator: info.relPath + ':' + (Math.floor(i / 60) + 1) + '行' })
    return { chunks, facts: localFactsForFile(info, { definitions }) }
  }
  // Markdown / TXT
  const chunks = []
  if (ext === '.md' || ext === '.markdown') {
    const sections = text.split(/^#{1,3}\s+/m).filter(Boolean)
    for (let i = 0; i < Math.min(sections.length, 16); i++) {
      const sec = sections[i].trim()
      const firstLine = sec.split(/\r?\n/)[0].slice(0, 100)
      chunks.push({ title: firstLine || info.relPath, content: sec.slice(0, MAX_CHUNK_CHARS), kind: 'doc', locator: info.relPath + '#section-' + (i + 1) })
    }
  }
  if (!chunks.length) chunks.push(...chunkText(text, info.relPath, 'doc', info.relPath))
  return { chunks, facts: [] }
}

function fileId(relPath) {
  return 'doc_' + sha1(relPath)
}

function factEntryId(spaceId, relPath, fact, index, version = '') {
  return 'fact_' + sha1([spaceId, relPath, fact.locator || '', fact.title || '', index, version].join('|')).slice(0, 18)
}

function docEntryEvidence(doc, fact) {
  return { content: (fact.quote || fact.content || '').slice(0, 500), filePath: doc.relPath, locator: fact.locator || '', fileHash: doc.contentHash, observedAt: nowIso(), evidenceType: 'behavior', confidence: 0.82 }
}

const CONFIG_FILE_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls', '.json', '.yaml', '.yml'])

function factKeyOf(item) {
  if (!item) return ''
  if (item.locator) return String(item.locator)
  if (Array.isArray(item.evidence) && item.evidence[0] && item.evidence[0].locator) return String(item.evidence[0].locator)
  return String(item.title || '')
}

function factValueOf(item) {
  return String((item && (item.brief || item.content || item.title)) || '').trim()
}

function parseFactPairs(item) {
  const out = {}
  const text = String((item && (item.brief || item.content || item.title)) || '')
  for (const raw of text.split(/[;；]/)) {
    const part = raw.trim()
    if (!part) continue
    const eq = part.indexOf('=')
    if (eq > 0) {
      out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim()
      continue
    }
    const valueAt = part.indexOf(' 的值为 ')
    if (valueAt > 0) {
      out[part.slice(0, valueAt).trim()] = part.slice(valueAt + 5).trim()
      continue
    }
    const dot = part.indexOf(' · ')
    if (dot > 0) {
      out[part.slice(0, dot).trim()] = part.slice(dot + 3).trim()
    }
  }
  return out
}

function fieldsFromChunks(chunks) {
  const fields = []
  for (const chunk of chunks || []) {
    const m = String(chunk.content || '').match(/字段[：:]\s*([^\n]+)/)
    if (!m) continue
    for (const name of m[1].split(/[、,，]/)) {
      const clean = name.trim()
      if (clean && !fields.includes(clean)) fields.push(clean)
    }
  }
  return fields
}

function unionFieldNames(...lists) {
  const out = []
  for (const list of lists) for (const name of list || []) if (name && !out.includes(name)) out.push(name)
  return out
}

function fieldsFromParsedFile(info, parsed) {
  const ext = info.ext || extOf(info.relPath || info.path)
  const out = []
  if (ext === '.csv') {
    for (const name of (parsed && parsed.rows && parsed.rows[0]) || []) if (String(name).trim()) out.push(String(name).trim())
  } else if (ext === '.json') {
    for (const pair of (parsed && parsed.flat) || []) if (pair && pair[0]) out.push(String(pair[0]))
  } else if (ext === '.yaml' || ext === '.yml') {
    for (const pair of (parsed && parsed.kv) || []) if (pair && pair[0]) out.push(String(pair[0]))
  } else if (ext === '.xlsx' || ext === '.xls') {
    out.push(...fieldsFromChunks(parsed && parsed.chunks))
  }
  for (const fact of (parsed && parsed.facts) || []) out.push(...Object.keys(parseFactPairs(fact)))
  return unionFieldNames(out)
}

function describeParsedFact(fact) {
  return { key: factKeyOf(fact), locator: fact.locator || '', title: fact.title || '', value: factValueOf(fact) }
}

function describeEntryFact(entry) {
  return { key: factKeyOf(entry), locator: entryLocatorOf(entry), title: entry.title || '', value: factValueOf(entry), id: entry.id }
}

function entryLocatorOf(entry) {
  if (!entry) return ''
  if (Array.isArray(entry.evidence) && entry.evidence[0] && entry.evidence[0].locator) return String(entry.evidence[0].locator)
  return String(entry.title || '')
}

function diffFacts(oldFacts, newFacts) {
  const oldByKey = new Map(oldFacts.map((e) => [factKeyOf(e), e]))
  const newByKey = new Map((newFacts || []).map((f) => [factKeyOf(f), f]))
  const addedFacts = []
  const changedFacts = []
  const removedFacts = []
  const changedCells = []
  const removedCells = []
  for (const [key, fact] of newByKey) {
    const old = oldByKey.get(key)
    if (!old) {
      addedFacts.push(describeParsedFact(fact))
      continue
    }
    const before = factValueOf(old)
    const after = factValueOf(fact)
    if (before === after) continue
    const changed = { locator: key, title: fact.title || old.title || '', before, after, oldEntryId: old.id || '' }
    changedFacts.push(changed)
    const oldPairs = parseFactPairs(old)
    const newPairs = parseFactPairs(fact)
    const fields = unionFieldNames(Object.keys(oldPairs), Object.keys(newPairs))
    let cellCount = 0
    for (const field of fields) {
      const oldVal = oldPairs[field]
      const newVal = newPairs[field]
      if (oldVal !== newVal) {
        changedCells.push({ locator: key, field, before: oldVal === undefined ? '' : oldVal, after: newVal === undefined ? '' : newVal })
        cellCount += 1
      }
    }
    if (!cellCount) changedCells.push({ locator: key, field: 'value', before, after })
  }
  for (const [key, old] of oldByKey) {
    if (!newByKey.has(key)) {
      removedFacts.push(describeEntryFact(old))
      removedCells.push({ locator: key, field: 'value', before: factValueOf(old), after: '' })
    }
  }
  return { addedFacts, changedFacts, removedFacts, changedCells: changedCells.slice(0, 20), removedCells: removedCells.slice(0, 20) }
}

function affectedSystemsOf(relPath, oldDoc, facts, fields) {
  const dirs = String(relPath || '').split('/').slice(0, -1)
  const oldSystem = oldDoc && oldDoc.system && oldDoc.system !== 'root' ? [oldDoc.system] : []
  const inferred = inferDomain([relPath, ...(fields || []), ...(facts || []).map((f) => (f.title || '') + ' ' + (f.brief || f.content || ''))].join(' '))
  return unionFieldNames(oldSystem, dirs, [inferred])
}

export class DocumentIndexer {
  constructor({ store, spaceId, summarizer = null, now = () => new Date() }) {
    this.store = store
    this.spaceId = spaceId
    this.db = store.spaceDb(spaceId)
    this.summarizer = summarizer
    this.now = now
  }

  async preview(root, options = {}) {
    const cfg = resolveLearningMode(options.mode, options)
    const scan = await scanProject(root, {
      ...options,
      includeExts: cfg.includeExts,
      maxFiles: cfg.maxFiles,
      maxFileBytes: cfg.maxFileBytes
    })
    const scannedInMode = scan.files.length
    const files = options.system ? filterFilesBySystem(scan.files, options.system) : scan.files.slice()
    const byExt = {}
    let totalBytes = 0
    let estimatedChunks = 0
    for (const file of files) {
      byExt[file.ext] = (byExt[file.ext] || 0) + 1
      totalBytes += file.size
      estimatedChunks += Math.max(1, Math.ceil(file.size / (MAX_CHUNK_CHARS * 1.5)))
    }
    const externalAllowed = options.allowExternalModel === true
    const estimatedModelCalls = options.estimateModelCalls !== undefined
      ? Math.max(0, Number(options.estimateModelCalls) || 0)
      : (externalAllowed ? Math.ceil(files.length * cfg.modelCallsPerFile) : 0)
    const estimatedInputTokens = files.reduce((sum, f) => sum + Math.ceil(f.size / 4.2), 0)
    const estimatedOutputTokens = estimatedModelCalls * 600
    const excludedByMode = Math.max(0, scan.totalFiles - scannedInMode)
    const filteredBySystem = Math.max(0, scannedInMode - files.length)
    return {
      root: scan.root, mode: cfg.key, modeLabel: cfg.label,
      totalFiles: files.length, supportedFilesInDirectory: scan.totalFiles, eligibleFiles: files.length, totalBytes,
      byExt, ignoredCount: scan.ignoredCount, ignoredReasons: scan.ignoredReasons, truncated: scan.truncated,
      scanScope: {
        roots: [scan.root], mode: cfg.key, includeExts: cfg.includeExts,
        excludes: ['生成目录（Library/Temp/Logs/obj/build 等）', '依赖目录与版本库', '二进制资源与不支持扩展名', '敏感凭据文件', '用户提供的排除范围'],
        system: options.system || '', scopeNote: cfg.scopeNote
      },
      excludedContent: {
        ignoredCount: scan.ignoredCount, ignoredReasons: scan.ignoredReasons,
        excludedByMode, excludedExts: cfg.excludedExts, filteredBySystem
      },
      estimatedAnalysis: { files: files.length, bytes: totalBytes, chunks: estimatedChunks },
      estimatedModelCalls, estimatedInputTokens, estimatedOutputTokens,
      modelPolicy: {
        localOnly: !externalAllowed, externalAllowed,
        estimatedExternalCalls: estimatedModelCalls,
        dailyModelCalls: cfg.dailyModelCalls, dailyTokens: cfg.dailyTokens,
        note: externalAllowed
          ? '仅在显式允许外部模型且配置预算时调用；默认本地解析为 0 次调用。'
          : '本地解析，0 次外部模型调用；未显式 allowExternalModel=true 时不会把项目资料发送给模型。'
      },
      samples: files.slice(0, 30).map((f) => ({ relPath: f.relPath, ext: f.ext, size: f.size })),
      ignoredSamples: scan.ignoredSamples,
      note: '未扫描完成前不会写库。' + (externalAllowed ? '已显式允许外部模型；预算耗尽会暂停并保留断点。' : '本地解析计 0 次模型调用；只有显式 allowExternalModel=true 且配置摘要器与预算时才可能产生模型消耗。')
    }
  }

  async createJob({ root, options = {} }) {
    const cfg = resolveLearningMode(options.mode, options)
    const scan = await scanProject(root, {
      ...options,
      includeExts: cfg.includeExts,
      maxFiles: cfg.maxFiles,
      maxFileBytes: cfg.maxFileBytes
    })
    let files = scan.files.map((f) => ({ path: f.path, relPath: f.relPath, ext: f.ext, size: f.size, mtimeMs: f.mtimeMs }))
    if (options.system) files = filterFilesBySystem(files, options.system)
    const git = gitSnapshot(scan.root)
    const explicitSince = String(options.sinceCommit || '').trim()
    const wantIncremental = Boolean(explicitSince || options.gitIncremental)
    let gitInfo = git ? { head: git.head, branch: git.branch, commitTime: git.commitTime, sinceCommit: '', incremental: false } : null
    if (wantIncremental) {
      let sinceBase = explicitSince
      if (!sinceBase) {
        const last = this.db.getArtifact('learning.git', 'last')
        if (last && path.resolve(last.root || '') === path.resolve(scan.root)) sinceBase = String(last.head || '')
      }
      if (git && sinceBase) {
        const changes = gitChangesSince(scan.root, sinceBase)
        if (!changes.error) {
          const changedSet = new Set(changes.files.map(normalizeRel))
          files = files.filter((f) => changedSet.has(normalizeRel(f.relPath)))
          gitInfo = { head: git.head, branch: git.branch, commitTime: git.commitTime, sinceCommit: sinceBase, incremental: true, changedFiles: changes.files, commits: changes.commits, error: '' }
        } else {
          gitInfo = { head: git.head, branch: git.branch, commitTime: git.commitTime, sinceCommit: sinceBase, incremental: true, changedFiles: null, commits: [], error: changes.error, note: '增量基线不可用，本次按当前扫描范围全量处理，未跳过任何文件。' }
        }
      } else {
        gitInfo = git
          ? { head: git.head, branch: git.branch, commitTime: git.commitTime, sinceCommit: '', incremental: true, changedFiles: null, commits: [], note: '尚无可用增量基线，本次按当前扫描范围全量处理。' }
          : { head: '', sinceCommit: '', incremental: true, changedFiles: null, commits: [], note: '当前目录不是 Git 仓库或 Git 不可用，本次按当前扫描范围全量处理。' }
      }
    }
    const modeExplicit = options.mode !== undefined && options.mode !== null && String(options.mode).trim() !== ''
    const allowExplicit = options.allowExternalModel !== undefined
    // 3.0 旧测试/旧调用只注入 summarizer 且传 dailyModelCalls，没有 mode 与 allowExternalModel；
    // 该历史路径保持行为。任何新式显式 mode 或 allowExternalModel 参数都严格按显式授权判断。
    const legacySummaryFallback = !modeExplicit && !allowExplicit && Boolean(this.summarizer) && Number(options.dailyModelCalls) > 0
    const externalAllowed = options.allowExternalModel === true || legacySummaryFallback
    const id = 'job_' + sha1([this.spaceId, scan.root, nowIso(), Math.random()].join('|')).slice(0, 16)
    const now = nowIso()
    const job = {
      id, type: 'learn_project', status: 'pending', root: scan.root, cursor: 0, total: files.length,
      processed: 0, changed: 0, failed: 0, modelCalls: 0, tokensUsed: 0,
      createdAt: now, updatedAt: now,
      checkpoint: {
        files,
        budget: { dailyModelCalls: cfg.dailyModelCalls, dailyTokens: cfg.dailyTokens, maxFileBytes: cfg.maxFileBytes, allowExternalModel: externalAllowed },
        git: gitInfo,
        changedFiles: []
      },
      payload: {
        options: {
          mode: cfg.key, includeExts: cfg.includeExts, system: options.system || '', sinceCommit: explicitSince,
          gitIncremental: Boolean(options.gitIncremental), allowExternalModel: externalAllowed,
          legacySummaryFallback, deepHistory: cfg.deepHistory, dailyModelCalls: cfg.dailyModelCalls, dailyTokens: cfg.dailyTokens
        },
        phases: initialPhases(),
        summary: null
      }
    }
    this._saveJob(job)
    return this.getJob(job.id)
  }

  pause(jobId) { return this._setJobStatus(jobId, 'paused') }
  resume(jobId) { return this._setJobStatus(jobId, 'pending') }
  cancel(jobId) { return this._setJobStatus(jobId, 'cancelled') }
  retry(jobId) { return this._setJobStatus(jobId, 'pending', { error: '' }) }

  _setJobStatus(jobId, status, extra = {}) {
    const job = this.getJob(jobId)
    if (!job) throw new Error('job not found: ' + jobId)
    const updated = { ...job, status, updatedAt: nowIso(), ...extra }
    this._saveJob(updated)
    return this.getJob(jobId)
  }

  _saveJob(job) {
    const phases = Array.isArray(job.phases) && job.phases.length ? job.phases : initialPhases()
    const payload = { ...(job.payload || {}), phases }
    this.db.saveJob({ ...job, payload, phases })
    return job
  }

  _patchPhase(job, key, status, detail = '') {
    const phase = (job.phases || []).find((p) => p.key === key)
    if (!phase) return
    const now = nowIso()
    phase.status = status
    if (status === 'running' && !phase.startedAt) phase.startedAt = now
    if (['done', 'skipped', 'failed'].includes(status)) phase.finishedAt = now
    if (detail) phase.detail = detail
    job.updatedAt = now
    this._saveJob(job)
  }

  getJob(jobId) {
    return hydrateJob(this.db.getJob(jobId))
  }

  listJobs() {
    return this.db.listJobs().map(hydrateJob)
  }

  _hashFile(file) {
    return readFile(file).then((buf) => sha256(buf))
  }

  _isDocFact(entry) {
    return entry && entry.epistemic && ['config-fact', 'code-fact', 'document-fact'].includes(entry.epistemic)
  }

  _markSourceMissing(doc, now) {
    for (const entry of this.db.listEntries()) {
      if (!this._isDocFact(entry) || entry.sourceDocumentId !== doc.id) continue
      entry.sourceStatus = 'missing'
      entry.needsRevalidation = true
      entry.status = 'deprecated'
      entry.validTo = now
      entry.updatedAt = now
      this.db.putEntry(entry)
    }
    const d = { ...doc, status: 'missing', updatedAt: now }
    this.db.putDocument({ ...d, lastLearnedAt: d.lastLearnedAt || now, payload: { ...(d.payload || {}), sourceStatus: 'missing' } })
    try {
      this.db.recordKnowledgeEvent({
        kind: 'source_missing', at: now, system: doc.system || '', title: doc.rel_path || doc.relPath || doc.path,
        summary: '来源文件已删除或失效，相关派生事实停止参与现行知识推断。', refType: 'document', refId: doc.id,
        detail: { relPath: doc.rel_path || doc.relPath || '', status: 'missing' }, source: 'active-learning'
      })
    } catch {}
  }

  _upsertFacts(doc, parsed, system, now) {
    const facts = Array.isArray(parsed.facts) ? parsed.facts : []
    const created = []
    for (let i = 0; i < facts.length; i++) {
      const fact = facts[i]
      if (!fact || !fact.title || looksSensitive(fact.content || '')) continue
      const id = factEntryId(this.spaceId, doc.relPath, fact, i, doc.contentHash)
      if (this.db.getEntry(id)) continue
      const type = ['metric', 'rule', 'process', 'reference', 'decision'].includes(fact.type) ? fact.type : 'reference'
      const entry = {
        id, title: fact.title, brief: (fact.brief || fact.content || '').slice(0, 120), content: fact.content || fact.brief || '',
        deep: '', type, domains: [inferDomain(doc.relPath + ' ' + fact.title + ' ' + (fact.content || ''))], tags: [doc.ext.replace('.', ''), system].filter(Boolean),
        status: 'active', scope: 'project', projectId: this.spaceId, protectionLevel: 'normal',
        confidence: 0.82, importance: 0.5, createdAt: now, updatedAt: now,
        validFrom: doc.gitCommit ? now : now, validTo: '', observedAt: now, lastVerifiedAt: now, sourceVersion: doc.gitCommit || doc.contentHash,
        source: { kind: 'file', label: '主动学习：' + doc.relPath }, sourceDocumentId: doc.id, sourceDocumentPath: doc.relPath,
        sourceStatus: 'ready', epistemic: doc.ext === '.csv' || doc.ext === '.json' || doc.ext === '.yaml' || doc.ext === '.yml' || doc.ext === '.xlsx' || doc.ext === '.xls' ? 'config-fact' : 'code-fact',
        evidence: [{ id: 'ev_' + sha1(id).slice(0, 12), content: (fact.quote || fact.content || '').slice(0, 500), sourceConversation: '', evidenceType: 'behavior', confidence: 0.82, filePath: doc.relPath, locator: fact.locator || '', fileHash: doc.contentHash, observedAt: now }],
        versions: [], history: [{ at: now, note: '主动学习：从 ' + doc.relPath + ' 提取（' + (fact.locator || '') + '）' }],
        usageCount: 0, lastUsedAt: '', supersededBy: '', supersedes: ''
      }
      this.db.putEntry(entry)
      created.push(entry)
    }
    return created
  }

  async _processFile(file, job, now) {
    const full = file.path
    if (!existsSync(full)) return { skipped: 'missing-before-read' }
    const contentHash = await this._hashFile(full)
    const absFull = path.resolve(full).replace(/\\/g, '/').toLowerCase()
    const byPath = this.db.getDocumentByPath(full)
    let docId = byPath ? byPath.id : fileId(file.relPath)
    const candidate = byPath || this.db.getDocument(docId)
    if (!byPath && candidate && candidate.path && path.resolve(candidate.path).replace(/\\/g, '/').toLowerCase() !== absFull) {
      // 同一空间可能先后学习两个根目录，而 relPath 恰好相同（如 README.md）。
      // 不能覆盖另一个根目录的文档：为后来者生成基于空间的根路径无关 id。
      docId = 'doc_' + sha1([this.spaceId, absFull].join('|')).slice(0, 40)
    }
    const old = byPath || this.db.getDocument(docId)
    if (old && old.content_hash === contentHash && old.status === 'ready') return { skipped: 'unchanged', hash: contentHash }
    const info = { ...file, relPath: file.relPath, ext: file.ext || extOf(full) }
    const parsed = await parseProjectFile(info)
    if (parsed.skipped) return { skipped: parsed.skipped, error: parsed.error || '' }
    const nowText = now.toISOString()
    // 内容版本变化：旧派生素材先标记来源被替代，历史版本保留。
    if (old && old.content_hash !== contentHash) {
      for (const entry of this.db.listEntries()) {
        if (this._isDocFact(entry) && entry.sourceDocumentId === old.id && entry.sourceVersion !== contentHash) {
          entry.status = 'deprecated'
          entry.validTo = nowText
          entry.sourceStatus = 'superseded'
          entry.updatedAt = nowText
          this.db.putEntry(entry)
        }
      }
    }
    const system = file.relPath.split('/').slice(0, -1).join('/') || 'root'
    const doc = {
      id: docId, path: full, relPath: file.relPath, ext: info.ext, contentHash, size: file.size, mtimeMs: file.mtimeMs,
      system, status: 'ready', parseError: '', indexVersion: 1, gitCommit: '', lastLearnedAt: nowText, sourceVersion: contentHash,
      summary: parsed.chunks?.[0]?.content?.slice(0, 200) || '', payload: { chunks: parsed.chunks?.length || 0 }
    }
    this.db.putDocument(doc)
    const chunks = (parsed.chunks || []).map((c, i) => ({
      id: 'chk_' + sha1([docId, i, c.title || ''].join('|')).slice(0, 16), docId, ordinal: i, title: c.title || file.relPath,
      content: c.content || '', kind: c.kind || 'text', locator: c.locator || file.relPath, system, validTo: '', payload: { sourceHash: contentHash }
    }))
    this.db.replaceChunks(docId, chunks)
    const created = this._upsertFacts(doc, parsed, system, nowText)
    try {
      this.db.recordKnowledgeEvent({
        kind: 'files_changed', at: nowText, system, title: file.relPath,
        summary: (old ? '文件内容已更新：' : '新文件已学习：') + file.relPath,
        refType: 'document', refId: docId,
        detail: { change: old ? (old.status === 'missing' ? 'restored' : 'modified') : 'added', relPath: file.relPath, facts: created.length, chunks: chunks.length, contentHash },
        source: 'active-learning'
      })
    } catch {}
    return { changed: 1, created: created.length, hash: contentHash, docId, chunks: chunks.length }
  }

  async _reconcileRemovedAndMoves(files, job) {
    const current = new Set(files.map((f) => f.relPath))
    const jobRoot = path.resolve(job.root || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    const docs = this.db.listDocuments().filter((d) => {
      if (!jobRoot || !d.path) return true
      const abs = path.resolve(d.path).replace(/\\/g, '/').toLowerCase()
      return abs.startsWith(jobRoot + '/')
    })
    const gone = docs.filter((d) => d.status === 'ready' && !current.has(d.rel_path))
    const moved = []
    for (const doc of gone) {
      const newFile = files.find((f) => !this.db.getDocumentByPath(f.path) && f.size === doc.size)
      if (!newFile) continue
      let hash = ''
      try { hash = await this._hashFile(newFile.path) } catch { continue }
      if (hash !== doc.content_hash) continue
      // 移动：保留同一文档 id、hash 与所有派生知识，仅更新路径/指纹。
      this.db.db.prepare('UPDATE documents SET path=?, rel_path=?, mtime_ms=? WHERE id=?').run(newFile.path, newFile.relPath, newFile.mtimeMs, doc.id)
      for (const entry of this.db.listEntries()) {
        if (entry.sourceDocumentId === doc.id) {
          entry.sourceDocumentPath = newFile.relPath
          this.db.putEntry(entry)
        }
      }
      moved.push({ from: doc.rel_path, to: newFile.relPath })
      // 从本轮处理列表去掉已移动文件
      const idx = files.findIndex((f) => f.path === newFile.path)
      if (idx >= 0) files[idx]._moved = true
    }
    const stillGone = docs.filter((d) => d.status === 'ready' && !current.has(d.rel_path) && !moved.some((m) => m.from === d.rel_path))
    for (const doc of stillGone) this._markSourceMissing(doc, nowIso())
    return { moved, removed: stillGone.map((d) => d.rel_path) }
  }

  _structureFromFiles(files) {
    const dirs = new Map()
    const inferredDomains = {}
    for (const file of files || []) {
      const rel = String(file.relPath || '').replace(/\\/g, '/')
      const dir = rel.split('/').slice(0, -1).join('/') || 'root'
      dirs.set(dir, (dirs.get(dir) || 0) + 1)
      const domain = inferDomain(rel)
      inferredDomains[domain] = (inferredDomains[domain] || 0) + 1
    }
    const directories = [...dirs.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 60)
      .map(([dirPath, count]) => ({ path: dirPath, count }))
    return { directories, inferredDomains }
  }

  async runJob(jobId, { onProgress = null } = {}) {
    let job = this.getJob(jobId)
    if (!job) throw new Error('job not found: ' + jobId)
    if (['cancelled', 'completed'].includes(job.status)) return job
    const files = Array.isArray(job.checkpoint.files) ? job.checkpoint.files : []
    const budget = job.checkpoint.budget || { dailyModelCalls: 0, dailyTokens: 0 }
    const now = this.now()
    job.status = 'running'
    job.updatedAt = nowIso()
    this._saveJob(job)
    const total = files.length

    if (job.cursor === 0) {
      this._patchPhase(job, 'index', 'running', '建立文件索引')
      const rec = await this._reconcileRemovedAndMoves(files, job)
      job.checkpoint.moved = rec.moved
      job.checkpoint.removed = rec.removed
      this._patchPhase(job, 'index', 'done', '已索引 ' + files.length + ' 个文件')
    } else {
      const facts = (job.phases || []).find((p) => p.key === 'facts')
      if (facts && !['done', 'skipped', 'failed'].includes(facts.status)) this._patchPhase(job, 'facts', 'running', facts.detail || '继续提取关键事实')
    }

    if (!files.length) {
      for (const key of ['structure', 'systems', 'facts', 'evidence', 'cognition', 'brain']) {
        this._patchPhase(job, key, 'skipped', '当前任务没有符合条件的文件，未执行该阶段')
      }
      job.status = 'completed'
      job.finishedAt = nowIso()
      job.updatedAt = job.finishedAt
      job.payload = { ...(job.payload || {}), summary: { ...(job.payload?.summary || {}), files: 0, changed: 0, skippedReason: 'empty-scope' } }
      this._saveJob(job)
      try {
        this.db.recordKnowledgeEvent({ kind: 'learning_completed', at: job.finishedAt, title: '学习范围为空', summary: '当前模式/系统/Git 增量范围内没有需要学习的文件。', refType: 'job', refId: job.id, detail: { processed: 0, changed: 0, files: 0 }, source: 'active-learning' })
      } catch {}
      return this.getJob(jobId)
    }

    if (job.cursor === 0) {
      this._patchPhase(job, 'structure', 'running', '识别目录与资料类型')
      const structure = this._structureFromFiles(files)
      job.payload = { ...(job.payload || {}), summary: { ...(job.payload?.summary || {}), structure, directories: structure.directories.length } }
      try {
        this.db.putArtifact('learning.structure', {
          id: 'last', root: job.root, spaceId: this.spaceId, mode: job.payload?.options?.mode || 'standard',
          directories: structure.directories, inferredDomains: structure.inferredDomains, totalFiles: files.length, generatedAt: nowIso()
        })
      } catch {}
      this._patchPhase(job, 'structure', 'done', '识别 ' + structure.directories.length + ' 个目录索引')
      this._patchPhase(job, 'systems', 'running', '建立系统与模块索引')
      job.payload.summary.systems = structure.directories.slice(0, 20).map((d) => d.path)
      this._patchPhase(job, 'systems', 'done', '形成 ' + structure.directories.length + ' 个文件模块索引（未直接写入正式知识对象）')
      this._patchPhase(job, 'facts', 'running', '提取关键事实')
    }

    for (let i = job.cursor; i < files.length; i++) {
      const fresh = this.getJob(jobId)
      if (fresh.status === 'paused') {
        job.status = 'paused'; job.cursor = i; job.updatedAt = nowIso(); this._saveJob(job); return this.getJob(jobId)
      }
      if (fresh.status === 'cancelled') {
        job.status = 'cancelled'; job.cursor = i; job.updatedAt = nowIso(); this._saveJob(job); return this.getJob(jobId)
      }
      const externalAllowed = budget.allowExternalModel === true || (budget.allowExternalModel === undefined && Boolean(this.summarizer) && Number(budget.dailyModelCalls) > 0)
      if (externalAllowed && this.summarizer && budget.dailyModelCalls > 0 && job.modelCalls >= budget.dailyModelCalls) {
        job.status = 'paused_budget'; job.cursor = i; job.error = '每日模型调用预算已用完，已暂停在断点'; job.updatedAt = nowIso(); this._saveJob(job); return this.getJob(jobId)
      }
      const file = files[i]
      if (file._moved) {
        job.processed += 1; job.cursor = i + 1; job.updatedAt = nowIso(); this._saveJob(job); continue
      }
      try {
        const res = await this._processFile(file, job, now)
        if (res?.changed) {
          job.changed += 1
          job.checkpoint.changedFiles = Array.isArray(job.checkpoint.changedFiles) ? job.checkpoint.changedFiles : []
          if (!job.checkpoint.changedFiles.includes(file.relPath)) job.checkpoint.changedFiles.push(file.relPath)
          job.payload = { ...(job.payload || {}), factsCreated: (Number(job.payload?.factsCreated) || 0) + (Number(res.created) || 0) }
        }
        job.processed += 1
        // 可选模型摘要：本地解析为 0 调用；预算耗尽时暂停并保留断点，不丢弃已做文件。
        if (externalAllowed && this.summarizer && budget.dailyModelCalls > 0 && res?.changed) {
          if (job.modelCalls >= budget.dailyModelCalls) {
            job.status = 'paused_budget'; job.cursor = i + 1; job.error = '每日模型调用预算已用完，已暂停在断点'; job.updatedAt = nowIso(); this._saveJob(job); return this.getJob(jobId)
          }
          const textForSummary = (await parseProjectFile({ ...file, ext: file.ext || extOf(file.path) }))?.chunks?.slice(0, 4).map((c) => c.content).join('\n') || ''
          const summary = await this.summarizer(textForSummary.slice(0, 4000))
          job.modelCalls += 1
          job.tokensUsed += estimateTokens(textForSummary) + estimateTokens(summary)
          if (summary) {
            const d = this.db.getDocument(res.docId || fileId(file.relPath))
            if (d) this.db.updateDocumentSummary(d.id, String(summary).slice(0, 1000))
          }
          if (budget.dailyTokens > 0 && job.tokensUsed >= budget.dailyTokens) {
            job.status = 'paused_budget'; job.cursor = i + 1; job.error = '每日 Token 预算已用完，已暂停在断点'; job.updatedAt = nowIso(); this._saveJob(job); return this.getJob(jobId)
          }
        }
      } catch (error) {
        job.failed += 1
        job.processed += 1
      }
      job.cursor = i + 1
      job.total = total
      job.updatedAt = nowIso()
      if (job.processed % 5 === 0 || i === files.length - 1 || onProgress) {
        this._saveJob(job)
        if (typeof onProgress === 'function') onProgress({ jobId, processed: job.processed, total, changed: job.changed, failed: job.failed, status: job.status, phase: 'facts' })
      }
    }

    job = this.getJob(jobId) || job
    if (['paused', 'cancelled', 'paused_budget'].includes(job.status)) return job

    const docFacts = () => this.db.listEntries().filter((e) => this._isDocFact(e) && e.status === 'active')
    const factsCount = docFacts().length
    this._patchPhase(job, 'facts', 'done', '已处理 ' + files.length + ' 个文件，其中 ' + job.changed + ' 个发生变化；有效文件事实 ' + factsCount + ' 条')

    this._patchPhase(job, 'evidence', 'running', '汇总来源、证据与依赖')
    const activeFacts = docFacts()
    const evidenceCount = activeFacts.reduce((sum, e) => sum + (Array.isArray(e.evidence) ? e.evidence.length : 0), 0)
    const chunkCount = Number(this.db.stats().chunks || 0)
    job.payload = { ...(job.payload || {}), summary: { ...(job.payload?.summary || {}), evidence: { facts: activeFacts.length, evidence: evidenceCount, chunks: chunkCount }, factsCreated: Number(job.payload?.factsCreated) || 0 } }
    if (evidenceCount > 0 || chunkCount > 0) this._patchPhase(job, 'evidence', 'done', activeFacts.length + ' 条有效事实，' + evidenceCount + ' 条证据，' + chunkCount + ' 个来源分块')
    else this._patchPhase(job, 'evidence', 'skipped', '没有可建立的来源证据（文件可能全部被跳过或无法解析）')

    let refresh = null
    let refreshError = ''
    this._patchPhase(job, 'cognition', 'running', '刷新系统认知')
    try {
      const mental = await import('./mental.js')
      refresh = mental.refreshMentalModels(this.store, this.spaceId, { now: nowIso() })
    } catch (error) {
      refreshError = error && error.message ? error.message : String(error)
    }
    if (refreshError) {
      this._patchPhase(job, 'cognition', 'failed', '系统认知刷新失败：' + refreshError)
    } else {
      const systemModels = this.db.listModels().filter((m) => m.scope === 'system')
      if (!systemModels.length) this._patchPhase(job, 'cognition', 'skipped', '当前空间尚无系统/子系统知识对象，未生成系统认知')
      else this._patchPhase(job, 'cognition', 'done', '已刷新 ' + systemModels.length + ' 个系统认知，本次变化 ' + ((refresh && refresh.changed) ? refresh.changed.length : 0) + ' 个')
    }

    this._patchPhase(job, 'brain', 'running', '增量刷新项目大脑')
    if (refreshError) {
      this._patchPhase(job, 'brain', 'failed', '项目大脑刷新失败：' + refreshError)
    } else {
      const models = this.db.listModels()
      job.payload = { ...(job.payload || {}), summary: { ...(job.payload?.summary || {}), mentalModels: models.length, mentalChanged: (refresh && refresh.changed) ? refresh.changed.length : 0 } }
      this._patchPhase(job, 'brain', 'done', '已增量刷新 ' + models.length + ' 个认知模型，本次变化 ' + ((refresh && refresh.changed) ? refresh.changed.length : 0) + ' 个')
    }

    job.status = 'completed'
    job.finishedAt = nowIso()
    job.updatedAt = job.finishedAt
    this._saveJob(job)
    try {
      this.db.recordKnowledgeEvent({
        kind: 'learning_completed', at: job.finishedAt, title: '主动学习完成：' + (path.basename(job.root) || job.root),
        summary: '处理 ' + job.processed + ' 个文件，更新 ' + job.changed + ' 个文件，' + (job.failed ? '失败 ' + job.failed + ' 个，' : '') + '当前有效文件事实 ' + activeFacts.length + ' 条。',
        refType: 'job', refId: job.id,
        detail: { mode: job.payload?.options?.mode || 'standard', processed: job.processed, changed: job.changed, failed: job.failed, changedFiles: job.checkpoint.changedFiles || [], phases: job.phases.map((p) => ({ key: p.key, status: p.status })) },
        source: 'active-learning'
      })
      const git = this.db.getJob(jobId)?.checkpoint?.git
      if (git && git.head) {
        this.db.putArtifact('learning.git', { id: 'last', root: job.root, head: git.head, branch: git.branch || '', commitTime: git.commitTime || '', lastJobId: job.id, at: job.finishedAt })
      }
    } catch {}
    return this.getJob(jobId)
  }

  async detectChanges(root, options = {}) {
    const cfg = resolveLearningMode(options.mode, options)
    const scan = await scanProject(root, {
      ...options, includeExts: cfg.includeExts, maxFiles: cfg.maxFiles, maxFileBytes: cfg.maxFileBytes
    })
    const rootAbs = scan.root
    let files = scan.files.slice()
    if (options.system) files = filterFilesBySystem(files, options.system)
    const modeExts = new Set(cfg.includeExts)
    const rootKey = path.resolve(rootAbs).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() + '/'
    const absKey = (filePath) => path.resolve(String(filePath || '')).replace(/\\/g, '/').toLowerCase()
    const docsInScope = this.db.listDocuments().filter((doc) => {
      const abs = absKey(doc.path)
      if (!abs.startsWith(rootKey)) return false
      const ext = '.' + String(doc.ext || extOf(doc.path || '')).replace(/^\./, '').toLowerCase()
      if (!modeExts.has(ext)) return false
      if (options.system) {
        const rel = doc.rel_path || path.relative(rootAbs, doc.path).replace(/\\/g, '/')
        if (!filterFilesBySystem([{ relPath: rel, path: doc.path }], options.system).length) return false
      }
      return true
    })
    const docByRel = new Map()
    const docByPath = new Map()
    for (const doc of docsInScope) {
      docByRel.set(normalizeRel(doc.rel_path || path.relative(rootAbs, doc.path)), doc)
      docByPath.set(absKey(doc.path), doc)
    }
    const seenDocs = new Set()
    const added = []
    const modified = []
    let unchanged = 0
    for (const file of files) {
      const doc = docByRel.get(normalizeRel(file.relPath)) || docByPath.get(absKey(file.path))
      if (!doc) { added.push(file); continue }
      seenDocs.add(doc.id)
      if (doc.status !== 'ready') { added.push(file); continue }
      if (Number(doc.size) === file.size && Math.abs(Number(doc.mtime_ms) - Math.round(file.mtimeMs)) < 2) {
        unchanged += 1
        continue
      }
      let hash = ''
      try { hash = await this._hashFile(file.path) } catch { unchanged += 1; continue }
      if (hash === doc.content_hash) {
        unchanged += 1
        continue
      }
      modified.push({ file, doc, hash })
    }
    const missingDocs = docsInScope.filter((doc) => doc.status === 'ready' && !seenDocs.has(doc.id))
    const remainingAdded = added.slice()
    const moved = []
    const movedDocIds = new Set()
    const hashCache = new Map()
    for (const doc of missingDocs) {
      let match = -1
      for (let i = 0; i < remainingAdded.length; i++) {
        const candidate = remainingAdded[i]
        if (candidate.size !== doc.size) continue
        let hash = hashCache.get(candidate.path)
        if (hash === undefined) {
          try { hash = await this._hashFile(candidate.path) } catch { hash = '' }
          hashCache.set(candidate.path, hash)
        }
        if (hash && hash === doc.content_hash) { match = i; break }
      }
      if (match >= 0) {
        const candidate = remainingAdded[match]
        moved.push({ from: doc.rel_path || doc.relPath, to: candidate.relPath, docId: doc.id, hash: doc.content_hash, size: doc.size })
        movedDocIds.add(doc.id)
        remainingAdded.splice(match, 1)
      }
    }
    const removedDocs = missingDocs.filter((doc) => !movedDocIds.has(doc.id))
    const details = { added: [], modified: [], removed: [], moved: moved.map((m) => ({ ...m })) }
    const configChanges = []
    const revalidateMap = new Map()
    const addRevalidate = (entry, relPath, reason) => {
      if (!entry || !entry.id || revalidateMap.has(entry.id)) return
      revalidateMap.set(entry.id, { id: entry.id, title: entry.title || '', relPath, reason })
    }
    const addConfigChange = ({ relPath, changeType, doc, oldFacts, parsed }) => {
      const ext = '.' + String(extOf(relPath) || (doc && doc.ext) || '').replace(/^\./, '')
      if (!CONFIG_FILE_EXTENSIONS.has(ext)) return null
      const oldFields = unionFieldNames(fieldsFromChunks(doc ? this.db.listChunks(doc.id) : []), ...oldFacts.map((e) => Object.keys(parseFactPairs(e))))
      const newFields = parsed ? fieldsFromParsedFile({ ext, relPath }, parsed) : []
      const diff = diffFacts(oldFacts, parsed ? parsed.facts || [] : [])
      const addedFields = newFields.filter((f) => !oldFields.includes(f))
      const removedFields = oldFields.filter((f) => !newFields.includes(f))
      const affectedSystems = affectedSystemsOf(relPath, doc, [...oldFacts, ...((parsed && parsed.facts) || [])], unionFieldNames(oldFields, newFields))
      const change = {
        relPath, changeType, addedFields, removedFields,
        changedCells: diff.changedCells.slice(0, 20),
        addedFacts: diff.addedFacts, changedFacts: diff.changedFacts, removedFacts: diff.removedFacts,
        affectedSystems, revalidateEntryIds: oldFacts.map((e) => e.id),
        counts: { addedFacts: diff.addedFacts.length, changedFacts: diff.changedFacts.length, removedFacts: diff.removedFacts.length, changedCells: diff.changedCells.length }
      }
      configChanges.push(change)
      return change
    }
    const parseOrEmpty = async (file) => {
      try {
        return await parseProjectFile({ ...file, relPath: file.relPath, ext: file.ext || extOf(file.path) })
      } catch (error) {
        return { chunks: [], facts: [], skipped: 'parse-failed', error: error && error.message ? error.message : String(error) }
      }
    }

    for (const file of remainingAdded) {
      const parsed = await parseOrEmpty(file)
      const facts = Array.isArray(parsed.facts) ? parsed.facts : []
      const fields = fieldsFromParsedFile(file, parsed)
      const change = addConfigChange({ relPath: file.relPath, changeType: 'added', doc: null, oldFacts: [], parsed })
      details.added.push({ relPath: file.relPath, ext: file.ext, size: file.size, fields, addedFacts: facts.length, parseError: parsed.error || '' })
      if (change) change.affectedSystems = affectedSystemsOf(file.relPath, null, facts, fields)
    }

    for (const item of modified) {
      const { file, doc, hash } = item
      const parsed = await parseOrEmpty({ ...file, relPath: file.relPath, ext: file.ext || extOf(file.path) })
      const oldActive = this.db.listEntries().filter((e) => this._isDocFact(e) && e.sourceDocumentId === doc.id && e.status === 'active')
      const newFacts = Array.isArray(parsed.facts) ? parsed.facts : []
      const diff = diffFacts(oldActive, newFacts)
      const fields = unionFieldNames(fieldsFromParsedFile(file, parsed), ...oldActive.map((e) => Object.keys(parseFactPairs(e))))
      for (const old of oldActive) addRevalidate(old, file.relPath, 'source-modified')
      const change = addConfigChange({ relPath: file.relPath, changeType: 'modified', doc, oldFacts: oldActive, parsed })
      details.modified.push({
        relPath: file.relPath, hash, ext: file.ext || doc.ext, oldHash: doc.content_hash || '',
        addedFacts: diff.addedFacts, changedFacts: diff.changedFacts, removedFacts: diff.removedFacts,
        changedCells: diff.changedCells, fields, parseError: parsed.error || '', configChanged: Boolean(change)
      })
    }

    for (const doc of removedDocs) {
      const relPath = doc.rel_path || path.relative(rootAbs, doc.path).replace(/\\/g, '/')
      const oldActive = this.db.listEntries().filter((e) => this._isDocFact(e) && e.sourceDocumentId === doc.id && e.status === 'active')
      for (const old of oldActive) addRevalidate(old, relPath, 'source-removed')
      const change = addConfigChange({ relPath, changeType: 'removed', doc, oldFacts: oldActive, parsed: null })
      details.removed.push({ relPath, docId: doc.id, oldHash: doc.content_hash || '', removedFacts: oldActive.length, configChanged: Boolean(change) })
    }

    const revalidateEntries = [...revalidateMap.values()]
    const byRel = (a, b) => String(a.relPath).localeCompare(String(b.relPath))
    details.added.sort(byRel)
    details.modified.sort(byRel)
    details.removed.sort(byRel)
    configChanges.sort(byRel)
    const addedPaths = details.added.map((x) => x.relPath)
    const modifiedPaths = details.modified.map((x) => x.relPath)
    const removedPaths = details.removed.map((x) => x.relPath)
    const movedPaths = moved.map((m) => ({ from: m.from, to: m.to }))
    let summary = '未检测到文件变化。'
    if (configChanges.length) {
      const ordered = configChanges.slice().sort((a, b) => {
        const weightOf = (c) => c.changedCells.length * 2 + c.changedFacts.length + c.removedFacts.length + c.addedFacts.length
        return weightOf(b) - weightOf(a) || String(a.relPath).localeCompare(String(b.relPath))
      })
      const top = ordered[0]
      const fieldNames = unionFieldNames(top.addedFields, top.removedFields, top.changedCells.map((c) => c.field).filter((f) => f !== 'value'))
      summary = top.relPath + ' 相关配置发生变化'
      if (fieldNames.length) summary += '，涉及' + fieldNames.slice(0, 6).join('、')
      if (top.changedCells.length) summary += '，' + top.changedCells.length + ' 处字段/单元格变化'
      if (revalidateEntries.length) summary += '，已有 ' + revalidateEntries.length + ' 项认知需要重新验证'
      summary += '。'
      if (ordered.length > 1) summary += '另有 ' + ordered.slice(1, 5).map((c) => c.relPath).join('、') + (ordered.length > 5 ? ' 等' : '') + ' 配置也发生变化。'
    } else if (addedPaths.length || modifiedPaths.length || removedPaths.length || movedPaths.length) {
      summary = '检测到文件变化：新增 ' + addedPaths.length + '、修改 ' + modifiedPaths.length + '、删除 ' + removedPaths.length + '、移动 ' + movedPaths.length + '。'
    }
    const at = nowIso()
    const report = {
      id: 'last', spaceId: this.spaceId, root: rootAbs, at, mode: cfg.key, system: options.system || '',
      summary,
      added: addedPaths, modified: modifiedPaths, removed: removedPaths, moved: movedPaths,
      addedFiles: details.added, modifiedFiles: details.modified, removedFiles: details.removed,
      unchangedCount: unchanged,
      revalidateEntries, revalidateEntryIds: revalidateEntries.map((e) => e.id),
      configChanges,
      totals: { added: addedPaths.length, modified: modifiedPaths.length, removed: removedPaths.length, moved: movedPaths.length, revalidate: revalidateEntries.length, configChanges: configChanges.length },
      git: gitSnapshot(rootAbs),
      note: '本报告仅基于当前目录与已索引文档的本地确定性差异，不修改有效知识；需重新验证条目在重新学习或人工确认前仍保留原状态。'
    }
    const saved = this.db.putArtifact('learning.changes', { ...report, id: 'last' })
    try {
      for (const item of details.added.slice(0, 30)) {
        this.db.recordKnowledgeEvent({ kind: 'files_changed', at, system: inferDomain(item.relPath), title: item.relPath, summary: '新增文件：' + item.relPath, refType: 'document', refId: fileId(item.relPath), detail: { change: 'added', relPath: item.relPath }, source: 'change-detection' })
      }
      for (const item of details.modified.slice(0, 30)) {
        this.db.recordKnowledgeEvent({ kind: 'files_changed', at, system: inferDomain(item.relPath), title: item.relPath, summary: '文件已修改：' + item.relPath, refType: 'document', refId: fileId(item.relPath), detail: { change: 'modified', relPath: item.relPath, changedCells: item.changedCells.length }, source: 'change-detection' })
      }
      for (const item of details.removed.slice(0, 30)) {
        this.db.recordKnowledgeEvent({ kind: 'files_changed', at, system: inferDomain(item.relPath), title: item.relPath, summary: '来源文件已删除：' + item.relPath, refType: 'document', refId: item.docId || fileId(item.relPath), detail: { change: 'removed', relPath: item.relPath }, source: 'change-detection' })
      }
      for (const item of moved.slice(0, 30)) {
        this.db.recordKnowledgeEvent({ kind: 'files_changed', at, system: inferDomain(item.to), title: item.to, summary: '文件移动：' + item.from + ' → ' + item.to, refType: 'document', refId: item.docId || fileId(item.to), detail: { change: 'moved', from: item.from, to: item.to }, source: 'change-detection' })
      }
    } catch {}
    return saved || report
  }

  async indexProject(root, options = {}) {
    const job = await this.createJob({ root, options })
    return this.runJob(job.id, { onProgress: options.onProgress })
  }
}

export async function previewProjectLearning(store, spaceId, root, options = {}) {
  const indexer = new DocumentIndexer({ store, spaceId })
  return indexer.preview(root, options)
}

export async function detectProjectChanges(store, spaceId, root, options = {}) {
  const indexer = new DocumentIndexer({ store, spaceId })
  return indexer.detectChanges(root, options)
}
