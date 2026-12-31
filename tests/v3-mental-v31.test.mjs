import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openV3Store } from '../lib/v3/storage.js'
import {
  ensureMentalModels, refreshMentalModels, updateMentalModel,
  listMentalChanges, mentalModelMarkdown
} from '../lib/v3/mental.js'

const T1 = '2026-12-31T01:00:00.000Z'
const T2 = '2026-12-31T02:00:00.000Z'
const T3 = '2026-12-31T03:00:00.000Z'
const T4 = '2026-12-31T04:00:00.000Z'
const T5 = '2026-12-31T05:00:00.000Z'
const T6 = '2026-12-31T06:00:00.000Z'

async function tempDir(tag) {
  return mkdtemp(path.join(tmpdir(), 'zhiwei-mental-v31-' + tag + '-'))
}

function entry(id, title, over = {}) {
  return {
    id, title, brief: over.brief || title, content: over.content || over.brief || title, deep: '',
    type: over.type || 'rule', domains: over.domains || ['combat'], tags: over.tags || [],
    status: over.status || 'active', scope: 'project', projectId: over.projectId || 'n2',
    protectionLevel: over.protectionLevel || 'normal', confidence: over.confidence === undefined ? 0.9 : over.confidence,
    importance: 0.5, pinned: false, createdAt: over.createdAt || T1, updatedAt: over.updatedAt || T1,
    validFrom: over.validFrom || T1, validTo: over.validTo || '', supersedes: '', supersededBy: over.supersededBy || '',
    source: over.source || { kind: 'manual', label: '用户口述' },
    intake: over.intake === undefined ? { origin: 'manual', basis: 'user-stated', kind: 'durable' } : over.intake,
    evidence: over.evidence || [{ id: 'ev_' + id, content: over.evidenceText || over.brief || title, evidenceType: 'statement' }],
    nodeIds: over.nodeIds || [], ...over
  }
}

function renderWithEditedSection(answer, label, body) {
  const lines = String(answer).split('\n')
  const start = lines.findIndex((line) => line.trim() === '### ' + label)
  assert.ok(start >= 0, 'section exists: ' + label)
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith('### ')) { end = i; break }
  }
  lines.splice(start + 1, end - start - 1, body)
  return lines.join('\n')
}

