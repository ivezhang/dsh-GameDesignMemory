// 知微 3.1：自动组织（结构推断 / 关系维护 / 分诊减负）。
// 设计约束：
// 1. 只用当前空间库；不跨空间、不调模型，所有结论都能回溯到本地证据。
// 2. 推断结构使用独立状态，不把未经确认的业务依赖写成正式事实。
// 3. 人工改名、移动、锁定、手工归属优先，自动构建不反复推翻。
// 4. 所有写操作在 knowledge_events 留痕；可回滚的结构操作进 organization.undo 栈。
import { createHash } from 'node:crypto'

const DOMAIN_SYSTEMS = {
  combat: '战斗系统',
  growth: '养成系统',
  economy: '经济系统',
  event: '运营活动',
  monetization: '商业化',
  tech: '技术实现',
  uiux: '界面与交互',
  level: '关卡与玩法',
  operation: '运营流程',
  social: '社交系统'
}

const REL_LABEL = {
  contains: '包含', belongs_to: '属于', part_of: '属于', appears_in: '出现于', uses: '使用',
  drops: '掉落', requires: '需要', crafted_from: '合成自', affects: '影响', depends_on: '依赖',
  balanced_against: '制衡', follows: '先于', precedes: '先于', next_step: '下一步', triggers: '触发',
  produces: '产出', exception_to: '例外', prefers: '偏好', avoids: '避免', applies_to: '适用于',
  guides: '指导', constrains: '约束', related_to: '相关', derived_from: '来源', references: '参考',
  conflicts_with: '冲突', supersedes: '替代', refines: '细化', implements: '实现', similar: '相似', similar_to: '相似'
}

const EXPLICIT_EVIDENCE_TYPES = new Set(['file_reference', 'foreign_key', 'code_call', 'explicit_ownership'])
const SYMMETRIC_RELATION_TYPES = new Set(['references', 'related_to', 'affects', 'conflicts_with', 'similar', 'similar_to', 'balanced_against'])
const GENERIC_TAGS = new Set([
  'n2', '知微', 'dsh', '插件', '配置', '配置表', '数值', '规则', '方案', '复盘', '流程', '竞品', '竞品拆解',
  '测试', '工具', '设计', '文档', '口径', '约定', '模板', '系统', '活动', '版本', '待办', '问题', '经验', '规范',
  // 学习派生事实附带的文件格式/目录标签是脚手架，不是业务主题，绝不能据此生成结构对象。
  'xlsx', 'xls', 'csv', 'json', 'yaml', 'yml', 'md', 'markdown', 'txt', 'lua', 'cs', 'root', '主动学习', '被动学习'
])
const BROAD_THEME_TAGS = new Set(['n2', 'demoproject', 'galaxydefense', '知微', 'dsh'])
const HUMAN_CRITICAL = /付费|商业化|经济|核心玩法|抽卡|保底|定价|礼包|资源|货币|战斗|养成|数值|规则|版本|替代|废弃|取消|不再/
const UNDO_KIND = 'organization.undo'
const UNDO_ID = 'stack'

function nowIso(now) {
  if (now instanceof Date && !Number.isNaN(now.getTime())) return now.toISOString()
  if (typeof now === 'number' && Number.isFinite(now)) return new Date(now).toISOString()
  if (typeof now === 'string' && now.trim()) {
    const d = new Date(now)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return new Date().toISOString()
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

function hash(value) {
  return createHash('sha1').update(String(value)).digest('hex')
}

function unique(values) {
  return Array.from(new Set((values || []).filter((v) => v !== undefined && v !== null && v !== '')))
}

function normTitle(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')
}

function timeBigger(value, nowMs) {
  if (!value) return true
  const t = Date.parse(value)
  return Number.isNaN(t) ? true : t > nowMs
}

function timeNotAfter(value, nowMs) {
  if (!value) return true
  const t = Date.parse(value)
  return Number.isNaN(t) ? true : t <= nowMs
}

function currentEntries(db, nowMs) {
  return db.listEntries().filter((e) => e && e.status === 'active' && !e.supersededBy && timeBigger(e.validTo, nowMs) && timeNotAfter(e.validFrom, nowMs))
}

function effectiveNode(node) {
  return Boolean(node && node.nodeType !== 'project' && !node.mergedIntoId && !['archived', 'merged', 'candidate'].includes(node.status))
}

function structureStateOf(node) {
  if (!node) return 'inferred'
  if (node.structureState) return node.structureState
  if (node.origin === 'auto') return node.status === 'active' ? 'confirmed' : 'inferred'
  return 'confirmed'
}

function domainLabel(domain) {
  return DOMAIN_SYSTEMS[domain] || domain || '未归类'
}

function domainSystemTitle(domain) {
  return DOMAIN_SYSTEMS[domain] || (domain ? domain + '系统' : '未归类')
}

function cleanTags(tags) {
  return unique((Array.isArray(tags) ? tags : []).map((t) => String(t || '').trim()).filter((t) => t && t.length <= 32))
}

function meaningfulTags(tags) {
  return cleanTags(tags).filter((t) => !GENERIC_TAGS.has(t.toLowerCase()) && !/^\d{2,4}[-/月日年]?$/.test(t) && !/^\d{1,2}-\d{1,2}$/.test(t))
}

function event(db, payload) {
  return db.recordKnowledgeEvent(payload)
}

function undoStack(db) {
  const saved = db.getArtifact(UNDO_KIND, UNDO_ID)
  return Array.isArray(saved && saved.snapshots) ? saved.snapshots : []
}

function saveUndoStack(db, snapshots) {
  db.putArtifact(UNDO_KIND, { id: UNDO_ID, snapshots: snapshots.slice(-10) })
}

function pushUndo(db, action, at) {
  const snapshots = undoStack(db)
  const snapshot = {
    id: 'undo_' + hash([action, at, Math.random()].join('|')).slice(0, 14),
    action,
    at,
    nodes: clone(db.listNodes()),
    entries: db.listEntries().map((e) => ({ id: e.id, nodeIds: Array.isArray(e.nodeIds) ? e.nodeIds.slice() : [] })),
    relations: clone(db.listRelations())
  }
  snapshots.push(snapshot)
  saveUndoStack(db, snapshots)
  return snapshot.id
}

function appendNodeVersion(node, { changeType, reason, at, by = 'auto' }) {
  const versions = Array.isArray(node.versions) ? node.versions.slice() : []
  const prev = Number(node.currentVersion) || versions.length || 0
  const version = prev + 1
  versions.push({
    id: 'ver_' + hash([node.id, version, at, changeType].join('|')).slice(0, 12),
    version, title: node.title || '', description: node.description || '', nodeType: node.nodeType || 'system',
    status: node.status || 'inferred', steps: [], stepTitles: '',
    changeType: changeType || 'refine', reason: reason || '', createdAt: at, createdBy: by
  })
  node.versions = versions.slice(-40)
  node.currentVersion = version
}

function newVersionList(node, { at, reason, by = 'auto' }) {
  return [{
    id: 'ver_' + hash([node.id, 1, at].join('|')).slice(0, 12),
    version: 1, title: node.title || '', description: node.description || '', nodeType: node.nodeType || 'system',
    status: node.status || 'inferred', steps: [], stepTitles: '',
    changeType: 'create', reason: reason || '自动构建', createdAt: at, createdBy: by
  }]
}

function getNodeOrThrow(db, id) {
  const node = db.listNodes().find((n) => n.id === String(id || ''))
  if (!node) throw new Error('node not found: ' + (id || ''))
  if (node.mergedIntoId || node.status === 'archived' || node.status === 'merged') throw new Error('node is archived or merged: ' + id)
  return clone(node)
}

function isDescendant(nodes, childId, ancestorId) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  let cur = byId.get(childId)
  const seen = new Set()
  while (cur && cur.parentNodeId && !seen.has(cur.id)) {
    if (cur.parentNodeId === ancestorId) return true
    seen.add(cur.id)
    cur = byId.get(cur.parentNodeId)
  }
  return false
}

function stableAutoNodeId(spaceId, autoKey) {
  return 'knd_auto_' + hash(spaceId + '|' + autoKey).slice(0, 12)
}

function nodeEvidenceFor(def, memberIds, entryMap, collectionsById) {
  const entries = memberIds.map((id) => entryMap.get(id)).filter(Boolean)
  const items = []
  if (def.kind === 'domain') {
    items.push({
      type: 'domain_cluster', sourceType: 'evidence', id: 'domain:' + def.domain, title: domainLabel(def.domain), verified: true,
      reason: '领域「' + domainLabel(def.domain) + '」在 ' + def.domainEvidenceCount + ' 条现行记忆中明确出现；达到至少 2 条才形成推断系统。'
    })
    for (const e of entries.slice(0, 80)) {
      items.push({
        type: 'domain', sourceType: 'entry', id: e.id, entryId: e.id, title: e.title, verified: true,
        reason: '记忆领域明确标注为 ' + def.domain + '：' + e.title
      })
    }
  } else if (def.kind === 'collection') {
    const col = collectionsById.get(def.collectionId)
    items.push({
      type: 'collection', sourceType: 'collection', id: def.collectionId, title: col ? col.name : def.title, verified: true,
      reason: '集合「' + (col ? col.name : def.title) + '」中有 ' + entries.length + ' 条现行记忆；达到至少 2 条才形成推断子系统。'
    })
    for (const e of entries.slice(0, 80)) {
      items.push({
        type: 'collection_member', sourceType: 'entry', id: e.id, entryId: e.id, title: e.title, collectionId: def.collectionId, verified: true,
        reason: '记忆在集合「' + (col ? col.name : def.title) + '」中：' + e.title
      })
    }
  } else {
    items.push({
      type: 'tag_cluster', sourceType: 'evidence', id: 'tag:' + def.tag, title: def.tag, verified: true,
      reason: '标签「' + def.tag + '」同时出现在 ' + entries.length + ' 条现行记忆中，达到高频标签成组门槛。'
    })
    for (const e of entries.slice(0, 80)) {
      items.push({
        type: 'tag', sourceType: 'entry', id: e.id, entryId: e.id, title: e.title, tag: def.tag, verified: true,
        reason: '记忆带有标签「' + def.tag + '」：' + e.title
      })
    }
  }
  return items
}

function automaticNodeFromDef({ def, existing, spaceId, at, parentNodeId, memberIds, entryMap, collectionsById }) {
  const state = existing ? structureStateOf(existing) : 'inferred'
  const title = existing && existing.manualTitle ? existing.title : def.title
  const members = existing && existing.manualMembers ? (existing.relatedMemoryIds || []).slice() : memberIds.slice()
  const parent = existing && existing.manualParent ? (existing.parentNodeId || '') : (parentNodeId || '')
  const evidence = existing && existing.manualMembers && Array.isArray(existing.evidence)
    ? existing.evidence
    : nodeEvidenceFor(def, members, entryMap, collectionsById)
  const confidence = existing && existing.manualMembers && Number.isFinite(Number(existing.confidence))
    ? Number(existing.confidence)
    : def.confidence
  const node = existing ? clone(existing) : {
    id: stableAutoNodeId(spaceId, def.autoKey), scope: 'project', projectId: spaceId,
    aliases: [], tags: def.tags || [], attributes: [], steps: [], origin: 'auto', autoKey: def.autoKey,
    locked: false, manualTitle: false, manualParent: false, manualMembers: false,
    protectionLevel: 'normal', createdAt: at
  }
  node.title = String(title || def.title).slice(0, 160)
  node.description = (existing && existing.manualTitle && existing.description) ? existing.description : def.description
  node.nodeType = def.nodeType
  node.parentNodeId = parent
  node.status = state === 'confirmed' ? 'active' : 'inferred'
  node.structureState = state
  node.inferred = state !== 'confirmed'
  node.ambiguous = state !== 'confirmed' && Boolean(def.ambiguous)
  node.evidence = evidence
  node.confidence = confidence
  node.importance = Number(node.importance) || def.importance || 0.55
  node.relatedMemoryIds = members
  node.sourceMemoryIds = members.slice()
  node.attributes = [
    { label: '结构状态', value: state === 'confirmed' ? '已确认结构' : 'AI 推断结构' },
    { label: '归属依据', value: def.kind === 'domain' ? '记忆领域标注' : def.kind === 'collection' ? '显式集合' : '高频标签' },
    { label: '直接成员', value: String(members.length) }
  ]
  node.tags = unique([...(def.tags || []), ...(existing && existing.tags ? existing.tags : [])]).slice(0, 20)
  node.origin = 'auto'
  node.autoKey = def.autoKey
  node.lastBuiltAt = at
  node.updatedAt = existing && sameNodeCore(existing, node) ? existing.updatedAt : at
  if (!existing) {
    node.createdAt = at
    node.versions = newVersionList(node, { at, reason: '自动构建：依据明确，标为 AI 推断结构' })
    node.currentVersion = 1
  } else if (!sameNodeCore(existing, node)) {
    appendNodeVersion(node, { changeType: 'refine', reason: '自动维护：依据或成员变化，保留已确认/手工设置', at, by: 'auto' })
  }
  return node
}

function sameNodeCore(a, b) {
  return JSON.stringify({
    title: a.title || '', description: a.description || '', nodeType: a.nodeType || '', parentNodeId: a.parentNodeId || '',
    status: a.status || '', structureState: structureStateOf(a), relatedMemoryIds: a.relatedMemoryIds || [],
    evidence: a.evidence || [], confidence: a.confidence == null ? null : a.confidence, ambiguous: Boolean(a.ambiguous)
  }) === JSON.stringify({
    title: b.title || '', description: b.description || '', nodeType: b.nodeType || '', parentNodeId: b.parentNodeId || '',
    status: b.status || '', structureState: structureStateOf(b), relatedMemoryIds: b.relatedMemoryIds || [],
    evidence: b.evidence || [], confidence: b.confidence == null ? null : b.confidence, ambiguous: Boolean(b.ambiguous)
  })
}

function activeCollections(db, activeMap) {
  return db.listRecords('collections')
    .filter((c) => c && (!c.spaceId || c.spaceId === db.spaceId) && c.status !== 'archived')
    .map((c) => ({ ...c, activeMemberIds: unique(c.memberIds || c.memoryIds || []).filter((id) => activeMap.has(id)) }))
}

function majorityDomain(entries) {
  const counts = new Map()
  for (const e of entries) for (const d of unique(e.domains || [])) counts.set(d, (counts.get(d) || 0) + 1)
  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]?.[0] || ''
}

