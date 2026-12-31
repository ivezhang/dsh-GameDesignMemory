// 知微 3.1：知识洞察后端（自然语言定位/问答、真实时间轴、知识发现、系统上下文）。
// 本模块只通过 store.spaceDb(spaceId) 访问当前空间，不调用外部模型，不编造关系或时间。
import { createHash } from 'node:crypto'
import { tokenize, keywordCoverage } from './text.js'

const DOMAIN_LABEL = {
  combat: '战斗', growth: '养成', economy: '经济', event: '运营活动', operation: '运营',
  monetization: '商业化', uiux: '界面交互', tech: '技术实现', level: '关卡', social: '社交'
}

const DOMAIN_ALIASES = [
  ['战斗', 'combat'], ['养成', 'growth'], ['成长', 'growth'], ['经济', 'economy'],
  ['活动', 'event'], ['运营', 'operation'], ['商业化', 'monetization'], ['付费', 'monetization'],
  ['界面', 'uiux'], ['交互', 'uiux'], ['技术', 'tech'], ['关卡', 'level'], ['社交', 'social']
]

const NODE_TYPE_LABEL = {
  project: '项目', system: '系统', subsystem: '子系统', workflow: '流程', concept: '概念',
  principle: '原则', method: '方法', preference: '偏好'
}

function usableNode(n) { return Boolean(n) && ['active', 'inferred'].includes(n.status) && !n.mergedIntoId }

const REL_LABEL = {
  references: '引用', refines: '细化', depends_on: '依赖', derived_from: '来源',
  conflicts_with: '冲突', supersedes: '替代', affects: '影响', part_of: '属于',
  related_to: '相关', extends: '扩展', implements: '实现', uses: '使用',
  produces: '产出', requires: '需要', contains: '包含', belongs_to: '归属',
  appears_in: '出现于', crafted_from: '制作自', follows: '先于', precedes: '前于',
  triggers: '触发', exception_to: '例外', avoids: '回避', applies_to: '适用于',
  guides: '指导', constrains: '约束', balanced_against: '平衡'
}

const IMPACT_RELATION_TYPES = new Set([
  'affects', 'depends_on', 'requires', 'uses', 'contains', 'part_of', 'derived_from',
  'implements', 'references', 'refines', 'supersedes', 'conflicts_with', 'produces',
  'triggers', 'constrains', 'guides', 'applies_to', 'crafted_from', 'balanced_against'
])

const GENERIC_TERMS = new Set([
  '系统', '设计', '影响', '哪些', '哪个', '依赖', '配置', '结论', '过期', '方案', '否决',
  '最近', '最近一个月', '一个月', '个月', '发生', '变化', '历史', '问题', '历史问题',
  '不一致', '修改', '加强', '如果', '当初', '为什么', '为何', '怎么', '如何', '这个', '那个',
  '什么', '类似', '相似', '可以', '能否', '是否', '已经', '曾经', '现在', '当前', '相关',
  '查看', '告诉', '有没有', '多少', '多久', '原因', '改动', '调整', '影响什么', '会影响',
  '会影响哪些', '哪些系统', '什么系统', '这个系统', '怎么做', '怎么设计', '有哪些',
  '有没有类似', '曾经被', '被否决', '已经过期', '发生了', '哪些变化', '哪些结论',
  '历史问题', '类似的历史问题', '设计与实现', '实现不一致', '配置依赖', '系统依赖',
  '这个配置', '修改它', '如果加强', '加强示例系统', '如果修改', '改它会', '会影响什么',
  '请告诉我', '帮我', '请问', '一下', '的话', '里面', '当中', '关于', '对于', '前后', '目前',
  '主要', '直接', '间接', '可能', '应该', '是不是', '为什么这么设计', '怎么设计', '设计原则',
  '相关系统', '关联系统', '有关', '涉及', '会不', '不会', '会不会', '怎么玩', '现行', '规则',
  '机制', '玩法', '具体', '详细', '解释', '分析', '查询', '搜索', '看一下', '看看'
])

const QUESTION_RE = /[?？]|怎么|如何|为什么|为何|如果|假如|哪些|哪个|有没有|最近|能否|是否|吗|什么|多少|影响|依赖|过期|失效|否决|不一致|类似|历史问题|追溯|当初|原因|设计|规则|机制|玩法|曾经|发生过|变化/
// 从问句中剥离疑问/意图填充词，只留下可能的对象名或关键词，避免把问句 n-gram 当主题。
const QUESTION_FILLER_RE = /(?:有没有|有哪些|哪些|哪个|这个|那个|为什么|为何|怎么|如何|如果|假如|是否|能否|可以|多少|什么|请问|帮我|告诉|一下|最近|近\s*\d+\s*(?:天|日|个月|周)|本月|本周|这周|一个月|三个月|\d+\s*(?:天|日|个月|周)|已经|曾经|当初|目前|现在|当前|发生过|发生了|发生|变化|变更|修改|加强|削弱|调整|改动|影响|依赖|配置表|配置文件|配置|结论|方案|否决|过期|失效|不一致|类似|相似|历史问题|问题|历史|设计|实现|规则|机制|玩法|系统|原因|动机|考量|背景|取舍|权衡|情况|内容|东西|方面|相关|有关|涉及|里面|当中|关于|对于|前后|主要|直接|间接|可能|应该|是不是|会不会|具体|详细|解释|分析|查询|搜索|看看|追溯|记录|资料|文件|它|的|了|和|与|及|或|是|在|有|把|被|对|为|中|上|下|按|会|要|能|可|用|以|等|于|请|我|你|给|让|这|那|些|个|里|吗|呢|啊)/g
const INCONSISTENCY_RE = /不一致|与实现不符|实现差异|设计与实现|设计.*实现.*(?:冲突|差异|不符)|实现.*与.*设计.*(?:不符|差异|不一致)|代码.*规则.*(?:不符|不一致)|实现.*和.*设计.*(?:不符|不一致)/i
const RATIONALE_RE = /因为|由于|为了|原因|目的|定位|避免|防止|导致|便于|以便|权衡|取舍|否则|之所以|背景|考量|动机/
const REJECT_WORD_RE = /否决|取消|放弃|不用了|不要了|不做|撤回|淘汰|停止使用|已拒绝|废弃|取代|替代|不再采用|旧方案|旧口径|被替代|推翻了|作废/
const ISSUE_RE = /问题|故障|根因|报错|失败|超时|崩溃|异常|缺陷|排查|修复|解决|绕过|限制|踩坑|事故|风险|遗留/
const STALE_RULE_TYPES = new Set(['rule', 'process', 'convention'])
const CONSTRAINT_TYPES = new Set(['rule', 'process', 'convention'])
const WORK_OPEN = new Set(['open', 'waiting', 'verify', 'paused', 'pending'])

// ---------- 基础工具 ----------

function norm(value) {
  return String(value == null ? '' : value).normalize('NFKC').toLowerCase()
}

function cleanText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
}

