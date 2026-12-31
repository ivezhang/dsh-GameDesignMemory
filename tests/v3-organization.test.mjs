import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openV3Store } from '../lib/v3/storage.js'
import {
  buildProjectStructure, organizationOverview, applyOrganizationAction,
  curateRelations, decideRelationGroup, explainRelation, triageOverview
} from '../lib/v3/organization.js'

async function tempStore(tag) {
  const dir = await mkdtemp(path.join(tmpdir(), 'zhiwei-org-' + tag + '-'))
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo 测试项目', kind: 'project' })
  return { store, dir }
}

function entry(id, title, over = {}) {
  const now = over.createdAt || new Date().toISOString()
  return {
    id, title, brief: over.brief || title, content: over.content || title, deep: '', type: over.type || 'rule',
    domains: over.domains || [], tags: over.tags || [], status: over.status || 'active', scope: 'project', projectId: 'n2',
    protectionLevel: over.protectionLevel || 'normal', confidence: over.confidence === undefined ? 0.9 : over.confidence,
    importance: over.importance === undefined ? 0.5 : over.importance,
    pinned: false, createdAt: now, updatedAt: over.updatedAt || now, validFrom: over.validFrom || now, validTo: over.validTo || '',
    supersedes: over.supersedes || '', supersededBy: over.supersededBy || '',
    evidence: over.evidence === undefined ? [{ id: 'ev_' + id, content: title, evidenceType: 'statement', createdAt: now }] : over.evidence,
    nodeIds: over.nodeIds || [], versions: [], history: []
  }
}

function node(id, title, over = {}) {
  const now = over.createdAt || new Date().toISOString()
  return {
    id, title, description: over.description || title, nodeType: over.nodeType || 'system', scope: 'project', projectId: 'n2',
    parentNodeId: over.parentNodeId || '', aliases: [], tags: over.tags || [], attributes: [], steps: [],
    status: over.status || 'active', structureState: over.structureState, origin: over.origin || 'user',
    relatedMemoryIds: over.relatedMemoryIds || [], sourceMemoryIds: over.relatedMemoryIds || [], autoKey: over.autoKey || '',
    locked: Boolean(over.locked), manualTitle: Boolean(over.manualTitle), manualParent: Boolean(over.manualParent), manualMembers: Boolean(over.manualMembers),
    confidence: over.confidence === undefined ? 0.9 : over.confidence, importance: 0.5, protectionLevel: 'normal', ambiguous: Boolean(over.ambiguous),
    evidence: over.evidence || [], createdAt: now, updatedAt: now, versions: [], currentVersion: 1
  }
}

