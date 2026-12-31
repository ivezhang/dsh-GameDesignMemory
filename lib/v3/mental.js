// 知微 3.1：项目大脑（Mental Models）。按章节指纹增量更新；只从当前空间证据推导，明确标注事实/确认/未验证。
import { createHash } from 'node:crypto'
import { recall } from './recall.js'

export const DEFAULT_PROJECT_QUESTIONS = [
  ['q01', '这个项目是什么游戏？'],
  ['q02', '核心玩法和目标体验是什么？'],
  ['q03', '项目有哪些主要系统？'],
  ['q04', '各系统之间如何关联？'],
  ['q05', '数值成长体系如何运作？'],
  ['q06', '经济体系和资源价值如何组成？'],
  ['q07', '商业化与付费设计原则是什么？'],
  ['q08', '运营活动如何规划？'],
  ['q09', '已经确认的设计规范有哪些？'],
  ['q10', '技术架构和工程约束有哪些？'],
  ['q11', '历史上有哪些重要决策与否决方案？'],
  ['q12', '曾经出现过哪些问题，如何解决？'],
  ['q13', '当前版本在开发什么？'],
  ['q14', '有哪些尚未解决的问题和风险？']
]

const UNKNOWN = '未知（当前空间暂无足够依据）'
const VERIFIED_LABELS = new Set(['已确认', '配置事实', '代码事实'])
const UNVERIFIED_TYPES = new Set(['assumption', 'proposal', 'question'])

// 每个系统章节只接收其主类别的直接证据；这样新增一条规则不会重写整页，也不会抖动无关章节。
const SECTION_SPECS = [
  ['系统目标', '目标 定位 简介 体验'],
  ['解锁条件', '解锁 条件 门槛 开放'],
  ['核心玩法', '玩法 循环 机制 战斗'],
  ['养成逻辑', '养成 升级 培养 成长 升星'],
  ['资源获取', '资源 获取 掉落 奖励 产出 货币'],
  ['抽取概率', '抽取 概率 权重'],
  ['保底机制', '保底 计数'],
  ['副本规则', '副本 关卡 挑战 怪物 波次'],
  ['相关配置', '配置 表 字段'],
  ['相关代码', '代码 实现 函数 类 脚本'],
  ['数值设计', '数值 系数 公式 阈值 价格 比例'],
  ['历史决策', '历史 决策 否决 替代 旧方案 复盘'],
  ['已知问题', '问题 风险 缺陷 故障'],
  ['待验证事项', '待验证 假设 未确认'],
  ['受影响的其他系统', '关联 影响 依赖 系统'],
  ['设计目标与实际实现', '设计目标 实际实现 对照']
]
const SECTION_QUERY = new Map(SECTION_SPECS)
const SECTION_LABEL_SET = new Set(SECTION_SPECS.map(([label]) => label))
const COMPARISON_LABEL = '设计目标与实际实现'
const RELATED_LABEL = '受影响的其他系统'

function nowIso() {
  return new Date().toISOString()
}

function stampOf(value) {
  if (typeof value === 'string' && value) return value
  if (value instanceof Date) return value.toISOString()
  return nowIso()
}

function sha(value, len = 16) {
  return createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, len)
}

function normalizeText(value) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim()
}

function isCurrent(entry, today) {
  if (!entry || entry.status !== 'active') return false
  if (entry.supersededBy || entry.supersedes === false) return false
  if (entry.validTo && entry.validTo <= today) return false
  if (entry.expiresAt && entry.expiresAt <= today) return false
  return true
}

function epistemicOf(entry) {
  const e = entry || {}
  if (e.epistemic === 'config-fact') return '配置事实'
  if (e.epistemic === 'code-fact') return '代码事实'
  if (UNVERIFIED_TYPES.has(e.type) || e.needsRevalidation || (e.intake && e.intake.basis === 'assistant-derived') || e.basis === 'assistant-derived') return '未验证'
  if (e.source && e.source.kind === 'ai' && !(e.intake && e.intake.basis === 'user-stated') && !['confirmed', 'protected'].includes(e.protectionLevel)) return '未验证'
  if (['decision', 'rule', 'convention'].includes(e.type)) return '已确认'
  if (e.sourceStatus === 'missing' || e.sourceStatus === 'superseded') return '未验证'
  if (Number(e.confidence) > 0 && Number(e.confidence) < 0.6) return '未验证'
  return '参考'
}

function isUnverified(entry) {
  return epistemicOf(entry) === '未验证' || Boolean(entry && entry.needsRevalidation) || UNVERIFIED_TYPES.has(entry && entry.type) || Boolean(entry && entry.intake && entry.intake.basis === 'assistant-derived')
}

function isUserStated(entry) {
  if (!entry) return false
  if (entry.intake && entry.intake.basis) return entry.intake.basis === 'user-stated'
  if (entry.basis) return entry.basis === 'user-stated'
  if (['confirmed', 'protected'].includes(entry.protectionLevel)) return true
  return !entry.source || ['manual', 'conversation', 'passive', 'import', 'legacy'].includes(entry.source.kind)
}

function isImplementation(entry) {
  if (!entry) return false
  if (['config-fact', 'code-fact'].includes(entry.epistemic)) return true
  if (entry.source && entry.source.kind === 'file') return true
  const pathText = [entry.sourceDocumentPath, entry.source && entry.source.label].filter(Boolean).join(' ')
  return Boolean(entry.sourceDocumentId && /\.(?:lua|cs|csv|json|xlsx|xls|ya?ml)\b/i.test(pathText))
}

function entrySignature(entry) {
  if (!entry) return ''
  return JSON.stringify({
    id: entry.id, title: entry.title, brief: entry.brief, content: entry.content, deep: entry.deep,
    type: entry.type, status: entry.status, epistemic: entry.epistemic, confidence: entry.confidence,
    updatedAt: entry.updatedAt, sourceVersion: entry.sourceVersion, supersededBy: entry.supersededBy,
    needsRevalidation: Boolean(entry.needsRevalidation), sourceStatus: entry.sourceStatus || '', label: epistemicOf(entry)
  })
}