function trimText(value, max = 180) {
  const s = cleanText(value)
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

function nowValue(now) {
  if (now === undefined || now === null || now === '') return Date.now()
  if (typeof now === 'number') return Number.isFinite(now) ? now : Date.now()
  if (now instanceof Date) return Number.isFinite(now.getTime()) ? now.getTime() : Date.now()
  const t = Date.parse(String(now))
  return Number.isFinite(t) ? t : Date.now()
}

function dateMs(value) {
  if (!value) return NaN
  const t = Date.parse(String(value))
  return Number.isFinite(t) ? t : NaN
}

function isoOrEmpty(value) {
  const t = dateMs(value)
  return Number.isFinite(t) ? new Date(t).toISOString() : ''
}

function dayOf(iso) {
  return String(iso || '').slice(0, 10)
}

function uniq(values) {
  return Array.from(new Set((values || []).filter((v) => v !== undefined && v !== null && v !== '')))
}

function sha1(value) {
  return createHash('sha1').update(String(value)).digest('hex')
}

function domainLabel(entry) {
  const domain = Array.isArray(entry && entry.domains) ? entry.domains[0] : ''
  return DOMAIN_LABEL[domain] || domain || ''
}

function entryAllText(entry, ctx = null) {
  const cols = ctx && ctx.collectionsByEntry ? ctx.collectionsByEntry.get(entry.id) || [] : []
  return [
    entry.title, entry.brief, entry.summary, entry.content, entry.deep,
    ...(Array.isArray(entry.tags) ? entry.tags : []),
    ...(Array.isArray(entry.domains) ? entry.domains.map((d) => DOMAIN_LABEL[d] || d) : []),
    ...cols.map((c) => c.name),
    entry.sourceDocumentPath, entry.sourcePath, entry.system
  ].filter(Boolean).join('\n')
}

function isCurrent(entry, nowMs) {
  if (!entry || entry.status !== 'active') return false
  if (entry.supersededBy) return false
  const validTo = dateMs(entry.validTo)
  if (Number.isFinite(validTo) && validTo <= nowMs) return false
  const validFrom = dateMs(entry.validFrom)
  if (Number.isFinite(validFrom) && validFrom > nowMs) return false
  const expires = dateMs(entry.expiresAt)
  if (Number.isFinite(expires) && expires <= nowMs) return false
  return true
}

function isTrustedCurrent(entry, nowMs) {
  return isCurrent(entry, nowMs) && entry.sourceStatus !== 'missing' && entry.needsRevalidation !== true
}

function expiryReasons(entry, nowMs) {
  const reasons = []
  if (entry.supersededBy) reasons.push('已被 ' + entry.supersededBy + ' 替代')
  const validTo = dateMs(entry.validTo)
  if (Number.isFinite(validTo) && validTo <= nowMs) reasons.push('有效期截至 ' + isoOrEmpty(entry.validTo))
  const expires = dateMs(entry.expiresAt)
  if (Number.isFinite(expires) && expires <= nowMs) reasons.push('已到期 ' + isoOrEmpty(entry.expiresAt))
  if (entry.needsRevalidation) reasons.push('标记为待重新验证')
  if (entry.sourceStatus === 'missing') reasons.push('来源文件缺失')
  if (entry.status === 'deprecated') reasons.push('状态为已废弃')
  // 收件箱/候选的到期归档（inbox-expired / candidate-expired）只是流程清理，不等于知识有效期失效。
  const archiveReason = entry.intake && entry.intake.archiveReason
  if (entry.status === 'archived' && /knowledge[-_ ]?expired|valid[-_ ]?expired|知识过期|有效期待验证过期/i.test(String(archiveReason || ''))) reasons.push('归档原因：' + archiveReason)
  return reasons
}

function hasEvidenceBasis(entry) {
  if (Array.isArray(entry.evidence) && entry.evidence.some((ev) => {
    if (typeof ev === 'string') return Boolean(ev.trim())
    return Boolean(ev && (ev.id || ev.content || ev.text || ev.quote || ev.filePath || ev.locator))
  })) return true
  if (Array.isArray(entry.facts) && entry.facts.length) return true
  if (entry.sourceDocumentId || entry.sourceDocumentPath || entry.sourcePath || entry.filePath) return true
  if (entry.intake && entry.intake.evidenceQuote) return true
  return false
}

function entryEvidenceRecords(entry) {
  const out = []
  const list = Array.isArray(entry.evidence) ? entry.evidence : []
  for (let i = 0; i < list.length; i += 1) {
    const ev = list[i]
    if (typeof ev === 'string') {
      if (ev.trim()) out.push({ type: 'evidence', id: 'entry:' + entry.id + ':ev' + i, title: entry.title, text: trimText(ev, 360), at: isoOrEmpty(entry.createdAt) })
      continue
    }
    if (!ev || typeof ev !== 'object') continue
    const text = ev.content || ev.text || ev.quote || ev.description || ev.filePath || ev.locator || ''
    if (!text && !ev.id) continue
    out.push({
      type: ev.filePath ? 'file' : 'evidence',
      id: String(ev.id || ('entry:' + entry.id + ':ev' + i)),
      title: entry.title,
      text: trimText(text || '证据记录', 360),
      at: isoOrEmpty(ev.observedAt || ev.createdAt || entry.createdAt),
      filePath: ev.filePath || ev.file || '',
      locator: ev.locator || ''
    })
  }
  if (!out.length) {
    out.push({
      type: 'entry', id: 'entry:' + entry.id, title: entry.title,
      text: trimText(entry.brief || entry.content || entry.title, 360), at: isoOrEmpty(entry.createdAt)
    })
  }
  return out
}

function entryEvidenceIds(entry) {
  return uniq(entryEvidenceRecords(entry).map((ev) => ev.id))
}

function relationEndpointType(relation, side, ctx) {
  const id = side === 'source' ? relation.sourceId : relation.targetId
  const explicit = side === 'source' ? relation.sourceType : relation.targetType
  if (explicit === 'node' && ctx.nodeMap.has(id)) return 'node'
  if (explicit === 'memory' && ctx.entryMap.has(id)) return 'memory'
  if (ctx.nodeMap.has(id) && !ctx.entryMap.has(id)) return 'node'
  return 'memory'
}

function relationEnds(relation, ctx) {
  return {
    sourceType: relationEndpointType(relation, 'source', ctx),
    targetType: relationEndpointType(relation, 'target', ctx),
    sourceId: relation.sourceId,
    targetId: relation.targetId
  }
}

function titleOfId(id, ctx) {
  if (ctx.nodeMap.has(id)) return ctx.nodeMap.get(id).title || id
  if (ctx.entryMap.has(id)) return ctx.entryMap.get(id).title || id
  if (ctx.docMap && ctx.docMap.has(id)) return ctx.docMap.get(id).rel_path || ctx.docMap.get(id).path || id
  return id
}

function relationEvidenceText(relation, ctx) {
  const ends = relationEnds(relation, ctx)
  const src = titleOfId(ends.sourceId, ctx)
  const dst = titleOfId(ends.targetId, ctx)
  const type = REL_LABEL[relation.relationType] || relation.relationType || '关联'
  const desc = relation.description || relation.evidence || ''
  return src + ' —[' + type + ']→ ' + dst + (desc ? '：' + trimText(desc, 180) : '')
}

function relationEvidenceId(relation) {
  return uniq([relation.id, ...(Array.isArray(relation.evidenceIds) ? relation.evidenceIds : [])]).filter(Boolean)
}

function systemForEntry(entry, ctx) {
  const nodeIds = Array.isArray(entry.nodeIds) ? entry.nodeIds : []
  for (const nid of nodeIds) {
    const node = ctx.nodeMap.get(nid)
    if (node && node.nodeType !== 'project') return node.title
  }
  for (const node of ctx.nodes) {
    if (Array.isArray(node.relatedMemoryIds) && node.relatedMemoryIds.includes(entry.id) && node.nodeType !== 'project') return node.title
  }
  return entry.system || domainLabel(entry) || (Array.isArray(entry.tags) ? entry.tags[0] : '') || '未归类'
}

function systemForRelation(relation, ctx) {
  const ends = relationEnds(relation, ctx)
  if (ends.sourceType === 'node' && ctx.nodeMap.has(ends.sourceId)) return ctx.nodeMap.get(ends.sourceId).title
  if (ends.targetType === 'node' && ctx.nodeMap.has(ends.targetId)) return ctx.nodeMap.get(ends.targetId).title
  for (const id of [ends.sourceId, ends.targetId]) {
    if (ctx.entryMap.has(id)) return systemForEntry(ctx.entryMap.get(id), ctx)
  }
  return '未归类'
}

function loadContext(store, spaceId) {
  const db = store.spaceDb(spaceId)
  const entries = db.listEntries()
  const nodes = db.listNodes()
  const relations = db.listRelations()
  const collections = db.listRecords('collections')
  const documents = db.listDocuments()
  const jobs = db.listJobs()
  const models = db.listModels()
  const workStates = db.listWorkStates()
  const ctx = {
    spaceId, db, entries, nodes, relations, collections, documents, jobs, models, workStates,
    entryMap: new Map(entries.map((e) => [e.id, e])),
    nodeMap: new Map(nodes.map((n) => [n.id, n])),
    relationMap: new Map(relations.map((r) => [r.id, r])),
    docMap: new Map(documents.map((d) => [d.id, d])),
    collectionsByEntry: new Map(),
    nodeOwns: new Map()
  }
  for (const col of collections) {
    const ids = Array.isArray(col.memberIds) ? col.memberIds : (Array.isArray(col.memoryIds) ? col.memoryIds : [])
    for (const id of ids) {
      if (!ctx.collectionsByEntry.has(id)) ctx.collectionsByEntry.set(id, [])
      ctx.collectionsByEntry.get(id).push(col)
    }
  }
  for (const node of nodes) {
    for (const id of Array.isArray(node.relatedMemoryIds) ? node.relatedMemoryIds : []) {
      if (!ctx.nodeOwns.has(id)) ctx.nodeOwns.set(id, [])
      ctx.nodeOwns.get(id).push(node)
    }
  }
  for (const entry of entries) {
    for (const id of Array.isArray(entry.nodeIds) ? entry.nodeIds : []) {
      if (!ctx.nodeOwns.has(entry.id)) ctx.nodeOwns.set(entry.id, [])
      const list = ctx.nodeOwns.get(entry.id)
      const node = ctx.nodeMap.get(id)
      if (node && !list.some((n) => n.id === node.id)) list.push(node)
    }
  }
  return ctx
}

function nodeEvidenceRecord(node) {
  return {
    type: 'node', id: 'node:' + node.id, title: node.title,
    text: trimText(node.description || ((NODE_TYPE_LABEL[node.nodeType] || node.nodeType || '知识对象') + '：' + node.title), 320),
    at: isoOrEmpty(node.updatedAt || node.createdAt)
  }
}

function docPath(doc) {
  return doc.rel_path || doc.relPath || doc.path || ''
}

function docEvidenceRecord(doc) {
  return {
    type: 'file', id: 'document:' + doc.id, title: docPath(doc) || doc.id,
    text: trimText(doc.summary || ('已学习文件：' + (docPath(doc) || doc.id)), 320),
    at: isoOrEmpty(doc.last_learned_at || doc.lastLearnedAt || ''), path: docPath(doc)
  }
}

function relationEvidenceRecord(relation, ctx) {
  return {
    type: 'relation', id: relation.id, title: '关系：' + REL_LABEL[relation.relationType] || relation.relationType || '关联',
    text: relationEvidenceText(relation, ctx) + '（状态：' + relation.status + '）',
    at: isoOrEmpty(relation.updatedAt || relation.createdAt)
  }
}

function itemFromEntry(entry, extra = {}) {
  const text = extra.text || entry.brief || trimText(entry.content, 220) || entry.title
  return {
    id: entry.id, title: entry.title, text, brief: text, kind: 'entry', basis: 'confirmed',
    evidenceIds: entryEvidenceIds(entry), at: isoOrEmpty(entry.updatedAt || entry.createdAt),
    status: entry.status, type: entry.type, ...extra
  }
}

function itemFromNode(node, extra = {}) {
  const text = extra.text || node.description || ((NODE_TYPE_LABEL[node.nodeType] || node.nodeType || '知识对象') + '：' + node.title)
  const inferredStructure = node.structureState === 'inferred' || (node.status && !['active', 'confirmed'].includes(node.status))
  return {
    id: node.id, title: node.title, text, brief: text, kind: 'node', basis: inferredStructure ? 'inferred' : 'confirmed',
    reason: inferredStructure ? 'AI推断/未确认的知识结构，不等同于正式项目结构或已确认业务依赖。' : undefined,
    evidenceIds: ['node:' + node.id], at: isoOrEmpty(node.updatedAt || node.createdAt),
    nodeType: node.nodeType, status: node.status, ...extra
  }
}

function inferredItem({ id, title, text, kind, reason, evidenceIds = [], ...extra }) {
  return {
    id: String(id || ''), title: String(title || ''), text: String(text || ''), brief: String(text || ''),
    kind: kind || 'inferred', basis: 'inferred', reason: reason || '基于现有证据的推断，需核对。',
    evidenceIds: uniq(evidenceIds), ...extra
  }
}

// ---------- 主题识别 ----------

function addCandidate(map, term, meta) {
  const raw = cleanText(term)
  if (!raw || raw.length < 2) return
  const key = norm(raw)
  if (GENERIC_TERMS.has(key) || GENERIC_TERMS.has(key.replace(/\s+/g, ''))) return
  if (!map.has(key)) map.set(key, { term: raw, ...meta })
}

function buildTopicInfo(ctx, query, { focusId = '' } = {}) {
  const q = norm(query)
  const candidates = new Map()
  const corpus = norm([
    ...ctx.nodes.flatMap((n) => [n.title, n.description, ...(Array.isArray(n.aliases) ? n.aliases : []), ...(Array.isArray(n.tags) ? n.tags : [])]),
    ...ctx.collections.map((c) => c.name),
    ...ctx.entries.map((e) => entryAllText(e, ctx))
  ].filter(Boolean).join('\n'))
  let forcedNode = null
  if (focusId) {
    if (ctx.nodeMap.has(focusId)) forcedNode = ctx.nodeMap.get(focusId)
    else if (ctx.entryMap.has(focusId)) {
      const owned = ctx.nodeOwns.get(focusId) || []
      forcedNode = owned.find((n) => usableNode(n) && n.nodeType !== 'project') || owned[0] || null
    }
  }
  for (const node of ctx.nodes) {
    if (node.nodeType === 'project') continue
    addCandidate(candidates, node.title, { type: 'node', nodeId: node.id })
    for (const alias of Array.isArray(node.aliases) ? node.aliases : []) addCandidate(candidates, alias, { type: 'alias', nodeId: node.id })
    for (const tag of Array.isArray(node.tags) ? node.tags : []) addCandidate(candidates, tag, { type: 'node-tag', nodeId: node.id })
  }
  for (const col of ctx.collections) {
    addCandidate(candidates, col.name, { type: 'collection', collectionId: col.id })
    for (const part of String(col.name || '').split(/[·•|/,，、\-—_\s]+/)) addCandidate(candidates, part, { type: 'collection-part', collectionId: col.id })
  }
  for (const entry of ctx.entries) {
    for (const tag of Array.isArray(entry.tags) ? entry.tags : []) addCandidate(candidates, tag, { type: 'tag' })
  }
  for (const [label, domain] of DOMAIN_ALIASES) addCandidate(candidates, label, { type: 'domain', domain })

  let terms = []
  for (const [key, meta] of candidates) {
    if (q.includes(key)) terms.push({ ...meta, term: meta.term })
  }
  // 去除被更具体候选完全覆盖的冗余词：保留长词，同时保留并列的短实体（如“示例系统 保底”）。
  terms.sort((a, b) => norm(b.term).length - norm(a.term).length)
  const seenTerms = new Set()
  const picked = []
  for (const term of terms) {
    const n = norm(term.term)
    if (seenTerms.has(n)) continue
    seenTerms.add(n)
    // 若查询完全包含更长的同源集合名，不再保留同集合的拆分片段（避免把 DemoProject 单拆成泛词）。
    const coveredByLonger = picked.some((p) => norm(p.term).includes(n) && p.collectionId && p.collectionId === term.collectionId)
    if (!coveredByLonger) picked.push(term)
    if (picked.length >= 10) break
  }
  terms = picked
  if (forcedNode && !terms.some((t) => t.nodeId === forcedNode.id || norm(t.term) === norm(forcedNode.title))) {
    terms.unshift({ term: forcedNode.title, type: 'focus', nodeId: forcedNode.id })
  }

  const residualQuery = cleanText(String(query || '').replace(QUESTION_FILLER_RE, ' '))
  let tokens = tokenize(residualQuery)
    .map((t) => String(t || '').trim())
    .filter((t) => t.length >= 2 && !GENERIC_TERMS.has(t) && !/^[0-9]+$/.test(t))
  tokens = tokens.filter((t) => {
    const nt = norm(t)
    // 只保留在当前空间真实语料中出现过的词，避免把“哪些结论已经过期”这类问句 n-gram 当成主题或检索词。
    if (!corpus.includes(nt)) return false
    if (terms.some((term) => {
      const name = norm(term.term)
      return name === nt || name.includes(nt) || nt.includes(name)
    })) return false
    if (/[的吗呢啊吧嘛哪么什怎否]/.test(nt)) return false
    return true
  })
  tokens = uniq(tokens).slice(0, 12)

  function nodeScore(node) {
    const title = norm(node.title)
    const all = norm([node.title, node.description, ...(Array.isArray(node.aliases) ? node.aliases : []), ...(Array.isArray(node.tags) ? node.tags : [])].filter(Boolean).join(' '))
    let score = 0
    for (const term of terms) {
      if (term.type === 'domain') continue
      const n = norm(term.term)
      if (title === n) score += 8
      else if (title.includes(n)) score += 5
      else if (all.includes(n)) score += 1.5
    }
    for (const token of tokens) {
      if (title.includes(token)) score += 2.5
      else if (all.includes(token)) score += 0.8
    }
    return score
  }

  const nodeScores = ctx.nodes.map((node) => ({ node, score: nodeScore(node) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
  let focusNode = forcedNode
  if (!focusNode) {
    const active = nodeScores.filter((x) => usableNode(x.node))
    // 项目根节点只表示项目入口，不冒充具体系统；没有明确系统对象时让主题回到实际关键词。
    const preferred = active.find((x) => x.node.nodeType !== 'project')
    focusNode = preferred ? preferred.node : null
  }
  const matchedNodes = nodeScores.map((x) => x.node)
  const matchedCollections = []
  for (const col of ctx.collections) {
    const name = norm(col.name)
    let score = 0
    for (const term of terms) {
      if (term.type === 'domain') continue
      const n = norm(term.term)
      if (name.includes(n)) score += n.length
    }
    for (const token of tokens) if (name.includes(token)) score += 1
    if (score > 0) matchedCollections.push({ col, score })
  }
  matchedCollections.sort((a, b) => b.score - a.score)

  const scoredEntries = ctx.entries.map((entry) => {
    const title = norm(entry.title)
    const tags = norm((Array.isArray(entry.tags) ? entry.tags : []).join(' | '))
    const all = norm(entryAllText(entry, ctx))
    let score = 0
    for (const term of terms) {
      if (term.type === 'domain') {
        if (Array.isArray(entry.domains) && entry.domains.includes(term.domain)) score += 2.5
        continue
      }
      const n = norm(term.term)
      if (title === n) score += 6
      else if (title.includes(n)) score += 4
      if (tags.includes(n)) score += 2.2
      if (all.includes(n)) score += 1
    }
    for (const token of tokens) {
      if (title.includes(token)) score += 2
      else if (tags.includes(token)) score += 1.4
      else if (all.includes(token)) score += 0.7
    }
    if (terms.some((t) => t.type === 'domain') && tokens.length) {
      const h = tokens.filter((t) => all.includes(t)).length
      if (h === tokens.length) score += 0.8
    }
    if (focusNode) {
      if ((Array.isArray(entry.nodeIds) && entry.nodeIds.includes(focusNode.id)) || (Array.isArray(focusNode.relatedMemoryIds) && focusNode.relatedMemoryIds.includes(entry.id))) score += 2
    }
    return { entry, score }
  }).filter((x) => x.score > 0.9).sort((a, b) => b.score - a.score || (Number(b.entry.importance) || 0) - (Number(a.entry.importance) || 0) || String(b.entry.updatedAt || '').localeCompare(String(a.entry.updatedAt || '')))

  const matchedEntries = scoredEntries.map((x) => x.entry)
  const topic = forcedNode ? forcedNode.title : (focusNode ? focusNode.title : (terms[0] ? terms[0].term : (matchedCollections[0] ? matchedCollections[0].col.name : (matchedEntries.length && tokens.length ? tokens[0] : ''))))
  return {
    terms, tokens, focusNode, matchedNodes, matchedCollections: matchedCollections.map((x) => x.col),
    matchedEntries, scoredEntries, topic, hasTerms: terms.length > 0 || tokens.length > 0
  }
}

// ---------- 提问 / 搜索 ----------

function classifyIntent(query) {
  const q = norm(query)
  if (/不一致|与实现不符|实现差异|设计与实现|设计.*实现.*冲突|实现.*设计.*冲突/.test(q)) return 'consistency'
  if (/否决|放弃|取消.*方案|哪些方案.*(?:没用|不用|淘汰|替代)|曾经.*方案.*(?:否|取消)|哪些.*(?:被否决|已否决|已废弃)|被替代的?方案/.test(q)) return 'rejected'
  if (/过期|失效|被替代|不再有效|作废|哪些结论.*(?:旧|过时)/.test(q)) return 'outdated'
  if (/最近|近\s*\d+\s*(?:天|日|个月|周)|本周|这周|上周|近一个月|变化|变更/.test(q)) return 'recent_changes'
  if (/类似|相似|历史问题|以前.*问题|曾经.*问题|同类问题|故障|事故/.test(q)) return 'similar_issues'
  if (/依赖.*配置|配置.*依赖|哪些.*配置|配置表|配置文件|引用.*配置|依赖.*文件/.test(q)) return 'config_dependencies'
  if (/影响|改了会|修改.*会|加强|削弱|调整.*会|如果.*(?:加强|修改|调整|改)/.test(q)) return 'impact'
  if (/为什么|为何|原因|当初|动机|考量/.test(q)) return 'rationale'
  if (/怎么设计|如何设计|设计|规则|机制|玩法|现行|是什么/.test(q)) return 'design'
  return 'general'
}

function isQuestionQuery(query) {
  return QUESTION_RE.test(norm(query))
}

function followupsFor(topic) {
  if (!topic) return ['这个系统是怎么设计的？', '最近一个月发生了哪些变化？', '哪些结论已经过期？', '有哪些设计与实现不一致？']
  const t = trimText(topic, 28)
  return [
    '「' + t + '」是怎么设计的？',
    '修改「' + t + '」会影响什么？',
    '哪些系统依赖「' + t + '」的配置？',
    '有哪些与「' + t + '」相关的已否决方案？'
  ]
}

function addSection(result, title, text, basis, items = []) {
  const list = items.map((item) => ({ ...item, basis: item.basis || basis }))
  result.sections.push({ title, text, basis: itemBasis(basis, list), items: list })
  return list
}

function itemBasis(defaultBasis, items) {
  if (!items.length) return defaultBasis
  const hasConfirmed = items.some((i) => i.basis === 'confirmed')
  const hasInferred = items.some((i) => i.basis === 'inferred')
  if (hasConfirmed && !hasInferred) return 'confirmed'
  if (hasInferred && !hasConfirmed) return 'inferred'
  return defaultBasis === 'inferred' ? 'inferred' : 'confirmed'
}

function finalizeResult(result, ctx, { info = null, nowMs = Date.now() } = {}) {
  const confirmed = []
  const inferred = []
  const seenConfirmed = new Set()
  const seenInferred = new Set()
  for (const section of result.sections || []) {
    for (const item of section.items || []) {
      const key = (item.basis || 'confirmed') + '|' + (item.kind || '') + '|' + String(item.id || '')
      if (item.basis === 'inferred') {
        if (!seenInferred.has(key)) { seenInferred.add(key); inferred.push(item) }
      } else if (!seenConfirmed.has(key)) { seenConfirmed.add(key); confirmed.push(item) }
    }
  }
  result.confirmed = confirmed
  result.inferred = inferred

  const highlightEntries = new Set((result.highlightIds || []).filter((id) => ctx.entryMap.has(id)))
  const highlightNodes = new Set((result.highlightNodeIds || []).filter((id) => ctx.nodeMap.has(id)))
  for (const item of [...confirmed, ...inferred]) {
    if (item.kind === 'node' || item.kind === 'system') { if (ctx.nodeMap.has(item.id)) highlightNodes.add(item.id) }
    else if (ctx.entryMap.has(item.id)) highlightEntries.add(item.id)
  }
  if (info) {
    for (const e of info.matchedEntries || []) if (isCurrent(e, nowMs) && highlightEntries.size < 120) highlightEntries.add(e.id)
    for (const n of info.matchedNodes || []) if (usableNode(n) && highlightNodes.size < 80) highlightNodes.add(n.id)
  }
  result.highlightIds = [...highlightEntries]
  result.highlightNodeIds = [...highlightNodes]

  // 证据：条目/对象/关系/文档/事件 + 记录在 result._evidence 中的证据
  const evidence = []
  const seenEv = new Set()
  const pushEv = (ev) => {
    if (!ev) return
    const key = (ev.type || '') + '|' + (ev.id || '') + '|' + String(ev.text || '').slice(0, 60)
    if (seenEv.has(key)) return
    seenEv.add(key)
    evidence.push({ type: ev.type || 'evidence', id: String(ev.id || ''), title: ev.title || '', text: ev.text || '', at: ev.at || '' })
  }
  for (const extra of result._evidence || []) pushEv(extra)
  const eventMap = result._eventMap || new Map()
  for (const item of [...confirmed, ...inferred]) {
    if (eventMap.has(item.id)) {
      const ev = eventMap.get(item.id)
      pushEv({ type: 'event', id: ev.id, title: ev.title, text: ev.summary || ev.title, at: ev.at })
    }
    if (ctx.entryMap.has(item.id) && (item.kind === 'entry' || item.kind === 'impact_target' || item.kind === 'entry_outdated' || item.kind === 'rejected_entry' || item.kind === 'risk' || /^entry/.test(item.kind || ''))) {
      for (const ev of entryEvidenceRecords(ctx.entryMap.get(item.id))) pushEv(ev)
    } else if (ctx.nodeMap.has(item.id) && (item.kind === 'node' || item.kind === 'system')) {
      pushEv(nodeEvidenceRecord(ctx.nodeMap.get(item.id)))
    } else if (ctx.docMap.has(item.id) && (item.kind === 'document' || item.kind === 'file')) {
      pushEv(docEvidenceRecord(ctx.docMap.get(item.id)))
    } else if (ctx.relationMap.has(item.id)) {
      pushEv(relationEvidenceRecord(ctx.relationMap.get(item.id), ctx))
    } else if (ctx.entryMap.has(item.id)) {
      for (const ev of entryEvidenceRecords(ctx.entryMap.get(item.id))) pushEv(ev)
    } else if (item.id && item.id.startsWith('ownership:')) {
      pushEv({ type: 'ownership', id: item.id, title: item.title, text: item.text, at: item.at || '' })
    } else if (item.evidence && Array.isArray(item.evidence)) {
      for (const ev of item.evidence) pushEv(typeof ev === 'string' ? { type: 'evidence', id: item.id, title: item.title, text: ev } : ev)
    }
  }
  result.evidence = evidence

  result.relatedEntryIds = uniq([...(result.relatedEntryIds || []), ...result.highlightIds])
  if (!result.mapFocus) {
    if (result.intent === 'impact') result.mapFocus = { sub: 'impact', id: info && info.focusNode ? info.focusNode.id : (result.highlightIds[0] || '') }
    else if (info && info.focusNode) result.mapFocus = { sub: 'panorama', id: info.focusNode.id }
    else if (result.highlightIds[0]) result.mapFocus = { sub: 'network', id: result.highlightIds[0] }
    else result.mapFocus = { sub: 'panorama', id: '' }
  }
  if (!result.followups) result.followups = followupsFor(result.topic || (info && info.topic) || '')
  if (!result.summary) result.summary = trimText(String(result.answer || '').replace(/\n+/g, ' '), 180)
  delete result._evidence
  delete result._eventMap
  return result
}

function buildSearchResult(ctx, info, query, nowMs) {
  const result = {
    kind: 'search', query, intent: 'search', topic: info.topic || query,
    answer: '', summary: '', sections: [], highlightIds: [], highlightNodeIds: [],
    mapFocus: null, followups: null, _evidence: []
  }
  const currentEntries = info.matchedEntries.filter((e) => isCurrent(e, nowMs)).slice(0, 60)
  const nodeSet = new Map()
  for (const node of info.matchedNodes) if (usableNode(node)) nodeSet.set(node.id, node)
  for (const entry of currentEntries) {
    for (const node of ctx.nodeOwns.get(entry.id) || []) if (usableNode(node)) nodeSet.set(node.id, node)
  }
  const nodes = [...nodeSet.values()]
  if (nodes.length) {
    const items = nodes.slice(0, 12).map((n) => itemFromNode(n, { text: n.description || ((NODE_TYPE_LABEL[n.nodeType] || n.nodeType || '知识对象') + ' · ' + ((n.relatedMemoryIds || []).length) + ' 条挂接记忆') }))
    addSection(result, '知识对象', '匹配到的现行知识对象，可作为地图定位入口。', 'confirmed', items)
  }
  if (currentEntries.length) {
    const items = currentEntries.slice(0, 24).map((e) => itemFromEntry(e, {
      text: (isTrustedCurrent(e, nowMs) ? '' : '【待重新验证】') + trimText(e.brief || e.content || e.title, 220)
    }))
    addSection(result, '相关记忆', '当前空间内与查询直接匹配的现行记忆。', 'confirmed', items)
  }
  if (!nodes.length && !currentEntries.length) {
    addSection(result, '未找到匹配', '当前空间没有与「' + trimText(query, 40) + '」直接匹配的现行记忆或知识对象。可尝试更短的关键词。', 'confirmed', [])
  }
  result.answer = (nodes.length || currentEntries.length)
    ? '找到 ' + currentEntries.length + ' 条现行记忆、' + nodes.length + ' 个知识对象。已按匹配对象在地图中标出相关区域' + (currentEntries.length > 24 ? '，列表按相关度展示前 24 条' : '') + '。'
    : '当前空间没有与「' + trimText(query, 40) + '」直接匹配的现行知识；未作推断。'
  result.highlightIds = currentEntries.map((e) => e.id)
  result.highlightNodeIds = nodes.map((n) => n.id)
  result.relatedEntryIds = currentEntries.map((e) => e.id)
  result.mapFocus = nodes[0] ? { sub: 'panorama', id: nodes[0].id } : (currentEntries[0] ? { sub: 'network', id: currentEntries[0].id } : { sub: 'panorama', id: '' })
  return finalizeResult(result, ctx, { info, nowMs })
}

function baseAnalysisResult(query, intent, info) {
  return {
    kind: 'analysis', query, intent, topic: info.topic || '',
    answer: '', summary: '', sections: [], highlightIds: [], highlightNodeIds: [],
    relatedEntryIds: [], evidence: [], mapFocus: null, followups: null, _evidence: []
  }
}

function collectNodesForEntries(entries, ctx) {
  const map = new Map()
  for (const entry of entries) {
    for (const node of ctx.nodeOwns.get(entry.id) || []) if (usableNode(node)) map.set(node.id, node)
  }
  return [...map.values()]
}

function buildDesignResult(ctx, info, query, intent, nowMs) {
  const result = baseAnalysisResult(query, intent, info)
  const topic = info.topic
  const matched = info.matchedEntries
  const current = matched.filter((e) => isTrustedCurrent(e, nowMs))
  const pending = matched.filter((e) => isCurrent(e, nowMs) && !isTrustedCurrent(e, nowMs))
  const nodes = info.matchedNodes.filter((n) => usableNode(n))
  for (const n of collectNodesForEntries(current.slice(0, 12), ctx)) if (!nodes.some((x) => x.id === n.id)) nodes.push(n)

  if (!topic && !current.length && !pending.length) {
    addSection(result, '需要明确对象', '问题里没有可定位的系统、对象或关键词（例如「它」「这个系统」需要结合当前选中项）。请补充系统名，或在调用时传入 focusId；未作任何猜测性回答。', 'confirmed', [])
    result.answer = '没有识别到明确的系统或知识主题，未作设计说明。请指明对象。'
    result.highlightIds = []
    result.mapFocus = { sub: 'panorama', id: '' }
    result.topic = ''
    return finalizeResult(result, ctx, { info, nowMs })
  }
  if (nodes.length) {
    addSection(result, '相关系统与对象', '已确认（现行）的结构对象，仅表示它们已在知识库中建立，不代表其自动推断的业务依赖已确认。', 'confirmed',
      nodes.slice(0, 8).map((n) => itemFromNode(n)))
  }
  if (current.length) {
    const items = current.slice(0, 16).map((e) => itemFromEntry(e, { text: trimText(e.brief || e.content || e.title, 260), type: e.type, protectionLevel: e.protectionLevel || 'normal' }))
    addSection(result, '已确认的现行设计', '以下均为当前空间 active、有效且未被替代的现行记忆；设计细节以原条目与证据为准。', 'confirmed', items)
    const primary = current[0]
    result.answer = '关于「' + topic + '」找到 ' + current.length + ' 条现行记忆' + (nodes.length ? '、' + nodes.length + ' 个结构对象' : '') + '。当前现行设计以「' + primary.title + '」为主要入口：' + trimText(primary.brief || primary.content || '', 140) + '。' + (current.length > 16 ? '按相关度展示前 16 条记忆，' : '全部记忆') + '列在下方，均已确认状态与证据。'
  } else {
    result.answer = '找到了与「' + topic + '」相关的记录，但没有可直接引用的现行设计记忆。'
    if (!nodes.length) addSection(result, '没有可引用的现行设计记录', '当前空间没有与「' + topic + '」直接匹配的现行记忆或结构对象；未从过期、草稿或推断内容补写设计说明。', 'confirmed', [])
  }
  if (pending.length) {
    const items = pending.slice(0, 10).map((e) => itemFromEntry(e, {
      kind: 'pending_revalidation', text: '【待重新验证，暂不作为确定事实】' + trimText(e.brief || e.content || e.title, 220)
    }))
    addSection(result, '待验证的现行记录（推断/未验证）', '这些条目状态仍为现行，但来源失效或标记待重新验证，不能当作确定事实。', 'inferred', items)
  }
  result.highlightIds = [...current, ...pending].map((e) => e.id)
  result.highlightNodeIds = nodes.map((n) => n.id)
  result.relatedEntryIds = [...current, ...pending].map((e) => e.id)
  return finalizeResult(result, ctx, { info, nowMs })
}

function buildRationaleResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'rationale', info)
  const topic = info.topic
  if (!topic) {
    addSection(result, '需要明确对象', '问题里没有可定位的系统或对象，未推测设计动机。请补充系统名或传入 focusId。', 'confirmed', [])
    result.answer = '没有识别到明确对象，未作设计原因说明。'
    return finalizeResult(result, ctx, { info, nowMs })
  }
  const matched = info.matchedEntries.filter((e) => isTrustedCurrent(e, nowMs))
  const rationaleTypes = new Set(['decision', 'assumption', 'retro', 'proposal'])
  const chosen = matched.filter((e) => {
    const hay = [e.title, e.brief, e.content, e.deep, e.type].filter(Boolean).join(' ')
    return rationaleTypes.has(e.type) || RATIONALE_RE.test(hay) || (Array.isArray(e.tags) && e.tags.some((t) => /决策|原因|复盘|设计口径/.test(t)))
  }).slice(0, 12)
  if (chosen.length) {
    addSection(result, '已记录的决策动机与取舍', '只引用现行记忆里明确写出的原因、目标、权衡或权衡性描述；没有写成文字的动机不猜测。', 'confirmed',
      chosen.map((e) => itemFromEntry(e, { text: trimText(e.brief || e.content || e.title, 260) })))
    result.answer = '关于「' + topic + '」找到 ' + chosen.length + ' 条直接记录设计原因/取舍的现行记忆。最相关的是「' + chosen[0].title + '」：' + trimText(chosen[0].brief || chosen[0].content || '', 160) + '。这只是库内已记录的原因，未补写其他动机。'
    result.highlightIds = chosen.map((e) => e.id)
    result.relatedEntryIds = chosen.map((e) => e.id)
  } else {
    addSection(result, '没有明确原因记录', '与「' + topic + '」相关的现行记忆中，没有明确写出「为什么这样设计」的原因、动机或取舍记录。不根据结果反推动机。', 'confirmed', [])
    result.answer = '未找到「' + topic + '」设计原因的明确记录，未作动机推断。'
    result.highlightIds = matched.slice(0, 20).map((e) => e.id)
  }
  return finalizeResult(result, ctx, { info, nowMs })
}

// ---------- 图构建（影响/路径） ----------

function addAdjEdge(adj, edge) {
  if (!adj.has(edge.fromId)) adj.set(edge.fromId, [])
  if (!adj.has(edge.toId)) adj.set(edge.toId, [])
  adj.get(edge.fromId).push({ ...edge, direction: 'out' })
  adj.get(edge.toId).push({ ...edge, direction: 'in' })
}

function buildGraph(ctx, { nowMs, includeConfirmed = true, includeSuggested = false, includeOwnership = true }) {
  const adj = new Map()
  const allowedEntries = new Set(ctx.entries.filter((e) => isTrustedCurrent(e, nowMs)).map((e) => e.id))
  const allowedNodes = new Set(ctx.nodes.filter((n) => usableNode(n)).map((n) => n.id))
  if (includeOwnership) {
    const seen = new Set()
    for (const node of ctx.nodes) {
      if (!allowedNodes.has(node.id)) continue
      for (const eid of Array.isArray(node.relatedMemoryIds) ? node.relatedMemoryIds : []) {
        if (!allowedEntries.has(eid)) continue
        const key = [node.id, eid].sort().join('|')
        if (seen.has(key)) continue
        seen.add(key)
        addAdjEdge(adj, {
          fromId: node.id, toId: eid, relationId: 'ownership:' + node.id + ':' + eid, type: 'belongs_to',
          relationType: 'belongs_to', status: 'confirmed', ownership: true,
          evidence: '明确对象归属：' + node.title + ' ↔ ' + ctx.entryMap.get(eid).title
        })
      }
    }
    for (const entry of ctx.entries) {
      if (!allowedEntries.has(entry.id)) continue
      for (const nid of Array.isArray(entry.nodeIds) ? entry.nodeIds : []) {
        if (!allowedNodes.has(nid)) continue
        const key = [nid, entry.id].sort().join('|')
        if (seen.has(key)) continue
        seen.add(key)
        addAdjEdge(adj, {
          fromId: nid, toId: entry.id, relationId: 'ownership:' + nid + ':' + entry.id, type: 'belongs_to',
          relationType: 'belongs_to', status: 'confirmed', ownership: true,
          evidence: '明确对象归属：' + ctx.nodeMap.get(nid).title + ' ↔ ' + entry.title
        })
      }
    }
  }
  for (const relation of ctx.relations) {
    const confirmed = relation.status === 'confirmed'
    const suggested = relation.status === 'suggested'
    if (confirmed && !includeConfirmed) continue
    if (!confirmed && !(suggested && includeSuggested)) continue
    const validTo = dateMs(relation.validTo)
    if (Number.isFinite(validTo) && validTo <= nowMs) continue
    const validFrom = dateMs(relation.validFrom)
    if (Number.isFinite(validFrom) && validFrom > nowMs) continue
    const ends = relationEnds(relation, ctx)
    const srcOk = ends.sourceType === 'node' ? allowedNodes.has(ends.sourceId) : allowedEntries.has(ends.sourceId)
    const dstOk = ends.targetType === 'node' ? allowedNodes.has(ends.targetId) : allowedEntries.has(ends.targetId)
    if (!srcOk || !dstOk) continue
    addAdjEdge(adj, {
      fromId: ends.sourceId, toId: ends.targetId, relationId: relation.id,
      type: relation.relationType || 'related_to', relationType: relation.relationType || 'related_to',
      status: relation.status, confidence: Number(relation.confidence) || 0,
      evidence: relation.description || relation.evidence || (confirmed ? '已确认关系' : 'AI 建议关系，尚未确认'),
      ownership: false, relation
    })
  }
  return { adj, allowedEntries, allowedNodes }
}

function typeOfVertex(id, ctx) {
  if (ctx.nodeMap.has(id)) {
    const n = ctx.nodeMap.get(id)
    return n.nodeType || 'node'
  }
  if (ctx.entryMap.has(id)) return ctx.entryMap.get(id).type || 'memory'
  return 'unknown'
}

function edgeForOutput(edge) {
  return {
    relationId: edge.relationId, type: edge.type, relationType: edge.relationType || edge.type,
    status: edge.status, evidence: edge.evidence || '', fromId: edge.fromId, toId: edge.toId,
    ownership: Boolean(edge.ownership)
  }
}

function pathEdgesForOutput(edges) {
  return edges.map((e) => ({ ...edgeForOutput(e), direction: e.traversedDirection || 'forward' }))
}

function reconstructPath(parentMap, startId, endId, vertexMap, ctx) {
  const ids = []
  let cur = endId
  while (cur !== undefined && cur !== null) {
    ids.push(cur)
    if (cur === startId) break
    const p = parentMap.get(cur)
    if (!p) return null
    cur = p.from
  }
  if (ids[ids.length - 1] !== startId) return null
  ids.reverse()
  const steps = ids.map((id) => ({ id, title: titleOfId(id, ctx), type: typeOfVertex(id, ctx) }))
  const edges = []
  for (let i = 1; i < ids.length; i += 1) {
    const fromId = ids[i - 1]
    const toId = ids[i]
    const e = (vertexMap.get(toId) && vertexMap.get(toId).edge) || null
    if (e) edges.push({ ...e, fromId, toId })
  }
  return { steps, edges }
}

// ---------- 影响分析 ----------

function buildImpactResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'impact', info)
  const topic = info.topic
  if (!topic) {
    addSection(result, '需要明确对象', '问题里没有可确定的影响源（例如「它」需要当前选中项或明确名称）。请补充系统/配置名称，或传入 focusId。未对任何系统作影响推断。', 'confirmed', [])
    result.answer = '没有识别到明确的影响源，无法判断受影响系统；未作推断。'
    result.mapFocus = { sub: 'impact', id: info.focusNode ? info.focusNode.id : (info.matchedEntries[0] ? info.matchedEntries[0].id : '') }
    return finalizeResult(result, ctx, { info, nowMs })
  }
  const trusted = info.matchedEntries.filter((e) => isTrustedCurrent(e, nowMs))
  const seedIds = uniq([info.focusNode && usableNode(info.focusNode) ? info.focusNode.id : '', ...trusted.map((e) => e.id)]).filter((id) => ctx.entryMap.has(id) || ctx.nodeMap.has(id))
  const confirmedGraph = buildGraph(ctx, { nowMs, includeConfirmed: true, includeSuggested: false })
  const unconfirmedGraph = buildGraph(ctx, { nowMs, includeConfirmed: false, includeSuggested: true, includeOwnership: false })
  const { adj } = confirmedGraph

  // 为每条路径保留最近一次边的记录，用逐层展开生成 step 与 edges。
  const visited = new Map(seedIds.map((id) => [id, { depth: 0, parent: null, edge: null }]))
  const queue = seedIds.slice()
  const reached = []
  while (queue.length) {
    const current = queue.shift()
    const curState = visited.get(current)
    if (!curState || curState.depth >= 2) continue
    for (const edge of adj.get(current) || []) {
      const next = edge.direction === 'out' ? edge.toId : edge.fromId
      if (!next || visited.has(next)) continue
      const traversed = { ...edge, traversedDirection: edge.direction === 'out' ? 'forward' : 'reverse' }
      visited.set(next, { depth: curState.depth + 1, parent: current, edge: traversed })
      queue.push(next)
      reached.push(next)
    }
  }
  const paths = []
  for (const targetId of reached) {
    let cur = targetId
    const ids = []
    const edges = []
    while (cur !== null && cur !== undefined && visited.has(cur)) {
      const st = visited.get(cur)
      ids.push(cur)
      if (!st.parent) break
      edges.push({ ...st.edge, fromId: st.parent, toId: cur })
      cur = st.parent
    }
    ids.reverse()
    edges.reverse()
    if (edges.length > 2) continue
    const hasRelation = edges.some((e) => !e.ownership)
    if (!hasRelation) continue
    if (ids[0] === targetId) continue
    paths.push({
      rootId: ids[0], targetId, depth: edges.length,
      steps: ids.map((id) => ({ id, title: titleOfId(id, ctx), type: typeOfVertex(id, ctx) })),
      edges
    })
  }

  // 已确认事实：路径里的已确认关系边（归属步骤只用于串联，不当作因果）。
  const factEdgeMap = new Map()
  for (const p of paths) for (const edge of p.edges) if (!edge.ownership && !factEdgeMap.has(edge.relationId)) factEdgeMap.set(edge.relationId, edge)
  const factItems = []
  for (const edge of factEdgeMap.values()) {
    factItems.push({
      id: edge.relationId, title: titleOfId(edge.fromId, ctx) + ' → ' + titleOfId(edge.toId, ctx),
      text: relationEvidenceText(ctx.relationMap.get(edge.relationId), ctx) + '（已确认 ' + edge.status + '，不等同于已证实的因果）',
      brief: '', kind: 'relation', basis: 'confirmed',
      evidenceIds: relationEvidenceId(ctx.relationMap.get(edge.relationId)), relationType: edge.relationType || edge.type
    })
  }
  for (const item of factItems) item.brief = item.text
  if (factItems.length) {
    addSection(result, '已确认的关系路径（事实）', '以下是知识库中已确认的关系边；它们说明对象之间存在明确联系或依赖，但不自动等于业务因果。', 'confirmed', factItems)
  }

  // 推断：沿着已确认关系可达的对象，明确标注为推断。
  const targetSeen = new Map()
  for (const p of paths) {
    if (p.targetId === p.rootId) continue
    const existing = targetSeen.get(p.targetId)
    if (!existing || p.depth < existing.depth) targetSeen.set(p.targetId, p)
  }
  const inferredItems = []
  for (const p of targetSeen.values()) {
    const target = ctx.nodeMap.get(p.targetId) || ctx.entryMap.get(p.targetId)
    if (!target) continue
    const pathText = p.steps.map((s) => s.title).join(' → ')
    const edgeText = p.edges.map((e) => (REL_LABEL[e.relationType] || e.relationType || '关联') + (e.ownership ? '(归属)' : '(已确认)')).join(' → ')
    const text = '沿已确认路径「' + pathText + '」（' + edgeText + '）可达，修改「' + trimText(topic, 28) + '」时可能涉及「' + target.title + '」。该影响是路径推断，未经过业务验证，不等同于因果事实。'
    inferredItems.push(inferredItem({
      id: target.id, title: target.title, kind: 'impact_target', text,
      reason: '基于已确认关系/归属路径的 1–2 跳推断；关系已确认，但「会受影响」未由业务验证。',
      evidenceIds: p.edges.filter((e) => !e.ownership).flatMap((e) => relationEvidenceId(ctx.relationMap.get(e.relationId))),
      depth: p.depth, path: { steps: p.steps, edges: pathEdgesForOutput(p.edges) }
    }))
  }
  if (inferredItems.length) {
    addSection(result, '可能受影响的对象（推断）', '这是基于已确认关系路径的潜在影响，不是已确认的业务因果；请继续核对具体规则与配置。', 'inferred', inferredItems.sort((a, b) => a.depth - b.depth || String(a.title).localeCompare(String(b.title))))
  }

  // 未确认关系：只作线索单列，绝不进入确定影响。
  const seedAndReached = new Set([...seedIds, ...targetSeen.keys()])
  const suggested = ctx.relations.filter((r) => {
    if (r.status !== 'suggested') return false
    const vt = dateMs(r.validTo); if (Number.isFinite(vt) && vt <= nowMs) return false
    return seedAndReached.has(r.sourceId) || seedAndReached.has(r.targetId)
  }).slice(0, 20)
  const suggestedItems = suggested.map((r) => {
    const ends = relationEnds(r, ctx)
    const text = 'AI 建议的未确认关系：' + relationEvidenceText(r, ctx) + '。该关系不参与上述影响判断，仅作为探索线索。'
    const item = inferredItem({
      id: r.id, title: '未确认关系：' + titleOfId(ends.sourceId, ctx) + ' → ' + titleOfId(ends.targetId, ctx),
      kind: 'unconfirmed_relation', text,
      reason: '关系状态为 suggested，未经用户确认，不能作为现行依赖或影响依据。',
      evidenceIds: relationEvidenceId(r), relationType: r.relationType, relationStatus: 'suggested'
    })
    return item
  })
  if (suggestedItems.length) {
    addSection(result, '未确认关系线索（不计入影响）', '以下为 AI 建议/尚未确认的关系，默认不参与确定性影响推断。', 'inferred', suggestedItems)
  }

  if (!factItems.length) {
    addSection(result, '没有可用的已确认关系', '未找到与「' + topic + '」相连的已确认依赖、引用或影响关系，因此不能判断受影响对象。未用 AI 建议关系代替。', 'confirmed', [])
    result.answer = '未找到与「' + topic + '」相连的已确认影响/依赖关系，不能据此判断受影响对象。' + (suggestedItems.length ? '另有 ' + suggestedItems.length + ' 条未确认关系仅作线索。' : '')
  } else {
    const names = [...targetSeen.values()].slice(0, 5).map((p) => titleOfId(p.targetId, ctx)).join('、')
    result.answer = '「' + topic + '」找到 ' + factItems.length + ' 条已确认关系路径，沿 1–2 跳推断可能涉及 ' + targetSeen.size + ' 个对象' + (names ? '（' + names + '）' : '') + '。已确认的只是这些关系本身；受影响结论为推断，需核对具体规则。另列出 ' + suggestedItems.length + ' 条未确认关系线索，不计入影响判断。'
  }
  result.highlightIds = [...seedIds.filter((id) => ctx.entryMap.has(id)), ...targetSeen.keys()].filter((id) => ctx.entryMap.has(id))
  result.highlightNodeIds = [...seedIds.filter((id) => ctx.nodeMap.has(id)), ...targetSeen.keys()].filter((id) => ctx.nodeMap.has(id))
  result.relatedEntryIds = result.highlightIds
  result.mapFocus = { sub: 'impact', id: info.focusNode ? info.focusNode.id : (seedIds[0] || '') }
  return finalizeResult(result, ctx, { info, nowMs })
}