function projectRootNode(nodes) {
  const roots = nodes.filter((n) => n && n.nodeType === 'project' && !n.mergedIntoId && !['archived', 'merged'].includes(n.status))
  return roots.length === 1 ? roots[0] : null
}

/**
 * P0-01：自动构建当前空间的项目知识结构。
 * - 领域系统：同一领域 >= 2 条现行记忆才形成 AI 推断系统。
 * - 集合子系统：明确集合内 >= 2 条现行记忆。
 * - 标签子系统：高频高信号标签（排除泛化标签/与已有集合重复）>= 2 条。
 * - 其余进入未归类；单成员集合、单领域、零散标签仅作为 virtual temporaryGroups。
 */
export function buildProjectStructure(store, spaceId, { now } = {}) {
  const db = store.spaceDb(spaceId)
  const at = nowIso(now)
  const nowMs = Date.parse(at)
  return db.transaction(() => {
    const runId = 'org_' + hash([spaceId, at, Math.random()].join('|')).slice(0, 14)
    const entries = currentEntries(db, nowMs)
    const entryMap = new Map(entries.map((e) => [e.id, e]))
    const collections = activeCollections(db, entryMap)
    const collectionsById = new Map(collections.map((c) => [c.id, c]))
    const nodesBefore = db.listNodes()
    const nodeMapBefore = new Map(nodesBefore.map((n) => [n.id, n]))
    const snapId = pushUndo(db, 'build', at)
    const existingAuto = nodesBefore.filter((n) => n && n.origin === 'auto' && n.autoKey)
    const autoByKey = new Map(existingAuto.map((n) => [n.autoKey, n]))
    const manualByNorm = new Map()
    for (const n of nodesBefore) {
      if (!n || n.origin === 'auto' || n.nodeType === 'project' || n.mergedIntoId || ['archived', 'merged'].includes(n.status)) continue
      const key = normTitle(n.title)
      if (key && !manualByNorm.has(key)) manualByNorm.set(key, n)
    }
    const projectRoot = projectRootNode(nodesBefore)
    const rootParentId = projectRoot ? projectRoot.id : ''

    // ---- 领域统计与每条记忆的主领域 ----
    const domainCounts = new Map()
    for (const e of entries) for (const d of unique(e.domains || [])) domainCounts.set(d, (domainCounts.get(d) || 0) + 1)
    const eligibleDomains = Array.from(domainCounts.entries()).filter(([, count]) => count >= 2).map(([d]) => d)
      .sort((a, b) => (domainCounts.get(b) || 0) - (domainCounts.get(a) || 0) || String(a).localeCompare(String(b)))
    const eligibleSet = new Set(eligibleDomains)
    const primaryDomain = new Map()
    const domainMembers = new Map()
    for (const e of entries) {
      const doms = unique(e.domains || [])
      const primary = doms.find((d) => eligibleSet.has(d)) || ''
      primaryDomain.set(e.id, primary)
      if (primary) {
        if (!domainMembers.has(primary)) domainMembers.set(primary, [])
        domainMembers.get(primary).push(e.id)
      }
    }

    const definitions = []
    const domainRootIds = new Map() // domain -> 自动节点或同名手工节点 id，供子系统挂父级
    const domainCollision = new Set() // 同名手工节点存在时，该领域记忆按领域依据计入覆盖，但不改手工节点成员

    for (const domain of eligibleDomains) {
      const memberIds = domainMembers.get(domain) || []
      if (memberIds.length < 2) continue
      const title = domainSystemTitle(domain)
      const manual = manualByNorm.get(normTitle(title))
      if (manual) {
        domainCollision.add(domain)
        domainRootIds.set(domain, manual.id)
        continue
      }
      const autoKey = 'domain:' + domain
      const existing = autoByKey.get(autoKey)
      const id = existing ? existing.id : stableAutoNodeId(spaceId, autoKey)
      domainRootIds.set(domain, id)
      definitions.push({
        autoKey, kind: 'domain', domain, title, nodeType: 'system', parentKey: null, parentNodeId: rootParentId,
        memberIds, confidence: 0.74, ambiguous: false,
        tags: [domain, domainLabel(domain)],
        description: 'AI 推断的系统结构：由 ' + memberIds.length + ' 条现行记忆的领域标注「' + domainLabel(domain) + '」共同支撑。未确认前仅作浏览与归类，不代表正式业务依赖。',
        domainEvidenceCount: domainCounts.get(domain) || memberIds.length
      })
    }

    // ---- 显式集合 → 推断子系统 ----
    const collectionNameNorms = new Set(collections.map((c) => normTitle(c.name)).filter(Boolean))
    for (const col of collections) {
      if (col.activeMemberIds.length < 2) continue
      const title = String(col.name || '未命名集合').slice(0, 160)
      if (!normTitle(title) || manualByNorm.has(normTitle(title))) continue
      const primary = majorityDomain(col.activeMemberIds.map((id) => entryMap.get(id)).filter(Boolean))
      const autoKey = 'collection:' + col.id
      definitions.push({
        autoKey, kind: 'collection', collectionId: col.id, title, nodeType: 'subsystem',
        parentKey: primary && eligibleSet.has(primary) ? 'domain:' + primary : null,
        parentNodeId: primary ? (domainRootIds.get(primary) || rootParentId) : rootParentId,
        memberIds: col.activeMemberIds.slice(), confidence: 0.8, ambiguous: false,
        tags: unique([...(col.tags || []), '集合']).slice(0, 20),
        description: 'AI 推断的子系统结构：依据显式集合「' + title + '」内的 ' + col.activeMemberIds.length + ' 条现行记忆；不代表已确认的业务从属。',
        domain: primary
      })
    }

    // ---- 高频高信号标签 → 推断子系统 ----
    const tagFrequency = new Map()
    const tagEntries = new Map()
    for (const e of entries) {
      for (const tag of meaningfulTags(e.tags || [])) {
        const key = tag.toLowerCase()
        tagFrequency.set(key, (tagFrequency.get(key) || 0) + 1)
        if (!tagEntries.has(key)) tagEntries.set(key, { title: tag, ids: [] })
        tagEntries.get(key).ids.push(e.id)
      }
    }
    const tagThreshold = entries.length <= 12 ? 2 : Math.max(3, Math.ceil(entries.length * 0.08))
    const tagCandidates = Array.from(tagEntries.entries()).map(([key, info]) => ({ key, ...info, count: info.ids.length }))
      .filter((t) => t.count >= tagThreshold)
      .filter((t) => !BROAD_THEME_TAGS.has(t.key) || t.count >= Math.max(4, Math.ceil(entries.length * 0.2)))
      .filter((t) => !collectionNameNorms.has(normTitle(t.title)))
      .filter((t) => !Array.from(collectionNameNorms).some((cn) => cn.includes(normTitle(t.title)) || normTitle(t.title).includes(cn)))
      .filter((t) => !manualByNorm.has(normTitle(t.title)))
      .sort((a, b) => b.count - a.count || b.title.length - a.title.length || a.key.localeCompare(b.key))
      .slice(0, 6)
    for (const tag of tagCandidates) {
      const primary = majorityDomain(tag.ids.map((id) => entryMap.get(id)).filter(Boolean))
      const autoKey = 'tag:' + tag.key
      definitions.push({
        autoKey, kind: 'tag', tag: tag.title, title: tag.title.slice(0, 160), nodeType: 'subsystem',
        parentKey: primary && eligibleSet.has(primary) ? 'domain:' + primary : null,
        parentNodeId: primary ? (domainRootIds.get(primary) || rootParentId) : rootParentId,
        memberIds: tag.ids.slice(), confidence: 0.58, ambiguous: true,
        tags: [tag.title, '标签分组'],
        description: 'AI 推断的待复核子系统：标签「' + tag.title + '」同时出现在 ' + tag.count + ' 条现行记忆中；仅表示主题相近，不代表业务从属。',
        domain: primary
      })
    }

    const desiredKeys = new Set(definitions.map((d) => d.autoKey))
    const created = []
    const updated = []
    const unchanged = []
    const nodesById = new Map(nodesBefore.map((n) => [n.id, n]))

    for (const def of definitions) {
      const existing = autoByKey.get(def.autoKey)
      if (existing && existing.locked) {
        unchanged.push(existing.id)
        continue
      }
      const parentId = existing && existing.manualParent ? existing.parentNodeId : (def.parentNodeId || '')
      const node = automaticNodeFromDef({
        def, existing: existing || null, spaceId, at, parentNodeId: parentId,
        memberIds: def.memberIds, entryMap, collectionsById
      })
      // 已确认/已接受的自动节点保持 confirmed；行内状态不会被重新降级。
      const original = existing ? nodeMapBefore.get(existing.id) : null
      if (!existing) {
        // ID 冲突保护（正常情况下不会发生）
        if (nodesById.has(node.id)) node.id = node.id + '_' + hash(runId).slice(0, 4)
        db.putNode(node)
        created.push(node.id)
      } else if (!sameNodeCore(original, node)) {
        db.putNode(node)
        updated.push(node.id)
      } else {
        // 即使核心字段一致，也保存人工标记字段之外的最新 lastBuiltAt 吗？不写，保证重跑幂等。
        unchanged.push(node.id)
      }
    }

    // ---- 失效的推断节点归档；已确认/锁定/手工修改过的保留 ----
    const archived = []
    for (const n of existingAuto) {
      if (desiredKeys.has(n.autoKey)) continue
      if (n.mergedIntoId || ['archived', 'merged'].includes(n.status)) continue
      if (n.locked || structureStateOf(n) === 'confirmed' || n.status === 'active' || n.manualTitle || n.manualParent || n.manualMembers) continue
      const next = clone(n)
      next.status = 'archived'
      next.archivedReason = 'no-longer-supported'
      next.archivedAt = at
      next.updatedAt = at
      appendNodeVersion(next, { changeType: 'archive', reason: '自动构建：不再有足够现行证据支持，保留历史版本', at, by: 'auto' })
      db.putNode(next)
      archived.push(next.id)
    }

    // ---- 计算覆盖与未归类 ----
    const allNodesAfter = db.listNodes()
    const effective = allNodesAfter.filter(effectiveNode)
    const owned = new Set()
    for (const n of effective) for (const id of n.relatedMemoryIds || []) if (entryMap.has(id)) owned.add(id)
    for (const e of entries) {
      for (const id of e.nodeIds || []) {
        const n = allNodesAfter.find((x) => x.id === id)
        if (effectiveNode(n) && n.nodeType !== 'project') owned.add(e.id)
      }
    }
    for (const e of entries) {
      const primary = primaryDomain.get(e.id)
      if (primary && domainCollision.has(primary)) owned.add(e.id)
    }
    const unclassifiedEntries = entries.filter((e) => !owned.has(e.id))
    const withBasisEntries = entries.filter((e) => {
      if ((e.domains || []).length) return true
      if (meaningfulTags(e.tags || []).length) return true
      if (collections.some((c) => c.activeMemberIds.includes(e.id))) return true
      return owned.has(e.id)
    })
    const classifiedWithBasis = withBasisEntries.filter((e) => owned.has(e.id)).length
    const coverage = {
      total: entries.length,
      classified: owned.size,
      ratio: entries.length ? Number((owned.size / entries.length).toFixed(4)) : 1,
      withBasis: withBasisEntries.length,
      classifiedWithBasis,
      basisRatio: withBasisEntries.length ? Number((classifiedWithBasis / withBasisEntries.length).toFixed(4)) : 1,
      target: 0.9,
      meetsTarget: withBasisEntries.length ? classifiedWithBasis / withBasisEntries.length >= 0.9 : true
    }

    // ---- 虚拟临时分组：不写 nodes ----
    const temporaryGroups = []
    for (const col of collections) {
      if (col.activeMemberIds.length === 1) {
        temporaryGroups.push({
          key: 'collection:' + col.id, title: col.name, source: '集合临时分组', virtual: true, count: 1,
          entryIds: col.activeMemberIds.slice(), reason: '集合只有 1 条现行记忆，暂不提升为知识对象'
        })
      }
    }
    for (const [domain, count] of Array.from(domainCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
      if (count < 2) {
        const ids = entries.filter((e) => (e.domains || []).includes(domain)).map((e) => e.id)
        if (ids.length) temporaryGroups.push({ key: 'domain:' + domain, title: domainLabel(domain), source: '领域临时分组', virtual: true, count: ids.length, entryIds: ids, reason: '领域仅 1 条证据，不足以形成推断系统' })
      }
    }
    const tempTagBuckets = new Map()
    for (const e of unclassifiedEntries) for (const tag of meaningfulTags(e.tags || [])) {
      const key = tag.toLowerCase()
      if (!tempTagBuckets.has(key)) tempTagBuckets.set(key, { title: tag, entryIds: [] })
      tempTagBuckets.get(key).entryIds.push(e.id)
    }
    for (const bucket of Array.from(tempTagBuckets.values()).sort((a, b) => b.entryIds.length - a.entryIds.length || a.title.localeCompare(b.title)).slice(0, 8)) {
      temporaryGroups.push({ key: 'tag:' + bucket.title.toLowerCase(), title: bucket.title, source: '标签临时分组', virtual: true, count: bucket.entryIds.length, entryIds: bucket.entryIds, reason: '仅根据标签自动展示，未形成正式结构' })
    }

    const unclassified = unclassifiedEntries.map((e) => ({
      id: e.id, title: e.title, domains: e.domains || [], tags: e.tags || [],
      reason: (e.domains || []).length ? '领域证据不足以独立成系统（至少 2 条同领域证据）' : meaningfulTags(e.tags || []).length ? '仅有零散标签，无法可靠归属' : '缺少领域、集合、标签或对象依据'
    }))

    const changed = created.length + updated.length + archived.length
    if (!changed) {
      // 无实际变化时不占用撤销栈，避免“撤销”变成空操作。
      saveUndoStack(db, undoStack(db).filter((s) => s.id !== snapId))
    }

    const run = {
      id: runId, runId, spaceId, at,
      created, updated, archived, unchanged,
      coverage,
      stats: {
        entries: entries.length, domainSystems: definitions.filter((d) => d.kind === 'domain').length,
        collectionSystems: definitions.filter((d) => d.kind === 'collection').length,
        tagSystems: definitions.filter((d) => d.kind === 'tag').length,
        created: created.length, updated: updated.length, archived: archived.length, unchanged: unchanged.length,
        temporaryGroups: temporaryGroups.length, unclassified: unclassified.length
      },
      temporaryGroups,
      unclassified,
      domainCollision: Array.from(domainCollision),
      changed: changed > 0
    }
    // 固定 id 为 last，供后续概览与幂等判断读取；原始运行编号保留在 runId。
    db.putArtifact('organization.run', { ...run, id: 'last', runId: run.id })
    if (changed) {
      const titles = created.concat(updated).map((id) => {
        const n = db.listNodes().find((x) => x.id === id)
        return n ? n.title : id
      })
      event(db, {
        kind: 'structure_built', at, system: '项目结构', title: '自动构建项目知识结构',
        summary: '新增/更新 ' + (created.length + updated.length) + ' 个推断结构节点，归档 ' + archived.length + ' 个失效节点；自动归类覆盖率 ' + Math.round(coverage.ratio * 100) + '%。',
        refType: 'organization', refId: runId, detail: { created, updated, archived, coverage, nodes: titles.slice(0, 20) }, source: 'organization'
      })
    }
    return run
  })
}

function nodeView(n, allNodes) {
  const memoryIds = Array.isArray(n.relatedMemoryIds) ? n.relatedMemoryIds.slice() : []
  return {
    ...clone(n),
    memoryCount: memoryIds.length,
    relatedMemoryIds: memoryIds,
    state: structureStateOf(n),
    inferred: structureStateOf(n) !== 'confirmed',
    children: allNodes.filter((c) => c.parentNodeId === n.id).map((c) => c.id)
  }
}

function buildTree(nodes) {
  const map = new Map(nodes.map((n) => [n.id, { ...clone(n), children: [] }]))
  const roots = []
  for (const node of map.values()) {
    const parent = node.parentNodeId ? map.get(node.parentNodeId) : null
    if (parent && parent.id !== node.id) parent.children.push(node)
    else roots.push(node)
  }
  const sortRec = (list) => {
    list.sort((a, b) => (b.memoryCount || 0) - (a.memoryCount || 0) || String(a.title).localeCompare(String(b.title)))
    for (const item of list) if (item.children.length) sortRec(item.children)
  }
  sortRec(roots)
  return roots
}

/** P0-01：当前结构浏览、临时分组、未归类与覆盖率。 */
export function organizationOverview(store, spaceId) {
  const db = store.spaceDb(spaceId)
  const nowMs = Date.now()
  const entries = currentEntries(db, nowMs)
  const activeMap = new Map(entries.map((e) => [e.id, e]))
  const allNodes = db.listNodes()
  const effective = allNodes.filter(effectiveNode)
  const nodes = effective.map((n) => nodeView(n, effective))
  const nodesById = new Map(allNodes.map((n) => [n.id, n]))
  const owned = new Set()
  for (const n of effective) for (const id of n.relatedMemoryIds || []) if (activeMap.has(id)) owned.add(id)
  for (const e of entries) {
    for (const id of e.nodeIds || []) {
      const n = nodesById.get(id)
      if (effectiveNode(n) && n.nodeType !== 'project') owned.add(e.id)
    }
  }
  const domainCounts = new Map()
  for (const e of entries) for (const d of unique(e.domains || [])) domainCounts.set(d, (domainCounts.get(d) || 0) + 1)
  for (const e of entries) {
    // 同名手工节点碰撞时，自动系统不写 nodes，但领域证据仍然成立，计入覆盖并在 lastRun 留痕。
    const doms = (e.domains || []).filter((d) => (domainCounts.get(d) || 0) >= 2)
    if (doms.some((d) => {
      const title = domainSystemTitle(d)
      return allNodes.some((n) => n.origin !== 'auto' && n.nodeType !== 'project' && !n.mergedIntoId && !['archived', 'merged'].includes(n.status) && normTitle(n.title) === normTitle(title))
    })) owned.add(e.id)
  }
  const collectionMembers = new Set()
  for (const c of db.listRecords('collections')) {
    if (c && (!c.spaceId || c.spaceId === db.spaceId) && c.status !== 'archived') for (const id of c.memberIds || c.memoryIds || []) if (activeMap.has(id)) collectionMembers.add(id)
  }
  const withBasisEntries = entries.filter((e) => (e.domains || []).length || meaningfulTags(e.tags || []).length || collectionMembers.has(e.id) || owned.has(e.id))
  const classifiedWithBasis = withBasisEntries.filter((e) => owned.has(e.id)).length
  const coverage = {
    total: entries.length, classified: owned.size,
    ratio: entries.length ? Number((owned.size / entries.length).toFixed(4)) : 1,
    withBasis: withBasisEntries.length, classifiedWithBasis,
    basisRatio: withBasisEntries.length ? Number((classifiedWithBasis / withBasisEntries.length).toFixed(4)) : 1,
    target: 0.9, meetsTarget: withBasisEntries.length ? classifiedWithBasis / withBasisEntries.length >= 0.9 : true
  }
  const unclassified = entries.filter((e) => !owned.has(e.id)).map((e) => ({
    id: e.id, title: e.title, domains: e.domains || [], tags: e.tags || [],
    reason: (e.domains || []).length ? '领域证据不足以独立成系统（至少 2 条同领域证据）' : meaningfulTags(e.tags || []).length ? '仅有零散标签，无法可靠归属' : '缺少领域、集合、标签或对象依据'
  }))
  const lastRun = db.getArtifact('organization.run', 'last')
  const stack = undoStack(db)
  const inferredNodes = nodes.filter((n) => n.inferred).length
  return {
    spaceId,
    nodes,
    tree: buildTree(nodes),
    temporaryGroups: lastRun && Array.isArray(lastRun.temporaryGroups) ? lastRun.temporaryGroups : [],
    unclassified,
    coverage,
    lastRun: lastRun || null,
    canUndo: stack.length > 0,
    undoCount: stack.length,
    stats: {
      activeEntries: entries.length, nodes: nodes.length, inferredNodes, confirmedNodes: nodes.length - inferredNodes,
      temporaryGroups: lastRun && Array.isArray(lastRun.temporaryGroups) ? lastRun.temporaryGroups.length : 0,
      unclassified: unclassified.length, coverage,
      lastBuiltAt: lastRun ? lastRun.at : ''
    }
  }
}

function recordStructureEvent(db, kind, at, node, summary) {
  event(db, {
    kind, at, system: node.parentNodeId ? (db.listNodes().find((n) => n.id === node.parentNodeId)?.title || '项目结构') : '项目结构',
    title: node.title, summary: summary || '', refType: 'node', refId: node.id,
    detail: { nodeId: node.id, title: node.title, state: structureStateOf(node), parentNodeId: node.parentNodeId || '', memoryCount: (node.relatedMemoryIds || []).length },
    source: 'organization'
  })
}

function mutateNode(db, nodes, node, { changeType, reason, at, by = 'user' }) {
  node.updatedAt = at
  appendNodeVersion(node, { changeType, reason, at, by })
  db.putNode(node)
  const index = nodes.findIndex((n) => n.id === node.id)
  if (index >= 0) nodes[index] = clone(node)
  else nodes.push(clone(node))
}

function restoreSnapshot(db, snapshot, at) {
  const currentEntries = db.listEntries()
  db.db.exec('DELETE FROM nodes')
  for (const n of snapshot.nodes || []) db.putNode(n)
  if (Array.isArray(snapshot.relations)) {
    db.db.exec('DELETE FROM relations')
    for (const r of snapshot.relations) db.putRelation(r)
  }
  const entryState = new Map((snapshot.entries || []).map((e) => [e.id, Array.isArray(e.nodeIds) ? e.nodeIds.slice() : []]))
  const snapshotNodeIds = new Set((snapshot.nodes || []).map((n) => n.id))
  for (const entry of currentEntries) {
    const next = entryState.has(entry.id) ? entryState.get(entry.id) : (entry.nodeIds || []).filter((id) => snapshotNodeIds.has(id))
    if (JSON.stringify(entry.nodeIds || []) !== JSON.stringify(next)) {
      entry.nodeIds = next
      entry.updatedAt = at
      db.putEntry(entry)
    }
  }
}

/**
 * P0-01 人工调整入口：acceptAll/accept/rename/move/linkEntries/unlinkEntries/lock/merge/split/undoLast/build。
 * 每个写操作前进入 organization.undo 栈（最多 10 个）；link/unlink 不触碰关系状态。
 */
export function applyOrganizationAction(store, spaceId, input = {}) {
  const db = store.spaceDb(spaceId)
  const action = String(input.action || input.type || '')
  if (action === 'build') {
    const run = buildProjectStructure(store, spaceId, { now: input.now })
    return { ...run, overview: organizationOverview(store, spaceId) }
  }
  const at = nowIso(input.now)
  const supported = new Set(['acceptAll', 'accept', 'rename', 'move', 'linkEntries', 'unlinkEntries', 'lock', 'merge', 'split', 'undoLast'])
  if (!supported.has(action)) throw new Error('unknown organization action: ' + action)

  if (action === 'undoLast') {
    return db.transaction(() => {
      const stack = undoStack(db)
      if (!stack.length) return { ok: false, undone: null, reason: '没有可撤销的自动整理', overview: organizationOverview(store, spaceId) }
      const snapshot = stack[stack.length - 1]
      restoreSnapshot(db, snapshot, at)
      saveUndoStack(db, stack.slice(0, -1))
      event(db, {
        kind: 'organization_undone', at, system: '项目结构', title: '撤销自动整理',
        summary: '已撤销操作「' + snapshot.action + '」，节点与记忆挂接恢复到操作前。',
        refType: 'organization', refId: snapshot.id, detail: { undoneAction: snapshot.action, snapshotAt: snapshot.at }, source: 'organization'
      })
      return { ok: true, undone: { id: snapshot.id, action: snapshot.action, at: snapshot.at }, overview: organizationOverview(store, spaceId) }
    })
  }

  return db.transaction(() => {
    let nodes = db.listNodes()
    const snapId = pushUndo(db, action, at)
    let result = { ok: true, action }
    const nodeId = input.nodeId || input.id || input.sourceId
    const single = () => {
      const node = getNodeOrThrow(db, nodeId)
      const idx = nodes.findIndex((n) => n.id === node.id)
      return { node, idx }
    }

    if (action === 'acceptAll') {
      const accepted = []
      for (const n of nodes) {
        if (!n || n.origin !== 'auto' || !effectiveNode(n) || structureStateOf(n) === 'confirmed') continue
        const next = clone(n)
        next.status = 'active'
        next.structureState = 'confirmed'
        next.inferred = false
        next.acceptedAt = at
        mutateNode(db, nodes, next, { changeType: 'accept', reason: '用户批量接受自动结构建议', at })
        accepted.push(next.id)
        recordStructureEvent(db, 'structure_accepted', at, next, '批量接受 AI 推断结构为已确认结构')
      }
      if (!accepted.length) {
        saveUndoStack(db, undoStack(db).filter((s) => s.id !== snapId))
        return { ok: true, action, accepted: [], rejectedNodes: 0, overview: organizationOverview(store, spaceId) }
      }
      result = { ...result, accepted, rejectedNodes: 0 }
    } else if (action === 'accept') {
      const { node } = single()
      const next = clone(node)
      next.status = 'active'
      next.structureState = 'confirmed'
      next.inferred = false
      next.acceptedAt = at
      mutateNode(db, nodes, next, { changeType: 'accept', reason: '用户确认自动结构建议', at })
      recordStructureEvent(db, 'structure_accepted', at, next, '接受 AI 推断结构为已确认结构')
      result = { ...result, node: next, nodes: [next] }
    } else if (action === 'rename') {
      const { node } = single()
      const title = String(input.title || input.name || '').trim().slice(0, 160)
      if (!title) throw new Error('rename requires title')
      const next = clone(node)
      next.title = title
      next.manualTitle = true
      mutateNode(db, nodes, next, { changeType: 'rename', reason: input.reason || '用户修改结构名称', at })
      recordStructureEvent(db, 'structure_renamed', at, next, '结构名称改为「' + title + '」，后续自动构建保留该名称')
      result = { ...result, node: next, nodes: [next] }
    } else if (action === 'move') {
      const { node } = single()
      const rawParent = input.parentNodeId !== undefined ? input.parentNodeId : (input.parentId !== undefined ? input.parentId : (input.toParentId !== undefined ? input.toParentId : ''))
      const parentId = String(rawParent || '')
      if (parentId) {
        const parent = nodes.find((n) => n.id === parentId)
        if (!parent) throw new Error('parent node not found: ' + parentId)
        if (!effectiveNode(parent) && parent.nodeType !== 'project') throw new Error('parent node is archived or merged: ' + parentId)
        if (parentId === node.id) throw new Error('cannot move node under itself')
        if (isDescendant(nodes, parentId, node.id)) throw new Error('cannot move node under its descendant')
      }
      const next = clone(node)
      next.parentNodeId = parentId
      next.manualParent = true
      mutateNode(db, nodes, next, { changeType: 'move', reason: input.reason || '用户调整结构归属', at })
      recordStructureEvent(db, 'structure_moved', at, next, parentId ? ('已移动到「' + (nodes.find((n) => n.id === parentId)?.title || parentId) + '」') : '已移动到顶层')
      result = { ...result, node: next, nodes: [next] }
    } else if (action === 'lock') {
      const { node } = single()
      const locked = input.locked === undefined ? true : Boolean(input.locked)
      const next = clone(node)
      next.locked = locked
      mutateNode(db, nodes, next, { changeType: locked ? 'lock' : 'unlock', reason: input.reason || (locked ? '用户锁定结构，自动构建不得修改' : '用户解除结构锁定'), at })
      recordStructureEvent(db, locked ? 'structure_locked' : 'structure_unlocked', at, next, locked ? '已锁定结构；后续自动构建不修改该节点' : '已解除结构锁定')
      result = { ...result, node: next, nodes: [next] }
    } else if (action === 'linkEntries' || action === 'unlinkEntries') {
      const { node } = single()
      const ids = unique(Array.isArray(input.entryIds) ? input.entryIds : (input.entryId ? [input.entryId] : []))
      if (!ids.length) throw new Error(action + ' requires entryIds')
      const entries = []
      for (const id of ids) {
        const entry = db.getEntry(id)
        if (!entry) throw new Error('entry not found: ' + id)
        entries.push(clone(entry))
      }
      const linked = action === 'linkEntries'
      const next = clone(node)
      const currentIds = new Set(next.relatedMemoryIds || [])
      for (const entry of entries) {
        if (linked) currentIds.add(entry.id)
        else currentIds.delete(entry.id)
        const eNodeIds = new Set(Array.isArray(entry.nodeIds) ? entry.nodeIds : [])
        if (linked) eNodeIds.add(next.id)
        else eNodeIds.delete(next.id)
        entry.nodeIds = Array.from(eNodeIds)
        entry.updatedAt = at
        db.putEntry(entry)
      }
      next.relatedMemoryIds = Array.from(currentIds)
      next.sourceMemoryIds = next.relatedMemoryIds.slice()
      next.manualMembers = true
      mutateNode(db, nodes, next, {
        changeType: linked ? 'link_entries' : 'unlink_entries',
        reason: input.reason || (linked ? '用户手工挂接记忆' : '用户手工取消挂接'), at
      })
      recordStructureEvent(db, linked ? 'structure_entries_linked' : 'structure_entries_unlinked', at, next,
        (linked ? '手工挂接 ' : '取消挂接 ') + entries.length + ' 条记忆；不改动任何关系状态')
      result = { ...result, node: next, nodes: [next], entries, linked }
    } else if (action === 'merge') {
      const sourceId = String(input.sourceId || input.nodeId || input.fromNodeId || '')
      const targetId = String(input.targetId || input.targetNodeId || input.intoNodeId || '')
      if (!sourceId || !targetId) throw new Error('merge requires sourceId and targetId')
      if (sourceId === targetId) throw new Error('cannot merge a node into itself')
      const source = getNodeOrThrow(db, sourceId)
      const target = getNodeOrThrow(db, targetId)
      if (isDescendant(nodes, target.id, source.id)) throw new Error('cannot merge a node into its descendant')
      const targetNext = clone(target)
      const sourceNext = clone(source)
      const mergedMemoryIds = unique([...(target.relatedMemoryIds || []), ...(source.relatedMemoryIds || [])])
      targetNext.relatedMemoryIds = mergedMemoryIds
      targetNext.sourceMemoryIds = mergedMemoryIds.slice()
      targetNext.manualMembers = true
      targetNext.manualTitle = Boolean(targetNext.manualTitle)
      mutateNode(db, nodes, targetNext, { changeType: 'merge', reason: input.reason || ('合并「' + source.title + '」到「' + target.title + '」'), at })

      // 子节点改挂到保留节点
      for (const child of nodes) {
        if (!child || child.id === source.id || child.id === target.id || child.parentNodeId !== source.id) continue
        const next = clone(child)
        next.parentNodeId = targetNext.id
        next.manualParent = true
        mutateNode(db, nodes, next, { changeType: 'move', reason: '所属节点被合并，自动改挂到保留节点', at })
      }
      // 记忆的手工挂接同步：只改原本显式带 source 的 entry.nodeIds，避免把推断归属伪装为已确认挂接
      for (const entry of db.listEntries()) {
        const ids = Array.isArray(entry.nodeIds) ? entry.nodeIds.slice() : []
        if (!ids.includes(source.id)) continue
        const nextIds = ids.filter((id) => id !== source.id)
        if (!nextIds.includes(target.id)) nextIds.push(target.id)
        entry.nodeIds = nextIds
        entry.updatedAt = at
        db.putEntry(entry)
      }
      // 关系端点迁移与去重
      const affected = []
      for (const rel of db.listRelations()) {
        let changedRel = false
        const nextRel = clone(rel)
        if ((nextRel.sourceType || 'memory') === 'node' && (nextRel.sourceId === source.id || nextRel.sourceMemoryId === source.id)) {
          nextRel.sourceId = target.id
          if (nextRel.sourceMemoryId) nextRel.sourceMemoryId = target.id
          changedRel = true
        }
        if ((nextRel.targetType || 'memory') === 'node' && (nextRel.targetId === source.id || nextRel.targetMemoryId === source.id)) {
          nextRel.targetId = target.id
          if (nextRel.targetMemoryId) nextRel.targetMemoryId = target.id
          changedRel = true
        }
        if (!changedRel) continue
        const sameEnd = (nextRel.sourceType || 'memory') === (nextRel.targetType || 'memory') && nextRel.sourceId === nextRel.targetId
        const duplicate = affected.find((x) => x.id !== nextRel.id && x.relationType === nextRel.relationType && x.status === nextRel.status &&
          ((x.sourceType || 'memory') + ':' + x.sourceId === (nextRel.sourceType || 'memory') + ':' + nextRel.sourceId && (x.targetType || 'memory') + ':' + x.targetId === (nextRel.targetType || 'memory') + ':' + nextRel.targetId))
          || db.listRelations().find((x) => x.id !== nextRel.id && !affected.some((a) => a.id === x.id) && x.relationType === nextRel.relationType && x.status === nextRel.status &&
            ((x.sourceType || 'memory') + ':' + x.sourceId === (nextRel.sourceType || 'memory') + ':' + nextRel.sourceId && (x.targetType || 'memory') + ':' + x.targetId === (nextRel.targetType || 'memory') + ':' + nextRel.targetId))
        nextRel.updatedAt = at
        if (sameEnd || duplicate) {
          nextRel.status = 'rejected'
          nextRel.validTo = at
          nextRel.mergedByNodeMerge = true
          nextRel.validToReason = sameEnd ? 'node-merge-self' : 'node-merge-duplicate'
          if (duplicate) nextRel.duplicateOf = duplicate.id
        }
        db.putRelation(nextRel)
        affected.push(nextRel)
      }
      sourceNext.mergedIntoId = targetNext.id
      sourceNext.status = 'archived'
      sourceNext.archivedReason = 'merged'
      sourceNext.mergedAt = at
      mutateNode(db, nodes, sourceNext, { changeType: 'merge', reason: '并入「' + targetNext.title + '」', at })
      recordStructureEvent(db, 'structure_merged', at, targetNext, '合并「' + source.title + '」：成员、子节点与关系端点迁移到保留节点')
      result = { ...result, node: targetNext, target: targetNext, source: sourceNext, nodes: [targetNext, sourceNext], affectedRelations: affected }
    } else if (action === 'split') {
      const { node } = single()
      const ids = unique(Array.isArray(input.entryIds) ? input.entryIds : (input.entryId ? [input.entryId] : []))
      if (!ids.length) throw new Error('split requires entryIds')
      const members = new Set(node.relatedMemoryIds || [])
      for (const id of ids) {
        if (!db.getEntry(id)) throw new Error('entry not found: ' + id)
        if (!members.has(id)) throw new Error('entry is not a member of source node: ' + id)
      }
      let parentId = input.parentNodeId !== undefined ? String(input.parentNodeId || '') : (node.parentNodeId || '')
      if (parentId) {
        const parent = nodes.find((n) => n.id === parentId)
        if (!parent || (!effectiveNode(parent) && parent.nodeType !== 'project') || parent.mergedIntoId || ['archived', 'merged'].includes(parent.status)) throw new Error('parent node not found: ' + parentId)
      }
      const title = String(input.title || input.name || (node.title + ' · 拆分')).trim().slice(0, 160)
      if (!title) throw new Error('split requires title')
      const nextSource = clone(node)
      nextSource.relatedMemoryIds = (nextSource.relatedMemoryIds || []).filter((id) => !ids.includes(id))
      nextSource.sourceMemoryIds = nextSource.relatedMemoryIds.slice()
      nextSource.manualMembers = true
      mutateNode(db, nodes, nextSource, { changeType: 'split', reason: input.reason || '用户从该结构拆出新结构', at })

      const newId = 'knd_split_' + hash([spaceId, node.id, at, title, ids.join(',')].join('|')).slice(0, 12)
      const created = {
        id: newId, title, description: '由「' + node.title + '」拆分出的已确认结构，包含 ' + ids.length + ' 条记忆。',
        nodeType: input.nodeType || node.nodeType || 'subsystem', scope: 'project', projectId: spaceId,
        parentNodeId: parentId, aliases: [], tags: Array.isArray(input.tags) ? input.tags.slice(0, 20) : unique([...(node.tags || []), '拆分']).slice(0, 20),
        attributes: [{ label: '结构状态', value: '已确认结构' }, { label: '拆分来源', value: node.title }],
        steps: [], status: 'active', structureState: 'confirmed', origin: 'user', inferred: false,
        autoKey: 'split:' + newId, locked: false, manualTitle: false, manualParent: false, manualMembers: true,
        evidence: Array.isArray(input.evidence) && input.evidence.length ? clone(input.evidence) : [{
          type: 'manual_split', sourceType: 'node', id: node.id, title: node.title, verified: true,
          reason: '用户从「' + node.title + '」拆分，属于直接操作依据'
        }],
        confidence: 0.95, importance: Number(node.importance) || 0.55, protectionLevel: 'normal',
        relatedMemoryIds: ids.slice(), sourceMemoryIds: ids.slice(), mergedIntoId: '', splitFromId: node.id,
        createdAt: at, updatedAt: at
      }
      created.versions = newVersionList(created, { at, reason: '用户拆分并确认为新结构', by: 'user' })
      created.currentVersion = 1
      db.putNode(created)
      nodes.push(created)
      for (const id of ids) {
        const entry = db.getEntry(id)
        const eids = new Set(Array.isArray(entry.nodeIds) ? entry.nodeIds : [])
        eids.delete(node.id)
        eids.add(created.id)
        entry.nodeIds = Array.from(eids)
        entry.updatedAt = at
        db.putEntry(entry)
      }
      recordStructureEvent(db, 'structure_split', at, created, '从「' + node.title + '」拆分出已确认结构，迁移 ' + ids.length + ' 条记忆挂接')
      result = { ...result, node: created, nodes: [created, nextSource], sourceNode: nextSource, newId: created.id }
    }

    return { ...result, overview: organizationOverview(store, spaceId) }
  })
}

// ---------------------------------------------------------------------------
// P0-02 关系维护
// ---------------------------------------------------------------------------

function endpointKey(type, id) {
  return String(type || 'memory') + ':' + String(id || '')
}

function relationEndpoints(rel) {
  const sourceType = rel.sourceType || 'memory'
  const targetType = rel.targetType || 'memory'
  const sourceId = rel.sourceId || rel.sourceMemoryId || ''
  const targetId = rel.targetId || rel.targetMemoryId || ''
  return { sourceType, sourceId, targetType, targetId }
}

function relationDedupeKey(rel) {
  const { sourceType, sourceId, targetType, targetId } = relationEndpoints(rel)
  let a = endpointKey(sourceType, sourceId)
  let b = endpointKey(targetType, targetId)
  if (SYMMETRIC_RELATION_TYPES.has(rel.relationType)) {
    if (a > b) [a, b] = [b, a]
  }
  const type = String(rel.relationType || 'related_to').replace(/^similar_to$/, 'similar')
  return type + '|' + a + '|' + b
}

function relationEvidenceDetails(rel) {
  const details = Array.isArray(rel.evidenceDetails) ? rel.evidenceDetails.map((d) => (typeof d === 'string' ? { type: 'evidence', text: d, verified: false } : { ...d })) : []
  return details
}

function normalizedVerifiedReferences(rel) {
  const refs = Array.isArray(rel.verifiedReferences) ? rel.verifiedReferences : []
  return refs.map((ref) => {
    if (typeof ref === 'string') return { type: 'verified_reference', text: ref, verified: true }
    if (!ref || typeof ref !== 'object') return null
    const type = ref.type || 'verified_reference'
    return {
      ...ref, type, verified: ref.verified !== false, text: String(ref.text || ref.description || ref.path || ref.locator || JSON.stringify(ref)).slice(0, 800)
    }
  }).filter(Boolean)
}

function isUserDirect(rel) {
  return [rel.origin, rel.createdBy, rel.source].some((v) => ['user', 'manual'].includes(String(v || '').toLowerCase()))
}

function explicitEvidence(rel) {
  const details = relationEvidenceDetails(rel)
  const userDirect = isUserDirect(rel)
  if (userDirect && !details.some((d) => d.type === 'user_direct' && d.verified === true)) {
    details.push({ type: 'user_direct', text: rel.evidence || rel.description || '用户直接建立的关系', verified: true })
  }
  let explicitTypes = []
  for (const d of details) {
    if (d && EXPLICIT_EVIDENCE_TYPES.has(d.type) && d.verified === true) explicitTypes.push(d.type)
  }
  // 兼容直接挂在关系上的显式文件/外键/代码证据
  for (const key of ['fileReference', 'foreignKey', 'codeCall', 'explicitOwnership']) {
    if (rel[key] && rel[key + 'Verified'] === true) {
      const type = key.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase())
      if (!details.some((d) => d.type === type && d.verified === true)) {
        details.push({ type, text: typeof rel[key] === 'string' ? rel[key] : JSON.stringify(rel[key]), verified: true })
      }
      if (EXPLICIT_EVIDENCE_TYPES.has(type)) explicitTypes.push(type)
    }
  }
  for (const ref of normalizedVerifiedReferences(rel)) {
    if (ref.verified === false) continue
    const type = EXPLICIT_EVIDENCE_TYPES.has(ref.type) ? ref.type : 'verified_reference'
    if (!details.some((d) => d.type === type && d.text === ref.text && d.verified === true)) details.push({ ...ref, type, verified: true })
    if (EXPLICIT_EVIDENCE_TYPES.has(type)) explicitTypes.push(type)
  }
  explicitTypes = unique(explicitTypes)
  const verifiedRefs = normalizedVerifiedReferences(rel).filter((r) => r.verified !== false)
  const ok = userDirect || explicitTypes.length > 0 || verifiedRefs.length > 0
  if (verifiedRefs.length) explicitTypes.push('verified_reference')
  explicitTypes = unique(explicitTypes)
  let reason = ''
  if (userDirect) reason = '用户直接建立的关系，按规则自动确认'
  else if (explicitTypes.length) reason = '存在已验证的显式证据：' + explicitTypes.join('、')
  else if (verifiedRefs.length) reason = '存在已验证引用：' + verifiedRefs.map((r) => r.type).filter((v, i, a) => a.indexOf(v) === i).join('、')
  return { ok, evidenceDetails: details, reason, types: unique([...(userDirect ? ['user_direct'] : []), ...explicitTypes]) }
}