function relationSignature(relation) {
  return JSON.stringify({
    id: relation.id, sourceType: relation.sourceType, sourceId: relation.sourceId,
    targetType: relation.targetType, targetId: relation.targetId, relationType: relation.relationType,
    status: relation.status, description: relation.description || '', updatedAt: relation.updatedAt || '',
    validTo: relation.validTo || ''
  })
}

function fingerprintOf(value) {
  return 'fp_' + sha(typeof value === 'string' ? value : JSON.stringify(value), 24)
}

function lineForEntry(entry, forcedLabel) {
  const label = forcedLabel || epistemicOf(entry)
  return '- 〔' + label + '〕' + entry.title + '：' + (entry.brief || entry.content || '') + '（依据：' + entry.id + '）'
}

function sectionFromLines(label, lines, evidenceIds, signatureParts, verified, extra = {}) {
  const content = lines.length ? lines.join('\n') : UNKNOWN
  return {
    label,
    content,
    evidenceIds: Array.from(new Set(evidenceIds)).filter(Boolean),
    fingerprint: fingerprintOf([label, signatureParts]),
    verified: Boolean(verified),
    ...extra
  }
}

function parseSections(answer) {
  const text = String(answer || '').replace(/\r\n?/g, '\n')
  const matches = []
  const re = /^###\s+(.+?)\s*$/gm
  let match
  while ((match = re.exec(text))) matches.push({ label: match[1].trim(), index: match.index, bodyStart: re.lastIndex, headingEnd: re.lastIndex })
  if (!matches.length) return {}
  const out = {}
  for (let i = 0; i < matches.length; i++) {
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length
    const body = normalizeText(text.slice(matches[i].bodyStart, end))
    out[matches[i].label] = body
  }
  return out
}

function renderSectionAnswer(title, sections) {
  const lines = ['# ' + String(title || '')]
  for (const label of Object.keys(sections || {})) {
    lines.push('', '### ' + label, sections[label].content || UNKNOWN)
  }
  return lines.join('\n')
}

function canonicalSectionText(section) {
  return normalizeText(section && section.content)
}

function sectionOrder(labels) {
  return Array.from(new Set(labels))
}

function collectUnverified(entries) {
  const seen = new Set()
  const out = []
  for (const entry of entries) {
    if (!entry || !isUnverified(entry)) continue
    const key = entry.id || entry.title
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: entry.id || '', title: entry.title || entry.id || '', label: epistemicOf(entry), type: entry.type || '' })
  }
  return out
}

export function ensureMentalModels(store, spaceId) {
  const db = store.spaceDb(spaceId)
  const now = nowIso()
  for (const [index, [key, question]] of DEFAULT_PROJECT_QUESTIONS.entries()) {
    const id = 'pm_' + key
    if (!db.getModel(id)) {
      db.saveModel({ id, scope: 'project', question, answer: '', status: 'open', coverage: 0, evidenceIds: [], evidenceCount: 0, gaps: ['尚未从资料中生成'], conflicts: [], version: 1, createdAt: now, updatedAt: now, lastVerifiedAt: '', payload: {} })
    }
  }
  const nodes = db.listNodes()
  for (const node of nodes) {
    if (!['system', 'subsystem'].includes(node.nodeType)) continue
    const id = 'sys_' + node.id
    if (!db.getModel(id)) {
      db.saveModel({ id, scope: 'system', targetId: node.id, question: node.title, answer: '', status: 'open', coverage: 0, evidenceIds: [], evidenceCount: 0, gaps: ['尚未生成系统认知'], conflicts: [], version: 1, createdAt: now, updatedAt: now, lastVerifiedAt: '', payload: { nodeType: node.nodeType } })
    }
  }
  return db.listModels()
}

function composeProjectAnswer(store, spaceId, question) {
  const db = store.spaceDb(spaceId)
  const result = recall(store, spaceId, { query: question, limit: 5, tokenBudget: 700, level: 1 })
  if (result.empty) return { answer: UNKNOWN, items: [], coverage: 0, gaps: ['缺少与该问题相关的已确认知识'], evidenceIds: [], evidenceCount: 0, unverified: [] }
  const lines = result.items.map((item) => {
    const full = db.getEntry(item.id)
    const label = full ? epistemicOf(full) : '参考'
    return '- 〔' + label + '〕' + item.title + '：' + (item.brief || '') + '（依据：' + item.id + '；命中：' + (item.reasons[0] || '相关') + '）'
  })
  const evidenceIds = result.items.map((item) => item.id)
  let evidences = 0
  for (const item of result.items) evidences += Math.max(1, Number(item.evidenceCount) || 0)
  const gaps = []
  if (result.items.length < 2) gaps.push('仅有 ' + result.items.length + ' 条相关依据，结论覆盖不足')
  const unverified = collectUnverified(result.items.map((item) => db.getEntry(item.id)).filter(Boolean))
  return { answer: lines.join('\n'), items: result.items, coverage: Math.min(1, evidences / 6), gaps, evidenceIds, evidenceCount: Math.max(evidences, evidenceIds.length), unverified }
}

function relationTouchesNode(relation, nodeId) {
  return (relation.sourceType === 'node' && relation.sourceId === nodeId) || (relation.targetType === 'node' && relation.targetId === nodeId)
}

function linkedEvidenceIds(db, node) {
  const ids = new Set(Array.isArray(node.relatedMemoryIds) ? node.relatedMemoryIds : [])
  for (const entry of db.listEntries()) {
    if ((Array.isArray(entry.nodeIds) && entry.nodeIds.includes(node.id)) || entry.parentNodeId === node.id) ids.add(entry.id)
  }
  for (const relation of db.listRelations({ status: 'confirmed' })) {
    if (!relationTouchesNode(relation, node.id)) continue
    if (relation.sourceType === 'node' && relation.sourceId === node.id && relation.targetType === 'memory') ids.add(relation.targetId)
    if (relation.targetType === 'node' && relation.targetId === node.id && relation.sourceType === 'memory') ids.add(relation.sourceId)
  }
  return ids
}