// ---------- 配置依赖 ----------

function isConfigLikeEntry(entry) {
  const hay = [entry.sourceDocumentPath, entry.sourcePath, entry.source, entry.title, ...(Array.isArray(entry.evidence) ? entry.evidence.map((ev) => ev && (ev.filePath || ev.locator || '')) : [])].flat(5).join(' ')
  return entry.epistemic === 'config-fact' || /\.(?:json|ya?ml|xlsx?|csv|lua|cs|ini|toml)(?:\b|$)/i.test(hay) || Boolean(entry.sourceDocumentId) || Boolean(entry.sourceDocumentPath)
}

function isConfigDocument(doc) {
  const p = docPath(doc)
  return /\.(?:json|ya?ml|xlsx?|csv|lua|cs|ini|toml|md|txt)(?:\b|$)/i.test(p) || Boolean(doc.id)
}

function buildConfigResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'config_dependencies', info)
  const topic = info.topic
  const seeds = topic ? info.matchedEntries.filter((e) => isCurrent(e, nowMs)) : []
  const seedIds = new Set(uniq([...(info.focusNode ? [info.focusNode.id] : []), ...seeds.map((e) => e.id)]))
  const configEntries = new Map()
  for (const e of seeds) if (isConfigLikeEntry(e)) configEntries.set(e.id, e)
  // 没有明确主题时，把包含真实配置证据/派生配置事实的现行条目作为范围；绝不凭名称猜。
  if (!topic) {
    for (const e of ctx.entries) if (isTrustedCurrent(e, nowMs) && (e.epistemic === 'config-fact' || e.sourceDocumentId) && isConfigLikeEntry(e)) configEntries.set(e.id, e)
  }
  // 与主题直接相连的已确认配置/依赖关系
  const relationSeeds = new Set([...seedIds])
  const configRels = ctx.relations.filter((r) => {
    if (r.status !== 'confirmed') return false
    const vt = dateMs(r.validTo); if (Number.isFinite(vt) && vt <= nowMs) return false
    if (!topic) return ['uses', 'requires', 'depends_on', 'derived_from'].includes(r.relationType) && isConfigLikeEntry(ctx.entryMap.get(r.sourceId) || ctx.entryMap.get(r.targetId) || {})
    if (!relationSeeds.has(r.sourceId) && !relationSeeds.has(r.targetId)) return false
    return ['uses', 'requires', 'depends_on', 'derived_from', 'references', 'affects', 'part_of', 'belongs_to'].includes(r.relationType)
  })
  // 确保关联的配置事实条目也被纳入
  for (const r of configRels) {
    for (const id of [r.sourceId, r.targetId]) if (configEntries.has(id)) seeds.push(configEntries.get(id))
  }

  // 文档：真实关联到的文档，或路径/摘要提及主题的配置文档
  const relatedDocs = new Map()
  for (const e of [...configEntries.values(), ...seeds]) {
    if (e.sourceDocumentId && ctx.docMap.has(e.sourceDocumentId)) relatedDocs.set(e.sourceDocumentId, ctx.docMap.get(e.sourceDocumentId))
    const path = e.sourceDocumentPath || e.sourcePath
    if (path) {
      for (const doc of ctx.documents) if (docPath(doc) === path) relatedDocs.set(doc.id, doc)
    }
    for (const ev of Array.isArray(e.evidence) ? e.evidence : []) {
      if (ev && ev.filePath) for (const doc of ctx.documents) if (docPath(doc) === ev.filePath) relatedDocs.set(doc.id, doc)
    }
  }
  if (topic) {
    const keys = [norm(topic), ...info.terms.filter((t) => t.type !== 'domain').map((t) => norm(t.term))].filter(Boolean)
    for (const doc of ctx.documents) {
      if (!isConfigDocument(doc)) continue
      const hay = norm([docPath(doc), doc.summary, doc.system].join(' '))
      if (keys.some((k) => hay.includes(k))) relatedDocs.set(doc.id, doc)
    }
  }

  const relationItems = configRels.map((r) => {
    const ends = relationEnds(r, ctx)
    const title = trimText(titleOfId(ends.sourceId, ctx), 34) + ' —[' + (REL_LABEL[r.relationType] || r.relationType || '关联') + ']→ ' + trimText(titleOfId(ends.targetId, ctx), 34)
    const item = {
      id: r.id, title, text: relationEvidenceText(r, ctx) + '（已确认关系）', brief: '',
      kind: 'relation', basis: 'confirmed', evidenceIds: relationEvidenceId(r), relationType: r.relationType
    }
    item.brief = item.text
    return item
  })
  const entryItems = [...configEntries.values()].slice(0, 20).map((e) => itemFromEntry(e, {
    text: trimText(e.brief || e.content || e.title, 240), configPath: e.sourceDocumentPath || e.sourcePath || ''
  }))
  const docItems = [...relatedDocs.values()].slice(0, 20).map((doc) => ({
    id: doc.id, title: docPath(doc) || doc.id, text: (doc.status === 'missing' ? '【来源缺失】' : '') + '已学习的配置/资料文件：' + (doc.summary ? trimText(doc.summary, 160) : '查看分块获取字段定义'),
    brief: '', kind: 'document', basis: 'confirmed', evidenceIds: ['document:' + doc.id], at: isoOrEmpty(doc.last_learned_at || doc.lastLearnedAt), path: docPath(doc)
  }))
  for (const item of docItems) item.brief = item.text
  if (entryItems.length) addSection(result, '已确认的配置事实与字段', '这些现行记忆源自配置/资料文件或被标记为配置事实，可追溯到文档或证据。', 'confirmed', entryItems)
  if (docItems.length) addSection(result, '相关配置与文件依据', '已学习的配置/资料文件；字段与规则以来源分块与条目证据为准。', 'confirmed', docItems)
  if (relationItems.length) addSection(result, '已确认的依赖/引用关系', '仅使用 status=confirmed 的关系；关系箭头的方向按原始记录展示。', 'confirmed', relationItems)

  const suggested = ctx.relations.filter((r) => {
    if (r.status !== 'suggested') return false
    const vt = dateMs(r.validTo); if (Number.isFinite(vt) && vt <= nowMs) return false
    const scope = new Set([...seedIds, ...[...configEntries.keys()], ...[...relatedDocs.values()].flatMap((d) => ctx.entries.filter((e) => e.sourceDocumentId === d.id).map((e) => e.id))])
    return scope.has(r.sourceId) || scope.has(r.targetId)
  }).slice(0, 15)
  if (suggested.length) {
    addSection(result, '未确认的引用线索（推断，不计入依赖）', '以下为 AI 建议/未确认关系，仅作探索线索，不作为配置依赖结论。', 'inferred',
      suggested.map((r) => {
        const text = '未确认关系：' + relationEvidenceText(r, ctx) + '。尚未确认，不能据此判断谁依赖该配置。'
        return inferredItem({ id: r.id, title: '未确认：' + titleOfId(r.sourceId, ctx) + ' → ' + titleOfId(r.targetId, ctx), kind: 'unconfirmed_relation', text, reason: '关系状态为 suggested；未获人工或强证据确认。', evidenceIds: relationEvidenceId(r) })
      }))
  }
  if (!entryItems.length && !docItems.length && !relationItems.length) {
    addSection(result, '未找到配置依赖证据', '当前空间没有找到' + (topic ? '与「' + topic + '」直接相关的' : '') + '已确认配置事实、文件依据或依赖关系，不猜测依赖。', 'confirmed', [])
    result.answer = '未找到' + (topic ? '「' + topic + '」的' : '') + '已确认配置依赖记录。' + (suggested.length ? '有 ' + suggested.length + ' 条未确认线索，仅作参考，不构成依赖结论。' : '')
  } else {
    result.answer = '找到 ' + entryItems.length + ' 条配置事实、' + docItems.length + ' 份文件依据、' + relationItems.length + ' 条已确认依赖/引用关系' + (topic ? '（主题：「' + topic + '」）' : '') + '。已确认关系与未确认建议分开，未确认建议不计入依赖结论。'
  }
  result.highlightIds = [...configEntries.keys(), ...relationItems.map((r) => ctx.relationMap.get(r.id)?.sourceId).filter((id) => ctx.entryMap.has(id)), ...relationItems.map((r) => ctx.relationMap.get(r.id)?.targetId).filter((id) => ctx.entryMap.has(id))]
  result.highlightNodeIds = [...seedIds].filter((id) => ctx.nodeMap.has(id))
  result.relatedEntryIds = [...configEntries.keys()]
  result.mapFocus = info.focusNode ? { sub: 'panorama', id: info.focusNode.id } : (result.highlightIds[0] ? { sub: 'network', id: result.highlightIds[0] } : { sub: 'panorama', id: '' })
  return finalizeResult(result, ctx, { info, nowMs })
}