function evidenceHash(rel) {
  const details = relationEvidenceDetails(rel).map((d) => ({ type: d.type || '', text: d.text || '', verified: d.verified === true }))
  const refs = normalizedVerifiedReferences(rel).map((r) => ({ type: r.type || '', text: r.text || '', verified: r.verified !== false }))
  const evidence = String(rel.evidence || rel.evidenceText || rel.proof || '')
  return hash(JSON.stringify({ details, refs, evidence }))
}

function emptyEvidenceHash() {
  return hash(JSON.stringify({ details: [], refs: [], evidence: '' }))
}

function rejectedHasNewEvidence(rel) {
  if (rel.status !== 'rejected') return false
  const current = evidenceHash(rel)
  if (rel.decidedEvidenceHash) return current !== rel.decidedEvidenceHash && current !== emptyEvidenceHash()
  const decidedAt = Date.parse(rel.decidedAt || '')
  const updatedAt = Date.parse(rel.updatedAt || rel.createdAt || '')
  return Number.isFinite(decidedAt) && Number.isFinite(updatedAt) && updatedAt > decidedAt && current !== emptyEvidenceHash()
}

function relationInScope(rel, activeEntryMap, activeNodeMap, nowMs) {
  if (!timeBigger(rel.validTo, nowMs)) return false
  if (!timeNotAfter(rel.validFrom, nowMs)) return false
  const { sourceType, sourceId, targetType, targetId } = relationEndpoints(rel)
  const exists = (type, id) => type === 'memory' ? activeEntryMap.has(id) : type === 'node' ? activeNodeMap.has(id) : false
  return exists(sourceType, sourceId) && exists(targetType, targetId)
}