function nodeRelationsOf(db, nodeId) {
  const nodes = new Map(db.listNodes().map((node) => [node.id, node]))
  return db.listRelations({ status: 'confirmed' }).filter((relation) => relationTouchesNode(relation, nodeId)).map((relation) => {
    const outgoing = relation.sourceType === 'node' && relation.sourceId === nodeId
    const otherType = outgoing ? relation.targetType : relation.sourceType
    const otherId = outgoing ? relation.targetId : relation.sourceId
    const otherNode = otherType === 'node' ? nodes.get(otherId) : null
    const otherEntry = otherType === 'memory' ? db.getEntry(otherId) : null
    return { relation, outgoing, otherType, otherId, otherTitle: (otherNode && otherNode.title) || (otherEntry && otherEntry.title) || otherId || '未知对象' }
  })
}

function classifyEntry(entry) {
  const e = entry || {}
  const title = String(e.title || '')
  const brief = String(e.brief || '')
  const titleRules = [
    ['系统目标', /系统目标|项目目标|目标|定位|愿景|体验|简介/],
    ['解锁条件', /解锁|开放条件|门槛/],
    ['保底机制', /保底/],
    ['抽取概率', /抽取|抽卡|概率|权重/],
    ['副本规则', /副本|关卡|挑战|怪物|波次|boss/i],
    ['资源获取', /资源|掉落|奖励|产出|货币|金币|钻石|材料/],
    ['养成逻辑', /养成|升级|培养|升星|成长|突破|等级|经验/],
    ['数值设计', /数值|系数|公式|阈值|价格|比例/],
    ['历史决策', /历史|决策|否决|替代|旧方案|复盘/],
    ['已知问题', /问题|风险|缺陷|故障|bug/i],
    ['相关配置', /配置|字段|表结构/],
    ['相关代码', /代码|函数|接口|实现|脚本/],
    ['核心玩法', /玩法|循环|战斗|射击|机制/]
  ]
  if (e.epistemic === 'code-fact') return '相关代码'
  if (e.epistemic === 'config-fact') return '相关配置'
  if (UNVERIFIED_TYPES.has(e.type)) return '待验证事项'
  if (e.type === 'metric') return '数值设计'
  // 标题是条目的主类别；先看标题，避免简介里顺带提到“抽取/战斗”把系统目标等条目分错章节。
  for (const [label, pattern] of titleRules) if (pattern.test(title)) return label
  const hay = brief
  if (/保底/.test(hay)) return '保底机制'
  if (/抽取|抽卡|概率|权重/.test(hay)) return '抽取概率'
  if (/解锁|开放条件|门槛/.test(hay)) return '解锁条件'
  if (/副本|关卡|挑战|怪物|波次|boss/i.test(hay)) return '副本规则'
  if (/资源|掉落|奖励|产出|货币|金币|钻石|材料/.test(hay)) return '资源获取'
  if (/养成|升级|培养|升星|成长|突破|等级|经验/.test(hay)) return '养成逻辑'
  if (/目标|定位|愿景|体验|简介/.test(hay)) return '系统目标'
  if (/数值|系数|公式|阈值|价格|比例/.test(hay)) return '数值设计'
  if (/历史|决策|否决|替代|旧方案|复盘/.test(hay) || e.type === 'retro') return '历史决策'
  if (/问题|风险|缺陷|故障|bug/i.test(hay)) return '已知问题'
  if (/配置|字段|表结构/.test(hay)) return '相关配置'
  if (/代码|函数|接口|实现|脚本/.test(hay)) return '相关代码'
  if (/玩法|循环|战斗|射击|机制/.test(hay)) return '核心玩法'
  return '核心玩法'
}

function collectInvalidationSignals(entries) {
  const gaps = []
  const seen = new Set()
  for (const entry of entries) {
    if (!entry) continue
    let reason = ''
    if (entry.supersededBy) reason = '已被 ' + entry.supersededBy + ' 替代'
    else if (entry.sourceStatus === 'missing') reason = '来源文件缺失'
    else if (entry.needsRevalidation) reason = '来源更新，待重新验证'
    else if (entry.sourceStatus === 'superseded') reason = '同源文档更新后被替代'
    if (!reason) continue
    const key = (entry.id || entry.title) + '|' + reason
    if (seen.has(key)) continue
    seen.add(key)
    gaps.push({ type: 'source-signal', entryId: entry.id || '', title: entry.title || entry.id || '', reason, evidenceIds: [entry.id].filter(Boolean) })
  }
  return gaps
}

function confirmedConflicts(db, entries) {
  const ids = new Set((entries || []).map((entry) => entry && entry.id).filter(Boolean))
  if (!ids.size) return []
  const out = []
  const seen = new Set()
  for (const relation of db.listRelations({ status: 'confirmed' })) {
    if (relation.relationType !== 'conflicts_with') continue
    if (!ids.has(relation.sourceId) && !ids.has(relation.targetId)) continue
    if (seen.has(relation.id)) continue
    seen.add(relation.id)
    out.push({
      relationId: relation.id, sourceId: relation.sourceId, targetId: relation.targetId,
      description: relation.description || '', evidence: relation.evidence || '',
      gap: { type: 'confirmed-conflict', relationId: relation.id, sourceId: relation.sourceId, targetId: relation.targetId, reason: '已确认冲突关系', description: relation.description || '', evidenceIds: [relation.sourceId, relation.targetId, relation.id].filter(Boolean) }
    })
  }
  return out
}