// ---------- 过期 / 否决 / 一致性 / 历史问题 ----------

function buildOutdatedResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'outdated', info)
  const scope = info.hasTerms ? info.matchedEntries : ctx.entries
  const outdated = scope.filter((e) => expiryReasons(e, nowMs).length > 0).slice(0, 80)
  const items = outdated.map((e) => {
    const reasons = expiryReasons(e, nowMs)
    return itemFromEntry(e, {
      kind: 'entry_outdated',
      text: '【' + e.status + '】' + reasons.join('；') + '。' + trimText(e.brief || e.content || e.title, 200),
      reasons, statusLabel: e.status
    })
  })
  if (items.length) {
    addSection(result, '已过期、被替代或来源失效的知识', '这些条目不参与现行结论的默认引用；保留状态、替代关系与原始依据以便追溯。', 'confirmed', items)
    result.answer = '找到 ' + items.length + ' 条过期/失效/待复核知识，已退出默认现行引用。' + (items.length ? '例如「' + items[0].title + '」：' + items[0].reasons.join('；') + '。' : '')
  } else {
    addSection(result, '没有过期记录', '当前空间中没有找到有效期已过、被替代、来源缺失或标记待重新验证的知识。', 'confirmed', [])
    result.answer = '没有找到过期、被替代或来源失效的知识记录；这不代表不存在，只是库内没有对应证据。'
  }
  result.highlightIds = outdated.map((e) => e.id).slice(0, 60)
  result.relatedEntryIds = outdated.map((e) => e.id)
  return finalizeResult(result, ctx, { info, nowMs })
}

function rejectionLabel(entry, nowMs) {
  const intake = entry.intake || {}
  const historyText = (Array.isArray(entry.history) ? entry.history.map((h) => h && (h.note || h.reason || '')) : []).filter(Boolean).join('\n')
  const hay = [entry.title, entry.brief, entry.content, entry.deep, intake.suggestionReason, intake.archiveReason, intake.rejectionReason, entry.rejectionReason, entry.supersededBy ? '被替代' : '', historyText].filter(Boolean).join('\n')
  // 只有标题、处理原因、历史记录等直接处理语境中的否决词才作为归档条目的强证据；
  // 正文里偶然出现“取消/替代”不足以把普通归档资料判成被否决方案。
  const strongHay = [entry.title, intake.suggestionReason, intake.archiveReason, intake.rejectionReason, entry.rejectionReason, historyText].filter(Boolean).join('\n')
  const explicitRejected = intake.decision === 'rejected' || intake.rejected === true || intake.status === 'rejected' || entry.decision === 'rejected' || entry.rejected === true || Boolean(entry.rejectedAt) || /reject|rejected|否决|拒绝/i.test(String(intake.archiveReason || intake.suggestionReason || entry.rejectionReason || ''))
  const keyword = REJECT_WORD_RE.test(hay)
  const strongReject = REJECT_WORD_RE.test(strongHay)
  if (explicitRejected) return { rejected: true, reasons: [trimText(entry.rejectionReason || intake.rejectionReason || intake.suggestionReason || '记录为已否决/已拒绝', 120)] }
  const abandoned = entry.status === 'deprecated' || entry.status === 'rejected' || entry.supersededBy
  const archivedWithSignal = entry.status === 'archived' && strongReject && !/^(?:inbox-expired|candidate-expired)$/i.test(String(intake.archiveReason || ''))
  if (abandoned || archivedWithSignal) {
    const reasons = []
    if (keyword) {
      const m = hay.match(REJECT_WORD_RE)
      reasons.push('原文记录了否决/废弃/替代线索' + (m ? '（关键词：' + m[0] + '）' : ''))
    }
    if (entry.supersededBy) reasons.push('已被 ' + entry.supersededBy + ' 替代')
    for (const r of expiryReasons(entry, nowMs)) if (!reasons.includes(r)) reasons.push(r)
    return { rejected: true, reasons }
  }
  return { rejected: false, reasons: [] }
}

function buildRejectedResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'rejected', info)
  const scope = info.hasTerms ? info.matchedEntries : ctx.entries
  const rejected = []
  for (const e of scope) {
    const r = rejectionLabel(e, nowMs)
    if (r.rejected) rejected.push({ entry: e, reasons: r.reasons })
  }
  rejected.sort((a, b) => String(b.entry.updatedAt || '').localeCompare(String(a.entry.updatedAt || '')))
  const top = rejected.slice(0, 60)
  const items = top.map(({ entry, reasons }) => itemFromEntry(entry, {
    kind: 'rejected_entry', statusLabel: entry.status,
    text: '【' + entry.status + ' · 不参与现行引用】' + reasons.join('；') + '。原结论：' + trimText(entry.brief || entry.content || entry.title, 200)
  }))
  if (items.length) {
    addSection(result, '已否决、已废弃或被替代的方案', '以下记录已不参与默认召回与现行引用；原因、原始依据和历史版本仍保留，可用于追溯。', 'confirmed', items)
    // 被拒绝的关系建议仅作为记录，不冒充被否决方案。
    const rejectedRels = ctx.relations.filter((r) => r.status === 'rejected' && (!info.hasTerms || info.matchedEntries.some((e) => e.id === r.sourceId || e.id === r.targetId) || info.focusNode && (r.sourceId === info.focusNode.id || r.targetId === info.focusNode.id))).slice(0, 20)
    if (rejectedRels.length) {
      const relItems = rejectedRels.map((r) => {
        const text = '已拒绝的关系建议：' + relationEvidenceText(r, ctx) + '（不参与现行推断）'
        return { id: r.id, title: '已拒绝关系：' + REL_LABEL[r.relationType] || r.relationType || '关联', text, brief: text, kind: 'relation', basis: 'confirmed', evidenceIds: relationEvidenceId(r) }
      }).map((x) => ({ ...x, title: '已拒绝关系：' + (REL_LABEL[x.relationType] || x.relationType || '关联') }))
      addSection(result, '已拒绝的关系建议', '用户或规则已拒绝的关系建议，保留但不再作为现行知识关联。', 'confirmed', relItems)
    }
    result.answer = '找到 ' + items.length + ' 条已否决/废弃/被替代的方案记录。这些内容已退出默认现行引用，原因与原始依据保留；例如「' + top[0].entry.title + '」：' + top[0].reasons.join('；') + '。'
  } else {
    addSection(result, '没有被否决方案记录', '当前空间中没有找到状态或原话能证明被否决、废弃或替代的方案记录；不会把普通归档历史当成否决。', 'confirmed', [])
    result.answer = '未找到有证据记录的已否决或已替代方案。'
  }
  result.highlightIds = top.map((x) => x.entry.id)
  result.relatedEntryIds = top.map((x) => x.entry.id)
  return finalizeResult(result, ctx, { info, nowMs })
}