function hasReadableEvidence(rel) {
  const details = relationEvidenceDetails(rel)
  if (details.some((d) => d.text || d.reason || d.path || d.locator)) return true
  if (normalizedVerifiedReferences(rel).length) return true
  return Boolean(String(rel.evidence || rel.evidenceText || rel.description || '').trim())
}

function isHumanReview(rel, entryMap, nodeMap) {
  if (rel.requiresHuman === true || rel.important === true || rel.manualReview === true) return true
  const type = rel.relationType || 'related_to'
  if (['conflicts_with', 'supersedes', 'depends_on'].includes(type)) return true
  const ends = []
  const { sourceType, sourceId, targetType, targetId } = relationEndpoints(rel)
  if (sourceType === 'memory' && entryMap.get(sourceId)) ends.push(entryMap.get(sourceId))
  if (targetType === 'memory' && entryMap.get(targetId)) ends.push(entryMap.get(targetId))
  if (sourceType === 'node' && nodeMap.get(sourceId)) ends.push(nodeMap.get(sourceId))
  if (targetType === 'node' && nodeMap.get(targetId)) ends.push(nodeMap.get(targetId))
  const text = [rel.description, rel.evidence, ...ends.map((x) => [x.title, x.brief, (x.tags || []).join(' ')].join(' '))].join(' ')
  if (type === 'affects' && HUMAN_CRITICAL.test(text)) return true
  if (['refines', 'references', 'related_to'].includes(type)) {
    const oldNew = ends.some((x) => /旧版|新版|旧方案|替代|废弃|取消|不再/.test(String(x.title || '')))
    if (oldNew && /付费|商业化|经济|核心玩法|抽卡|保底|定价|资源|战斗|养成/.test(text)) return true
  }
  return false
}