function comparisonOf(db, currentEntries, allLinked) {
  const design = currentEntries.filter((entry) => ['decision', 'rule', 'convention', 'proposal'].includes(entry.type) && isUserStated(entry))
  const implementation = currentEntries.filter(isImplementation)
  const signals = collectInvalidationSignals(allLinked)
  const conflicts = confirmedConflicts(db, allLinked)
  for (const conflict of conflicts) {
    const key = 'relation:' + conflict.relationId
    if (!signals.some((gap) => (gap.relationId || '') === conflict.relationId)) signals.push(conflict.gap)
  }
  const designIds = new Set(design.map((entry) => entry.id))
  const implIds = new Set(implementation.map((entry) => entry.id))
  // 只把与设计目标/实现证据相连的失效或冲突标作实现偏差；其他条目的失效进入页面 conflicts/gaps，不混为偏差。
  const relatedGaps = signals.filter((gap) => {
    if (gap.type === 'confirmed-conflict') return designIds.has(gap.sourceId) || designIds.has(gap.targetId) || implIds.has(gap.sourceId) || implIds.has(gap.targetId)
    return designIds.has(gap.entryId) || implIds.has(gap.entryId)
  })
  const missingSides = []
  if (!design.length) missingSides.push('设计目标')
  if (!implementation.length) missingSides.push('实际实现')
  const available = design.length > 0 && implementation.length > 0
  const lines = []
  const evidenceIds = []
  if (design.length) {
    lines.push('- 设计目标：' + design.map((entry) => '〔' + epistemicOf(entry) + '〕' + entry.title + '（' + entry.id + '）').join('；'))
    for (const entry of design) evidenceIds.push(entry.id)
  } else lines.push('- 设计目标：' + UNKNOWN)
  if (implementation.length) {
    lines.push('- 实际实现：' + implementation.map((entry) => '〔' + epistemicOf(entry) + '〕' + entry.title + '（' + entry.id + '）').join('；'))
    for (const entry of implementation) evidenceIds.push(entry.id)
  } else lines.push('- 实际实现：' + UNKNOWN)
  if (available) {
    lines.push(relatedGaps.length
      ? '- 对照结论：发现 ' + relatedGaps.length + ' 项真实失效/冲突信号，详见下方。'
      : '- 对照结论：仅并列真实设计与实现证据；尚未发现已确认的冲突或失效信号，不能据此断言两者一致。')
    for (const gap of relatedGaps) lines.push('- 偏差/待验证：' + (gap.title ? gap.title + ' — ' : '') + gap.reason + (gap.description ? '（' + gap.description + '）' : '') + '（依据：' + (gap.evidenceIds || []).join('、') + '）')
  } else {
    lines.push('- 对照结论：证据不足，缺少' + missingSides.join('、') + '；不做实现一致性判断。')
  }
  for (const gap of relatedGaps) for (const id of gap.evidenceIds || []) evidenceIds.push(id)
  const section = sectionFromLines(COMPARISON_LABEL, lines, evidenceIds, JSON.stringify({
    design: design.map(entrySignature), implementation: implementation.map(entrySignature), gaps: relatedGaps
  }), available && relatedGaps.length === 0)
  return {
    section,
    comparison: {
      available,
      design: design.map((entry) => ({ id: entry.id, title: entry.title, brief: entry.brief || '', label: epistemicOf(entry) })),
      implementation: implementation.map((entry) => ({ id: entry.id, title: entry.title, brief: entry.brief || '', label: epistemicOf(entry) })),
      missingSides,
      conflicts: relatedGaps,
      conclusion: available ? (relatedGaps.length ? '存在真实失效/冲突信号' : '证据已并列，未见已确认冲突或失效信号') : '缺少一侧证据，无法对照'
    },
    relatedGaps,
    conflicts: conflicts.map((conflict) => ({ relationId: conflict.relationId, sourceId: conflict.sourceId, targetId: conflict.targetId, description: conflict.description }))
  }
}

function relatedSection(nodeRelations, label = RELATED_LABEL) {
  const lines = []
  const ids = []
  if (!nodeRelations.length) lines.push('已确认关系：暂无已确认的其他系统关系。')
  else {
    lines.push('已确认关系：' + nodeRelations.length + ' 条')
    for (const item of nodeRelations) {
      const arrow = item.outgoing ? '→' : '←'
      const direction = item.otherType === 'node' ? arrow : '·记忆'
      lines.push('- ' + item.relation.relationType + ' ' + direction + ' ' + item.otherTitle + (item.relation.description ? '：' + item.relation.description : '') + '（依据：' + item.relation.id + '）')
      ids.push(item.relation.id)
    }
  }
  const fingerprint = fingerprintOf([label, JSON.stringify(nodeRelations.map((item) => ({ rel: relationSignature(item.relation), outgoing: item.outgoing, otherType: item.otherType, otherId: item.otherId, otherTitle: item.otherTitle })))])
  return { label, content: lines.join('\n'), evidenceIds: Array.from(new Set(ids)), fingerprint, verified: nodeRelations.some((item) => item.otherType === 'node') }
}

function fallbackSystem(store, spaceId, db, node, nodeRelations, today) {
  const sections = {}
  const allResolved = []
  const oldQueries = [
    ['系统目标', ' ' + node.title + ' 目标 定位'],
    ['解锁条件', '解锁 条件 门槛'],
    ['核心玩法', node.title + ' 玩法 循环'],
    ['养成逻辑', '养成 升级 培养'],
    ['资源获取', '资源 获取 掉落 奖励'],
    ['抽取概率', '抽取 概率 权重'],
    ['保底机制', '保底 保底计数'],
    ['副本规则', '副本 关卡 规则'],
    ['相关配置', '配置 表 字段'],
    ['相关代码', '代码 实现 函数'],
    ['数值设计', '数值 系数 公式'],
    ['历史决策', '历史 决策 否决 替代'],
    ['已知问题', '问题 风险 缺陷'],
    ['待验证事项', '待验证 假设 未确认']
  ]
  for (const [label, query] of oldQueries) {
    const result = recall(store, spaceId, { query, limit: 3, tokenBudget: 380, level: 1 })
    const items = result.items
    const lines = []
    const ids = []
    for (const item of items) {
      const full = db.getEntry(item.id)
      if (full) allResolved.push(full)
      const entryLike = full || { id: item.id, title: item.title, brief: item.brief, content: '', type: item.type, confidence: item.confidence, status: item.status }
      lines.push(lineForEntry(entryLike))
      ids.push(item.id)
    }
    const verified = items.length > 0 && items.every((item) => {
      const full = db.getEntry(item.id)
      return full ? VERIFIED_LABELS.has(epistemicOf(full)) : false
    })
    const signature = items.map((item) => {
      const full = db.getEntry(item.id)
      return full ? entrySignature(full) : JSON.stringify({ id: item.id, title: item.title, brief: item.brief, type: item.type })
    })
    sections[label] = sectionFromLines(label, lines, ids, signature, verified)
  }
  sections[RELATED_LABEL] = relatedSection(nodeRelations)
  const currentResolved = allResolved.filter((entry) => isCurrent(entry, today))
  const comparison = comparisonOf(db, currentResolved, allResolved)
  sections[COMPARISON_LABEL] = comparison.section
  return { sections, comparison: comparison.comparison, implementationGaps: comparison.relatedGaps, conflicts: comparison.conflicts, unverified: collectUnverified(allResolved), hasDirect: false }
}