test('P0-01 structure: evidence-gated inferred systems, coverage, idempotent rebuild, manual protection', async () => {
  const { store } = await tempStore('structure')
  const db = store.spaceDb('n2')
  db.putNode(node('proj', 'Demo · 测试项目', { nodeType: 'project', origin: 'legacy' }))
  db.putNode(node('mn_manual', '人工整理', { origin: 'manual', relatedMemoryIds: ['c5'] }))
  const list = [
    entry('c1', '战斗-连招一', { domains: ['combat'], tags: ['连招', '共享机制'] }),
    entry('c2', '战斗-连招二', { domains: ['combat'], tags: ['连招'] }),
    entry('c3', '战斗-受击帧', { domains: ['combat'], tags: ['帧数据'] }),
    entry('c4', '战斗-伤害公式', { domains: ['combat'] }),
    entry('c5', '战斗-人工挂接', { domains: ['combat'], nodeIds: ['mn_manual'] }),
    entry('g1', '养成-升星一', { domains: ['growth'], tags: ['升星', '共享机制'] }),
    entry('g2', '养成-升星二', { domains: ['growth'], tags: ['升星'] }),
    entry('g3', '养成-技能升级', { domains: ['growth'] }),
    entry('e1', '经济-抽卡保底一', { domains: ['economy'], tags: ['保底', '共享机制'] }),
    entry('e2', '经济-抽卡保底二', { domains: ['economy'], tags: ['保底'] }),
    entry('e3', '经济-商店定价', { domains: ['economy'] }),
    entry('ev1', '活动-周末一', { domains: ['event'], tags: ['活动'] }),
    entry('ev2', '活动-周末二', { domains: ['event'], tags: ['活动'] }),
    entry('u1', '完全孤立的知识', { domains: [], tags: [] }),
    entry('u2', '单条冷门知识', { domains: [], tags: ['冷门标签'] })
  ]
  for (const e of list) db.putEntry(e)
  db.putRecord('collections', { id: 'colA', name: '示例系统养成', projectId: 'n2', status: 'confirmed', memberIds: ['g1', 'g2'], createdAt: new Date().toISOString() })
  db.putRecord('collections', { id: 'colB', name: '经济专题', projectId: 'n2', status: 'confirmed', memberIds: ['e1', 'e2'], createdAt: new Date().toISOString() })
  db.putRecord('collections', { id: 'colSingle', name: '孤例', projectId: 'n2', status: 'confirmed', memberIds: ['u2'], createdAt: new Date().toISOString() })

  const first = buildProjectStructure(store, 'n2', { now: '2026-12-31T10:00:00.000Z' })
  assert.equal(first.stats.domainSystems, 4)
  assert.equal(first.stats.collectionSystems, 2)
  assert.equal(first.stats.tagSystems, 1)
  assert.ok(first.created.length >= 7)
  assert.equal(first.coverage.total, 15)
  assert.equal(first.coverage.classified, 13)
  assert.equal(first.coverage.withBasis, 14)
  assert.equal(first.coverage.meetsTarget, true)
  assert.ok(first.coverage.ratio >= 0.8)
  // 没有 social 证据，不能虚构社交系统
  assert.equal(db.listNodes().some((n) => n.title.includes('社交')), false)
  // 手工节点保留，不被覆盖、不重复
  const manual = db.listNodes().find((n) => n.id === 'mn_manual')
  assert.deepEqual(manual.relatedMemoryIds, ['c5'])
  assert.equal(db.listNodes().filter((n) => n.title === '人工整理').length, 1)
  // 推断系统：状态、证据、成员
  const combat = db.listNodes().find((n) => n.autoKey === 'domain:combat')
  assert.equal(combat.status, 'inferred')
  assert.equal(combat.structureState, 'inferred')
  assert.equal(combat.origin, 'auto')
  assert.deepEqual(new Set(combat.relatedMemoryIds), new Set(['c1', 'c2', 'c3', 'c4', 'c5']))
  assert.ok(combat.evidence.length >= 2)
  assert.ok(combat.evidence.some((e) => e.type === 'domain_cluster' && e.verified))
  assert.ok(combat.versions.length >= 1 && combat.versions[0].reason)
  assert.equal(combat.parentNodeId, 'proj')
  // 集合子系统挂到多数领域系统下
  const colA = db.listNodes().find((n) => n.autoKey === 'collection:colA')
  assert.equal(colA.nodeType, 'subsystem')
  assert.equal(colA.parentNodeId, db.listNodes().find((n) => n.autoKey === 'domain:growth').id)
  // 推断归属不改写 entry.nodeIds
  assert.deepEqual(db.getEntry('c1').nodeIds, [])
  assert.deepEqual(db.getEntry('c5').nodeIds, ['mn_manual'])
  // 未归类与虚拟临时分组
  assert.deepEqual(new Set(first.unclassified.map((u) => u.id)), new Set(['u1', 'u2']))
  assert.ok(first.temporaryGroups.some((g) => g.key === 'collection:colSingle' && g.virtual))
  assert.equal(db.listNodes().some((n) => n.title === '孤例'), false)
  assert.ok(db.listKnowledgeEvents({ kind: 'structure_built' }).length >= 1)

  // 重跑幂等，不产生重复节点，也不占用 undo 栈
  const overview1 = organizationOverview(store, 'n2')
  const undoBefore = overview1.undoCount
  const second = buildProjectStructure(store, 'n2', { now: '2026-12-31T11:00:00.000Z' })
  assert.equal(second.stats.created, 0)
  assert.equal(second.stats.updated, 0)
  assert.equal(second.stats.archived, 0)
  const overview2 = organizationOverview(store, 'n2')
  assert.equal(overview2.nodes.length, overview1.nodes.length)
  assert.equal(overview2.undoCount, undoBefore)
  assert.equal(overview2.nodes.find((n) => n.id === combat.id).updatedAt, combat.updatedAt)

  // 人工改名 / 移动 / 锁定 / 手工成员
  const growth = db.listNodes().find((n) => n.autoKey === 'domain:growth')
  let res = applyOrganizationAction(store, 'n2', { action: 'rename', nodeId: growth.id, title: '自定义成长系统', reason: '测试改名' })
  assert.equal(res.node.manualTitle, true)
  assert.equal(res.node.title, '自定义成长系统')
  const colAId = colA.id
  res = applyOrganizationAction(store, 'n2', { action: 'move', nodeId: colAId, parentNodeId: 'mn_manual', reason: '手工移动' })
  assert.equal(res.node.manualParent, true)
  assert.equal(res.node.parentNodeId, 'mn_manual')
  res = applyOrganizationAction(store, 'n2', { action: 'lock', nodeId: combat.id, locked: true })
  assert.equal(res.node.locked, true)
  res = applyOrganizationAction(store, 'n2', { action: 'linkEntries', nodeId: growth.id, entryIds: ['u1'] })
  assert.ok(res.node.relatedMemoryIds.includes('u1'))
  assert.ok(db.getEntry('u1').nodeIds.includes(growth.id))
  assert.equal(res.node.manualMembers, true)

  // 新增数据后重建：不覆盖人工设置、不把新数据强行塞回手工维护的成员
  db.putEntry(entry('c6', '战斗-新规则', { domains: ['combat'] }))
  db.putEntry(entry('g4', '养成-新规则', { domains: ['growth'], tags: ['升星'] }))
  const third = buildProjectStructure(store, 'n2', { now: '2026-12-31T12:00:00.000Z' })
  const nodes3 = db.listNodes()
  const growth3 = nodes3.find((n) => n.id === growth.id)
  assert.equal(growth3.title, '自定义成长系统')
  assert.equal(growth3.manualTitle, true)
  assert.deepEqual(new Set(growth3.relatedMemoryIds), new Set([...growth.relatedMemoryIds, 'u1']))
  assert.equal(growth3.relatedMemoryIds.includes('g4'), false, '手工成员节点不应被自动塞回新条目')
  assert.equal(nodes3.find((n) => n.id === colAId).parentNodeId, 'mn_manual')
  assert.equal(nodes3.find((n) => n.id === combat.id).locked, true)
  assert.deepEqual(new Set(nodes3.find((n) => n.id === combat.id).relatedMemoryIds), new Set(['c1', 'c2', 'c3', 'c4', 'c5']), '锁定节点成员不被自动改动')
  assert.ok(third.stats.unchanged >= 1)

  // acceptAll：所有仍为推断的自动节点转已确认
  res = applyOrganizationAction(store, 'n2', { action: 'acceptAll' })
  assert.ok(res.accepted.length >= 1)
  const acceptedCombat = db.listNodes().find((n) => n.id === combat.id)
  assert.equal(acceptedCombat.status, 'active')
  assert.equal(acceptedCombat.structureState, 'confirmed')

  // merge → 成员/子节点迁移、源节点归档 → undo 恢复
  const targetId = growth.id
  const sourceId = colAId
  res = applyOrganizationAction(store, 'n2', { action: 'merge', sourceId, targetId, reason: '测试合并' })
  assert.equal(res.source.mergedIntoId, targetId)
  assert.equal(res.source.status, 'archived')
  const mergedTarget = db.listNodes().find((n) => n.id === targetId)
  assert.ok(mergedTarget.relatedMemoryIds.includes('g1') && mergedTarget.relatedMemoryIds.includes('u1'))
  assert.equal(db.listNodes().find((n) => n.id === sourceId).status, 'archived')
  res = applyOrganizationAction(store, 'n2', { action: 'undoLast' })
  assert.ok(res.ok && res.undone)
  const restoredSource = db.listNodes().find((n) => n.id === sourceId)
  assert.equal(restoredSource.status, 'active')
  assert.equal(restoredSource.mergedIntoId || '', '')
  assert.equal(db.listNodes().find((n) => n.id === targetId).relatedMemoryIds.includes('u1'), true)

  // split → 新节点为已确认，记忆挂接迁移；undo 恢复
  const beforeSplit = db.listNodes().find((n) => n.id === targetId)
  const splitIds = ['g2', 'g3']
  res = applyOrganizationAction(store, 'n2', { action: 'split', nodeId: targetId, entryIds: splitIds, title: '主机体培养', reason: '测试拆分' })
  assert.equal(res.node.status, 'active')
  assert.equal(res.node.structureState, 'confirmed')
  assert.deepEqual(new Set(res.node.relatedMemoryIds), new Set(splitIds))
  assert.deepEqual(new Set(db.getEntry('g2').nodeIds), new Set([res.newId]))
  assert.equal(db.listNodes().find((n) => n.id === targetId).relatedMemoryIds.includes('g2'), false)
  res = applyOrganizationAction(store, 'n2', { action: 'undoLast' })
  assert.ok(res.ok)
  const restoredTarget = db.listNodes().find((n) => n.id === targetId)
  assert.deepEqual(new Set(restoredTarget.relatedMemoryIds), new Set(beforeSplit.relatedMemoryIds))
  assert.equal(db.listNodes().some((n) => n.title === '主机体培养'), false)
  store.close()
})