function relationTitles(rel, entryMap, nodeMap) {
  const { sourceType, sourceId, targetType, targetId } = relationEndpoints(rel)
  const name = (type, id) => {
    const x = type === 'memory' ? entryMap.get(id) : type === 'node' ? nodeMap.get(id) : null
    return x ? x.title : id
  }
  return { sourceTitle: name(sourceType, sourceId), targetTitle: name(targetType, targetId), sourceType, sourceId, targetType, targetId }
}

function relationTheme(rel, entryMap, nodeMap) {
  if (rel.theme) return { key: normTitle(rel.theme) || String(rel.theme), title: String(rel.theme) }
  const { sourceType, sourceId, targetType, targetId, sourceTitle, targetTitle } = relationTitles(rel, entryMap, nodeMap)
  const entries = []
  if (sourceType === 'memory' && entryMap.get(sourceId)) entries.push(entryMap.get(sourceId))
  if (targetType === 'memory' && entryMap.get(targetId)) entries.push(entryMap.get(targetId))
  const common = new Set(meaningfulTags(entries[0]?.tags || []).map((t) => t.toLowerCase()))
  for (const e of entries.slice(1)) {
    const tags = new Set(meaningfulTags(e.tags || []).map((t) => t.toLowerCase()))
    for (const t of Array.from(common)) if (!tags.has(t)) common.delete(t)
  }
  let candidates = Array.from(common).map((key) => entries.flatMap((e) => (e.tags || []).filter((t) => t.toLowerCase() === key)).map((t) => ({ key, title: t }))[0]).filter(Boolean)
  if (!candidates.length) {
    const seen = new Set()
    for (const e of entries) for (const t of meaningfulTags(e.tags || [])) {
      const key = t.toLowerCase()
      if (!seen.has(key)) { seen.add(key); candidates.push({ key, title: t }) }
    }
  }
  candidates.sort((a, b) => Number(BROAD_THEME_TAGS.has(a.key)) - Number(BROAD_THEME_TAGS.has(b.key)) || Number(/[\u4e00-\u9fff]/.test(b.title)) - Number(/[\u4e00-\u9fff]/.test(a.title)) || b.title.length - a.title.length)
  if (candidates.length) return { key: candidates[0].key, title: candidates[0].title }
  const domainCounts = new Map()
  for (const e of entries) for (const d of unique(e.domains || [])) domainCounts.set(d, (domainCounts.get(d) || 0) + 1)
  const topDomain = Array.from(domainCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
  if (topDomain) return { key: 'domain:' + topDomain, title: domainLabel(topDomain) + '领域关联' }
  const type = rel.relationType || 'related_to'
  return { key: 'type:' + type, title: (REL_LABEL[type] || type) + '关系' }
}

function summarizeRelation(rel, entryMap, nodeMap) {
  const titles = relationTitles(rel, entryMap, nodeMap)
  const theme = relationTheme(rel, entryMap, nodeMap)
  const explicit = explicitEvidence(rel)
  const readable = hasReadableEvidence(rel)
  const confidence = Number(rel.confidence) || 0.5
  const clear = explicit.ok || (readable && confidence >= 0.8)
  return {
    id: rel.id, relationType: rel.relationType || 'related_to', relationLabel: REL_LABEL[rel.relationType] || rel.relationType || '相关',
    status: rel.status, confidence, theme: theme.title, themeKey: theme.key,
    sourceId: titles.sourceId, targetId: titles.targetId, sourceTitle: titles.sourceTitle, targetTitle: titles.targetTitle,
    description: rel.description || rel.evidence || '',
    clear, ambiguous: !clear, reason: explicit.ok ? explicit.reason : readable ? '有主题/证据描述，但未达到显式自动确认门槛' : '没有记录建立原因',
    humanReview: isHumanReview(rel, entryMap, nodeMap),
    evidenceSummary: (Array.isArray(rel.evidenceDetails) ? rel.evidenceDetails : []).map((d) => d.text || d.reason || '').filter(Boolean).slice(0, 3).join('；') || String(rel.evidence || rel.description || '').slice(0, 240)
  }
}

function mergeEvidenceDetails(base, incoming) {
  const out = relationEvidenceDetails(base)
  const seen = new Set(out.map((d) => JSON.stringify([d.type || '', d.text || '', d.verified === true])))
  for (const d of relationEvidenceDetails(incoming)) {
    const key = JSON.stringify([d.type || '', d.text || '', d.verified === true])
    if (!seen.has(key)) { seen.add(key); out.push(d) }
  }
  return out
}

function refreshReportAfterDecision(db, decidedSet, at) {
  const report = db.getArtifact('relations.report', 'last')
  if (!report || !Array.isArray(report.groups)) return
  for (const g of report.groups) {
    g.relationIds = (g.relationIds || []).filter((id) => !decidedSet.has(id))
    g.relationIdsClear = (g.relationIdsClear || []).filter((id) => !decidedSet.has(id))
    g.relationIdsAmbiguous = (g.relationIdsAmbiguous || []).filter((id) => !decidedSet.has(id))
    g.count = g.relationIds.length
    g.clearCount = g.relationIdsClear.length
    g.ambiguousCount = g.relationIdsAmbiguous.length
    g.summary = '「' + g.title + '」相关 ' + g.count + ' 条关系建议，' + g.clearCount + ' 条有可读依据，' + g.ambiguousCount + ' 条存在歧义。'
  }
  report.groups = report.groups.filter((g) => g.count > 0)
  report.humanReview = (report.humanReview || []).filter((h) => !decidedSet.has(h.id))
  report.lastDecisionAt = at
  db.putArtifact('relations.report', { id: 'last', ...report })
}

/**
 * P0-02：整理当前空间关系。只自动确认用户直接建立或已验证显式证据；
 * AI 推断/主题相似只分组展示；冲突、替代、关键依赖等进入人工处理。
 */
export function curateRelations(store, spaceId, { now } = {}) {
  const db = store.spaceDb(spaceId)
  const at = nowIso(now)
  const nowMs = Date.parse(at)
  return db.transaction(() => {
    const entries = currentEntries(db, nowMs)
    const entryMap = new Map(entries.map((e) => [e.id, e]))
    const nodeMap = new Map(db.listNodes().filter((n) => effectiveNode(n)).map((n) => [n.id, n]))
    const relations = db.listRelations()
    const autoConfirmed = []
    const deduped = []
    const superseded = []
    const reopened = []
    let changed = false

    // 1) 被否决但出现新证据的关系重新进入建议；无新证据的保持否决且不展示。
    for (const rel of relations) {
      if (!rejectedHasNewEvidence(rel)) continue
      const before = rel.status
      rel.status = 'suggested'
      rel.validTo = ''
      rel.reopenedAt = at
      rel.updatedAt = at
      rel.reopenedBy = 'new-evidence'
      db.putRelation(rel)
      reopened.push({ id: rel.id, title: (REL_LABEL[rel.relationType] || rel.relationType || '相关') + '：' + relationTitles(rel, entryMap, nodeMap).sourceTitle + ' → ' + relationTitles(rel, entryMap, nodeMap).targetTitle, from: before })
      changed = true
    }

    // 2) 重复关系合并：同类型同端点（无向类型忽略方向）只保留证据更完整/状态更高的一条。
    const byKey = new Map()
    for (const rel of db.listRelations()) {
      if (rel.status === 'rejected' && !reopened.some((r) => r.id === rel.id)) continue
      if (!relationInScope(rel, entryMap, nodeMap, nowMs)) continue
      const key = relationDedupeKey(rel)
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key).push(rel)
    }
    const rank = { confirmed: 3, suggested: 2, rejected: 1 }
    for (const group of byKey.values()) {
      if (group.length < 2) continue
      group.sort((a, b) => (rank[b.status] || 0) - (rank[a.status] || 0) || (relationEvidenceDetails(b).length + normalizedVerifiedReferences(b).length) - (relationEvidenceDetails(a).length + normalizedVerifiedReferences(a).length) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || String(a.id).localeCompare(String(b.id)))
      const keep = group[0]
      for (const extra of group.slice(1)) {
        if (extra.status === 'rejected' && extra.dedupeMergedInto) continue
        const mergedDetails = mergeEvidenceDetails(keep, extra)
        if (JSON.stringify(mergedDetails) !== JSON.stringify(relationEvidenceDetails(keep))) {
          keep.evidenceDetails = mergedDetails
          keep.updatedAt = at
          db.putRelation(keep)
        }
        const next = clone(extra)
        next.status = 'rejected'
        next.validTo = at
        next.updatedAt = at
        next.decidedAt = at
        next.decidedEvidenceHash = evidenceHash(next)
        next.dedupeMergedInto = keep.id
        next.dedupeReason = 'duplicate-relation'
        db.putRelation(next)
        deduped.push({ keepId: keep.id, mergedId: extra.id, relationType: extra.relationType })
        changed = true
      }
    }

    // 3) 现行关系分类：显式证据自动确认；其他建议进入按主题聚合的待审组。
    const currentRelations = db.listRelations()
    const pending = []
    for (const rel of currentRelations) {
      if (rel.status === 'confirmed' && !relationInScope(rel, entryMap, nodeMap, nowMs)) {
        superseded.push({ id: rel.id, reason: '失效端点或不在有效期，不参与现行知识推断' })
        continue
      }
      if (rel.status !== 'suggested') continue
      if (!relationInScope(rel, entryMap, nodeMap, nowMs)) {
        superseded.push({ id: rel.id, reason: '失效端点或不在有效期，不参与现行知识推断' })
        continue
      }
      const explicit = explicitEvidence(rel)
      if (explicit.ok) {
        rel.status = 'confirmed'
        rel.confidence = Math.max(Number(rel.confidence) || 0, 0.9)
        rel.evidenceDetails = explicit.evidenceDetails
        rel.autoConfirmedAt = at
        rel.autoConfirmedBy = 'rules'
        rel.autoConfirmReason = explicit.reason
        rel.updatedAt = at
        db.putRelation(rel)
        const titles = relationTitles(rel, entryMap, nodeMap)
        autoConfirmed.push({ id: rel.id, relationType: rel.relationType, sourceId: titles.sourceId, targetId: titles.targetId, sourceTitle: titles.sourceTitle, targetTitle: titles.targetTitle, reason: explicit.reason })
        event(db, {
          kind: 'relation_auto_confirmed', at, system: '知识关系', title: (REL_LABEL[rel.relationType] || rel.relationType || '关系') + '：' + titles.sourceTitle + ' → ' + titles.targetTitle,
          summary: explicit.reason, refType: 'relation', refId: rel.id,
          detail: { relationId: rel.id, relationType: rel.relationType, evidenceTypes: explicit.types, evidenceDetails: explicit.evidenceDetails }, source: 'organization'
        })
        changed = true
        continue
      }
      if (rel.reopenedAt === at) {
        // 重开后的建议记录事件
        event(db, {
          kind: 'relation_reopened', at, system: '知识关系', title: '关系建议出现新证据',
          summary: '已否决关系因新增证据重新进入建议组，仍需人工处理。', refType: 'relation', refId: rel.id,
          detail: { relationId: rel.id }, source: 'organization'
        })
      }
      pending.push(rel)
    }

    const humanReview = []
    const groupsMap = new Map()
    for (const rel of pending) {
      const summary = summarizeRelation(rel, entryMap, nodeMap)
      if (summary.humanReview) {
        humanReview.push({
          ...summary,
          reviewReason: /conflicts_with/.test(rel.relationType || '') ? '重要规则冲突' : /supersedes/.test(rel.relationType || '') ? '新旧设计口径替代' : /depends_on/.test(rel.relationType || '') ? '关键系统依赖变化' : '涉及付费、经济或核心玩法的重要设计变化',
          note: rel.importantReason || rel.description || ''
        })
      }
      if (!groupsMap.has(summary.themeKey)) {
        groupsMap.set(summary.themeKey, {
          id: 'relgrp_' + hash(spaceId + '|' + summary.themeKey).slice(0, 12), key: summary.themeKey, title: summary.theme,
          relationIds: [], relationIdsClear: [], relationIdsAmbiguous: [], count: 0, clearCount: 0, ambiguousCount: 0,
          summary: '', evidenceSummary: '', priority: 'low', humanReview: false, _humanCount: 0, _evidence: []
        })
      }
      const g = groupsMap.get(summary.themeKey)
      g.relationIds.push(rel.id)
      if (summary.clear) { g.relationIdsClear.push(rel.id); g.clearCount += 1 } else { g.relationIdsAmbiguous.push(rel.id); g.ambiguousCount += 1 }
      g.count += 1
      if (summary.humanReview) { g.humanReview = true; g._humanCount += 1 }
      if (summary.evidenceSummary) g._evidence.push(summary.evidenceSummary)
      if (summary.description) g._evidence.push(summary.description)
    }
    const groups = Array.from(groupsMap.values()).map((g) => {
      const evidence = unique(g._evidence).slice(0, 4).join('；')
      const priority = g.humanReview || g.ambiguousCount >= 3 ? 'high' : (g.count >= 3 || g.clearCount >= 2 ? 'medium' : 'low')
      return {
        id: g.id, key: g.key, title: g.title, relationIds: g.relationIds, relationIdsClear: g.relationIdsClear, relationIdsAmbiguous: g.relationIdsAmbiguous,
        count: g.count, clearCount: g.clearCount, ambiguousCount: g.ambiguousCount,
        summary: '检测到 ' + g.count + ' 条可能关系，归属主题「' + g.title + '」：其中 ' + g.clearCount + ' 条有可读依据，' + g.ambiguousCount + ' 条存在歧义' + (g.humanReview ? '，' + g._humanCount + ' 条涉及关键变更需人工处理' : '') + '。',
        evidenceSummary: evidence || '暂无额外证据说明',
        priority, humanReview: g.humanReview
      }
    }).sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.priority] - { high: 0, medium: 1, low: 2 }[b.priority]) || b.count - a.count || a.id.localeCompare(b.id))

    const stats = {
      totalRelations: currentRelations.length,
      pending: pending.length,
      autoConfirmed: autoConfirmed.length,
      humanReview: humanReview.length,
      groups: groups.length,
      deduped: deduped.length,
      reopened: reopened.length,
      superseded: superseded.length,
      confirmedTotal: currentRelations.filter((r) => r.status === 'confirmed').length,
      suggestedTotal: currentRelations.filter((r) => r.status === 'suggested').length,
      rejectedTotal: currentRelations.filter((r) => r.status === 'rejected').length
    }
    const report = {
      id: 'last', at, spaceId, stats, groups, humanReview: humanReview.slice(0, 100), autoConfirmed, deduped, superseded, reopened
    }
    db.putArtifact('relations.report', { id: 'last', ...report })
    if (changed || reopened.length) {
      event(db, {
        kind: 'relations_curated', at, system: '知识关系', title: '自动整理知识关系',
        summary: '自动确认 ' + autoConfirmed.length + ' 条显式关系，合并 ' + deduped.length + ' 条重复关系，' + groups.length + ' 组待审建议，' + humanReview.length + ' 条需人工处理。',
        refType: 'relations', refId: 'report', detail: stats, source: 'organization'
      })
    }
    return report
  })
}