function directSystem(db, node, nodeRelations, today) {
  const linkedAll = Array.from(linkedEvidenceIds(db, node)).map((id) => db.getEntry(id)).filter(Boolean)
  const currentEntries = linkedAll.filter((entry) => isCurrent(entry, today))
  const historyEntries = linkedAll.filter((entry) => !isCurrent(entry, today))
  const sections = {}
  for (const [label] of SECTION_SPECS) {
    if (label === RELATED_LABEL || label === COMPARISON_LABEL) continue
    const selected = currentEntries.filter((entry) => {
      const category = classifyEntry(entry)
      if (label === '历史决策') return category === '历史决策'
      return category === label
    })
    if (label === '历史决策') {
      for (const entry of historyEntries) {
        if (!selected.includes(entry)) selected.push(entry)
      }
    }
    selected.sort((a, b) => String(a.id).localeCompare(String(b.id)))
    const lines = selected.map((entry) => lineForEntry(entry, label === '历史决策' && !isCurrent(entry, today) ? '历史' : forcedLabelFor(label, entry)))
    const verified = selected.length > 0 && selected.every((entry) => isCurrent(entry, today) && VERIFIED_LABELS.has(epistemicOf(entry)))
    sections[label] = sectionFromLines(label, lines, selected.map((entry) => entry.id), selected.map(entrySignature), verified)
  }
  sections[RELATED_LABEL] = relatedSection(nodeRelations)
  const comparison = comparisonOf(db, currentEntries, linkedAll)
  sections[COMPARISON_LABEL] = comparison.section
  return { sections, comparison: comparison.comparison, implementationGaps: comparison.relatedGaps, conflicts: comparison.conflicts, unverified: collectUnverified(linkedAll), hasDirect: true }
}

function forcedLabelFor(sectionLabel, entry) {
  if (sectionLabel === '待验证事项') return '未验证'
  return epistemicOf(entry)
}

function buildSystemPage(db, node, nodeRelations, sections) {
  const gaps = []
  let filled = 0
  const evidenceIds = new Set()
  for (const [label] of SECTION_SPECS) {
    const section = sections[label]
    if (!section) continue
    if (section.content !== UNKNOWN) filled += 1
    else gaps.push(label + '缺少依据')
    for (const id of section.evidenceIds || []) evidenceIds.add(id)
  }
  return {
    answer: renderSectionAnswer(node.title, sections),
    evidenceIds: Array.from(evidenceIds),
    evidenceCount: evidenceIds.size,
    gaps,
    coverage: Math.min(1, filled / SECTION_SPECS.length)
  }
}

function changeSummaryForSections(modelTitle, { addedSections, updatedSections, removedSections, beforeSections, afterSections, conflicts, implementationGaps }) {
  const describe = (labels, map) => {
    const names = labels.slice(0, 6).map((label) => {
      const titles = (map[label].evidenceIds || []).map((id, index) => (map[label].titles || [])[index]).filter(Boolean)
      return label + (titles.length ? '（' + titles.slice(0, 2).join('、') + '）' : '')
    })
    return names.join('、') + (labels.length > 6 ? ' 等 ' + labels.length + ' 节' : '')
  }
  const parts = []
  if (addedSections.length) parts.push('新增 ' + describe(addedSections, afterSections))
  if (updatedSections.length) parts.push('更新 ' + describe(updatedSections, afterSections))
  if (removedSections.length) parts.push('移除 ' + removedSections.slice(0, 6).join('、'))
  if ((conflicts || []).length) parts.push('发现 ' + conflicts.length + ' 项已确认冲突关系')
  if ((implementationGaps || []).length) parts.push('发现 ' + implementationGaps.length + ' 项失效/实现偏差信号')
  if (!parts.length) parts.push('依据或结论发生变化')
  return modelTitle + '认知已更新：' + parts.join('；')
}

function saveChange(db, change) {
  db.putArtifact('mental.changes', change)
  if (typeof db.recordKnowledgeEvent === 'function') {
    db.recordKnowledgeEvent({
      kind: 'cognition_updated', at: change.at, system: change.scope === 'system' ? change.modelTitle : '项目认知',
      title: change.modelTitle + '认知已更新', summary: change.summary, refType: 'mental_model', refId: change.modelId,
      detail: { changeId: change.id, source: change.source, addedSections: change.addedSections, updatedSections: change.updatedSections, removedSections: change.removedSections, evidenceIds: change.evidenceIds, conflicts: change.conflicts, gaps: change.gaps },
      source: change.source
    })
  }
  return change
}

function makeChange({ model, beforeVersion, afterVersion, at, source, addedSections, updatedSections, removedSections, summary, evidenceIds, conflicts, implementationGaps, beforeSections, afterSections }) {
  const id = 'chg_' + sha([model.id, afterVersion, at, source, JSON.stringify(addedSections), JSON.stringify(updatedSections)].join('|'), 16)
  return {
    id, modelId: model.id, modelTitle: model.question, scope: model.scope, targetId: model.targetId || '',
    at, source, beforeVersion, afterVersion,
    addedSections: Array.from(new Set(addedSections || [])), updatedSections: Array.from(new Set(updatedSections || [])),
    removedSections: Array.from(new Set(removedSections || [])),
    summary, evidenceIds: Array.from(new Set(evidenceIds || [])).filter(Boolean),
    conflicts: conflicts || [], gaps: model.gaps || [], implementationGaps: implementationGaps || [],
    beforeSections: beforeSections || null, afterSections: afterSections || null
  }
}