test('P0-01 manual same-title node is not duplicated and unsupported auto node is archived', async () => {
  const { store } = await tempStore('manual-collision')
  const db = store.spaceDb('n2')
  db.putNode(node('manual_combat', '战斗系统', { origin: 'manual', relatedMemoryIds: ['a'] }))
  for (const e of [
    entry('a', '战斗 A', { domains: ['combat'], nodeIds: ['manual_combat'] }),
    entry('b', '战斗 B', { domains: ['combat'] }),
    entry('c', '活动 A', { domains: ['event'] }),
    entry('d', '活动 B', { domains: ['event'] })
  ]) db.putEntry(e)
  let run = buildProjectStructure(store, 'n2', { now: '2026-12-31T10:00:00.000Z' })
  const combatNodes = db.listNodes().filter((n) => n.title === '战斗系统')
  assert.equal(combatNodes.length, 1)
  assert.equal(combatNodes[0].id, 'manual_combat')
  assert.deepEqual(combatNodes[0].relatedMemoryIds, ['a'], '不覆盖手工节点成员')
  assert.equal(run.stats.domainSystems, 1, '只有未被同名手工节点覆盖的活动领域自动建节点')
  assert.equal(run.coverage.classified, 4, '领域证据仍然成立，计入覆盖率')
  // 去掉 event 全部记忆后重建：未确认的自动 event 节点归档
  for (const id of ['c', 'd']) db.deleteEntry(id)
  run = buildProjectStructure(store, 'n2', { now: '2026-12-31T11:00:00.000Z' })
  assert.ok(run.archived.length >= 1)
  assert.equal(db.listNodes().find((n) => n.autoKey === 'domain:event' && !n.mergedIntoId).status, 'archived')
  store.close()
})