test('v3.1 mental: incremental sections, epistemic labels, design-vs-implementation, real changes only', async () => {
  const dir = await tempDir('incremental')
  const store = openV3Store({ dataDir: dir })
  try {
    store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
    store.createSpace({ id: 'other', name: '其他项目', kind: 'project' })
    const db = store.spaceDb('n2')
    const otherDb = store.spaceDb('other')
    const nodeId = 'sys_hunter'
    const node = {
      id: nodeId, title: '示例系统', nodeType: 'system', status: 'active', projectId: 'n2',
      relatedMemoryIds: ['e_goal', 'e_gacha', 'e_build', 'e_impl', 'e_code', 'e_assume'],
      createdAt: T1, updatedAt: T1
    }
    db.putNode(node)
    db.putNode({ id: 'sys_shop', title: '礼包商店', nodeType: 'system', status: 'active', projectId: 'n2', relatedMemoryIds: [], createdAt: T1, updatedAt: T1 })
    db.putNode({ id: 'sys_only_design', title: '仅设计系统', nodeType: 'system', status: 'active', projectId: 'n2', createdAt: T1, updatedAt: T1 })
    db.putNode({ id: 'sys_only_impl', title: '仅实现系统', nodeType: 'system', status: 'active', projectId: 'n2', createdAt: T1, updatedAt: T1 })
    const entries = [
      entry('e_goal', '示例系统系统目标', { type: 'decision', brief: '以机体抽取、培养和副本挑战构成长期目标', nodeIds: [nodeId] }),
      entry('e_gacha', '示例系统保底规则', { type: 'rule', brief: '每 80 抽必得核心机体，自然出货会重置计数', nodeIds: [nodeId] }),
      entry('e_build', '机体培养配置表', { type: 'metric', brief: '升星消耗 20 个核心碎片', epistemic: 'config-fact', source: { kind: 'file', label: '主动学习：config/cultivate.csv' }, sourceDocumentId: 'doc_cultivate', sourceDocumentPath: 'config/cultivate.csv', sourceVersion: 'hash-a', intake: { origin: 'auto', basis: 'behavior', kind: 'durable' }, nodeIds: [nodeId] }),
      entry('e_impl', '保底配置实现', { type: 'metric', brief: 'PityCount=80，CountReset=true', epistemic: 'config-fact', source: { kind: 'file', label: '主动学习：config/gacha.csv' }, sourceDocumentId: 'doc_gacha', sourceDocumentPath: 'config/gacha.csv', sourceVersion: 'hash-1', intake: { origin: 'auto', basis: 'behavior', kind: 'durable' }, nodeIds: [nodeId] }),
      entry('e_code', '抽卡实现函数', { type: 'reference', brief: 'DrawCore() 读取 pity 计数并累计抽取次数', epistemic: 'code-fact', source: { kind: 'file', label: '主动学习：GachaService.cs' }, sourceDocumentId: 'doc_code', sourceDocumentPath: 'Scripts/GachaService.cs', sourceVersion: 'code-1', intake: { origin: 'auto', basis: 'behavior', kind: 'durable' }, nodeIds: [nodeId] }),
      entry('e_assume', '示例系统保底继承假设', { type: 'assumption', brief: '假设换期后保底计数继承，尚未验证', confidence: 0.45, nodeIds: [nodeId] }),
      entry('e_only_design', '仅设计系统目标', { type: 'decision', brief: '计划提供更快的养成节奏', nodeIds: ['sys_only_design'] }),
      entry('e_only_impl', '仅实现系统配置', { type: 'metric', brief: 'config_key=fast_mode', epistemic: 'config-fact', source: { kind: 'file', label: '主动学习：config/fast.json' }, sourceDocumentId: 'doc_fast', sourceDocumentPath: 'config/fast.json', sourceVersion: 'fast-1', intake: { origin: 'auto', basis: 'behavior', kind: 'durable' }, nodeIds: ['sys_only_impl'] })
    ]
    for (const e of entries) db.putEntry(e)
    // 其他空间故意写入相同 nodeId，验证认知页不会跨空间读取。
    otherDb.putEntry(entry('other_secret', '其他项目机密的保底规则', { projectId: 'other', brief: '绝不能出现在 Demo 认知里', nodeIds: [nodeId] }))
    db.putRelation({ id: 'rel_use_battle', sourceType: 'node', sourceId: nodeId, targetType: 'node', targetId: 'sys_shop', relationType: 'uses', status: 'confirmed', description: '礼包解锁依赖示例系统系统开放', createdAt: T1, updatedAt: T1 })
    db.putRelation({ id: 'rel_conflict_confirmed', sourceType: 'memory', sourceId: 'e_gacha', targetType: 'memory', targetId: 'e_impl', relationType: 'conflicts_with', status: 'confirmed', description: '规则写 80 抽保底，但配置表记录 CountReset=false', createdAt: T1, updatedAt: T1 })
    db.putRelation({ id: 'rel_conflict_suggested', sourceType: 'memory', sourceId: 'e_goal', targetType: 'memory', targetId: 'e_impl', relationType: 'conflicts_with', status: 'suggested', description: 'AI 猜测目标与实现不一致，尚未确认', createdAt: T1, updatedAt: T1 })

    const ensured = ensureMentalModels(store, 'n2')
    assert.equal(ensured.filter((m) => m.scope === 'project').length, 14)

    const first = refreshMentalModels(store, 'n2', { now: T1 })
    assert.ok(first.changed.includes('sys_' + nodeId))
    const star = db.getModel('sys_' + nodeId)
    assert.ok(star)
    assert.equal(star.version, 1)
    const sections = star.payload.sections
    assert.ok(sections['系统目标'] && sections['保底机制'] && sections['相关配置'] && sections['设计目标与实际实现'] && sections['受影响的其他系统'])
    assert.match(sections['保底机制'].content, /〔已确认〕示例系统保底规则/)
    assert.match(sections['保底机制'].content, /e_gacha/)
    assert.match(sections['相关配置'].content, /〔配置事实〕机体培养配置表/)
    assert.match(sections['相关代码'].content, /〔代码事实〕抽卡实现函数/)
    assert.match(sections['待验证事项'].content, /〔未验证〕示例系统保底继承假设/)
    assert.match(sections['受影响的其他系统'].content, /已确认关系：/)
    assert.match(sections['受影响的其他系统'].content, /礼包解锁依赖示例系统系统开放/)
    assert.equal(sections['待验证事项'].verified, false)
    assert.equal(sections['系统目标'].verified, true)
    assert.ok(star.payload.unverified.some((item) => item.id === 'e_assume' && /未验证/.test(item.label)))
    assert.equal(star.payload.comparison.available, true)
    assert.ok(star.payload.comparison.design.some((item) => item.id === 'e_goal'))
    assert.ok(star.payload.comparison.implementation.some((item) => item.id === 'e_build'))
    assert.ok(star.payload.implementationGaps.some((gap) => gap.relationId === 'rel_conflict_confirmed'))
    assert.ok(!star.payload.implementationGaps.some((gap) => gap.relationId === 'rel_conflict_suggested'))
    assert.match(sections['设计目标与实际实现'].content, /设计目标/)
    assert.match(sections['设计目标与实际实现'].content, /实际实现/)
    assert.match(sections['设计目标与实际实现'].content, /CountReset=false/)
    assert.match(star.answer, /示例系统/)
    assert.ok(!star.answer.includes('其他项目机密的保底规则'), 'other space evidence must stay isolated')
    assert.ok(!star.answer.includes('绝不能出现在 Demo 认知里'))

    const onlyDesign = db.getModel('sys_sys_only_design')
    assert.equal(onlyDesign.payload.comparison.available, false)
    assert.deepEqual(onlyDesign.payload.comparison.missingSides, ['实际实现'])
    assert.match(onlyDesign.payload.sections['设计目标与实际实现'].content, /缺少实际实现/)
    assert.equal(onlyDesign.payload.implementationGaps.length, 0)
    const onlyImpl = db.getModel('sys_sys_only_impl')
    assert.deepEqual(onlyImpl.payload.comparison.missingSides, ['设计目标'])
    assert.equal(onlyImpl.payload.implementationGaps.length, 0)

    const firstChanges = listMentalChanges(store, 'n2', { modelId: 'sys_' + nodeId })
    assert.equal(firstChanges.length, 1)
    assert.ok(firstChanges[0].addedSections.includes('保底机制'))
    assert.ok(firstChanges[0].evidenceIds.includes('e_gacha'))
    assert.match(firstChanges[0].summary, /新增/)
    assert.equal(firstChanges[0].source, 'auto')
    const events = db.listKnowledgeEvents({ kind: 'cognition_updated', system: '示例系统' })
    assert.ok(events.length >= 1)
    assert.match(events[0].summary, /认知已更新/)

    // 相同数据重复刷新：不写版本、不产生变更，未变章节时间保持不变。
    const versionBefore = star.version
    const gachaAt = star.payload.sections['保底机制'].sectionAt
    const goalAt = star.payload.sections['系统目标'].sectionAt
    const changeCountBefore = listMentalChanges(store, 'n2').length
    const second = refreshMentalModels(store, 'n2', { now: T2 })
    assert.deepEqual(second.changed, [])
    assert.deepEqual(second.changes, [])
    assert.equal(db.getModel('sys_' + nodeId).version, versionBefore)
    assert.equal(listMentalChanges(store, 'n2').length, changeCountBefore)
    assert.equal(db.getModel('sys_' + nodeId).payload.sections['系统目标'].sectionAt, goalAt)
    assert.equal(db.getModel('sys_' + nodeId).payload.sections['保底机制'].sectionAt, gachaAt)

    // 只新增一条保底规则：相关章节更新，新规则有依据；无关章节文本与时间不变。
    db.putEntry(entry('e_gacha_new', '示例系统保底计数补充规则', { type: 'rule', brief: '连续 79 抽未出核心时，第 80 抽必出并清空计数', nodeIds: [nodeId], updatedAt: T3, createdAt: T3 }))
    const third = refreshMentalModels(store, 'n2', { now: T3 })
    assert.ok(third.changed.includes('sys_' + nodeId))
    const star3 = db.getModel('sys_' + nodeId)
    assert.equal(star3.version, versionBefore + 1)
    assert.match(star3.payload.sections['保底机制'].content, /示例系统保底计数补充规则/)
    assert.match(star3.payload.sections['保底机制'].content, /e_gacha_new/)
    assert.equal(star3.payload.sections['保底机制'].sectionAt, T3)
    assert.equal(star3.payload.sections['系统目标'].sectionAt, goalAt)
    assert.equal(star3.payload.sections['系统目标'].content, star.payload.sections['系统目标'].content)
    const latest = listMentalChanges(store, 'n2', { modelId: 'sys_' + nodeId, limit: 1 })[0]
    assert.ok(latest.updatedSections.includes('保底机制'))
    assert.ok(!latest.updatedSections.includes('系统目标'))
    assert.ok(latest.evidenceIds.includes('e_gacha_new'))
    // 未变化章节不会把整页字段随意刷新
    assert.equal(star3.payload.sections['待验证事项'].content, star.payload.sections['待验证事项'].content)

    // 人工修订章节：只锁定改动章节；来源继续变化时保留人工文本，其他章节仍可自动更新。
    const manualAnswer = renderWithEditedSection(star3.answer, '保底机制', '人工修订：保底口径由策划确认，本段不自动覆盖。')
    const manualModel = updateMentalModel(store, 'n2', 'sys_' + nodeId, { answer: manualAnswer, reason: '策划修订保底章节' })
    assert.equal(manualModel.payload.sections['保底机制'].manualOverride, true)
    assert.equal(manualModel.payload.sections['保底机制'].content, '人工修订：保底口径由策划确认，本段不自动覆盖。')
    assert.equal(manualModel.payload.sections['系统目标'].manualOverride, undefined)
    const manualChange = listMentalChanges(store, 'n2', { modelId: 'sys_' + nodeId, limit: 1 })[0]
    assert.equal(manualChange.source, 'manual')
    assert.ok(manualChange.updatedSections.includes('保底机制'))
    assert.match(manualChange.summary, /人工修改/)
    const manualAt = manualModel.payload.sections['保底机制'].sectionAt

    db.putEntry(entry('e_gacha_extra', '示例系统保底额外说明', { type: 'rule', brief: '保底展示会在抽卡界面同步倒计时', nodeIds: [nodeId], updatedAt: T4, createdAt: T4 }))
    const fourth = refreshMentalModels(store, 'n2', { now: T4 })
    assert.ok(fourth.changed.includes('sys_' + nodeId))
    const star4 = db.getModel('sys_' + nodeId)
    assert.equal(star4.payload.sections['保底机制'].content, '人工修订：保底口径由策划确认，本段不自动覆盖。')
    assert.equal(star4.payload.sections['保底机制'].manualOverride, true)
    assert.equal(star4.payload.sections['保底机制'].sectionAt, manualAt)
    assert.match(star4.payload.sections['保底机制'].pendingAutoContent, /示例系统保底额外说明/)
    assert.match(star4.payload.sections['系统目标'].content, /示例系统系统目标/)
    assert.ok(!star4.answer.includes('保底展示会在抽卡界面同步倒计时'))

    // 人工覆盖保留期间重复刷新稳定，不因“人工文本 != 自动文本”持续制造变更。
    const fifth = refreshMentalModels(store, 'n2', { now: T5 })
    assert.deepEqual(fifth.changed, [])
    assert.equal(db.getModel('sys_' + nodeId).version, star4.version)

    // 清空人工覆盖后，下一次刷新才把最新自动候选合并进该章节。
    updateMentalModel(store, 'n2', 'sys_' + nodeId, { clearManualSections: ['保底机制'], reason: '恢复自动更新' })
    const sixth = refreshMentalModels(store, 'n2', { now: T6 })
    assert.ok(sixth.changed.includes('sys_' + nodeId))
    const star6 = db.getModel('sys_' + nodeId)
    assert.equal(star6.payload.sections['保底机制'].manualOverride, undefined)
    assert.match(star6.payload.sections['保底机制'].content, /示例系统保底额外说明/)
    assert.match(star6.payload.sections['保底机制'].content, /示例系统保底计数补充规则/)
    assert.ok(!star6.payload.sections['保底机制'].content.includes('人工修订：保底口径由策划确认'))
    assert.ok(!star6.payload.sections['保底机制'].pendingAutoContent)
    assert.ok(star6.answer.includes(star6.payload.sections['保底机制'].content))

    // 锁定整页：后续证据变化不会覆盖；解锁后恢复自动增量。
    const locked = updateMentalModel(store, 'n2', 'sys_' + nodeId, { locked: true, reason: '人工锁定整页' })
    assert.ok(locked.payload.lockedSnapshot)
    const lockedAnswer = locked.answer
    db.putEntry(entry('e_unlock_new', '示例系统解锁条件补充', { type: 'rule', brief: '角色等级达到 12 级后开放', nodeIds: [nodeId], updatedAt: T6, createdAt: T6 }))
    refreshMentalModels(store, 'n2', { now: T6 })
    assert.equal(db.getModel('sys_' + nodeId).answer, lockedAnswer)
    assert.equal(db.getModel('sys_' + nodeId).payload.sections['解锁条件'].content.includes('角色等级达到 12 级后开放'), false)
    updateMentalModel(store, 'n2', 'sys_' + nodeId, { locked: false, reason: '解锁整页' })
    const unlocked = refreshMentalModels(store, 'n2', { now: T6 })
    assert.ok(unlocked.changed.includes('sys_' + nodeId))
    assert.match(db.getModel('sys_' + nodeId).payload.sections['解锁条件'].content, /角色等级达到 12 级后开放/)

    // 失效标记与已确认冲突才进入实现偏差；普通条目不会被臆断为冲突。
    const impl = db.getEntry('e_impl')
    impl.needsRevalidation = true
    impl.sourceStatus = 'superseded'
    db.putEntry(impl)
    refreshMentalModels(store, 'n2', { now: T6 })
    const starGaps = db.getModel('sys_' + nodeId).payload.implementationGaps
    assert.ok(starGaps.some((gap) => gap.entryId === 'e_impl' && /待重新验证/.test(gap.reason)))
    assert.ok(starGaps.some((gap) => gap.relationId === 'rel_conflict_confirmed'))
    assert.ok(!starGaps.some((gap) => gap.relationId === 'rel_conflict_suggested'))

    const md = mentalModelMarkdown(store, 'n2', 'sys_' + nodeId)
    assert.match(md, /更新时间/)
    assert.match(md, /依据入口/)
    assert.match(md, /## 依据条目/)
    assert.match(md, /示例系统保底规则/)
    assert.match(md, /## 未验证结论/)
    assert.match(md, /示例系统保底继承假设/)
  } finally {
    store.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('v3.1 mental: manual lock/edit history remains compatible and manual changes are auditable', async () => {
  const dir = await tempDir('manual')
  const store = openV3Store({ dataDir: dir })
  try {
    store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
    const db = store.spaceDb('n2')
    db.putEntry(entry('p1', '项目定位', { type: 'context', brief: '科幻弹幕射击与机体养成' }))
    refreshMentalModels(store, 'n2', { now: T1 })
    const q1 = db.getModel('pm_q01')
    const edited = updateMentalModel(store, 'n2', q1.id, { answer: '人工纠正：这是一个科幻题材弹幕射击游戏。', locked: true, reason: '用户确认' })
    assert.equal(edited.version, 2)
    assert.ok(edited.payload.lockedSnapshot)
    const before = db.getModel(q1.id).answer
    refreshMentalModels(store, 'n2', { now: T2 })
    assert.equal(db.getModel(q1.id).answer, before)
    assert.ok(db.listModelVersions(q1.id).length >= 2)
    const changes = listMentalChanges(store, 'n2', { modelId: q1.id })
    const manualChanges = changes.filter((change) => change.source === 'manual')
    assert.equal(manualChanges.length, 1)
    assert.equal(manualChanges[0].afterVersion, 2)
    assert.match(manualChanges[0].summary, /人工更新/)
    const md = mentalModelMarkdown(store, 'n2', q1.id)
    assert.match(md, /人工纠正/)
    updateMentalModel(store, 'n2', q1.id, { locked: false, reason: '解除锁定' })
    assert.equal(db.getModel(q1.id).locked, false)
    assert.equal(db.getModel(q1.id).payload.lockedSnapshot, undefined)
  } finally {
    store.close()
    await rm(dir, { recursive: true, force: true })
  }
})