function findRecordedInconsistencies(ctx, info, nowMs) {
  const conflicts = []
  const seen = new Set()
  const topicIds = new Set(info.hasTerms ? info.matchedEntries.map((e) => e.id) : [])
  if (info.focusNode) topicIds.add(info.focusNode.id)
  const relevant = (id) => !topicIds.size || topicIds.has(id) || ctx.relations.some((r) => (r.sourceId === id || r.targetId === id) && topicIds.has(r.sourceId === id ? r.targetId : r.sourceId))
  for (const rel of ctx.relations) {
    if (rel.status !== 'confirmed' || rel.relationType !== 'conflicts_with') continue
    const vt = dateMs(rel.validTo); if (Number.isFinite(vt) && vt <= nowMs) continue
    const ends = relationEnds(rel, ctx)
    if (topicIds.size && !relevant(ends.sourceId) && !relevant(ends.targetId)) continue
    if (seen.has('relation:' + rel.id)) continue
    seen.add('relation:' + rel.id)
    conflicts.push({
      key: 'relation:' + rel.id, source: 'relation',
      id: rel.id, title: titleOfId(ends.sourceId, ctx) + ' 与 ' + titleOfId(ends.targetId, ctx),
      text: '已确认冲突关系：' + relationEvidenceText(rel, ctx), at: isoOrEmpty(rel.updatedAt || rel.createdAt), evidenceIds: relationEvidenceId(rel)
    })
  }
  for (const entry of ctx.entries) {
    if (!isCurrent(entry, nowMs) && entry.status !== 'deprecated') continue
    if (topicIds.size && !relevant(entry.id)) continue
    const hay = [entry.title, entry.brief, entry.content, entry.deep, ...(Array.isArray(entry.tags) ? entry.tags : [])].filter(Boolean).join('\n')
    if (!INCONSISTENCY_RE.test(hay)) continue
    if (seen.has('entry:' + entry.id)) continue
    seen.add('entry:' + entry.id)
    const quote = String(entry.content || entry.brief || '').split(/[。\n]/).find((s) => INCONSISTENCY_RE.test(s)) || trimText(entry.brief || entry.content, 180)
    conflicts.push({
      key: 'entry:' + entry.id, source: 'entry', id: entry.id, title: entry.title,
      text: '条目记录了设计/实现差异：' + trimText(quote, 240), at: isoOrEmpty(entry.updatedAt || entry.createdAt), evidenceIds: entryEvidenceIds(entry), status: entry.status
    })
  }
  for (const model of ctx.models) {
    const list = Array.isArray(model.conflicts) ? model.conflicts : []
    for (const c of list) {
      if (!c) continue
      const key = 'model:' + model.id + ':' + (c.relationId || c.description || JSON.stringify(c))
      if (seen.has('relation:' + c.relationId) || seen.has(key)) continue
      if (topicIds.size && !(model.evidenceIds || []).some((id) => topicIds.has(id)) && !topicIds.has(model.targetId)) continue
      seen.add(key)
      conflicts.push({
        key, source: 'model', id: model.id, relationId: c.relationId || '',
        title: model.question || model.id, text: '认知模型记录冲突：' + (c.description || c.relationId || '存在冲突'), at: isoOrEmpty(model.updatedAt), evidenceIds: c.relationId ? ['relation:' + c.relationId] : ['model:' + model.id]
      })
    }
  }
  return conflicts
}

function buildConsistencyResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'consistency', info)
  const conflicts = findRecordedInconsistencies(ctx, info, nowMs)
  const items = conflicts.map((c) => {
    const item = {
      id: c.id, title: c.title, text: c.text, brief: c.text, kind: 'conflict', basis: 'confirmed',
      evidenceIds: c.evidenceIds, source: c.source, conflictKey: c.key, at: c.at
    }
    return item
  })
  if (items.length) {
    addSection(result, '已记录的设计与实现不一致/冲突（事实）', '只列出库内有明确记录或已确认冲突关系的内容；没有记录不代表实际不存在。', 'confirmed', items)
  } else {
    addSection(result, '未找到已记录的不一致', '当前空间没有已确认的 conflicts_with 关系，也没有条目或认知模型明确记录设计与实现差异。这里只陈述知识库证据状态，不推断实现层不存在问题。', 'confirmed', [])
  }
  const suggested = ctx.relations.filter((r) => {
    if (r.status !== 'suggested' || r.relationType !== 'conflicts_with') return false
    const vt = dateMs(r.validTo); if (Number.isFinite(vt) && vt <= nowMs) return false
    if (info.hasTerms && !info.matchedEntries.some((e) => e.id === r.sourceId || e.id === r.targetId) && !(info.focusNode && (r.sourceId === info.focusNode.id || r.targetId === info.focusNode.id))) return false
    return true
  }).slice(0, 15)
  if (suggested.length) {
    addSection(result, 'AI 提示但尚未确认的冲突线索（推断）', '这些关系仍是 suggested，未被确认；仅作为待核对线索，不计入上面的确定冲突。', 'inferred',
      suggested.map((r) => {
        const text = '未确认冲突建议：' + relationEvidenceText(r, ctx) + '。尚未确认，不构成冲突事实。'
        return inferredItem({ id: r.id, title: '未确认冲突：' + titleOfId(r.sourceId, ctx) + ' ↔ ' + titleOfId(r.targetId, ctx), kind: 'suggested_conflict', text, reason: '关系状态为 suggested，未经确认。', evidenceIds: relationEvidenceId(r) })
      }))
  }
  result.answer = items.length
    ? '找到 ' + items.length + ' 项已记录的冲突/设计与实现不一致。' + '已确认项按记录展示，AI 尚未确认的线索单独列为推断。'
    : '未找到有记录的设计与实现不一致或已确认冲突证据；这不代表实际不存在。' + (suggested.length ? '另有 ' + suggested.length + ' 条未确认线索。' : '')
  for (const c of conflicts) {
    if (c.source === 'relation' && c.id) { /* filled by evidence maps */ }
  }
  // 冲突条目/关系在 evidence 映射中可解析；归并 id 仅用于高亮
  const entriesInvolved = new Set()
  for (const c of conflicts) {
    if (ctx.entryMap.has(c.id)) entriesInvolved.add(c.id)
    else if (ctx.relationMap.has(c.id)) {
      const r = ctx.relationMap.get(c.id)
      if (ctx.entryMap.has(r.sourceId)) entriesInvolved.add(r.sourceId)
      if (ctx.entryMap.has(r.targetId)) entriesInvolved.add(r.targetId)
    }
  }
  result.highlightIds = [...entriesInvolved]
  result.highlightNodeIds = conflicts.flatMap((c) => {
    const ids = []
    if (ctx.nodeMap.has(c.id)) ids.push(c.id)
    if (ctx.relationMap.has(c.id)) {
      const r = ctx.relationMap.get(c.id)
      if (ctx.nodeMap.has(r.sourceId)) ids.push(r.sourceId)
      if (ctx.nodeMap.has(r.targetId)) ids.push(r.targetId)
    }
    return ids
  })
  result.mapFocus = result.highlightNodeIds[0] ? { sub: 'panorama', id: result.highlightNodeIds[0] } : (result.highlightIds[0] ? { sub: 'network', id: result.highlightIds[0] } : { sub: 'panorama', id: '' })
  return finalizeResult(result, ctx, { info, nowMs })
}

function buildSimilarIssuesResult(ctx, info, query, nowMs) {
  const result = baseAnalysisResult(query, 'similar_issues', info)
  const scope = info.hasTerms ? info.matchedEntries : ctx.entries
  const candidates = []
  for (const entry of scope) {
    if (['inbox', 'draft', 'pending', 'review'].includes(entry.status)) continue
    const hay = [entry.title, entry.brief, entry.content, entry.deep, ...(Array.isArray(entry.tags) ? entry.tags : [])].filter(Boolean).join('\n')
    const issueLike = entry.type === 'retro' || (entry.tags || []).some((t) => /复盘|问题|故障|根因|踩坑/.test(t)) || ISSUE_RE.test(hay)
    if (!issueLike) continue
    let score = 0
    if (info.hasTerms) {
      // 词面重合只用于排序，不宣称是同一根因。
      score = keywordCoverage(query, hay) * 5
      for (const term of info.terms) if (term.type !== 'domain') score += hay.toLowerCase().includes(term.term.toLowerCase()) ? 2 : 0
      if (score < 0.5) continue
    }
    candidates.push({ entry, score })
  }
  candidates.sort((a, b) => b.score - a.score || String(b.entry.updatedAt || '').localeCompare(String(a.entry.updatedAt || '')))
  const top = candidates.slice(0, 15)
  if (top.length) {
    addSection(result, '历史问题与处理记录（按词面相近排序）', '以下为库内真实存在的问题、故障、复盘记录；相近仅表示词面相关，不代表相同根因或同一问题。', 'confirmed',
      top.map(({ entry }) => itemFromEntry(entry, {
        kind: 'entry', text: '【' + entry.status + '】' + trimText(entry.brief || entry.content || entry.title, 240)
      })))
    result.answer = '找到 ' + top.length + ' 条可能相关的历史问题/故障/复盘记录，按与查询的词面重合排序，不代表同一根因。最接近的是「' + top[0].entry.title + '」。'
  } else {
    addSection(result, '未找到历史问题记录', '当前空间中没有与这次查询词面相近的历史问题、故障或复盘记录；未编造相似案例。', 'confirmed', [])
    result.answer = '未找到相关的历史问题或故障记录。'
  }
  result.highlightIds = top.map((x) => x.entry.id)
  result.relatedEntryIds = result.highlightIds
  return finalizeResult(result, ctx, { info, nowMs })
}

// ---------- 时间轴 ----------

function candidateEvent(kind, at, { system = '', title = '', summary = '', refType = '', refId = '', detail = {}, source = 'baseline', key = '' }) {
  const time = isoOrEmpty(at)
  if (!time) return null
  const id = key ? 'tlb_' + sha1(key).slice(0, 20) : ''
  return { id, kind, at: time, system: system || '未归类', title: String(title || ''), summary: String(summary || ''), refType, refId: String(refId || ''), detail, source }
}

function sameKindGroup(a, b) {
  const normKind = (v) => String(v || '').replace(/_created$/, '_added')
  return normKind(a) === normKind(b)
}

function runtimeDuplicate(existingEvents, cand) {
  return existingEvents.some((ev) => ev.source !== 'baseline' && ev.refId === cand.refId && ev.refType === cand.refType && sameKindGroup(ev.kind, cand.kind) && Math.abs((dateMs(ev.at) || 0) - (dateMs(cand.at) || 0)) < 2000)
}

export function ensureTimelineBaseline(store, spaceId, { now } = {}) {
  const db = store.spaceDb(spaceId)
  const existing = db.listKnowledgeEvents({ limit: 20000 })
  const existingIds = new Set(existing.map((e) => e.id))
  const runtimeEvents = existing.filter((e) => e.source !== 'baseline')
  const ctx = loadContext(store, spaceId)
  const candidates = []
  const push = (c) => { if (c) candidates.push(c) }

  for (const entry of ctx.entries) {
    const system = systemForEntry(entry, ctx)
    const created = isoOrEmpty(entry.createdAt)
    if (created) {
      push(candidateEvent('entry_added', created, {
        system, title: entry.title, summary: entry.brief || trimText(entry.content, 160), refType: 'entry', refId: entry.id,
        detail: { entryType: entry.type || '', status: entry.status || '', domain: domainLabel(entry) }, key: 'entry:' + entry.id + ':created:' + created
      }))
    }
    const versions = Array.isArray(entry.versions) ? entry.versions : []
    for (let i = 0; i < versions.length; i += 1) {
      const v = versions[i] || {}
      const at = isoOrEmpty(v.createdAt || v.at)
      if (!at) continue
      const change = String(v.changeType || 'refine')
      if (/create|created/i.test(change)) {
        // 首次建版本和 createdAt 是同一事实，避免同一时刻重复计一条新增。
        if (created && Math.abs((dateMs(at) || 0) - (dateMs(created) || 0)) < 1000) continue
        push(candidateEvent('entry_added', at, {
          system, title: entry.title, summary: v.changeReason || '首次版本', refType: 'entry', refId: entry.id,
          detail: { version: v.version || i + 1, changeType: change, entryType: entry.type || '' }, key: 'entry:' + entry.id + ':v:' + (v.version || i + 1) + ':' + at
        }))
      } else {
        const replaced = /replace|supersed|replaced/i.test(change) || Boolean(entry.supersedes)
        push(candidateEvent(replaced ? 'entry_replaced' : 'entry_updated', at, {
          system, title: entry.title, summary: v.changeReason || '条目更新', refType: 'entry', refId: entry.id,
          detail: { version: v.version || i + 1, changeType: change, entryType: entry.type || '', current: isCurrent(entry, nowValue(now)) },
          key: 'entry:' + entry.id + ':v:' + (v.version || i + 1) + ':' + at
        }))
      }
    }
    const updated = isoOrEmpty(entry.updatedAt)
    if (updated && (!created || (dateMs(updated) - dateMs(created) > 2000))) {
      const covered = versions.some((v) => {
        const at = isoOrEmpty(v && (v.createdAt || v.at))
        return at && Math.abs(dateMs(at) - dateMs(updated)) < 2000
      }) || candidates.some((c) => c.refType === 'entry' && c.refId === entry.id && Math.abs(dateMs(c.at) - dateMs(updated)) < 2000)
      if (!covered) {
        push(candidateEvent('entry_updated', updated, {
          system, title: entry.title, summary: '条目内容更新', refType: 'entry', refId: entry.id,
          detail: { version: entry.currentVersion || versions.length || 1, changeType: 'updatedAt', entryType: entry.type || '', current: isCurrent(entry, nowValue(now)) },
          key: 'entry:' + entry.id + ':updated:' + updated
        }))
      }
    }
  }

  const nodeName = (id) => titleOfId(id, ctx)
  for (const relation of ctx.relations) {
    const ends = relationEnds(relation, ctx)
    const from = nodeName(ends.sourceId)
    const to = nodeName(ends.targetId)
    const system = systemForRelation(relation, ctx)
    const title = '关系：' + from + ' —[' + (REL_LABEL[relation.relationType] || relation.relationType || '关联') + ']→ ' + to
    const detail = { sourceType: ends.sourceType, sourceId: ends.sourceId, targetId: ends.targetId, targetType: ends.targetType, relationType: relation.relationType || 'related_to', description: relation.description || '', evidence: relation.evidence || '' }
    const created = isoOrEmpty(relation.createdAt)
    const createdByUser = ['user', 'manual', 'import'].includes(relation.source || relation.createdBy)
    if (created && (relation.status === 'confirmed' || createdByUser)) {
      push(candidateEvent('relation_added', created, {
        system, title, summary: relation.description || ('建立' + (REL_LABEL[relation.relationType] || '关联') + '关系'), refType: 'relation', refId: relation.id,
        detail: { ...detail, status: relation.status }, key: 'relation:' + relation.id + ':created:' + created
      }))
    }
    const decided = isoOrEmpty(relation.decidedAt || relation.confirmedAt)
    const updated = isoOrEmpty(relation.updatedAt)
    if (relation.status === 'confirmed') {
      let at = decided
      if (!at && updated && (!created || Math.abs(dateMs(updated) - dateMs(created)) >= 1000)) at = updated
      if (at && (!created || decided || Math.abs(dateMs(at) - dateMs(created)) >= 1000)) {
        push(candidateEvent('relation_confirmed', at, {
          system, title: '确认关系：' + from + ' → ' + to, summary: relation.description || ('确认' + (REL_LABEL[relation.relationType] || '关联') + '关系'), refType: 'relation', refId: relation.id,
          detail: { ...detail, status: 'confirmed' }, key: 'relation:' + relation.id + ':confirmed:' + at
        }))
      }
    } else if (relation.status === 'rejected') {
      const at = decided || updated
      if (at) {
        push(candidateEvent('relation_rejected', at, {
          system, title: '拒绝关系：' + from + ' → ' + to, summary: relation.description || '关系建议被拒绝', refType: 'relation', refId: relation.id,
          detail: { ...detail, status: 'rejected' }, key: 'relation:' + relation.id + ':rejected:' + at
        }))
      }
    }
  }

  for (const node of ctx.nodes) {
    const system = node.title || '未归类'
    const created = isoOrEmpty(node.createdAt)
    if (created) {
      push(candidateEvent('system_added', created, {
        system, title: node.title, summary: node.description || ('建立' + (NODE_TYPE_LABEL[node.nodeType] || '知识对象')), refType: 'node', refId: node.id,
        detail: { nodeType: node.nodeType || '', status: node.status || '', structureState: node.structureState || '' }, key: 'node:' + node.id + ':created:' + created
      }))
    }
    const versions = Array.isArray(node.versions) ? node.versions : []
    for (let i = 0; i < versions.length; i += 1) {
      const v = versions[i] || {}
      const at = isoOrEmpty(v.createdAt || v.at)
      if (!at) continue
      if (created && Math.abs((dateMs(at) || 0) - (dateMs(created) || 0)) < 1000) continue
      push(candidateEvent('system_updated', at, {
        system, title: node.title, summary: v.changeReason || '对象更新', refType: 'node', refId: node.id,
        detail: { version: v.version || i + 1, changeType: v.changeType || '', nodeType: node.nodeType || '' },
        key: 'node:' + node.id + ':v:' + (v.version || i + 1) + ':' + at
      }))
    }
    const updated = isoOrEmpty(node.updatedAt)
    if (updated && (!created || (dateMs(updated) - dateMs(created) > 2000))) {
      const covered = versions.some((v) => {
        const at = isoOrEmpty(v && (v.createdAt || v.at))
        return at && Math.abs(dateMs(at) - dateMs(updated)) < 2000
      }) || candidates.some((c) => c.refType === 'node' && c.refId === node.id && Math.abs(dateMs(c.at) - dateMs(updated)) < 2000)
      if (!covered) {
        push(candidateEvent('system_updated', updated, {
          system, title: node.title, summary: '知识对象更新', refType: 'node', refId: node.id,
          detail: { version: node.currentVersion || versions.length || 1, changeType: 'updatedAt', nodeType: node.nodeType || '' },
          key: 'node:' + node.id + ':updated:' + updated
        }))
      }
    }
  }

  for (const model of ctx.models) {
    let versions = []
    try { versions = db.listModelVersions(model.id) || [] } catch { versions = [] }
    for (const v of versions) {
      const at = isoOrEmpty(v.createdAt)
      if (!at) continue
      const targetNode = model.targetId ? ctx.nodeMap.get(model.targetId) : null
      const system = model.scope === 'system' ? (targetNode ? targetNode.title : '未归类') : '项目大脑'
      push(candidateEvent('cognition_updated', at, {
        system, title: model.question || model.id, summary: v.reason ? ('认知更新：' + v.reason) : ('认知版本 v' + (v.version || '')),
        refType: 'model', refId: model.id,
        detail: { version: v.version || '', modelVersionId: v.id || '', scope: model.scope || 'project', targetId: model.targetId || '' },
        key: 'model:' + model.id + ':v:' + (v.version || '') + ':' + at
      }))
    }
  }

  for (const work of ctx.workStates) {
    if (!work || !work.id) continue
    const created = isoOrEmpty(work.createdAt)
    const updated = isoOrEmpty(work.updatedAt)
    const system = work.system || '未归类'
    if (created) {
      push(candidateEvent('work_update', created, {
        system, title: work.title || work.id, summary: '工作开始/新建', refType: 'work', refId: work.id,
        detail: { status: work.status || 'open', action: 'created', linkedMemoryIds: Array.isArray(work.linkedMemoryIds) ? work.linkedMemoryIds : [] },
        key: 'work:' + work.id + ':created:' + created
      }))
    }
    if (work.status === 'done') {
      const at = updated || created
      if (at) push(candidateEvent('work_completed', at, {
        system, title: work.title || work.id, summary: '工作完成', refType: 'work', refId: work.id,
        detail: { status: 'done', linkedMemoryIds: Array.isArray(work.linkedMemoryIds) ? work.linkedMemoryIds : [] },
        key: 'work:' + work.id + ':completed:' + at
      }))
    } else if (updated && (!created || Math.abs(dateMs(updated) - dateMs(created)) >= 1000)) {
      push(candidateEvent('work_update', updated, {
        system, title: work.title || work.id, summary: '工作进度更新', refType: 'work', refId: work.id,
        detail: { status: work.status || 'open', action: 'updated', linkedMemoryIds: Array.isArray(work.linkedMemoryIds) ? work.linkedMemoryIds : [] },
        key: 'work:' + work.id + ':updated:' + updated
      }))
    }
  }

  let added = 0
  let skipped = 0
  db.transaction(() => {
    for (const cand of candidates) {
      if (!cand || !cand.id) { skipped += 1; continue }
      if (existingIds.has(cand.id) || runtimeDuplicate(runtimeEvents, cand)) { skipped += 1; continue }
      db.recordKnowledgeEvent(cand)
      existingIds.add(cand.id)
      added += 1
    }
  })
  return { added, skipped, total: existingIds.size, generatedAt: new Date(nowValue(now)).toISOString() }
}