/** 批量确认/拒绝同主题关系。拒绝时记录证据指纹，无新证据不会再次出现。 */
export function decideRelationGroup(store, spaceId, { relationIds, relationId, groupId, decision, note, now } = {}) {
  const db = store.spaceDb(spaceId)
  const at = nowIso(now)
  const confirm = ['confirm', 'confirmed', 'accept', 'accepted', 'yes', 'confirm_group'].includes(String(decision || '').toLowerCase())
  const reject = ['reject', 'rejected', 'no', 'reject_group', 'ignore'].includes(String(decision || '').toLowerCase())
  if (!confirm && !reject) throw new Error('decision must be confirm or reject')
  let ids = unique(Array.isArray(relationIds) ? relationIds : (relationId ? [relationId] : []))
  if (!ids.length && groupId) {
    const report = db.getArtifact('relations.report', 'last')
    const group = report && report.groups ? report.groups.find((g) => g.id === groupId || g.key === groupId) : null
    if (!group) throw new Error('relation group not found: ' + groupId)
    ids = group.relationIds.slice()
  }
  if (!ids.length) throw new Error('relationIds or groupId is required')
  return db.transaction(() => {
    const byId = new Map(db.listRelations().map((r) => [r.id, r]))
    const updated = []
    const missing = []
    for (const id of ids) {
      const rel = byId.get(id)
      if (!rel) { missing.push(id); continue }
      const next = clone(rel)
      next.status = confirm ? 'confirmed' : 'rejected'
      next.decidedAt = at
      next.updatedAt = at
      next.decidedBy = 'user'
      next.decisionNote = String(note || '').slice(0, 500)
      if (confirm) {
        next.validTo = ''
        next.confirmedAt = at
        // 用户直接批量确认，作为可复核的人工确认依据留痕。
        const details = relationEvidenceDetails(next)
        if (!details.some((d) => d.type === 'user_confirmation' && d.verified === true)) details.push({ type: 'user_confirmation', text: note || '用户在关系分组中批量确认', verified: true })
        next.evidenceDetails = details
        next.decidedEvidenceHash = evidenceHash(next)
      } else {
        next.validTo = at
        next.decidedEvidenceHash = evidenceHash(next)
      }
      db.putRelation(next)
      updated.push(next)
      const titles = relationTitles(next, new Map(currentEntries(db, Date.parse(at)).map((e) => [e.id, e])), new Map(db.listNodes().map((n) => [n.id, n])))
      event(db, {
        kind: confirm ? 'relation_confirmed' : 'relation_rejected', at, system: '知识关系',
        title: (confirm ? '确认关系：' : '否决关系：') + titles.sourceTitle + ' → ' + titles.targetTitle,
        summary: confirm ? '用户批量确认关系' + (note ? '：' + note : '') : '用户否决关系；无新增证据时不再重复出现' + (note ? '：' + note : ''),
        refType: 'relation', refId: next.id,
        detail: { relationId: next.id, relationType: next.relationType, decision: next.status, note: note || '' }, source: 'organization'
      })
    }
    const decided = new Set(updated.map((r) => r.id))
    refreshReportAfterDecision(db, decided, at)
    return { ok: true, decision: confirm ? 'confirmed' : 'rejected', decided: updated.length, ids: updated.map((r) => r.id), missing, relations: updated }
  })
}