test('P0-02 relations: explicit auto-confirm, dedupe, grouping, explain, reject fingerprint and reopen on new evidence', async () => {
  const { store } = await tempStore('relations')
  const db = store.spaceDb('n2')
  const now = '2026-12-31T10:00:00.000Z'
  for (const e of [
    entry('a1', '示例系统保底规则', { domains: ['economy'], tags: ['示例系统', '保底'], evidence: [] }),
    entry('a2', '示例系统升星规则', { domains: ['growth'], tags: ['示例系统', '升星'], evidence: [] }),
    entry('a3', '示例系统付费礼包', { domains: ['monetization'], tags: ['示例系统', '付费'], evidence: [] }),
    entry('a4', '旧版示例系统方案', { domains: ['growth'], tags: ['示例系统', '旧方案'], evidence: [] }),
    entry('b1', '战斗冷却规则', { domains: ['combat'], tags: ['战斗', '冷却'], evidence: [] }),
    entry('b2', '战斗连招规则', { domains: ['combat'], tags: ['战斗', '连招'], evidence: [] })
  ]) db.putEntry(e)

  const rel = (id, s, t, type, status, over = {}) => ({
    id, sourceType: 'memory', sourceId: s, targetType: 'memory', targetId: t, relationType: type, status,
    confidence: over.confidence === undefined ? 0.9 : over.confidence, description: over.description || '',
    evidence: over.evidence || '', evidenceDetails: over.evidenceDetails || [], verifiedReferences: over.verifiedReferences || [],
    origin: over.origin || 'ai', createdBy: over.createdBy || 'ai', createdAt: over.createdAt || now, updatedAt: over.updatedAt || now
  })
  db.putRelation(rel('r_user', 'a1', 'a2', 'references', 'suggested', { origin: 'user', createdBy: 'user', description: '用户直接建立的关系' }))
  db.putRelation(rel('r_fk', 'a1', 'a4', 'references', 'suggested', {
    description: '配置表引用', evidenceDetails: [{ type: 'file_reference', text: 'Config/Weapon.csv#L10 -> Config/Gift.csv', verified: true }]
  }))
  db.putRelation(rel('r_ai1', 'a1', 'a3', 'affects', 'suggested', { description: '共同标签：示例系统；可能影响付费资源价值', confidence: 0.82 }))
  db.putRelation(rel('r_ai2', 'a2', 'a3', 'references', 'suggested', { description: '共同标签：示例系统', evidence: '共同标签：示例系统；同属领域', confidence: 0.93 }))
  db.putRelation(rel('r_ai3', 'b1', 'b2', 'references', 'suggested', { description: '共同标签：战斗', confidence: 0.55 }))
  db.putRelation(rel('r_conflict', 'a1', 'b1', 'conflicts_with', 'suggested', { description: '付费礼包定价与现行战斗规则存在重要冲突', confidence: 0.88 }))
  db.putRelation(rel('r_old', 'a2', 'a4', 'supersedes', 'suggested', { description: '新版替代旧版设计口径', confidence: 0.9 }))
  db.putRelation(rel('r_dup1', 'a2', 'a3', 'affects', 'suggested', { description: '共同标签：示例系统 重复A', confidence: 0.6 }))
  db.putRelation(rel('r_dup2', 'a3', 'a2', 'affects', 'suggested', { description: '共同标签：示例系统 重复B', confidence: 0.6 }))
  db.putRelation(rel('r_bad', 'missing', 'a1', 'references', 'suggested', { description: '指向不存在的现行记忆' }))
  db.putRelation(rel('r_noev', 'b1', 'b2', 'related_to', 'suggested', { description: '', confidence: 0.4 }))

  const report = curateRelations(store, 'n2', { now })
  const all = new Map(db.listRelations().map((r) => [r.id, r]))
  assert.equal(all.get('r_user').status, 'confirmed')
  assert.equal(all.get('r_user').autoConfirmReason.includes('用户直接'), true)
  assert.equal(all.get('r_fk').status, 'confirmed')
  assert.ok(all.get('r_fk').evidenceDetails.some((d) => d.type === 'file_reference' && d.verified === true && d.text.includes('Weapon.csv')))
  assert.equal(report.autoConfirmed.some((x) => x.id === 'r_fk'), true)
  // AI 推断不会被自动确认
  assert.equal(all.get('r_ai2').status, 'suggested')
  assert.equal(all.get('r_ai3').status, 'suggested')
  assert.equal(all.get('r_conflict').status, 'suggested')
  // 重复关系：r_dup1/r_dup2 规范化端点后等价，合并为一条，被合并项保留痕迹
  assert.ok(report.deduped.some((d) => [d.keepId, d.mergedId].includes('r_dup1') && [d.keepId, d.mergedId].includes('r_dup2')))
  const dupStates = [all.get('r_dup1'), all.get('r_dup2')]
  assert.equal(dupStates.filter((r) => r.status === 'suggested').length, 1)
  assert.equal(dupStates.filter((r) => r.status === 'rejected' && r.dedupeMergedInto).length, 1)
  // 失效端点在 superseded 中，不进分组
  assert.ok(report.superseded.some((x) => x.id === 'r_bad'))
  assert.equal(report.groups.some((g) => g.relationIds.includes('r_bad')), false)
  // 人工处理：冲突、替代、涉及付费资源的影响
  assert.ok(report.humanReview.some((h) => h.id === 'r_conflict'))
  assert.ok(report.humanReview.some((h) => h.id === 'r_old'))
  assert.ok(report.humanReview.some((h) => h.id === 'r_ai1'))
  // 同主题聚合：示例系统
  const hunterGroup = report.groups.find((g) => g.title === '示例系统')
  assert.ok(hunterGroup)
  assert.ok(hunterGroup.relationIds.includes('r_ai2'))
  assert.ok(hunterGroup.relationIds.includes('r_conflict'))
  assert.equal(hunterGroup.count, hunterGroup.relationIds.length)
  assert.equal(hunterGroup.clearCount + hunterGroup.ambiguousCount, hunterGroup.count)
  assert.ok(hunterGroup.relationIdsClear.includes('r_ai2'))
  assert.ok(hunterGroup.relationIdsAmbiguous.includes('r_ai3') || hunterGroup.relationIdsAmbiguous.includes('r_dup1'))
  assert.equal(hunterGroup.humanReview, true)
  // artifact 持久化
  const saved = db.getArtifact('relations.report', 'last')
  assert.ok(saved && Array.isArray(saved.groups))
  assert.equal(saved.stats.autoConfirmed, 2)

  // 解释关系：显式 / 用户 / 推断 / 无依据
  let ex = explainRelation(store, 'n2', 'r_fk')
  assert.equal(ex.classification, 'explicit')
  assert.equal(ex.confirmed, true)
  assert.ok(ex.evidence.some((e) => e.type === 'file_reference' && e.verified === true))
  assert.match(ex.reason, /显式证据/)
  ex = explainRelation(store, 'n2', 'r_user')
  assert.equal(ex.classification, 'user')
  assert.ok(ex.evidence.some((e) => e.type === 'user_direct'))
  ex = explainRelation(store, 'n2', 'r_ai2')
  assert.equal(ex.classification, 'inferred')
  assert.equal(ex.confirmed, false)
  ex = explainRelation(store, 'n2', 'r_noev')
  assert.equal(ex.classification, 'inferred')
  assert.equal(ex.evidence.length, 0)
  assert.match(ex.reason, /没有记录建立原因/)

  // 单条拒绝 → 再整理不得出现；无新证据保持 rejected
  let decided = decideRelationGroup(store, 'n2', { relationIds: ['r_ai2'], decision: 'reject', note: '不相关', now: '2026-12-31T10:05:00.000Z' })
  assert.equal(decided.decided, 1)
  let rejected = db.listRelations().find((r) => r.id === 'r_ai2')
  assert.equal(rejected.status, 'rejected')
  assert.ok(rejected.validTo && rejected.decidedAt && rejected.decidedEvidenceHash)
  let again = curateRelations(store, 'n2', { now: '2026-12-31T10:06:00.000Z' })
  assert.equal(again.groups.some((g) => g.relationIds.includes('r_ai2')), false)
  assert.equal(db.listRelations().find((r) => r.id === 'r_ai2').status, 'rejected')

  // 新证据出现后重新进入建议，并能按分组批量确认
  const r = db.listRelations().find((x) => x.id === 'r_ai2')
  r.evidenceDetails = [...(r.evidenceDetails || []), { type: 'topic_similarity', text: '新增：两条规则在最新方案中被明确引用', verified: true }]
  r.updatedAt = '2026-12-31T10:07:00.000Z'
  db.putRelation(r)
  again = curateRelations(store, 'n2', { now: '2026-12-31T10:08:00.000Z' })
  assert.ok(again.reopened.some((x) => x.id === 'r_ai2'))
  assert.equal(db.listRelations().find((x) => x.id === 'r_ai2').status, 'suggested')
  const group = again.groups.find((g) => g.relationIds.includes('r_ai2'))
  assert.ok(group)
  decided = decideRelationGroup(store, 'n2', { groupId: group.id, decision: 'confirm', note: '批量确认同主题关系', now: '2026-12-31T10:09:00.000Z' })
  assert.ok(decided.ids.includes('r_ai2'))
  assert.equal(db.listRelations().find((x) => x.id === 'r_ai2').status, 'confirmed')
  assert.equal(db.listRelations().find((x) => x.id === 'r_ai2').decisionNote, '批量确认同主题关系')
  assert.ok(db.listKnowledgeEvents({ kind: 'relation_auto_confirmed' }).length >= 2)
  assert.ok(db.listKnowledgeEvents({ kind: 'relation_rejected' }).length >= 1)
  store.close()
})