function normalizeRange(from, to, range, nowMs) {
  let fromMs = dateMs(from)
  let toMs = dateMs(to)
  if (!Number.isFinite(fromMs) && /^\d{4}-\d{2}-\d{2}$/.test(String(from || ''))) fromMs = dateMs(from + 'T00:00:00.000Z')
  if (!Number.isFinite(toMs) && /^\d{4}-\d{2}-\d{2}$/.test(String(to || ''))) toMs = dateMs(to + 'T23:59:59.999Z')
  if (!range) return { from: Number.isFinite(fromMs) ? new Date(fromMs).toISOString() : '', to: Number.isFinite(toMs) ? new Date(toMs).toISOString() : '' }
  const r = norm(range)
  if (r === 'today' || r === '今天') {
    const d = new Date(nowMs)
    return { from: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString(), to: new Date(nowMs).toISOString() }
  }
  const days = { '7d': 7, '30d': 30, '90d': 90, '最近7天': 7, '最近30天': 30, '最近90天': 90, '近7天': 7, '近30天': 30, '近90天': 90 }[r]
  if (days) return { from: new Date(nowMs - days * 86400000).toISOString(), to: new Date(nowMs).toISOString() }
  if (r === 'all' || r === '全部' || r === '全部历史') return { from: '', to: '' }
  return { from: Number.isFinite(fromMs) ? new Date(fromMs).toISOString() : '', to: Number.isFinite(toMs) ? new Date(toMs).toISOString() : '' }
}

function summarizeEvents(events) {
  const summary = { added: 0, updated: 0, rulesUpdated: 0, relations: 0, confirmedRelations: 0, rejectedRelations: 0, conflicts: 0, systems: 0, work: 0, cognition: 0, events: events.length }
  const relationPositive = new Set()
  const relationConfirmed = new Set()
  const relationRejected = new Set()
  const conflictKeys = new Set()
  for (const ev of events) {
    const kind = String(ev.kind || '')
    const entryStatus = ev.detail && ev.detail.status
    const isCurrentOrUnknown = !entryStatus || entryStatus === 'active'
    if (kind === 'entry_added' && isCurrentOrUnknown) summary.added += 1
    if (kind === 'entry_updated' || kind === 'entry_replaced') {
      const stillCurrent = !(ev.detail && ev.detail.current === false)
      if (stillCurrent) summary.updated += 1
      const type = ev.detail && ev.detail.entryType
      if (stillCurrent && (STALE_RULE_TYPES.has(type) || type === 'decision')) summary.rulesUpdated += 1
    }
    if (kind === 'system_added') summary.systems += 1
    if (kind === 'work_update' || kind === 'work_completed') summary.work += 1
    if (kind === 'cognition_updated') summary.cognition += 1
    if (kind === 'relation_added' || kind === 'relation_confirmed') {
      relationPositive.add(ev.refId || ev.id)
      if (kind === 'relation_confirmed') relationConfirmed.add(ev.refId || ev.id)
    }
    if (kind === 'relation_rejected') relationRejected.add(ev.refId || ev.id)
    if (ev.detail && ev.detail.relationType === 'conflicts_with' && ['relation_added', 'relation_confirmed', 'relation_rejected', 'conflict_detected'].includes(kind)) {
      conflictKeys.add(ev.refId || ev.id)
    }
    if (kind === 'conflict_detected') conflictKeys.add(ev.refId || ev.id)
  }
  summary.relations = relationPositive.size
  summary.confirmedRelations = relationConfirmed.size
  summary.rejectedRelations = relationRejected.size
  summary.conflicts = conflictKeys.size
  return summary
}

function hotspotStats(events) {
  const map = new Map()
  for (const ev of events) {
    const system = ev.system || '未归类'
    if (!map.has(system)) map.set(system, { system, count: 0, added: 0, updated: 0, relations: 0, conflicts: 0, systems: 0, work: 0, lastAt: '', entryIds: [] })
    const s = map.get(system)
    const kind = ev.kind || ''
    s.count += 1
    if (kind === 'entry_added') s.added += 1
    if (kind === 'entry_updated' || kind === 'entry_replaced') s.updated += 1
    if (kind === 'relation_added' || kind === 'relation_confirmed' || kind === 'relation_rejected') s.relations += 1
    if (kind === 'conflict_detected' || ((kind === 'relation_added' || kind === 'relation_confirmed' || kind === 'relation_rejected') && ev.detail && ev.detail.relationType === 'conflicts_with')) s.conflicts += 1
    if (kind === 'system_added') s.systems += 1
    if (kind === 'work_update' || kind === 'work_completed') s.work += 1
    if (!s.lastAt || String(ev.at) > s.lastAt) s.lastAt = String(ev.at || '')
    if (ev.refType === 'entry' && ev.refId) s.entryIds.push(ev.refId)
    if (ev.refType === 'relation' && ev.detail) {
      if (ev.detail.sourceType === 'memory' && ev.detail.sourceId) s.entryIds.push(ev.detail.sourceId)
      if (ev.detail.targetType === 'memory' && ev.detail.targetId) s.entryIds.push(ev.detail.targetId)
    }
    if (ev.refType === 'work' && ev.detail && Array.isArray(ev.detail.linkedMemoryIds)) s.entryIds.push(...ev.detail.linkedMemoryIds)
    s.entryIds = uniq(s.entryIds)
  }
  return [...map.values()].sort((a, b) => b.count - a.count || String(b.lastAt).localeCompare(String(a.lastAt)) || a.system.localeCompare(b.system))
}

function buildDigest(events, label = '所选时段') {
  if (!events.length) return label + '暂无知识变化记录。'
  const s = summarizeEvents(events)
  const hotspots = hotspotStats(events).filter((h) => h.system !== '未归类').slice(0, 3)
  const areas = hotspots.length ? hotspots.map((h) => h.system).join('、') : '（没有可归并的系统名称）'
  const rules = s.rulesUpdated ? '（含现行规则 ' + s.rulesUpdated + ' 条）' : ''
  return label + '新增 ' + s.added + ' 条项目知识，更新 ' + s.updated + ' 条知识' + rules + '，形成 ' + s.systems + ' 个新的系统模块，建立/确认 ' + s.relations + ' 条关系' + (s.conflicts ? '，发现 ' + s.conflicts + ' 个冲突信号' : '') + '，主要集中在 ' + areas + '。'
}

export function buildTimeline(store, spaceId, { from = '', to = '', now, range = '' } = {}) {
  const nowMs = nowValue(now)
  ensureTimelineBaseline(store, spaceId, { now: nowMs })
  const db = store.spaceDb(spaceId)
  const r = normalizeRange(from, to, range, nowMs)
  const all = db.listKnowledgeEvents({ limit: 20000 })
  const fromMs = r.from ? dateMs(r.from) : -Infinity
  const toMs = r.to ? dateMs(r.to) : Infinity
  const events = all.filter((ev) => {
    const t = dateMs(ev.at)
    return Number.isFinite(t) && t >= fromMs && t <= toMs
  })
  const groupsByDay = {}
  for (const ev of events) {
    const day = dayOf(ev.at)
    if (!groupsByDay[day]) groupsByDay[day] = []
    groupsByDay[day].push(ev)
  }
  const hotspots = hotspotStats(events)
  const bySystem = {}
  for (const h of hotspots) bySystem[h.system] = { ...h }
  const summary = summarizeEvents(events)
  const weekEvents = all.filter((ev) => {
    const t = dateMs(ev.at)
    return Number.isFinite(t) && t >= nowMs - 7 * 86400000 && t <= nowMs
  })
  return {
    from: r.from, to: r.to, events, groupsByDay, bySystem,
    summary, eventsCount: events.length, digest: buildDigest(events, '所选时段'),
    weeklyDigest: buildDigest(weekEvents, '本周'), weeklyEventsCount: weekEvents.length, hotspots,
    generatedAt: new Date(nowMs).toISOString()
  }
}

// ---------- 路径与发现 ----------

function findShortestPathByBfs(adj, fromId, toId, ctx, { requireUnconfirmed = false, maxDepth = 8 } = {}) {
  if (fromId === toId) {
    return { steps: [{ id: fromId, title: titleOfId(fromId, ctx), type: typeOfVertex(fromId, ctx) }], edges: [], hasUnconfirmed: false, length: 0 }
  }
  const startKey = fromId + '|0'
  const queue = [startKey]
  const seen = new Map([[startKey, { id: fromId, used: false, parent: null, edge: null, depth: 0 }]])
  const foundKeys = []
  while (queue.length) {
    const key = queue.shift()
    const state = seen.get(key)
    if (state.depth >= maxDepth) continue
    for (const edge of adj.get(state.id) || []) {
      const next = edge.direction === 'out' ? edge.toId : edge.fromId
      const unconfirmed = edge.status !== 'confirmed'
      const used = state.used || unconfirmed
      const nextKey = next + '|' + (used ? '1' : '0')
      if (seen.has(nextKey)) continue
      const traversed = { ...edge, traversedDirection: edge.direction === 'out' ? 'forward' : 'reverse' }
      const nextState = { id: next, used, parent: key, edge: traversed, depth: state.depth + 1 }
      seen.set(nextKey, nextState)
      if (next === toId) {
        if (!requireUnconfirmed || used) foundKeys.push(nextKey)
      }
      queue.push(nextKey)
    }
    if (foundKeys.length) break
  }
  if (!foundKeys.length) return null
  const end = seen.get(foundKeys[0])
  const ids = []
  const edges = []
  let curKey = foundKeys[0]
  while (curKey) {
    const st = seen.get(curKey)
    ids.push(st.id)
    if (st.edge) edges.push({ ...st.edge, toId: st.id, fromId: st.edge.fromId === st.id ? (seen.get(st.parent).id) : seen.get(st.parent).id })
    if (!st.parent) break
    curKey = st.parent
  }
  ids.reverse()
  edges.reverse()
  // Recompute endpoint orientation along the traversed path.
  const orientedEdges = edges.map((e, i) => ({ ...e, fromId: ids[i], toId: ids[i + 1] }))
  return {
    steps: ids.map((id) => ({ id, title: titleOfId(id, ctx), type: typeOfVertex(id, ctx) })),
    edges: orientedEdges, hasUnconfirmed: edges.some((e) => e.status !== 'confirmed'), length: edges.length
  }
}

function discoverPath(ctx, { fromId, toId, nowMs }) {
  if (!fromId || !toId) throw new Error('discoverKnowledge path requires fromId and toId')
  const fromExists = ctx.entryMap.has(fromId) || ctx.nodeMap.has(fromId)
  const toExists = ctx.entryMap.has(toId) || ctx.nodeMap.has(toId)
  if (!fromExists || !toExists) {
    return { type: 'path', fromId, toId, confirmedPath: null, inferredPath: null, message: '起点或终点不存在于当前空间。' }
  }
  const confirmedGraph = buildGraph(ctx, { nowMs, includeConfirmed: true, includeSuggested: false })
  const confirmed = findShortestPathByBfs(confirmedGraph.adj, fromId, toId, ctx)
  const confirmedOutput = confirmed ? {
    steps: confirmed.steps,
    edges: confirmed.edges.map((e) => ({ ...edgeForOutput(e), direction: e.traversedDirection || 'forward' })),
    basis: 'confirmed',
    confirmedBasis: confirmed.edges.some((e) => !e.ownership) ? 'confirmed_relations_with_ownership' : 'explicit_ownership',
    hasUnconfirmed: false
  } : null

  let inferredOutput = null
  if (!confirmedOutput) {
    const mixedGraph = buildGraph(ctx, { nowMs, includeConfirmed: true, includeSuggested: true, includeOwnership: true })
    const inferred = findShortestPathByBfs(mixedGraph.adj, fromId, toId, ctx, { requireUnconfirmed: true })
    if (inferred) {
      inferredOutput = {
        steps: inferred.steps,
        edges: inferred.edges.map((e) => ({ ...edgeForOutput(e), direction: e.traversedDirection || 'forward' })),
        basis: 'inferred', hasUnconfirmed: true,
        reason: '该路径包含尚未确认（suggested）的关系；仅作探索线索，不参与确定性依赖/影响判断。'
      }
    }
  }
  return {
    type: 'path', fromId, toId,
    confirmedPath: confirmedOutput,
    inferredPath: inferredOutput,
    message: confirmedOutput ? '找到仅由已确认关系/明确归属组成的路径。' : (inferredOutput ? '没有已确认路径；找到包含未确认关系线索的路径，已单列。' : '未找到已确认路径，也未找到可用的未确认路径。')
  }
}

function discoverOrphans(ctx, { nowMs }) {
  const current = ctx.entries.filter((e) => isCurrent(e, nowMs))
  const unclassified = []
  const noEvidence = []
  const disconnected = []
  const make = (entry, reasonList) => ({
    id: entry.id, title: entry.title, reason: reasonList.join('；'), reasons: reasonList,
    status: entry.status, domain: domainLabel(entry), at: isoOrEmpty(entry.updatedAt || entry.createdAt)
  })
  for (const entry of current) {
    const ownedNodes = (ctx.nodeOwns.get(entry.id) || []).filter((n) => usableNode(n))
    const owned = ownedNodes.length > 0
    const collected = (ctx.collectionsByEntry.get(entry.id) || []).length > 0
    const hasRel = ctx.relations.some((r) => r.status === 'confirmed' && (r.sourceId === entry.id || r.targetId === entry.id) && !(r.validTo && dateMs(r.validTo) <= nowMs))
    const ev = hasEvidenceBasis(entry)
    const reasons = []
    if (!owned) reasons.push('未挂接到任何现行知识对象')
    if (!collected) reasons.push('不在任何集合中')
    if (!hasRel) reasons.push('没有已确认关系')
    if (!ev) reasons.push('缺少可追溯依据（证据/来源文档/事实）')
    if (!ev) {
      noEvidence.push(make(entry, reasons.length ? reasons : ['缺少可追溯依据']))
    } else if (!owned && !collected && !hasRel) {
      disconnected.push(make(entry, reasons))
    } else if (!owned) {
      unclassified.push(make(entry, reasons))
    }
  }
  return {
    type: 'orphans', unclassified, noEvidence, disconnected,
    counts: { unclassified: unclassified.length, noEvidence: noEvidence.length, disconnected: disconnected.length },
    total: unclassified.length + noEvidence.length + disconnected.length,
    checkedEntries: current.length
  }
}