function annotateSectionTitles(sections) {
  const out = {}
  for (const [label, section] of Object.entries(sections || {})) {
    const titles = (section.content || '').split('\n').map((line) => {
      const match = line.match(/^- 〔[^〕]+〕(.+?)：/)
      return match ? match[1] : ''
    }).filter(Boolean)
    out[label] = { ...section, titles }
  }
  return out
}

function diffLineTitles(beforeAnswer, afterAnswer) {
  const extract = (text) => String(text || '').split('\n').map((line) => line.trim()).filter((line) => line.startsWith('- ')).map((line) => {
    const match = line.match(/^-\s+(?:〔[^〕]+〕)?(.+?)(?:：|（|$)/)
    return match ? match[1] : line.slice(2, 60)
  })
  const before = extract(beforeAnswer)
  const after = extract(afterAnswer)
  const added = after.filter((x) => !before.includes(x))
  const removed = before.filter((x) => !after.includes(x))
  return { added, removed, updated: added.length || removed.length ? ['项目认知答案'] : [] }
}

export function refreshMentalModels(store, spaceId, { now = nowIso() } = {}) {
  const db = store.spaceDb(spaceId)
  const stamp = stampOf(now)
  const today = stamp
  ensureMentalModels(store, spaceId)
  const models = db.listModels()
  const changed = []
  const changes = []
  const nodeMap = new Map(db.listNodes().map((node) => [node.id, node]))
  for (const model of models) {
    const payload = { ...(model.payload || {}) }
    // 人工锁定、关闭或已有锁定快照的页面整页冻结；解锁/清空由 updateMentalModel 显式完成。
    if (model.locked || model.status === 'closed' || payload.lockedSnapshot || payload.manualWhole) continue
    let next
    let addedSections = []
    let updatedSections = []
    let removedSections = []
    let implementationGaps = []
    let changeScope = model.scope
    if (model.scope === 'system') {
      const node = nodeMap.get(model.targetId)
      if (!node) continue
      const relations = nodeRelationsOf(db, node.id)
      const linkedIds = linkedEvidenceIds(db, node)
      const computed = linkedIds.size ? directSystem(db, node, relations, today) : fallbackSystem(store, spaceId, db, node, relations, today)
      const oldSections = payload.sections && typeof payload.sections === 'object' ? payload.sections : {}
      const manualList = new Set(Array.isArray(payload.manualSections) ? payload.manualSections.map(String) : [])
      const nextSections = {}
      for (const [label] of SECTION_SPECS) {
        const generated = computed.sections[label]
        if (!generated) continue
        const existing = oldSections[label]
        if (!existing) {
          addedSections.push(label)
          nextSections[label] = { ...generated, sectionAt: stamp, updatedAt: stamp }
          continue
        }
        const fingerprintChanged = existing.fingerprint !== generated.fingerprint
        const textChanged = canonicalSectionText(existing) !== canonicalSectionText(generated)
        const isManual = Boolean(existing.manualOverride) || manualList.has(label)
        if (isManual && !fingerprintChanged) {
          // 人工覆盖后，来源没有新变化时不再把“人工文本 != 自动文本”当成变化。
          nextSections[label] = { ...existing, label, ...(isManual ? { manualOverride: true } : {}) }
          continue
        }
        if (!fingerprintChanged && !textChanged) {
          // 未变化：保留原文本、人工修订片段与原始章节时间，避免无意义抖动。
          nextSections[label] = { ...existing, label }
          continue
        }
        updatedSections.push(label)
        if (isManual) {
          nextSections[label] = {
            ...existing,
            label,
            manualOverride: true,
            fingerprint: generated.fingerprint,
            evidenceIds: generated.evidenceIds,
            verified: existing.verified,
            // 保留人工修订文本与旧时间；记录最新自动候选，待用户清空人工覆盖后再应用。
            pendingAutoContent: generated.content,
            pendingAutoAt: stamp
          }
        } else {
          nextSections[label] = {
            ...generated,
            sectionAt: stamp,
            updatedAt: stamp,
          }
        }
      }
      for (const [label, old] of Object.entries(oldSections)) {
        if (SECTION_LABEL_SET.has(label) && !nextSections[label] && old.manualOverride) {
          nextSections[label] = old
        } else if (!nextSections[label]) {
          removedSections.push(label)
        }
      }
      payload.sections = nextSections
      payload.unverified = computed.unverified || []
      payload.comparison = computed.comparison || null
      payload.implementationGaps = computed.implementationGaps || []
      payload.lastSectionRefreshAt = stamp
      implementationGaps = computed.implementationGaps || []
      const built = buildSystemPage(db, node, relations, nextSections)
      next = {
        ...model, answer: built.answer, evidenceIds: built.evidenceIds, evidenceCount: built.evidenceCount,
        coverage: built.coverage, gaps: built.gaps, conflicts: computed.conflicts || [], payload
      }
    } else {
      const generated = composeProjectAnswer(store, spaceId, model.question)
      const nextPayload = { ...payload, unverified: generated.unverified || [] }
      const beforePayloadUnverified = JSON.stringify((model.payload || {}).unverified || [])
      next = {
        ...model,
        answer: generated.answer,
        evidenceIds: generated.evidenceIds,
        evidenceCount: generated.evidenceCount,
        coverage: generated.coverage,
        gaps: generated.gaps,
        conflicts: [],
        payload: nextPayload
      }
      if (generated.answer !== model.answer) {
        if (model.answer) {
          const diff = diffLineTitles(model.answer, generated.answer)
          updatedSections = diff.updated
          addedSections = diff.added
          removedSections = diff.removed
        } else {
          addedSections = ['项目认知答案']
        }
      } else if (beforePayloadUnverified !== JSON.stringify(nextPayload.unverified || [])) {
        updatedSections = ['未验证结论标记']
      } else if (JSON.stringify(model.evidenceIds || []) !== JSON.stringify(next.evidenceIds) || JSON.stringify(model.gaps || []) !== JSON.stringify(next.gaps)) {
        updatedSections = ['引用依据']
      }
    }
    const meaningfullyChanged = model.scope === 'system'
      ? addedSections.length > 0 || updatedSections.length > 0 || removedSections.length > 0 || next.answer !== model.answer
      : addedSections.length > 0 || updatedSections.length > 0 || next.answer !== model.answer
    if (!meaningfullyChanged) continue
    const beforeVersion = model.version
    let afterVersion = model.version
    if (model.answer) afterVersion = model.version + 1
    next.version = afterVersion
    next.updatedAt = stamp
    next.lastVerifiedAt = next.evidenceIds.length ? stamp : (model.lastVerifiedAt || '')
    // 若仅有指纹变化但内容未变（例如人工修订被保留），也要更新证据，但不把人工文本改掉。
    db.saveModel(next)
    db.addModelVersion(next.id, afterVersion, model.answer ? '增量自动更新' : '首次生成')
    let summary
    if (model.scope === 'system') {
      const afterWithTitles = annotateSectionTitles(payload.sections)
      const beforeNormalized = annotateSectionTitles(model.payload && model.payload.sections ? model.payload.sections : {})
      summary = changeSummaryForSections(model.question, {
        addedSections, updatedSections, removedSections,
        beforeSections: beforeNormalized, afterSections: afterWithTitles,
        conflicts: next.conflicts || [], implementationGaps
      })
    } else {
      const diff = diffLineTitles(model.answer, next.answer)
      const bits = []
      if (!model.answer) bits.push('首次生成项目认知')
      if (diff.added.length) bits.push('新增依据：' + diff.added.slice(0, 4).join('、'))
      if (diff.removed.length) bits.push('移除依据：' + diff.removed.slice(0, 4).join('、'))
      if (!bits.length) bits.push(updatedSections.join('、') || '引用依据发生变化')
      summary = model.question + '认知已更新：' + bits.join('；')
    }
    const change = makeChange({
      model: next, beforeVersion, afterVersion, at: stamp, source: 'auto', addedSections, updatedSections, removedSections,
      summary, evidenceIds: next.evidenceIds, conflicts: next.conflicts || [], implementationGaps,
      beforeSections: model.payload && model.payload.sections ? annotateSectionTitles(model.payload.sections) : null,
      afterSections: payload.sections ? annotateSectionTitles(payload.sections) : null
    })
    saveChange(db, change)
    changed.push(next.id)
    changes.push(change)
  }
  return { changed, changes, models: db.listModels() }
}