test('P1-06 triage: must vs suggested vs background, theme merge and daily cap 3', async () => {
  const { store } = await tempStore('triage')
  const db = store.spaceDb('n2')
  const now = '2026-12-31T10:00:00.000Z'
  const recent = '2026-12-30T10:00:00.000Z'
  db.putEntry(entry('p', '受保护的协作口径：不得覆盖核心规则', { domains: ['tech'], protectionLevel: 'protected', type: 'convention' }))
  db.putRecord('proposals', { id: 'prp_p1', memoryId: 'p', title: '修改保护约定', proposedContent: 'x', reason: '新对话建议改写', status: 'pending', createdAt: recent })
  db.putRecord('proposals', { id: 'prp_p2', memoryId: 'p', title: '再次修改保护约定', proposedContent: 'y', reason: '另一处冲突', status: 'pending', createdAt: recent })
  // 关键冲突：两条已确认冲突同主题，应合并为一个事项
  db.putEntry(entry('x1', '示例系统保底方案A', { domains: ['economy'], tags: ['示例系统'] }))
  db.putEntry(entry('x2', '示例系统保底方案B', { domains: ['economy'], tags: ['示例系统'] }))
  db.putEntry(entry('y1', '战斗数值方案A', { domains: ['combat'], tags: ['战斗'] }))
  db.putEntry(entry('y2', '战斗数值方案B', { domains: ['combat'], tags: ['战斗'] }))
  db.putRelation({ id: 'cf1', sourceType: 'memory', sourceId: 'x1', targetType: 'memory', targetId: 'x2', relationType: 'conflicts_with', status: 'confirmed', description: '保底计数是否在自然出高稀有度时清零存在冲突' })
  db.putRelation({ id: 'cf2', sourceType: 'memory', sourceId: 'y1', targetType: 'memory', targetId: 'y2', relationType: 'conflicts_with', status: 'confirmed', description: '暴击期望公式口径冲突' })
  // 重要新决策：同主题两条合并
  db.putEntry(entry('d1', '示例系统保底改为 10 抽', { domains: ['economy'], tags: ['示例系统'], type: 'decision', importance: 0.8, createdAt: recent, updatedAt: recent }))
  db.putEntry(entry('d2', '示例系统升星消耗调整', { domains: ['growth'], tags: ['示例系统'], type: 'decision', importance: 0.75, createdAt: recent, updatedAt: recent }))
  // 重要但太旧的新决策不推荐
  db.putEntry(entry('d_old', '很久以前的重要决策', { domains: ['growth'], tags: ['示例系统'], type: 'decision', importance: 0.9, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' }))
  // 歧义推断（标签型低置信）与普通推断
  db.putNode(node('knd_amb', '共享机制', {
    origin: 'auto', autoKey: 'tag:共享机制', status: 'inferred', structureState: 'inferred', confidence: 0.55, ambiguous: true,
    tags: ['共享机制'], relatedMemoryIds: ['d1', 'd2'], evidence: [{ type: 'tag_cluster', reason: '标签「共享机制」同时出现在 2 条现行记忆中' }]
  }))
  db.putNode(node('knd_norm', '战斗系统', {
    origin: 'auto', autoKey: 'domain:combat', status: 'inferred', structureState: 'inferred', confidence: 0.74,
    tags: ['combat'], relatedMemoryIds: ['y1', 'y2'], evidence: [{ type: 'domain_cluster', reason: '领域战斗共 2 条' }]
  }))
  // 重复标题与证据缺口进入后台
  db.putEntry(entry('dup1', '重复的规则标题', { domains: ['tech'], tags: ['技术'], evidence: [] }))
  db.putEntry(entry('dup2', '重复的规则标题', { domains: ['tech'], tags: ['技术'], evidence: [] }))
  db.putEntry(entry('gap1', '缺少原始证据的知识', { domains: ['tech'], tags: ['技术'], evidence: [] }))
  db.putDocument({ id: 'doc_bad', path: 'D:/tmp/bad.csv', relPath: 'bad.csv', ext: '.csv', status: 'error', parseError: 'parse failed' })

  const out = triageOverview(store, 'n2', { now })
  // must：受保护提案合并、关键冲突按主题合并，关键冲突单独提示
  const protectedItem = out.must.find((m) => m.kind === 'protected_change')
  assert.ok(protectedItem)
  assert.equal(protectedItem.count, 2)
  assert.deepEqual(new Set(protectedItem.ids), new Set(['prp_p1', 'prp_p2']))
  assert.ok(out.must.some((m) => m.kind === 'conflict'))
  assert.ok(out.keyConflicts.length >= 1)
  assert.ok(out.keyConflicts.every((k) => k.kind === 'conflict' && k.category === 'must'))
  assert.equal(out.must.every((m) => m.ids.length >= 1 && m.action), true)
  // suggested：重要新决策合并为一项，且旧决策不出现
  const decisions = out.suggested.find((s) => s.kind === 'new_decision')
  assert.ok(decisions)
  assert.equal(decisions.count, 2)
  assert.deepEqual(new Set(decisions.ids), new Set(['d1', 'd2']))
  assert.equal(out.suggested.some((s) => s.kind === 'new_decision' && s.ids.includes('d_old')), false)
  // 歧义归类进入 suggested，普通推断进入 background
  assert.ok(out.suggested.some((s) => s.kind === 'classification' && s.ids.includes('knd_amb')))
  const batch = out.background.find((b) => b.kind === 'classification_batch')
  assert.ok(batch && batch.ids.includes('knd_norm') && !batch.ids.includes('knd_amb'))
  // 后台：重复标题、证据缺口、索引异常
  assert.ok(out.background.some((b) => b.kind === 'duplicate' && b.count === 2))
  assert.ok(out.background.some((b) => b.kind === 'evidence'))
  assert.ok(out.background.some((b) => b.kind === 'index'))
  // 每天最多 3 条普通推荐，不含 must；按优先级排序
  assert.ok(out.dailyRecommendations.length <= 3 && out.dailyRecommendations.length > 0)
  assert.equal(out.dailyRecommendations.every((d) => d.category === 'suggested' || d.category === 'background'), true)
  assert.equal(out.dailyRecommendations.some((d) => d.category === 'must'), false)
  for (let i = 1; i < out.dailyRecommendations.length; i++) assert.ok(out.dailyRecommendations[i - 1].priority >= out.dailyRecommendations[i].priority)
  // 同主题多问题合并：'示例系统' 的重要新决策只有一个处理项
  assert.equal(out.suggested.filter((s) => s.kind === 'new_decision' && s.theme === '示例系统').length, 1)
  store.close()
})

test('P0-01/P0-02 write boundary: linkEntries never mutates relation status and only current space is touched', async () => {
  const { store } = await tempStore('isolation')
  const db = store.spaceDb('n2')
  db.putEntry(entry('a', 'A 战斗规则', { domains: ['combat'] }))
  db.putEntry(entry('b', 'B 战斗规则', { domains: ['combat'] }))
  db.putRelation({ id: 'rel1', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'b', relationType: 'references', status: 'suggested', description: '主题相似' })
  const before = db.listRelations()
  buildProjectStructure(store, 'n2', { now: '2026-12-31T10:00:00.000Z' })
  const auto = db.listNodes().find((n) => n.origin === 'auto')
  applyOrganizationAction(store, 'n2', { action: 'linkEntries', nodeId: auto.id, entryIds: ['a'] })
  applyOrganizationAction(store, 'n2', { action: 'unlinkEntries', nodeId: auto.id, entryIds: ['a'] })
  assert.deepEqual(db.listRelations(), before, 'link/unlink 不应改变任何关系状态或字段')
  // 其他空间的条目和节点不受影响
  store.createSpace({ id: 'other', name: '其他项目', kind: 'project' })
  const other = store.spaceDb('other')
  other.putEntry(entry('o1', '其他项目战斗', { domains: ['combat'], projectId: 'other' }))
  const beforeOther = JSON.stringify(other.listEntries())
  buildProjectStructure(store, 'n2', { now: '2026-12-31T10:01:00.000Z' })
  assert.equal(JSON.stringify(other.listEntries()), beforeOther)
  assert.equal(other.listNodes().length, 0)
  store.close()
})