function discoverBlindspots(ctx, { nowMs, events = null }) {
  const items = []
  const seen = new Set()
  const push = (item) => {
    const key = item.type + '|' + item.refId
    if (seen.has(key)) return
    seen.add(key)
    items.push({ severity: 'medium', evidence: [], ...item })
  }
  const current = ctx.entries.filter((e) => isCurrent(e, nowMs))
  const entryById = (id) => ctx.entryMap.get(id)

  // 1) 规则缺少可追溯设计依据
  for (const entry of current) {
    if (!STALE_RULE_TYPES.has(entry.type)) continue
    if (hasEvidenceBasis(entry)) continue
    push({
      type: 'rule_without_basis', refId: entry.id, title: entry.title,
      reason: '现行规则/约定缺少可追溯依据（无证据、来源文档或事实记录）',
      severity: entry.protectionLevel === 'protected' || entry.protectionLevel === 'confirmed' ? 'high' : 'medium',
      evidence: []
    })
  }

  // 2) 长期未重新验证（空或超过 90 天）
  for (const entry of current) {
    const verified = dateMs(entry.lastVerifiedAt)
    if (Number.isFinite(verified) && nowMs - verified <= 90 * 86400000) continue
    push({
      type: 'stale_verification', refId: entry.id, title: entry.title,
      reason: Number.isFinite(verified) ? '最近验证时间距今超过 90 天（' + isoOrEmpty(entry.lastVerifiedAt) + '）' : '从未记录验证时间（lastVerifiedAt 为空）',
      severity: entry.protectionLevel === 'protected' ? 'high' : 'low',
      evidence: entryEvidenceRecords(entry).slice(0, 2)
    })
  }

  // 3) 来源变化 / 待重新验证 / 来源缺失
  for (const entry of ctx.entries) {
    if (entry.status !== 'active') continue
    if (!(entry.needsRevalidation || entry.sourceStatus === 'missing')) continue
    push({
      type: entry.sourceStatus === 'missing' ? 'source_missing' : 'needs_revalidation', refId: entry.id, title: entry.title,
      reason: entry.sourceStatus === 'missing' ? '来源文件缺失，现行条目需要重新验证' : '来源/上游发生变化，标记为需要重新验证',
      severity: 'high', evidence: entryEvidenceRecords(entry).slice(0, 2)
    })
  }

  // 4) 已确认冲突关系
  for (const rel of ctx.relations) {
    if (rel.relationType !== 'conflicts_with' || rel.status !== 'confirmed') continue
    if (rel.validTo && dateMs(rel.validTo) <= nowMs) continue
    const ends = relationEnds(rel, ctx)
    const src = entryById(ends.sourceId) || ctx.nodeMap.get(ends.sourceId)
    const dst = entryById(ends.targetId) || ctx.nodeMap.get(ends.targetId)
    push({
      type: 'conflict', refId: rel.id, title: (src ? src.title : ends.sourceId) + ' ↔ ' + (dst ? dst.title : ends.targetId),
      reason: '存在已确认的冲突关系：' + (rel.description || '需人工核对现行口径'),
      severity: 'high', evidence: [relationEvidenceRecord(rel, ctx)]
    })
  }

  // 5) 条目明确记录设计/实现差异
  for (const entry of ctx.entries) {
    if (!isCurrent(entry, nowMs) && entry.status !== 'deprecated') continue
    const hay = [entry.title, entry.brief, entry.content, entry.deep].filter(Boolean).join('\n')
    if (!INCONSISTENCY_RE.test(hay)) continue
    push({
      type: 'implementation_mismatch', refId: entry.id, title: entry.title,
      reason: '条目记录了设计/实现差异，需要核对真实实现与文档口径',
      severity: 'high', evidence: entryEvidenceRecords(entry).slice(0, 2)
    })
  }

  // 6) 来源文档异常与学习任务未完成（不把没有证据的猜测当盲区）
  for (const doc of ctx.documents) {
    const p = docPath(doc)
    if (doc.status === 'missing') {
      push({ type: 'document_missing', refId: doc.id, title: p || doc.id, reason: '已登记的来源文档已缺失，基于它的知识需要重新验证', severity: 'high', evidence: [docEvidenceRecord(doc)] })
    } else if (doc.parse_error || doc.status === 'error') {
      push({ type: 'document_unreadable', refId: doc.id, title: p || doc.id, reason: '来源文档解析失败：' + (doc.parse_error || 'error'), severity: 'medium', evidence: [docEvidenceRecord(doc)] })
    }
  }
  for (const job of ctx.jobs) {
    if (!['failed', 'paused', 'paused_budget', 'pending', 'running'].includes(job.status)) continue
    push({
      type: 'learning_incomplete', refId: job.id, title: '学习任务：' + (job.root || job.id),
      reason: '主动学习任务状态为 ' + job.status + (job.error ? '（' + trimText(job.error, 120) + '）' : '') + '，尚未完成；未学习的资料不能当作已掌握。',
      severity: job.status === 'failed' ? 'medium' : 'low', evidence: []
    })
  }

  // 7) 认知模型覆盖低/有缺口但已有相关条目；以及知识变化晚于认知更新时间
  const eventList = events || ctx.db.listKnowledgeEvents({ limit: 20000 })
  for (const model of ctx.models) {
    const related = new Set()
    const modelTokens = tokenize([model.question, model.targetId && ctx.nodeMap.get(model.targetId) ? ctx.nodeMap.get(model.targetId).title : ''].filter(Boolean).join(' '))
    if (model.targetId) {
      const node = ctx.nodeMap.get(model.targetId)
      if (node) {
        for (const id of Array.isArray(node.relatedMemoryIds) ? node.relatedMemoryIds : []) if (current.some((e) => e.id === id)) related.add(id)
        for (const e of current) if ((Array.isArray(e.nodeIds) && e.nodeIds.includes(model.targetId)) || ctx.nodeOwns.get(e.id)?.some((n) => n.id === model.targetId)) related.add(e.id)
        if (!related.size) {
          for (const e of current) if (keywordCoverage(node.title, entryAllText(e, ctx)) >= 0.24) related.add(e.id)
        }
      }
    }
    if (!related.size && (model.evidenceIds || []).length) for (const id of model.evidenceIds) if (ctx.entryMap.has(id)) related.add(id)
    if (!related.size && model.scope === 'project') {
      for (const e of current) if (modelTokens.length && keywordCoverage(model.question, entryAllText(e, ctx)) >= 0.24) related.add(e.id)
    }
    if (related.size && (Number(model.coverage) < 0.5 || (Array.isArray(model.gaps) && model.gaps.length > 0))) {
      push({
        type: 'cognition_gaps', refId: model.id, title: model.question || model.id,
        reason: '认知模型已有 ' + related.size + ' 条相关现行记忆，但覆盖率为 ' + Math.round((Number(model.coverage) || 0) * 100) + '%，且存在缺口：' + ((model.gaps || []).slice(0, 3).join('；') || '未列出'),
        severity: Number(model.coverage) < 0.25 ? 'medium' : 'low',
        evidence: [...related].slice(0, 3).map((id) => entryEvidenceRecords(entryById(id))[0]).filter(Boolean)
      })
    }
    if (related.size && model.updatedAt) {
      const modelAt = dateMs(model.updatedAt)
      const newer = eventList.filter((ev) => ['entry_added', 'entry_updated', 'entry_replaced', 'relation_confirmed', 'relation_added'].includes(ev.kind) && (related.has(ev.refId) || (ev.refType === 'relation' && ev.detail && (related.has(ev.detail.sourceId) || related.has(ev.detail.targetId)))) && (dateMs(ev.at) || 0) > modelAt + 1000)
      if (newer.length >= 2) {
        push({
          type: 'cognition_behind_changes', refId: model.id, title: model.question || model.id,
          reason: '有 ' + newer.length + ' 条知识变化晚于该认知的更新时间（' + isoOrEmpty(model.updatedAt) + '），认知可能尚未同步',
          severity: newer.length >= 5 ? 'high' : 'medium',
          evidence: newer.slice(-3).map((ev) => ({ type: 'event', id: ev.id, title: ev.title, text: ev.summary || ev.title, at: ev.at }))
        })
      }
    }
  }

  const order = { high: 0, medium: 1, low: 2 }
  items.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9) || String(a.type).localeCompare(String(b.type)) || String(a.title).localeCompare(String(b.title)))
  const limited = items.slice(0, 150)
  const byType = {}
  const bySeverity = {}
  for (const item of limited) {
    byType[item.type] = (byType[item.type] || 0) + 1
    bySeverity[item.severity] = (bySeverity[item.severity] || 0) + 1
  }
  return { type: 'blindspots', items: limited, summary: { total: limited.length, byType, bySeverity }, generatedAt: new Date(nowMs).toISOString() }
}

export function discoverKnowledge(store, spaceId, options = {}) {
  const type = String(options.type || 'overview')
  const nowMs = nowValue(options.now)
  const ctx = loadContext(store, spaceId)
  if (type === 'path') return discoverPath(ctx, { fromId: options.fromId, toId: options.toId, nowMs })
  if (type === 'orphans') return discoverOrphans(ctx, { nowMs })
  if (type === 'blindspots') {
    ensureTimelineBaseline(store, spaceId, { now: nowMs })
    return discoverBlindspots(ctx, { nowMs, events: ctx.db.listKnowledgeEvents({ limit: 20000 }) })
  }
  if (type === 'hotspots') {
    const tl = buildTimeline(store, spaceId, { from: options.from || '', to: options.to || '', now: nowMs, range: options.range || '' })
    return {
      type: 'hotspots', from: tl.from, to: tl.to, items: tl.hotspots, bySystem: tl.bySystem,
      events: tl.events.slice(-200), eventsTotal: tl.events.length,
      summary: tl.summary, digest: tl.digest, weeklyDigest: tl.weeklyDigest
    }
  }
  if (type === 'overview') {
    const orphans = discoverOrphans(ctx, { nowMs })
    ensureTimelineBaseline(store, spaceId, { now: nowMs })
    const events = ctx.db.listKnowledgeEvents({ limit: 20000 })
    const blind = discoverBlindspots(ctx, { nowMs, events })
    const weekEvents = events.filter((ev) => {
      const t = dateMs(ev.at)
      return Number.isFinite(t) && t >= nowMs - 7 * 86400000 && t <= nowMs
    })
    const counts = {
      entries: ctx.entries.length,
      activeEntries: ctx.entries.filter((e) => isCurrent(e, nowMs)).length,
      nodes: ctx.nodes.length,
      relations: ctx.relations.length,
      confirmedRelations: ctx.relations.filter((r) => r.status === 'confirmed').length,
      suggestedRelations: ctx.relations.filter((r) => r.status === 'suggested').length,
      collections: ctx.collections.length,
      documents: ctx.documents.length,
      jobs: ctx.jobs.length,
      models: ctx.models.length,
      workStates: ctx.workStates.length,
      events: events.length
    }
    const suggestions = []
    if (orphans.total > 0) suggestions.push({ type: 'orphans', count: orphans.total, title: '有 ' + orphans.total + ' 条知识需要归类或缺少依据' })
    if (blind.summary.total > 0) suggestions.push({ type: 'blindspots', count: blind.summary.total, title: '有 ' + blind.summary.total + ' 项知识盲区/风险信号' })
    const hotspots = hotspotStats(events).slice(0, 5)
    return {
      type: 'overview', generatedAt: new Date(nowMs).toISOString(), counts,
      orphans: { total: orphans.total, counts: orphans.counts },
      blindspots: blind.summary,
      hotspots,
      weeklyDigest: buildDigest(weekEvents, '本周'),
      suggestions
    }
  }
  throw new Error('unknown discovery type: ' + type)
}

// ---------- 系统上下文 / 快捷操作 ----------

function workMatchesTarget(work, targetTitle, relevantIds, ctx) {
  const linked = Array.isArray(work.linkedMemoryIds) ? work.linkedMemoryIds : []
  if (linked.some((id) => relevantIds.has(id))) return true
  const t = norm(targetTitle)
  if (!t) return false
  const w = norm([work.title, work.system, work.goal].filter(Boolean).join(' '))
  if (w.includes(t) || t.includes(norm(work.system || '')) && norm(work.system || '').length >= 2) return true
  for (const item of [...(Array.isArray(work.currentTasks) ? work.currentTasks : []), ...(Array.isArray(work.openQuestions) ? work.openQuestions : []), ...(Array.isArray(work.confirmedConclusions) ? work.confirmedConclusions : [])]) {
    const text = norm(typeof item === 'string' ? item : (item && (item.text || item.title || '')) || '')
    if (text && (text.includes(t) || keywordCoverage(targetTitle, text) >= 0.5)) return true
  }
  return false
}

function markdownForContext(target, sections, format, missing) {
  const map = Object.fromEntries(sections.map((s) => [s.key, s]))
  const title = target.title || target.id
  const line = (it) => {
    const bits = []
    if (it.at) bits.push(String(it.at).slice(0, 10))
    if (it.status && it.status !== 'active') bits.push(it.status)
    if (it.evidenceIds && it.evidenceIds.length) bits.push('依据：' + it.evidenceIds.slice(0, 3).join('、'))
    return '- **' + it.title + '**：' + (it.brief || it.text || '') + (bits.length ? '（' + bits.join(' · ') + '）' : '')
  }
  const sectionMarkdown = (key, fallbackTitle, limit = 12) => {
    const s = map[key] || { title: fallbackTitle, items: [] }
    if (!s.items.length) return '## ' + s.title + '\n暂无记录\n'
    const list = s.items.slice(0, limit).map(line).join('\n')
    const more = s.items.length > limit ? '\n- …另有 ' + (s.items.length - limit) + ' 项，可在工作台查看完整列表。' : ''
    return '## ' + s.title + '\n' + list + more + '\n'
  }
  if (format === 'proposal') {
    const questions = []
    for (const key of missing) {
      const s = sections.find((x) => x.key === key)
      questions.push('- 待补充/确认：' + (s ? s.title : key) + '（当前知识库暂无记录）')
    }
    if (!questions.length) questions.push('- 暂无缺失章节；仍需策划确认目标、边界与验收口径。')
    return [
      '# 系统策划案骨架：' + title,
      '',
      '> 基于知微当前空间的真实知识整理；已确认事实来自现行记忆与已确认关系，未验证/缺失内容列在待确认问题，不虚构。',
      '',
      '## 1. 系统概况与定位',
      map.overview.items.length ? map.overview.items.map(line).join('\n') : '暂无记录',
      '',
      '## 2. 当前生效规则',
      map.current_rules.items.length ? map.current_rules.items.map(line).join('\n') : '暂无记录',
      '',
      '## 3. 重要设计约束',
      map.constraints.items.length ? map.constraints.items.map(line).join('\n') : '暂无记录',
      '',
      '## 4. 配置与文件依据',
      map.files.items.length ? map.files.items.map(line).join('\n') : '暂无记录',
      '',
      '## 5. 已确认的关联系统',
      map.related_systems.items.length ? map.related_systems.items.map(line).join('\n') : '暂无记录（仅使用已确认关系，不把 AI 建议当依赖）',
      '',
      '## 6. 修改历史与未完成工作',
      '### 最近修改记录\n' + (map.recent_changes.items.length ? map.recent_changes.items.slice(0, 10).map(line).join('\n') : '暂无记录'),
      '',
      '### 未完成工作\n' + (map.open_work.items.length ? map.open_work.items.map(line).join('\n') : '暂无记录'),
      '',
      '## 7. 已知风险与未验证项',
      map.risks.items.length ? map.risks.items.map(line).join('\n') : '暂无记录',
      '',
      '## 8. 待确认问题',
      ...questions,
      ''
    ].join('\n')
  }
  if (format === 'handoff') {
    return [
      '# 交接摘要：' + title,
      '',
      '> 可直接粘贴给新会话。已确认=现行记忆与已确认关系；推断/未验证项单独列在风险中，请勿当作事实。',
      '',
      sectionMarkdown('overview', '系统概况', 3),
      sectionMarkdown('current_rules', '当前生效规则', 6),
      sectionMarkdown('constraints', '重要设计约束', 5),
      sectionMarkdown('recent_changes', '最近修改记录', 5),
      sectionMarkdown('open_work', '未完成工作', 5),
      sectionMarkdown('risks', '已知风险与未验证项', 5),
      sectionMarkdown('files', '相关文件依据', 5),
      sectionMarkdown('related_systems', '已确认关联系统', 5)
    ].join('\n')
  }
  return [
    '# 系统上下文：' + title,
    '',
    '> 可直接粘贴给新会话。已确认事实来自当前有效记忆和已确认关系；推断/未验证项会单独注明并列为风险，请勿混用。',
    '',
    sectionMarkdown('overview', '系统概况', 6),
    sectionMarkdown('current_rules', '当前生效规则', 14),
    sectionMarkdown('constraints', '重要设计约束', 10),
    sectionMarkdown('recent_changes', '最近修改记录', 10),
    sectionMarkdown('files', '相关文件依据', 10),
    sectionMarkdown('open_work', '未完成工作', 10),
    sectionMarkdown('risks', '已知风险与未验证项', 10),
    sectionMarkdown('related_systems', '已确认关联系统', 10)
  ].join('\n')
}