/** 解释一条关系的建立原因与证据等级。 */
export function explainRelation(store, spaceId, relationId) {
  const db = store.spaceDb(spaceId)
  const rel = db.listRelations().find((r) => r.id === String(relationId || ''))
  if (!rel) throw new Error('relation not found: ' + (relationId || ''))
  const explicit = explicitEvidence(rel)
  const evidence = explicit.evidenceDetails.map((d) => ({
    type: d.type || 'evidence', text: String(d.text || d.reason || d.path || d.locator || JSON.stringify(d)).slice(0, 800), verified: d.verified === true
  }))
  if (!evidence.length) {
    for (const ref of normalizedVerifiedReferences(rel)) evidence.push({ type: ref.type, text: ref.text, verified: ref.verified !== false })
  }
  if (!evidence.length && (rel.evidence || rel.evidenceText || rel.description)) {
    evidence.push({ type: 'description', text: String(rel.evidence || rel.evidenceText || rel.description).slice(0, 800), verified: false })
  }
  const classification = isUserDirect(rel) ? 'user' : explicit.ok ? 'explicit' : 'inferred'
  const reason = classification === 'user'
    ? '用户直接建立的关系，建立原因由用户操作提供。'
    : classification === 'explicit'
      ? '存在可复核的显式证据（' + explicit.types.join('、') + '），满足自动确认条件。'
      : evidence.length
        ? '只有主题相似/AI 推断或未验证描述，未达到自动确认门槛；仅用于探索参考。'
        : '没有记录建立原因，也没有可复核证据；不应作为已确认事实使用。'
  return {
    relation: clone(rel),
    evidence,
    classification,
    confirmed: rel.status === 'confirmed',
    reason
  }
}