function sectionDiff(beforeSections, afterSections, orderHint = []) {
  const before = beforeSections || {}
  const after = afterSections || {}
  const labels = Array.from(new Set([...Object.keys(after), ...Object.keys(before)]))
  orderHint.forEach((label) => { if (labels.includes(label)) labels.splice(labels.indexOf(label), 1), labels.push(label) })
  const addedSections = labels.filter((label) => !before[label] && after[label])
  const removedSections = labels.filter((label) => before[label] && !after[label])
  const updatedSections = labels.filter((label) => before[label] && after[label] && (
    canonicalSectionText(before[label]) !== canonicalSectionText(after[label]) ||
    (before[label].fingerprint || '') !== (after[label].fingerprint || '') ||
    JSON.stringify(before[label].evidenceIds || []) !== JSON.stringify(after[label].evidenceIds || [])
  ))
  return { addedSections, removedSections, updatedSections }
}

export function updateMentalModel(store, spaceId, modelId, patch = {}) {
  const db = store.spaceDb(spaceId)
  const before = db.getModel(modelId)
  if (!before) throw new Error('mental model not found: ' + modelId)
  const now = nowIso()
  const oldPayload = { ...(before.payload || {}) }
  const oldSections = oldPayload.sections || null
  const next = {
    ...before,
    question: patch.question !== undefined ? String(patch.question).slice(0, 200) : before.question,
    answer: patch.answer !== undefined ? String(patch.answer).slice(0, 20000) : before.answer,
    status: patch.status === 'closed' ? 'closed' : patch.status === 'open' ? 'open' : before.status,
    locked: patch.locked !== undefined ? Boolean(patch.locked) : before.locked,
    gaps: Array.isArray(patch.gaps) ? patch.gaps.map((g) => String(g).slice(0, 160)).slice(0, 20) : before.gaps,
    evidenceIds: Array.isArray(patch.evidenceIds) ? patch.evidenceIds.map(String).slice(0, 100) : before.evidenceIds,
    updatedAt: now,
    lastVerifiedAt: patch.verified ? now : before.lastVerifiedAt,
    version: before.version + 1
  }
  let payload = { ...oldPayload }
  let parsed = null
  let manualSectionsChanged = null
  if (patch.answer !== undefined) parsed = parseSections(next.answer)
  if (next.scope === 'system' && parsed && Object.keys(parsed).length) {
    const baseline = oldSections || {}
    const nextSections = {}
    for (const [label, body] of Object.entries(parsed)) {
      const existing = baseline[label]
      if (!existing) {
        nextSections[label] = { label, content: body || UNKNOWN, evidenceIds: [], fingerprint: 'manual_' + sha([label, body, now].join('|'), 16), verified: false, manualOverride: true, sectionAt: now, updatedAt: now }
      } else if (canonicalSectionText(existing) !== normalizeText(body)) {
        nextSections[label] = { ...existing, label, content: normalizeText(body), manualOverride: true, sectionAt: now, updatedAt: now }
      } else {
        nextSections[label] = { ...existing, label }
      }
    }
    payload.sections = nextSections
    delete payload.manualWhole
    delete payload.manualText
    manualSectionsChanged = sectionDiff(oldSections, nextSections, Object.keys(parsed))
    next.answer = renderSectionAnswer(next.question, nextSections)
  } else if (next.scope === 'system' && oldSections && patch.answer !== undefined) {
    // 纯文本人工改写无法定位到具体章节：整页保留人工文本，直到用户显式清空人工覆盖。
    payload.manualWhole = true
    payload.manualText = next.answer
  }
  if (patch.clearManualSections === true || patch.clearManualOverrides === true) {
    if (payload.sections) for (const section of Object.values(payload.sections)) { delete section.manualOverride; delete section.pendingAutoContent; delete section.pendingAutoAt }
    if (patch.clearManualOverrides === true) { delete payload.manualWhole; delete payload.manualText }
  } else if (Array.isArray(patch.clearManualSections) && payload.sections) {
    for (const label of patch.clearManualSections) if (payload.sections[label]) { delete payload.sections[label].manualOverride; delete payload.sections[label].pendingAutoContent; delete payload.sections[label].pendingAutoAt }
  }
  if (Array.isArray(patch.manualSections) && payload.sections) {
    for (const label of patch.manualSections) if (payload.sections[label]) payload.sections[label].manualOverride = true
  }
  if (payload.sections) {
    const manualLabels = Object.entries(payload.sections).filter(([, section]) => section && section.manualOverride).map(([label]) => label)
    if (manualLabels.length) payload.manualSections = manualLabels
    else delete payload.manualSections
  }
  if (next.locked && (patch.locked !== undefined || patch.answer !== undefined)) {
    payload.lockedSnapshot = { answer: next.answer, at: now, version: next.version }
  } else if (patch.locked === false && payload.lockedSnapshot) {
    delete payload.lockedSnapshot
  }
  next.payload = payload
  next.evidenceCount = next.evidenceIds.length
  db.saveModel(next)
  db.addModelVersion(next.id, next.version, patch.reason || '人工修改')

  let addedSections = []
  let updatedSections = []
  let removedSections = []
  let contentChanged = false
  if (next.scope === 'system' && oldSections && payload.sections) {
    const diff = sectionDiff(oldSections, payload.sections)
    addedSections = diff.addedSections
    updatedSections = diff.updatedSections
    removedSections = diff.removedSections
    contentChanged = addedSections.length + updatedSections.length + removedSections.length > 0
  } else if (next.scope === 'system' && !oldSections && payload.sections) {
    addedSections = Object.keys(payload.sections)
    contentChanged = true
  } else {
    contentChanged = next.answer !== before.answer || JSON.stringify(next.evidenceIds || []) !== JSON.stringify(before.evidenceIds || []) || JSON.stringify(next.gaps || []) !== JSON.stringify(before.gaps || [])
    if (contentChanged) updatedSections = next.answer !== before.answer ? ['项目认知答案'] : ['引用依据']
  }
  let change = null
  if (contentChanged) {
    const evidenceIds = new Set(next.evidenceIds || [])
    for (const section of Object.values(payload.sections || {})) for (const id of section.evidenceIds || []) evidenceIds.add(id)
    const afterWithTitles = annotateSectionTitles(payload.sections || {})
    const beforeWithTitles = annotateSectionTitles(oldSections || {})
    const summary = next.scope === 'system'
      ? '人工修改：' + [addedSections.length ? '新增 ' + addedSections.join('、') : '', updatedSections.length ? '修订 ' + updatedSections.join('、') : '', removedSections.length ? '移除 ' + removedSections.join('、') : ''].filter(Boolean).join('；') + (patch.reason ? '（' + patch.reason + '）' : '')
      : next.question + '人工更新：' + (patch.reason || '用户编辑')
    change = makeChange({
      model: next, beforeVersion: before.version, afterVersion: next.version, at: now, source: 'manual',
      addedSections, updatedSections, removedSections, summary, evidenceIds: [...evidenceIds],
      conflicts: next.conflicts || [], implementationGaps: payload.implementationGaps || [],
      beforeSections: oldSections ? beforeWithTitles : null, afterSections: payload.sections ? afterWithTitles : null
    })
    saveChange(db, change)
  }
  return next
}