export function getSystemContext(store, spaceId, { targetId, format = 'context', now } = {}) {
  const nowMs = nowValue(now)
  const ctx = loadContext(store, spaceId)
  const targetNode = ctx.nodeMap.get(targetId) || null
  const targetEntry = ctx.entryMap.get(targetId) || null
  if (!targetNode && !targetEntry) throw new Error('target not found')
  const fmt = ['context', 'proposal', 'handoff'].includes(format) ? format : 'context'

  let anchorNode = targetNode
  if (!anchorNode && targetEntry) {
    const owned = ctx.nodeOwns.get(targetEntry.id) || []
    anchorNode = owned.find((n) => usableNode(n) && n.nodeType !== 'project') || owned.find((n) => usableNode(n)) || null
    if (!anchorNode) {
      for (const rel of ctx.relations) {
        if (rel.status !== 'confirmed' || rel.relationType === 'conflicts_with') continue
        const ends = relationEnds(rel, ctx)
        const other = ends.sourceId === targetEntry.id ? ends.targetId : (ends.targetId === targetEntry.id ? ends.sourceId : '')
        if (other && ctx.nodeMap.has(other) && usableNode(ctx.nodeMap.get(other))) { anchorNode = ctx.nodeMap.get(other); break }
      }
    }
  }
  const anchorId = anchorNode ? anchorNode.id : targetEntry.id
  const anchorTitle = anchorNode ? anchorNode.title : targetEntry.title
  const currentAll = ctx.entries.filter((e) => isCurrent(e, nowMs))

  let relevant = []
  if (anchorNode) {
    const info = buildTopicInfo(ctx, anchorNode.title, { focusId: anchorNode.id })
    const ids = new Set()
    for (const e of currentAll) {
      if ((Array.isArray(e.nodeIds) && e.nodeIds.includes(anchorNode.id)) || (Array.isArray(anchorNode.relatedMemoryIds) && anchorNode.relatedMemoryIds.includes(e.id))) ids.add(e.id)
    }
    if (targetEntry && isCurrent(targetEntry, nowMs)) ids.add(targetEntry.id)
    for (const e of info.matchedEntries) if (isCurrent(e, nowMs)) ids.add(e.id)
    relevant = currentAll.filter((e) => ids.has(e.id))
    // 保证被显式挂接的待复核/来源失效条目不丢失（在风险中展示）
    for (const id of ids) if (!relevant.some((e) => e.id === id) && ctx.entryMap.has(id) && isCurrent(ctx.entryMap.get(id), nowMs)) relevant.push(ctx.entryMap.get(id))
  } else if (targetEntry) {
    const ids = new Set([targetEntry.id])
    for (const rel of ctx.relations) {
      if (rel.status !== 'confirmed') continue
      if (rel.sourceId === targetEntry.id) ids.add(rel.targetId)
      if (rel.targetId === targetEntry.id) ids.add(rel.sourceId)
    }
    relevant = ctx.entries.filter((e) => ids.has(e.id) && (e.id === targetEntry.id || isCurrent(e, nowMs)))
  }
  const relevantIds = new Set([...relevant.map((e) => e.id), ...(anchorNode ? [anchorNode.id] : [])])

  // 其他关联知识对象（明确归属但不作为已确认关系）
  const ownedNodeIds = new Set()
  if (anchorNode) ownedNodeIds.add(anchorNode.id)
  for (const e of relevant) for (const nid of Array.isArray(e.nodeIds) ? e.nodeIds : []) if (ctx.nodeMap.has(nid) && usableNode(ctx.nodeMap.get(nid))) ownedNodeIds.add(nid)
  for (const [eid, nodes] of ctx.nodeOwns) if (relevantIds.has(eid)) for (const n of nodes) if (usableNode(n)) ownedNodeIds.add(n.id)

  const overviewItems = []
  if (anchorNode) {
    overviewItems.push({ ...itemFromNode(anchorNode, { kind: 'node', brief: anchorNode.description || ((NODE_TYPE_LABEL[anchorNode.nodeType] || anchorNode.nodeType || '知识对象') + '：' + anchorNode.title) }), evidenceIds: ['node:' + anchorNode.id] })
  } else if (targetEntry) {
    overviewItems.push({ ...itemFromEntry(targetEntry), kind: 'entry' })
  }

  const rules = relevant.filter((e) => isCurrent(e, nowMs)).sort((a, b) => {
    const rank = { protected: 0, confirmed: 1, normal: 2 }
    return (rank[a.protectionLevel] ?? 2) - (rank[b.protectionLevel] ?? 2) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
  })
  const ruleItems = rules.map((e) => ({
    id: e.id, title: e.title, brief: (isTrustedCurrent(e, nowMs) ? '' : '【待重新验证】') + trimText(e.brief || e.content || e.title, 240),
    kind: 'entry', at: isoOrEmpty(e.updatedAt || e.createdAt), status: e.status, protectionLevel: e.protectionLevel || 'normal', evidenceIds: entryEvidenceIds(e)
  }))
  const constraints = rules.filter((e) => ['confirmed', 'protected'].includes(e.protectionLevel) || CONSTRAINT_TYPES.has(e.type) || e.type === 'conclusion' || e.type === 'convention')
  const constraintItems = constraints.map((e) => ({
    id: e.id, title: e.title, brief: trimText(e.brief || e.content || e.title, 240), kind: 'entry', at: isoOrEmpty(e.updatedAt || e.createdAt),
    protectionLevel: e.protectionLevel || 'normal', type: e.type, evidenceIds: entryEvidenceIds(e)
  }))

  ensureTimelineBaseline(store, spaceId, { now: nowMs })
  const allEvents = ctx.db.listKnowledgeEvents({ limit: 20000 })
  const recentEvents = allEvents.filter((ev) => relevantIds.has(ev.refId) || [...ownedNodeIds].includes(ev.refId) || (anchorNode && ev.system === anchorNode.title))
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 12)
  const eventItems = recentEvents.map((ev) => ({
    id: ev.id, title: ev.title, brief: ev.summary || ev.title, kind: 'event', at: ev.at, evidenceIds: ['event:' + ev.id], eventKind: ev.kind, system: ev.system
  }))
  const eventEvidence = recentEvents.map((ev) => ({ type: 'event', id: ev.id, title: ev.title, text: ev.summary || ev.title, at: ev.at }))
  const eventMap = new Map(recentEvents.map((ev) => [ev.id, ev]))

  const fileItems = []
  const fileSeen = new Set()
  const addFile = (doc) => {
    if (!doc || fileSeen.has(doc.id)) return
    fileSeen.add(doc.id)
    fileItems.push({
      id: doc.id, title: docPath(doc) || doc.id,
      brief: (doc.status === 'missing' ? '【来源缺失】' : '') + (doc.summary ? trimText(doc.summary, 200) : ('已学习文件 ' + (docPath(doc) || doc.id))),
      kind: 'file', at: isoOrEmpty(doc.last_learned_at || doc.lastLearnedAt || ''), path: docPath(doc), status: doc.status, evidenceIds: ['document:' + doc.id]
    })
  }
  for (const e of rules) {
    if (e.sourceDocumentId && ctx.docMap.has(e.sourceDocumentId)) addFile(ctx.docMap.get(e.sourceDocumentId))
    for (const ev of Array.isArray(e.evidence) ? e.evidence : []) {
      if (!ev) continue
      if (ev.filePath) {
        const found = ctx.documents.find((d) => docPath(d) === ev.filePath)
        if (found) addFile(found)
        else if (!fileSeen.has('file:' + ev.filePath)) {
          fileSeen.add('file:' + ev.filePath)
          fileItems.push({ id: 'file:' + ev.filePath, title: ev.filePath, brief: '证据指向文件' + (ev.locator ? '：' + ev.locator : ''), kind: 'file', at: isoOrEmpty(ev.observedAt || e.updatedAt), path: ev.filePath, evidenceIds: [String(ev.id || '')] })
        }
      }
    }
    if (e.sourceDocumentPath) {
      const found = ctx.documents.find((d) => docPath(d) === e.sourceDocumentPath)
      if (found) addFile(found)
    }
  }
  if (!rules.length) {
    // 系统没有直接条目时，允许从与该对象同名的真实文档证据补充文件依据
    for (const doc of ctx.documents) {
      const hay = norm([docPath(doc), doc.summary, doc.system].join(' '))
      if (hay.includes(norm(anchorTitle)) && isConfigDocument(doc)) addFile(doc)
    }
  }

  const openWork = ctx.workStates.filter((w) => WORK_OPEN.has(w.status || 'open') && workMatchesTarget(w, anchorTitle, relevantIds, ctx)).slice(0, 20)
  const workItems = openWork.map((w) => ({
    id: w.id, title: w.title || w.id,
    brief: '【' + (w.status || 'open') + '】' + (w.stage ? '阶段：' + w.stage + '；' : '') + (w.currentTasks && w.currentTasks.length ? '当前：' + w.currentTasks.slice(0, 2).map((x) => typeof x === 'string' ? x : (x && (x.text || x.title)) || '').join('；') : '等待继续'),
    kind: 'work', at: isoOrEmpty(w.updatedAt || w.createdAt), status: w.status, evidenceIds: ['work:' + w.id]
  }))

  const risks = []
  const riskSeen = new Set()
  for (const e of relevant) {
    const reasons = []
    if (e.needsRevalidation) reasons.push('被标记为需要重新验证')
    if (e.sourceStatus === 'missing') reasons.push('来源文件缺失')
    if (!isCurrent(e, nowMs)) reasons.push('状态/有效期已不在现行范围')
    if (!reasons.length) continue
    if (riskSeen.has('entry:' + e.id)) continue
    riskSeen.add('entry:' + e.id)
    risks.push({
      id: e.id, title: e.title, brief: reasons.join('；') + (isCurrent(e, nowMs) ? '；暂不作为确定事实' : '；已不参与现行引用'),
      kind: 'risk', at: isoOrEmpty(e.updatedAt || e.createdAt), evidenceIds: entryEvidenceIds(e), riskType: 'revalidation'
    })
  }
  for (const rel of ctx.relations) {
    if (rel.status === 'confirmed' && rel.relationType === 'conflicts_with' && !(rel.validTo && dateMs(rel.validTo) <= nowMs)) {
      const ends = relationEnds(rel, ctx)
      const involved = relevantIds.has(ends.sourceId) || relevantIds.has(ends.targetId) || (ctx.nodeMap.get(ends.sourceId) && relevantIds.has(ends.sourceId)) || (ctx.nodeMap.get(ends.targetId) && relevantIds.has(ends.targetId))
      if (!involved) continue
      const key = 'relation:' + rel.id
      if (riskSeen.has(key)) continue
      riskSeen.add(key)
      risks.push({
        id: rel.id, title: '已确认冲突：' + titleOfId(ends.sourceId, ctx) + ' ↔ ' + titleOfId(ends.targetId, ctx),
        brief: '已确认冲突关系：' + (rel.description || '需人工核对现行口径'), kind: 'risk', at: isoOrEmpty(rel.updatedAt || rel.createdAt),
        evidenceIds: relationEvidenceId(rel), riskType: 'confirmed_conflict'
      })
      if (!eventMap.has(rel.id)) eventEvidence.push(relationEvidenceRecord(rel, ctx))
    }
    if (rel.status === 'rejected') {
      const ends = relationEnds(rel, ctx)
      if (!(relevantIds.has(ends.sourceId) || relevantIds.has(ends.targetId))) continue
      const key = 'rejected:' + rel.id
      if (riskSeen.has(key)) continue
      riskSeen.add(key)
      risks.push({
        id: rel.id, title: '已拒绝关系：' + titleOfId(ends.sourceId, ctx) + ' → ' + titleOfId(ends.targetId, ctx),
        brief: '这条关系建议曾被拒绝，不参与现行依赖/影响推断：' + (rel.description || REL_LABEL[rel.relationType] || rel.relationType || ''), kind: 'risk',
        at: isoOrEmpty(rel.updatedAt || rel.createdAt), evidenceIds: relationEvidenceId(rel), riskType: 'rejected_relation'
      })
    }
  }
  for (const model of ctx.models) {
    if (anchorNode && model.targetId === anchorNode.id && Number(model.coverage) < 0.5) {
      const key = 'model:' + model.id
      if (riskSeen.has(key)) continue
      riskSeen.add(key)
      risks.push({
        id: model.id, title: '认知覆盖不足：' + (model.question || model.id),
        brief: '系统认知覆盖率为 ' + Math.round((Number(model.coverage) || 0) * 100) + '%，缺口：' + ((model.gaps || []).slice(0, 3).join('；') || '未列出') + '。自动摘要不等于证据事实。',
        kind: 'risk', at: isoOrEmpty(model.updatedAt), evidenceIds: (model.evidenceIds || []).slice(0, 3), riskType: 'cognition_gaps'
      })
    }
  }

  // 仅 confirmed 关系形成关联系统
  const relatedSystems = new Map()
  for (const rel of ctx.relations) {
    if (rel.status !== 'confirmed') continue
    if (rel.validTo && dateMs(rel.validTo) <= nowMs) continue
    if (rel.relationType === 'conflicts_with') continue
    const ends = relationEnds(rel, ctx)
    if (ends.sourceType === 'node' && ends.targetType === 'node') {
      let otherId = ''
      if (relevantIds.has(ends.sourceId)) otherId = ends.targetId
      else if (relevantIds.has(ends.targetId)) otherId = ends.sourceId
    if (otherId && ctx.nodeMap.has(otherId) && usableNode(ctx.nodeMap.get(otherId)) && !relatedSystems.has(otherId)) {
        relatedSystems.set(otherId, {
          id: otherId, title: ctx.nodeMap.get(otherId).title,
          brief: '已确认关系：' + (REL_LABEL[rel.relationType] || rel.relationType || '关联') + (rel.description ? ' · ' + trimText(rel.description, 140) : ''),
          kind: 'system', at: isoOrEmpty(rel.updatedAt || rel.createdAt), evidenceIds: relationEvidenceId(rel), relationId: rel.id, relationType: rel.relationType
        })
      }
    } else if (relevantIds.has(ends.sourceId) || relevantIds.has(ends.targetId)) {
      const otherId = ends.sourceType === 'node' && ends.sourceId !== anchorId ? ends.sourceId : (ends.targetType === 'node' && ends.targetId !== anchorId ? ends.targetId : '')
    if (otherId && ctx.nodeMap.has(otherId) && usableNode(ctx.nodeMap.get(otherId)) && !relatedSystems.has(otherId)) {
        relatedSystems.set(otherId, {
          id: otherId, title: ctx.nodeMap.get(otherId).title,
          brief: '已确认关系：' + (REL_LABEL[rel.relationType] || rel.relationType || '关联') + (rel.description ? ' · ' + trimText(rel.description, 140) : ''),
          kind: 'system', at: isoOrEmpty(rel.updatedAt || rel.createdAt), evidenceIds: relationEvidenceId(rel), relationId: rel.id, relationType: rel.relationType
        })
      }
    }
  }
  const relatedItems = [...relatedSystems.values()]

  const sections = [
    { key: 'overview', title: '系统概况', items: overviewItems },
    { key: 'current_rules', title: '当前生效规则', items: ruleItems },
    { key: 'constraints', title: '重要设计约束', items: constraintItems },
    { key: 'recent_changes', title: '最近修改记录', items: eventItems },
    { key: 'files', title: '相关文件依据', items: fileItems },
    { key: 'open_work', title: '未完成工作', items: workItems },
    { key: 'risks', title: '已知风险与未验证项', items: risks },
    { key: 'related_systems', title: '已确认关联系统', items: relatedItems }
  ]
  const missing = sections.filter((s) => !s.items.length).map((s) => s.key)
  const target = {
    id: targetNode ? targetNode.id : targetEntry.id,
    title: targetNode ? targetNode.title : targetEntry.title,
    type: targetNode ? (targetNode.nodeType || 'node') : (targetEntry.type || 'memory'),
    kind: targetNode ? 'node' : 'entry',
    anchorId: anchorNode ? anchorNode.id : '',
    anchorTitle
  }
  const markdown = markdownForContext(target, sections, fmt, missing)
  return {
    target, format: fmt, markdown, sections, missing,
    counts: {
      relevantEntries: relevant.length, currentRules: ruleItems.length, constraints: constraintItems.length,
      recentChanges: eventItems.length, files: fileItems.length, openWork: workItems.length, risks: risks.length,
      relatedSystems: relatedItems.length, evidence: eventEvidence.length
    }
  }
}

// 兼容外部按名导入的辅助查询入口（内部仍走同一空间内图与主题逻辑）。
export function queryKnowledgeGraph(store, spaceId, options = {}) {
  const action = String(options.action || options.type || '')
  if (action === 'path') return discoverKnowledge(store, spaceId, { ...options, type: 'path' })
  if (action === 'orphans' || action === 'blindspots' || action === 'hotspots' || action === 'overview') return discoverKnowledge(store, spaceId, { ...options, type: action })
  if (action === 'context' || action === 'proposal' || action === 'handoff') return getSystemContext(store, spaceId, { targetId: options.targetId, format: action === 'context' ? 'context' : action, now: options.now })
  if (action === 'timeline') return buildTimeline(store, spaceId, options)
  return answerProjectQuestion(store, spaceId, { query: options.query || options.q || '', now: options.now, focusId: options.focusId })
}

export function answerProjectQuestion(store, spaceId, { query = '', now, focusId = '' } = {}) {
  const q = cleanText(query)
  const nowMs = nowValue(now)
  const ctx = loadContext(store, spaceId)
  if (!q) {
    const result = {
      kind: 'search', query: '', intent: 'search', topic: '', answer: '请输入要搜索的知识，或直接询问这个项目。', summary: '请输入搜索或问题。',
      sections: [{ title: '输入为空', text: '请输入要搜索的知识，或直接询问这个项目。', basis: 'confirmed', items: [] }],
      highlightIds: [], highlightNodeIds: [], relatedEntryIds: [], evidence: [], mapFocus: { sub: 'panorama', id: '' }, followups: followupsFor('')
    }
    return result
  }
  const info = buildTopicInfo(ctx, q, { focusId })
  const question = isQuestionQuery(q)
  if (!question) return buildSearchResult(ctx, info, q, nowMs)
  const intent = classifyIntent(q)
  if (intent === 'impact') return buildImpactResult(ctx, info, q, nowMs)
  if (intent === 'config_dependencies') return buildConfigResult(ctx, info, q, nowMs)
  if (intent === 'outdated') return buildOutdatedResult(ctx, info, q, nowMs)
  if (intent === 'rejected') return buildRejectedResult(ctx, info, q, nowMs)
  if (intent === 'consistency') return buildConsistencyResult(ctx, info, q, nowMs)
  if (intent === 'similar_issues') return buildSimilarIssuesResult(ctx, info, q, nowMs)
  if (intent === 'recent_changes') {
    const days = /7\s*天|一周|本周|这周|上周/.test(q) ? 7 : (/90\s*天|三个月|3\s*个月/.test(q) ? 90 : 30)
    const label = days === 7 ? '最近一周' : (days === 90 ? '最近 90 天' : '最近一个月')
    const from = new Date(nowMs - days * 86400000).toISOString()
    const to = new Date(nowMs).toISOString()
    const tl = buildTimeline(store, spaceId, { from, to, now: nowMs })
    const topicIds = new Set([...(info.matchedEntries || []).map((e) => e.id), ...(info.focusNode ? [info.focusNode.id] : [])])
    const topicMatched = info.hasTerms
    const events = topicMatched ? tl.events.filter((ev) => topicIds.has(ev.refId) || (info.focusNode && ev.refId === info.focusNode.id) || (ev.detail && ((ev.detail.sourceType === 'node' && ev.detail.sourceId === info.focusNode?.id) || (ev.detail.targetType === 'node' && ev.detail.targetId === info.focusNode?.id))) || (info.topic && ev.system && norm(ev.system).includes(norm(info.topic)))) : tl.events
    const result = baseAnalysisResult(q, 'recent_changes', info)
    result.topic = info.topic || ''
    const evById = new Map(events.map((ev) => [ev.id, ev]))
    result._eventMap = evById
    result._evidence = events.map((ev) => ({ type: 'event', id: ev.id, title: ev.title, text: ev.summary || ev.title, at: ev.at }))
    const items = events.map((ev) => ({
      id: ev.id, title: ev.title, text: ev.summary || ev.title, brief: ev.summary || ev.title,
      kind: 'timeline_event', basis: 'confirmed', evidenceIds: ['event:' + ev.id], at: ev.at, eventKind: ev.kind
    }))
    const digest = buildDigest(events, label)
    addSection(result, label + '的知识变化（事实）', '以下事件均由真实时间戳/版本记录派生或由运行时记录；无时间依据的内容不会被补造。', 'confirmed', items.slice(0, 80))
    const countNote = events.length > 80 ? '（只展示前 80 条，完整事件共 ' + events.length + ' 条，可在时间轴中回放）' : ''
    if (items.length) {
      result.answer = digest + countNote
    } else {
      result.answer = label + '没有' + (topicMatched && info.topic ? '与「' + info.topic + '」相关的' : '') + '知识变化事件记录；未编造历史变化。'
    }
    result.summary = trimText(result.answer, 180)
    result.highlights = []
    result.highlightIds = events.flatMap((ev) => [ev.refType === 'entry' ? ev.refId : '', ev.detail?.sourceType === 'memory' ? ev.detail.sourceId : '', ev.detail?.targetType === 'memory' ? ev.detail.targetId : '']).filter((id) => ctx.entryMap.has(id)).slice(0, 80)
    result.highlightNodeIds = events.flatMap((ev) => [ev.refType === 'node' ? ev.refId : '', ev.detail?.sourceType === 'node' ? ev.detail.sourceId : '', ev.detail?.targetType === 'node' ? ev.detail.targetId : '']).filter((id) => ctx.nodeMap.has(id)).slice(0, 60)
    result.relatedEntryIds = result.highlightIds
    const top = events[events.length - 1]
    result.mapFocus = result.highlightNodeIds[0] ? { sub: 'panorama', id: result.highlightNodeIds[0] } : (result.highlightIds[0] ? { sub: 'network', id: result.highlightIds[0] } : (info.focusNode ? { sub: 'panorama', id: info.focusNode.id } : { sub: 'panorama', id: '' }))
    if (!result.highlightIds.length && !result.highlightNodeIds.length && info.focusNode) result.highlightNodeIds = [info.focusNode.id]
    return finalizeResult(result, ctx, { info, nowMs })
  }
  if (intent === 'rationale') return buildRationaleResult(ctx, info, q, nowMs)
  return buildDesignResult(ctx, info, q, intent === 'general' ? 'general' : 'design', nowMs)
}