// ---------------------------------------------------------------------------
// P1-06 分诊减负
// ---------------------------------------------------------------------------

function themeOfEntry(entry) {
  const tag = meaningfulTags(entry?.tags || [])[0]
  if (tag) return tag
  const dom = (entry?.domains || [])[0]
  return dom ? domainLabel(dom) : '未归类'
}

function themeOfNode(node, nodeMap, entryMap) {
  const tag = meaningfulTags(node?.tags || []).find((t) => !['集合', '标签分组', '拆分'].includes(t))
  if (tag) return tag
  const parent = node?.parentNodeId ? nodeMap.get(node.parentNodeId) : null
  if (parent) return parent.title
  const first = (node?.relatedMemoryIds || []).map((id) => entryMap.get(id)).find(Boolean)
  return first ? themeOfEntry(first) : '未归类'
}

function mergeTriageItems(rawItems, category) {
  const map = new Map()
  for (const raw of rawItems) {
    const key = raw.kind + '|' + raw.mergeKey
    if (!map.has(key)) {
      map.set(key, {
        id: 'tri_' + hash(key).slice(0, 12), kind: raw.kind, title: raw.title, baseTitle: raw.baseTitle || raw.title,
        summaries: [raw.summary].filter(Boolean), ids: unique(raw.ids || []), memoryIds: unique(raw.memoryIds || []),
        nodeIds: unique(raw.nodeIds || []), theme: raw.theme || '', action: raw.action || '', priority: Number(raw.priority) || 0,
        count: 0, _rawIdCount: unique(raw.ids || []).length
      })
    } else {
      const item = map.get(key)
      item.summaries.push(raw.summary)
      item.ids = unique([...item.ids, ...(raw.ids || [])])
      item.memoryIds = unique([...item.memoryIds, ...(raw.memoryIds || [])])
      item.nodeIds = unique([...item.nodeIds, ...(raw.nodeIds || [])])
      item.priority = Math.max(item.priority, Number(raw.priority) || 0)
    }
  }
  return Array.from(map.values()).map((item) => {
    const count = item.ids.length
    const uniqueSummaries = unique(item.summaries)
    let title = item.title
    if (count > 1) {
      const base = item.baseTitle.replace(/：.*$/, '').replace(/（\d+ 项）$/, '')
      title = base + '（' + count + ' 项）'
    }
    return {
      id: item.id, kind: item.kind, title, summary: uniqueSummaries.slice(0, 3).join('；').slice(0, 600),
      count, ids: item.ids, memoryIds: item.memoryIds, nodeIds: item.nodeIds, theme: item.theme, action: item.action,
      priority: item.priority, category
    }
  }).sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))
}

/**
 * P1-06：三级分诊。关键冲突/受保护规则变更进入 must（不占普通 3 条限额）；
 * 重要新决策、有歧义归类进入 suggested；去重/归类/索引/证据补充进入 background。
 * 同一主题合并，dailyRecommendations 最多 3 个普通事项。
 */
export function triageOverview(store, spaceId, { now } = {}) {
  const db = store.spaceDb(spaceId)
  const at = nowIso(now)
  const nowMs = Date.parse(at)
  const entries = currentEntries(db, nowMs)
  const activeMap = new Map(entries.map((e) => [e.id, e]))
  const allNodes = db.listNodes()
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]))
  const mustRaw = []
  const suggestedRaw = []
  const backgroundRaw = []

  // 1) 受保护规则变更：待处理提案 + active protected 记忆
  const pendingProposals = db.listRecords('proposals').filter((p) => p && (!p.status || ['pending', 'suggested', 'open', 'review', 'needs_review'].includes(String(p.status).toLowerCase())))
  for (const p of pendingProposals) {
    const target = activeMap.get(p.memoryId || p.targetId || p.entryId)
    if (!target || target.protectionLevel !== 'protected') continue
    const theme = themeOfEntry(target)
    mustRaw.push({
      kind: 'protected_change', mergeKey: 'protected:' + target.id, baseTitle: '受保护约定待确认修改：' + theme,
      title: '受保护约定待确认修改：' + target.title,
      summary: p.reason || p.suggestionReason || ('提案「' + (p.title || p.id) + '」试图修改受保护约定「' + target.title + '」'),
      ids: [p.id], memoryIds: [target.id], theme, action: 'review_proposal', priority: 100
    })
  }

  // 2) 已确认冲突（只取现行端点）
  for (const rel of db.listRelations({ status: 'confirmed' })) {
    if (rel.relationType !== 'conflicts_with' || !timeBigger(rel.validTo, nowMs) || !timeNotAfter(rel.validFrom, nowMs)) continue
    const { sourceType, sourceId, targetType, targetId } = relationEndpoints(rel)
    const src = sourceType === 'memory' ? activeMap.get(sourceId) : sourceType === 'node' && effectiveNode(nodeMap.get(sourceId)) ? nodeMap.get(sourceId) : null
    const dst = targetType === 'memory' ? activeMap.get(targetId) : targetType === 'node' && effectiveNode(nodeMap.get(targetId)) ? nodeMap.get(targetId) : null
    if (!src || !dst) continue
    const theme = themeOfEntry(src.nodeType ? dst : src)
    mustRaw.push({
      kind: 'conflict', mergeKey: 'conflict:' + theme, baseTitle: '知识冲突：' + theme,
      title: '知识冲突：' + src.title + ' ↔ ' + dst.title,
      summary: rel.description || rel.evidence || '两条现行知识被标记为冲突，需要确认以哪一条为准。',
      ids: [rel.id], memoryIds: [sourceType === 'memory' ? sourceId : '', targetType === 'memory' ? targetId : ''].filter(Boolean),
      theme, action: 'inspect_conflict', priority: 95
    })
  }

  // 3) 重要新决策（最近 7 天）
  const recentThreshold = nowMs - 7 * 24 * 60 * 60 * 1000
  for (const e of entries) {
    if (e.type !== 'decision') continue
    const important = Number(e.importance) >= 0.6 || Number(e.confidence) >= 0.85 || (e.protectionLevel && e.protectionLevel !== 'normal')
    if (!important) continue
    const stamp = Math.max(Date.parse(e.createdAt || 0) || 0, Date.parse(e.updatedAt || 0) || 0)
    if (stamp && stamp < recentThreshold) continue
    const theme = themeOfEntry(e)
    suggestedRaw.push({
      kind: 'new_decision', mergeKey: 'decision:' + theme, baseTitle: theme + ' · 重要新决策',
      title: theme + ' · 重要新决策：' + e.title, summary: e.brief || e.title,
      ids: [e.id], memoryIds: [e.id], theme, action: 'review_entry', priority: 75
    })
  }

  // 4) 有歧义的结构归类（标签型/低置信推断节点）
  const inferredNodes = allNodes.filter((n) => effectiveNode(n) && structureStateOf(n) === 'inferred')
  for (const n of inferredNodes) {
    if (!(n.ambiguous === true || Number(n.confidence) < 0.66)) continue
    const theme = themeOfNode(n, nodeMap, activeMap)
    suggestedRaw.push({
      kind: 'classification', mergeKey: 'classification:' + theme, baseTitle: '结构归类待确认：' + theme,
      title: '结构归类待确认：' + n.title,
      summary: (n.evidence && n.evidence[0] && n.evidence[0].reason) || ('推断节点「' + n.title + '」置信度 ' + Math.round(Number(n.confidence || 0) * 100) + '%，需要确认是否保留'),
      ids: [n.id], nodeIds: [n.id], memoryIds: (n.relatedMemoryIds || []).slice(0, 20), theme, action: 'review_structure', priority: 68
    })
  }

  // 5) 无法归类的知识（有依据但证据不足/零散），按主题聚合
  const overview = organizationOverview(store, spaceId)
  for (const u of overview.unclassified || []) {
    const entry = activeMap.get(u.id)
    if (!entry) continue
    const theme = themeOfEntry(entry)
    suggestedRaw.push({
      kind: 'unclassified', mergeKey: 'unclassified:' + theme, baseTitle: '未归类知识：' + theme,
      title: '未归类知识：' + entry.title, summary: u.reason,
      ids: [entry.id], memoryIds: [entry.id], theme, action: 'review_unclassified', priority: 50
    })
  }

  // 6) 后台处理：普通推断结构、重复标题、证据补充、索引异常
  const normalInferred = inferredNodes.filter((n) => !(n.ambiguous === true || Number(n.confidence) < 0.66))
  if (normalInferred.length) {
    backgroundRaw.push({
      kind: 'classification_batch', mergeKey: 'background:classification', baseTitle: '普通自动归类可后台确认',
      title: '普通自动归类可后台确认', summary: normalInferred.slice(0, 3).map((n) => n.title).join('、') + (normalInferred.length > 3 ? ' 等' : ''),
      ids: normalInferred.map((n) => n.id), nodeIds: normalInferred.map((n) => n.id), theme: '项目结构', action: 'accept_structure', priority: 36
    })
  }
  const byTitle = new Map()
  for (const e of entries) {
    const key = normTitle(e.title)
    if (!key) continue
    if (!byTitle.has(key)) byTitle.set(key, [])
    byTitle.get(key).push(e)
  }
  for (const list of byTitle.values()) {
    if (list.length < 2) continue
    backgroundRaw.push({
      kind: 'duplicate', mergeKey: 'duplicate:' + normTitle(list[0].title), baseTitle: '可能重复：' + list[0].title,
      title: '可能重复：' + list[0].title, summary: list.slice(0, 3).map((e) => e.title).join('；'),
      ids: list.map((e) => e.id), memoryIds: list.map((e) => e.id), theme: themeOfEntry(list[0]), action: 'review_duplicate', priority: 32
    })
  }
  const evidenceGaps = entries.filter((e) => !(Array.isArray(e.evidence) && e.evidence.length) && !(Number(e.evidenceCount) > 0))
  if (evidenceGaps.length) {
    backgroundRaw.push({
      kind: 'evidence', mergeKey: 'background:evidence', baseTitle: '后台证据补充',
      title: '后台证据补充', summary: evidenceGaps.length + ' 条已生效知识缺少原始证据，建议后台补齐，不影响当前使用。',
      ids: evidenceGaps.map((e) => e.id), memoryIds: evidenceGaps.map((e) => e.id), theme: '证据质量', action: 'supplement_evidence', priority: 22
    })
  }
  const badDocs = db.listDocuments().filter((d) => ['error', 'missing'].includes(d.status) || d.parse_error)
  const failedJobs = db.listJobs().filter((j) => ['failed', 'paused_budget'].includes(j.status))
  if (badDocs.length || failedJobs.length) {
    backgroundRaw.push({
      kind: 'index', mergeKey: 'background:index', baseTitle: '后台索引维护',
      title: '后台索引维护', summary: '发现 ' + badDocs.length + ' 个来源文件异常、' + failedJobs.length + ' 个学习任务待恢复；可后台重试，不打断当前工作。',
      ids: [...badDocs.map((d) => d.id), ...failedJobs.map((j) => j.id)], theme: '学习索引', action: 'retry_learning', priority: 24
    })
  }

  const must = mergeTriageItems(mustRaw, 'must')
  const suggested = mergeTriageItems(suggestedRaw, 'suggested')
  const background = mergeTriageItems(backgroundRaw, 'background')
  const dailyRecommendations = [...suggested, ...background]
    .sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id)).slice(0, 3)
  const keyConflicts = must.filter((m) => m.kind === 'conflict')
  return { spaceId, generatedAt: at, must, suggested, background, dailyRecommendations, keyConflicts }
}