export function listMentalChanges(store, spaceId, { modelId = '', since = '', limit = 100 } = {}) {
  const db = store.spaceDb(spaceId)
  let changes = db.listArtifacts('mental.changes', { limit: 2000 })
  if (modelId) changes = changes.filter((change) => change.modelId === modelId)
  if (since) changes = changes.filter((change) => String(change.at || change.createdAt || '') >= String(since))
  changes.sort((a, b) => String(b.at || b.createdAt || '').localeCompare(String(a.at || a.createdAt || '')) || String(b.id).localeCompare(String(a.id)))
  return changes.slice(0, Math.max(1, Math.min(500, Number(limit) || 100)))
}

export function mentalModelMarkdown(store, spaceId, modelId) {
  const db = store.spaceDb(spaceId)
  const model = db.getModel(modelId)
  if (!model) throw new Error('mental model not found: ' + modelId)
  const evidence = (model.evidenceIds || []).map((id) => db.getEntry(id)).filter(Boolean)
  const unverified = (model.payload && model.payload.unverified) || []
  const gaps = (model.payload && model.payload.implementationGaps) || []
  const lines = [
    '# ' + model.question,
    '',
    model.answer || UNKNOWN,
    '',
    '---',
    '更新时间：' + (model.updatedAt || '未知'),
    '最近验证：' + (model.lastVerifiedAt || '未验证'),
    '知识覆盖：' + Math.round((model.coverage || 0) * 100) + '%',
    '依据数量：' + (model.evidenceCount || 0),
    '依据入口：' + ((model.evidenceIds || []).join('、') || '无'),
    '缺失信息：' + ((model.gaps || []).join('；') || '无'),
    '当前冲突：' + (model.conflicts && model.conflicts.length ? model.conflicts.map((c) => c.description || c.relationId).join('；') : '无')
  ]
  if (evidence.length) {
    lines.push('', '## 依据条目', '')
    for (const entry of evidence) lines.push('- 〔' + epistemicOf(entry) + '〕' + entry.title + '：' + (entry.brief || entry.content || '') + '（id=' + entry.id + '）')
  }
  if (unverified.length) {
    lines.push('', '## 未验证结论', '')
    for (const item of unverified) lines.push('- ' + (item.title || item.id) + '（' + (item.label || '未验证') + '，id=' + (item.id || '') + '）')
  }
  if (gaps.length) {
    lines.push('', '## 设计与实现信号', '')
    for (const gap of gaps) lines.push('- ' + (gap.title ? gap.title + '：' : '') + gap.reason + (gap.description ? '（' + gap.description + '）' : '') + '（依据：' + (gap.evidenceIds || []).join('、') + '）')
  }
  return lines.join('\n')
}
