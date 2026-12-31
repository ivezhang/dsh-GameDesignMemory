import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openV3Store } from '../lib/v3/storage.js'
import {
  answerProjectQuestion, buildTimeline, ensureTimelineBaseline, discoverKnowledge, getSystemContext
} from '../lib/v3/insight.js'

const NOW = '2026-12-31T12:00:00.000Z'

async function setup(tag = 'insight') {
  const dir = await mkdtemp(path.join(tmpdir(), 'zhiwei-' + tag + '-'))
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  store.createSpace({ id: 'other', name: '其他项目', kind: 'project' })
  return { store, dir, n2: store.spaceDb('n2'), other: store.spaceDb('other') }
}

function entry(id, title, over = {}) {
  const created = over.createdAt !== undefined ? over.createdAt : '2026-12-20T09:00:00.000Z'
  const base = {
    id, title, brief: over.brief || title, content: over.content || title, deep: '',
    type: over.type || 'rule', domains: over.domains || ['combat'], tags: over.tags || [],
    status: over.status || 'active', scope: 'project', projectId: over.projectId || 'n2',
    protectionLevel: over.protectionLevel || 'normal', confidence: 0.9, importance: 0.5, pinned: false,
    createdAt: created, updatedAt: over.updatedAt !== undefined ? over.updatedAt : created,
    validFrom: over.validFrom !== undefined ? over.validFrom : '2026-01-01T00:00:00.000Z', validTo: over.validTo !== undefined ? over.validTo : '',
    lastVerifiedAt: over.lastVerifiedAt !== undefined ? over.lastVerifiedAt : NOW,
    evidence: over.evidence !== undefined ? over.evidence : [{ id: 'ev_' + id, content: over.evidenceText || title }]
  }
  return Object.assign(base, over)
}

function node(id, title, over = {}) {
  const created = over.createdAt !== undefined ? over.createdAt : '2026-12-20T09:00:00.000Z'
  return {
    id, title, description: over.description || title, nodeType: over.nodeType || 'system', status: over.status || 'active',
    scope: 'project', projectId: over.projectId || 'n2', aliases: over.aliases || [], tags: over.tags || [],
    relatedMemoryIds: over.relatedMemoryIds || [], createdAt: created,
    updatedAt: over.updatedAt !== undefined ? over.updatedAt : created, versions: over.versions || []
  }
}

function relation(id, sourceId, targetId, type, over = {}) {
  return {
    id, sourceType: over.sourceType || 'memory', sourceId, targetType: over.targetType || 'memory', targetId,
    relationType: type, status: over.status || 'confirmed', confidence: over.confidence === undefined ? 0.9 : over.confidence,
    description: over.description || '', evidence: over.evidence || '', createdAt: over.createdAt !== undefined ? over.createdAt : '2026-12-20T09:10:00.000Z',
    updatedAt: over.updatedAt !== undefined ? over.updatedAt : (over.createdAt !== undefined ? over.createdAt : '2026-12-20T09:10:00.000Z'),
    ...over
  }
}

test('insight: unified search and design answer use current facts, evidence and map focus', async () => {
  const { store, n2 } = await setup('search')
  try {
    n2.putNode(node('sys_hunter', '示例系统', { aliases: ['DemoProject'], relatedMemoryIds: ['e1'] }))
    n2.putEntry(entry('e1', '示例系统保底规则', {
      brief: '每 10 抽触发保底并清零计数', content: '示例系统抽卡每 10 抽保底，自然出史诗也会清零计数。',
      tags: ['示例系统', '保底'], evidence: [{ id: 'ev_e1', content: '策划确认：每 10 抽保底' }]
    }))
    n2.putEntry(entry('draft', '示例系统草稿方案', { status: 'draft', tags: ['示例系统'] }))
    n2.putEntry(entry('expired', '示例系统过期规则', { tags: ['示例系统'], validTo: '2026-01-01T00:00:00.000Z' }))
    n2.putRecord('collections', { id: 'col_hunter', name: '示例系统·养成', memberIds: ['e1'] })

    const search = answerProjectQuestion(store, 'n2', { query: '示例系统', now: NOW })
    assert.equal(search.kind, 'search')
    assert.equal(search.intent, 'search')
    assert.ok(search.highlightIds.includes('e1'))
    assert.ok(!search.highlightIds.includes('draft'))
    assert.ok(!search.highlightIds.includes('expired'))
    assert.ok(search.highlightNodeIds.includes('sys_hunter'))
    assert.deepEqual(search.mapFocus, { sub: 'panorama', id: 'sys_hunter' })
    assert.ok(search.evidence.some((e) => e.id === 'ev_e1'))
    assert.equal(search.sections.length >= 2, true)
    assert.match(search.answer, /现行记忆/)

    const design = answerProjectQuestion(store, 'n2', { query: '示例系统这个系统是怎么设计的？', now: NOW })
    assert.equal(design.kind, 'analysis')
    assert.equal(design.intent, 'design')
    assert.match(design.answer, /已确认|现行记忆/)
    assert.ok(design.confirmed.some((i) => i.id === 'e1'))
    assert.ok(design.confirmed.some((i) => i.id === 'sys_hunter'))
    assert.ok(design.confirmed.find((i) => i.id === 'e1').evidenceIds.includes('ev_e1'))
    assert.equal(design.inferred.length, 0)
    assert.ok(!design.confirmed.some((i) => i.id === 'draft' || i.id === 'expired'))
    assert.ok(design.followups.length > 0)

    // 指代不明时绝不猜测一个系统。
    const unclear = answerProjectQuestion(store, 'n2', { query: '这个系统是怎么设计的？', now: NOW })
    assert.equal(unclear.kind, 'analysis')
    assert.match(unclear.answer, /没有识别到明确/)
    assert.equal(unclear.confirmed.length, 0)

    // 传入当前选中项时，指代可以恢复。
    const focused = answerProjectQuestion(store, 'n2', { query: '这个系统是怎么设计的？', now: NOW, focusId: 'sys_hunter' })
    assert.ok(focused.confirmed.some((i) => i.id === 'e1'))
  } finally { store.close() }
})

test('insight: impact and discovery paths separate confirmed relations from ownership and AI suggestions', async () => {
  const { store, n2 } = await setup('impact')
  try {
    n2.putNode(node('sys_hunter', '示例系统', { relatedMemoryIds: ['a'] }))
    n2.putNode(node('sys_equip', '装备突破'))
    n2.putNode(node('sys_shop', '商城礼包'))
    n2.putNode(node('sys_resource', '资源消耗'))
    n2.putEntry(entry('a', '示例系统机体培养规则', { tags: ['示例系统'], content: '机体培养消耗突破材料。' }))
    n2.putRelation(relation('rel_a_equip', 'a', 'sys_equip', 'affects', { targetType: 'node', description: '培养规则影响装备突破节奏' }))
    n2.putRelation(relation('rel_equip_resource', 'sys_equip', 'sys_resource', 'depends_on', { sourceType: 'node', targetType: 'node', description: '装备突破依赖资源消耗表' }))
    n2.putRelation(relation('rel_a_shop_suggested', 'a', 'sys_shop', 'affects', { targetType: 'node', status: 'suggested', confidence: 0.63, description: 'AI 猜测可能影响礼包定价' }))

    const impact = answerProjectQuestion(store, 'n2', { query: '如果加强示例系统，会影响哪些系统？', now: NOW })
    assert.equal(impact.intent, 'impact')
    assert.equal(impact.mapFocus.sub, 'impact')
    assert.equal(impact.mapFocus.id, 'sys_hunter')
    assert.ok(impact.confirmed.some((i) => i.id === 'rel_a_equip' && i.kind === 'relation'))
    assert.ok(impact.confirmed.some((i) => i.id === 'rel_equip_resource'))
    assert.ok(!impact.confirmed.some((i) => i.id === 'rel_a_shop_suggested'))
    assert.ok(impact.inferred.some((i) => i.id === 'sys_equip' && i.basis === 'inferred' && i.reason))
    assert.ok(impact.inferred.some((i) => i.id === 'sys_resource' && i.depth === 2))
    assert.ok(impact.inferred.some((i) => i.id === 'rel_a_shop_suggested' && i.kind === 'unconfirmed_relation'))
    assert.ok(!impact.confirmed.some((i) => i.id === 'sys_shop'))
    assert.ok(impact.highlightNodeIds.includes('sys_equip'))
    assert.ok(impact.evidence.some((e) => e.id === 'rel_a_equip'))

    const path = discoverKnowledge(store, 'n2', { type: 'path', fromId: 'a', toId: 'sys_resource', now: NOW })
    assert.ok(path.confirmedPath)
    assert.equal(path.confirmedPath.hasUnconfirmed, false)
    assert.deepEqual(path.confirmedPath.steps.map((s) => s.id), ['a', 'sys_equip', 'sys_resource'])
    assert.ok(path.confirmedPath.edges.every((e) => e.status === 'confirmed'))
    assert.equal(path.inferredPath, null)

    const inferred = discoverKnowledge(store, 'n2', { type: 'path', fromId: 'a', toId: 'sys_shop', now: NOW })
    assert.equal(inferred.confirmedPath, null)
    assert.ok(inferred.inferredPath)
    assert.equal(inferred.inferredPath.hasUnconfirmed, true)
    assert.ok(inferred.inferredPath.edges.some((e) => e.status === 'suggested'))
    assert.match(inferred.inferredPath.reason, /未确认|suggested|探索/)

    const unknown = discoverKnowledge(store, 'n2', { type: 'path', fromId: 'a', toId: 'missing', now: NOW })
    assert.equal(unknown.confirmedPath, null)
    await assert.rejects(async () => discoverKnowledge(store, 'n2', { type: 'path', fromId: 'a' }), /requires fromId and toId/)
  } finally { store.close() }
})

test('insight: config dependencies, outdated records, rejected plans, consistency and historical issues stay grounded', async () => {
  const { store, n2 } = await setup('grounded')
  try {
    n2.putNode(node('sys_hunter', '示例系统', { relatedMemoryIds: ['rule', 'cfg'] }))
    n2.putNode(node('sys_equip', '装备突破'))
    n2.putNode(node('sys_shop', '商城礼包'))
    n2.putEntry(entry('rule', '示例系统保底规则', { tags: ['示例系统'], content: '每 10 抽保底并清零计数。' }))
    n2.putEntry(entry('cfg', '示例系统抽卡配置字段', {
      tags: ['示例系统', '配置'], type: 'rule', epistemic: 'config-fact', sourceDocumentId: 'doc_cfg',
      sourceDocumentPath: 'config/hunter.xlsx', content: '字段 pity=10，cost=100。',
      evidence: [{ id: 'ev_cfg', content: 'config/hunter.xlsx!A1:B2', filePath: 'config/hunter.xlsx', locator: 'A1:B2' }]
    }))
    n2.putDocument({
      id: 'doc_cfg', path: 'C:/Demo/config/hunter.xlsx', relPath: 'config/hunter.xlsx', ext: '.xlsx', contentHash: 'hash_cfg',
      size: 1024, mtimeMs: 1, system: 'config', status: 'ready', summary: '示例系统抽卡配置：pity、cost', lastLearnedAt: NOW
    })
    n2.putRelation(relation('rel_cfg', 'cfg', 'sys_equip', 'references', { targetType: 'node', description: '配置文件定义装备突破参数' }))
    n2.putRelation(relation('rel_cfg_suggested', 'cfg', 'sys_shop', 'affects', { targetType: 'node', status: 'suggested', description: 'AI 猜测会影响礼包' }))

    const cfg = answerProjectQuestion(store, 'n2', { query: '哪些系统依赖示例系统的配置？', now: NOW })
    assert.equal(cfg.intent, 'config_dependencies')
    assert.ok(cfg.confirmed.some((i) => i.id === 'cfg'))
    assert.ok(cfg.confirmed.some((i) => i.id === 'doc_cfg' && i.kind === 'document'))
    assert.ok(cfg.confirmed.some((i) => i.id === 'rel_cfg'))
    assert.ok(!cfg.confirmed.some((i) => i.id === 'rel_cfg_suggested'))
    assert.ok(cfg.inferred.some((i) => i.id === 'rel_cfg_suggested' && i.kind === 'unconfirmed_relation'))
    assert.ok(cfg.evidence.some((e) => e.id === 'document:doc_cfg'))
    assert.ok(cfg.evidence.some((e) => e.id === 'ev_cfg'))

    // 过期 / 被替代 / 来源缺失，普通归档不算过期。
    n2.putEntry(entry('old_expired', '示例系统旧冷却结论', { tags: ['示例系统'], validTo: '2026-12-01T00:00:00.000Z' }))
    n2.putEntry(entry('old_superseded', '示例系统旧抽取结论', { tags: ['示例系统'], supersededBy: 'rule', content: '旧口径已被新规则替代。' }))
    n2.putEntry(entry('old_missing', '示例系统来源缺失结论', { tags: ['示例系统'], sourceStatus: 'missing', content: '来源文件已被删除。' }))
    n2.putEntry(entry('archived_plain', '示例系统普通归档资料', { tags: ['示例系统'], status: 'archived', intake: { archiveReason: 'inbox-expired' }, content: '只是流程归档的普通资料。' }))
    n2.putEntry(entry('other_expired', '无关项目的旧结论', { domains: ['uiux'], validTo: '2026-11-01T00:00:00.000Z', content: '与主题无关的旧界面结论。' }))
    const outdated = answerProjectQuestion(store, 'n2', { query: '哪些结论已经过期？', now: NOW })
    assert.equal(outdated.intent, 'outdated')
    const outIds = outdated.confirmed.map((i) => i.id)
    assert.ok(outIds.includes('old_expired'))
    assert.ok(outIds.includes('old_superseded'))
    assert.ok(outIds.includes('old_missing'))
    assert.ok(!outIds.includes('archived_plain'))
    assert.match(outdated.answer, /过期|失效|待复核/)
    const scopedOutdated = answerProjectQuestion(store, 'n2', { query: '示例系统哪些结论已经过期？', now: NOW })
    assert.ok(scopedOutdated.confirmed.some((i) => i.id === 'old_expired'))
    assert.ok(!scopedOutdated.confirmed.some((i) => i.id === 'other_expired'))

    // 否决 / 废弃 / 替代；普通归档不算否决。
    n2.putEntry(entry('rejected_plan', '示例系统已否决的旧保底方案', {
      tags: ['示例系统'], status: 'deprecated', type: 'proposal', content: '该保底方案已否决：取消并改为每 10 抽保底，原因是体验波动过大。',
      intake: { decision: 'rejected', rejectionReason: '方案评审否决，体验波动过大' }
    }))
    const rejected = answerProjectQuestion(store, 'n2', { query: '哪些方案曾经被否决？', now: NOW })
    assert.equal(rejected.intent, 'rejected')
    const rejIds = rejected.confirmed.map((i) => i.id)
    assert.ok(rejIds.includes('rejected_plan'))
    assert.ok(rejIds.includes('old_superseded'))
    assert.ok(!rejIds.includes('archived_plain'))
    assert.ok(!rejIds.includes('rule'))
    assert.ok(rejected.confirmed.find((i) => i.id === 'rejected_plan').text.includes('否决'))
    assert.match(rejected.answer, /否决|替代|现行引用/)
    const scopedRejected = answerProjectQuestion(store, 'n2', { query: '示例系统哪些方案被否决？', now: NOW })
    assert.ok(scopedRejected.confirmed.some((i) => i.id === 'rejected_plan'))
    assert.ok(!scopedRejected.confirmed.some((i) => i.id === 'other_expired'))

    // 设计原因只取明确记录。
    n2.putEntry(entry('rationale', '示例系统为什么采用概率保底', {
      tags: ['示例系统'], type: 'decision', brief: '为了控制长期付费压力，并避免保底失效导致体验波动。',
      content: '采用概率保底的原因：控制长期付费压力，避免极端非酋体验；不采用固定兑换是为了保留抽取惊喜。'
    }))
    const why = answerProjectQuestion(store, 'n2', { query: '当初为什么给示例系统设计概率保底？', now: NOW })
    assert.equal(why.intent, 'rationale')
    assert.ok(why.confirmed.some((i) => i.id === 'rationale'))
    assert.match(why.answer, /原因|动机|取舍/)

    // 冲突：确认关系进 confirmed，AI 建议冲突进 inferred。
    n2.putEntry(entry('design_doc', '示例系统护盾说明', { content: '文档写护盾冷却 8 秒。' }))
    n2.putEntry(entry('impl_note', '示例系统护盾实现记录', { content: '实现中护盾冷却为 10 秒。' }))
    n2.putRelation(relation('rel_conflict', 'design_doc', 'impl_note', 'conflicts_with', { description: '文档写 8 秒，实际实现 10 秒，设计与实现不一致' }))
    n2.putRelation(relation('rel_conflict_suggested', 'design_doc', 'sys_shop', 'conflicts_with', { targetType: 'node', status: 'suggested', description: 'AI 怀疑展示文案与实现不一致' }))
    const consistency = answerProjectQuestion(store, 'n2', { query: '有哪些设计与实现不一致？', now: NOW })
    assert.equal(consistency.intent, 'consistency')
    assert.ok(consistency.confirmed.some((i) => i.id === 'rel_conflict'))
    assert.ok(!consistency.confirmed.some((i) => i.id === 'rel_conflict_suggested'))
    assert.ok(consistency.inferred.some((i) => i.id === 'rel_conflict_suggested'))
    assert.match(consistency.answer, /已确认|冲突|不一致/)

    // 历史问题相似只按词面排序，并只列问题/故障/复盘记录。
    n2.putEntry(entry('incident', '示例系统抽卡界面崩溃根因', {
      type: 'retro', tags: ['示例系统', '故障'], content: '问题：概率保底展示时界面崩溃。根因是空指针，已修复并补充回归测试。'
    }))
    n2.putEntry(entry('beauty', '示例系统美术资源交付记录', { tags: ['示例系统'], type: 'reference', content: '皮肤与特效资源交付清单。' }))
    const similar = answerProjectQuestion(store, 'n2', { query: '有没有类似示例系统界面崩溃的历史问题？', now: NOW })
    assert.equal(similar.intent, 'similar_issues')
    assert.ok(similar.confirmed.some((i) => i.id === 'incident'))
    assert.ok(!similar.confirmed.some((i) => i.id === 'beauty'))
    assert.match(similar.answer, /历史问题|词面|根因/)
  } finally { store.close() }
})

test('insight: timeline baseline is idempotent, timestamp-grounded, digestible and filters by range', async () => {
  const { store, n2 } = await setup('timeline')
  try {
    n2.putEntry(entry('e1', '示例系统保底规则', {
      type: 'rule', createdAt: '2026-12-30T09:00:00.000Z', updatedAt: '2026-12-30T09:00:00.000Z',
      versions: [{ version: 1, changeType: 'create', createdAt: '2026-12-30T09:00:00.000Z' }]
    }))
    n2.putEntry(entry('e2', '示例系统保底阈值调整', {
      type: 'rule', createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-12-28T10:00:00.000Z',
      versions: [
        { version: 1, changeType: 'create', createdAt: '2026-11-01T09:00:00.000Z' },
        { version: 2, changeType: 'refine', changeReason: '评审调整概率保底阈值', createdAt: '2026-12-28T10:00:00.000Z' }
      ]
    }))
    n2.putEntry(entry('e3', '示例系统旧版本记录', {
      createdAt: '2026-09-01T09:00:00.000Z', updatedAt: '2026-09-01T09:00:00.000Z', versions: []
    }))
    n2.putEntry(entry('e4', '没有时间的条目', {
      createdAt: '', updatedAt: '', versions: [{ version: 1, changeType: 'create', createdAt: 'not-a-date' }]
    }))
    n2.putEntry(entry('e5', '运行期已记录新增的条目', { createdAt: '2026-12-30T11:00:00.000Z', updatedAt: '2026-12-30T11:00:00.000Z' }))
    n2.recordKnowledgeEvent({ id: 'rt_e5', kind: 'entry_added', at: '2026-12-30T11:00:00.000Z', system: '示例系统', title: '运行期已记录新增的条目', summary: '运行期记录', refType: 'entry', refId: 'e5', source: 'runtime' })
    n2.putNode(node('sys_hunter', '示例系统', { createdAt: '2026-12-29T09:00:00.000Z', updatedAt: '2026-12-29T09:00:00.000Z', versions: [{ version: 1, changeType: 'create', createdAt: '2026-12-29T09:00:00.000Z' }] }))
    n2.putNode(node('sys_old', '旧系统', { createdAt: '2026-09-01T09:00:00.000Z', updatedAt: '2026-09-01T09:00:00.000Z', versions: [] }))
    n2.putRelation(relation('r_created', 'e1', 'e2', 'references', { createdAt: '2026-12-29T09:00:00.000Z' }))
    n2.putRelation(relation('r_rejected', 'e1', 'e3', 'references', { status: 'rejected', createdAt: '2026-12-27T09:00:00.000Z', updatedAt: '2026-12-27T09:00:00.000Z' }))
    n2.putRelation(relation('r_suggested', 'e1', 'e3', 'affects', { status: 'suggested', createdAt: '2026-12-26T09:00:00.000Z' }))
    n2.putRelation(relation('r_confirm_later', 'e1', 'sys_hunter', 'references', { sourceType: 'memory', targetType: 'node', createdAt: '2026-12-20T09:00:00.000Z', updatedAt: '2026-12-27T09:00:00.000Z' }))
    n2.putRelation(relation('r_old', 'e2', 'e3', 'references', { createdAt: '2026-09-02T09:00:00.000Z' }))
    n2.putRelation(relation('r_no_time', 'e2', 'e3', 'references', { createdAt: '', updatedAt: '' }))

    n2.saveModel({ id: 'model_hunter', scope: 'system', targetId: 'sys_hunter', question: '示例系统机制', answer: '旧认知', status: 'open', coverage: 0.2, evidenceIds: ['e1'], evidenceCount: 1, gaps: ['缺少配置依据'], conflicts: [], version: 1, createdAt: '2026-12-29T09:00:00.000Z', updatedAt: '2026-12-29T09:00:00.000Z', lastVerifiedAt: '2026-12-29T09:00:00.000Z' })
    n2.db.prepare('INSERT INTO mental_model_versions(id,model_id,version,answer,evidence_ids_json,gaps_json,conflicts_json,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run('mmv_test_1', 'model_hunter', 1, '旧认知', '["e1"]', '["缺少配置依据"]', '[]', '首次生成', '2026-12-29T10:00:00.000Z')
    n2.saveWorkState({ id: 'work_open', title: '示例系统平衡调整', system: '示例系统', status: 'open', currentTasks: ['验证难度曲线'], createdAt: '2026-12-29T09:00:00.000Z', updatedAt: '2026-12-30T09:00:00.000Z' })
    n2.saveWorkState({ id: 'work_done', title: '示例系统概率保底评审', system: '示例系统', status: 'done', createdAt: '2026-12-15T09:00:00.000Z', updatedAt: '2026-12-29T10:00:00.000Z' })

    const first = ensureTimelineBaseline(store, 'n2', { now: NOW })
    assert.ok(first.added > 0)
    const afterFirst = n2.listKnowledgeEvents({ limit: 20000 })
    const second = ensureTimelineBaseline(store, 'n2', { now: NOW })
    assert.equal(second.added, 0)
    const afterSecond = n2.listKnowledgeEvents({ limit: 20000 })
    assert.equal(afterSecond.length, afterFirst.length)

    // 不编造时间；无时间条目没有基线事件。
    assert.ok(afterFirst.every((e) => e.at && !Number.isNaN(Date.parse(e.at))))
    assert.ok(!afterFirst.some((e) => e.refId === 'e4'))
    assert.ok(!afterFirst.some((e) => e.refId === 'r_no_time'))
    assert.ok(!afterFirst.some((e) => e.refId === 'r_suggested'))
    // 运行期已有同一新增事件时，不再生成基线重复项。
    const e5Baseline = afterFirst.filter((e) => e.refId === 'e5' && e.kind === 'entry_added')
    assert.equal(e5Baseline.length, 1)
    assert.equal(e5Baseline[0].source, 'runtime')

    const kinds = new Set(afterFirst.map((e) => e.kind))
    for (const k of ['entry_added', 'entry_updated', 'system_added', 'relation_added', 'relation_confirmed', 'relation_rejected', 'cognition_updated', 'work_update', 'work_completed']) {
      assert.ok(kinds.has(k), 'expected baseline event kind ' + k)
    }
    assert.equal(afterFirst.filter((e) => e.refId === 'e1' && e.kind === 'entry_added').length, 1)
    assert.equal(afterFirst.filter((e) => e.refId === 'e2' && e.kind === 'entry_updated').length, 1)

    const week = buildTimeline(store, 'n2', { now: NOW, range: '7d' })
    assert.equal(week.eventsCount > 0, true)
    assert.ok(week.events.every((e) => e.at >= '2026-12-24T12:00:00.000Z' && e.at <= NOW))
    assert.equal(week.summary.added, 2, 'e1 + e5 new in last 7d')
    assert.equal(week.summary.updated, 1, 'e2 updated in last 7d')
    assert.equal(week.summary.systems, 1, '示例系统 node created in last 7d')
    assert.ok(week.summary.relations >= 2)
    assert.ok(week.summary.work >= 3)
    assert.ok(week.eventsCount === Object.values(week.groupsByDay).reduce((n, list) => n + list.length, 0))
    assert.match(week.digest, /新增 2 条项目知识/)
    assert.match(week.digest, /更新 1 条知识/)
    assert.match(week.digest, /示例系统/)
    assert.match(week.weeklyDigest, /本周新增 2 条项目知识/)
    assert.ok(week.hotspots.some((h) => h.system === '示例系统' && h.entryIds.includes('e1')))

    const custom = buildTimeline(store, 'n2', { from: '2026-12-28', to: '2026-12-29', now: NOW })
    assert.ok(custom.events.length > 0)
    assert.ok(custom.events.every((e) => e.at >= '2026-12-28T00:00:00.000Z' && e.at <= '2026-12-29T23:59:59.999Z'))

    const all = buildTimeline(store, 'n2', { now: NOW })
    assert.equal(all.eventsCount, afterSecond.length)

    const recent = answerProjectQuestion(store, 'n2', { query: '最近一个月发生了哪些变化？', now: NOW })
    assert.equal(recent.intent, 'recent_changes')
    assert.ok(recent.confirmed.some((i) => i.id === 'rt_e5' || i.id === 'r_created' || i.id === 'e1' || i.kind === 'timeline_event'))
    assert.match(recent.answer, /最近一个月/)
    assert.match(recent.answer, /新增 2 条项目知识/)
    assert.ok(!recent.confirmed.some((i) => String(i.at || '') < '2026-12-01'))
    assert.ok(recent.evidence.some((e) => e.type === 'event'))

    const none = buildTimeline(store, 'n2', { from: '2025-01-01', to: '2025-12-31', now: NOW })
    assert.equal(none.eventsCount, 0)
    assert.match(none.digest, /暂无知识变化记录/)
  } finally { store.close() }
})

test('insight: discoveries report orphans, blindspots, hotspots and overview from real data only', async () => {
  const { store, n2 } = await setup('discover')
  try {
    n2.putNode(node('sys_hunter', '示例系统', { relatedMemoryIds: ['attached'] }))
    n2.putNode(node('sys_empty', '空系统'))
    n2.putRecord('collections', { id: 'col_issue', name: '待归类主题', memberIds: ['collected'] })
    n2.putEntry(entry('attached', '已归类规则', { tags: ['示例系统'], type: 'rule', nodeIds: ['sys_hunter'] }))
    n2.putEntry(entry('collected', '只在集合中的规则', { evidence: [{ id: 'ev_collected', content: '来源依据' }] }))
    n2.putEntry(entry('no_evidence', '无归属也无依据的规则', { evidence: [] }))
    n2.putEntry(entry('disconnected', '有依据但完全孤立的规则', { evidence: [{ id: 'ev_disc', content: '有来源依据' }] }))
    n2.putEntry(entry('needs_reval', '待复核的示例系统规则', {
      tags: ['示例系统'], nodeIds: ['sys_hunter'], needsRevalidation: true, type: 'rule',
      evidence: [{ id: 'ev_reval', content: '来源已变化' }]
    }))
    n2.putEntry(entry('stale', '长期未验证规则', {
      type: 'rule', lastVerifiedAt: '2026-01-01T00:00:00.000Z', evidence: [{ id: 'ev_stale', content: '历史来源' }]
    }))
    n2.putEntry(entry('conflict_a', '设计文档规则', { content: '护盾冷却写 8 秒。', evidence: [{ id: 'ev_ca', content: '设计文档' }] }))
    n2.putEntry(entry('conflict_b', '实现核对记录', { content: '代码实际是 10 秒。', evidence: [{ id: 'ev_cb', content: '代码核对' }] }))
    n2.putRelation(relation('rel_cf', 'conflict_a', 'conflict_b', 'conflicts_with', { description: '冷却时间不一致' }))
    n2.putEntry(entry('mismatch', '界面实现差异记录', { content: '设计与实现不一致：按钮位置与说明文档不符。', evidence: [{ id: 'ev_mm', content: '走查截图记录' }] }))
    n2.putDocument({ id: 'doc_missing', path: 'C:/Demo/docs/missing.md', relPath: 'docs/missing.md', ext: '.md', contentHash: 'h1', status: 'missing', summary: '缺失文档' })
    n2.putDocument({ id: 'doc_bad', path: 'C:/Demo/config/bad.xlsx', relPath: 'config/bad.xlsx', ext: '.xlsx', contentHash: 'h2', status: 'error', parseError: 'XLSX 解析失败', summary: '' })
    n2.saveJob({ id: 'job_failed', type: 'learn_project', status: 'failed', root: 'C:/Demo/design', total: 3, processed: 1, failed: 1, error: '权限不足', createdAt: '2026-12-30T09:00:00.000Z', updatedAt: '2026-12-30T10:00:00.000Z' })
    n2.saveModel({ id: 'sys_sys_hunter', scope: 'system', targetId: 'sys_hunter', question: '示例系统', answer: '旧认知', status: 'open', coverage: 0.2, evidenceIds: ['attached'], evidenceCount: 1, gaps: ['缺少核心规则'], conflicts: [], version: 1, createdAt: '2026-12-28T09:00:00.000Z', updatedAt: '2026-12-28T09:00:00.000Z', lastVerifiedAt: '2026-12-28T09:00:00.000Z' })

    const orphans = discoverKnowledge(store, 'n2', { type: 'orphans', now: NOW })
    assert.equal(orphans.type, 'orphans')
    assert.ok(orphans.noEvidence.some((x) => x.id === 'no_evidence'))
    assert.ok(orphans.disconnected.some((x) => x.id === 'disconnected'))
    assert.ok(orphans.unclassified.some((x) => x.id === 'collected'))
    assert.ok(orphans.disconnected.some((x) => x.id === 'stale'))
    assert.ok(orphans.noEvidence.some((x) => x.id === 'mismatch') === false, 'mismatch has evidence')
    assert.ok(!orphans.unclassified.concat(orphans.noEvidence, orphans.disconnected).some((x) => x.id === 'attached'))
    const orphanIds = [...orphans.unclassified, ...orphans.noEvidence, ...orphans.disconnected].map((x) => x.id)
    assert.equal(new Set(orphanIds).size, orphanIds.length, 'no duplicate across categories')
    assert.equal(orphans.total, orphanIds.length)
    assert.ok(orphans.unclassified.every((x) => x.reason && Array.isArray(x.reasons)))

    const blind = discoverKnowledge(store, 'n2', { type: 'blindspots', now: NOW })
    const types = new Set(blind.items.map((i) => i.type))
    for (const t of ['rule_without_basis', 'stale_verification', 'needs_revalidation', 'conflict', 'implementation_mismatch', 'document_missing', 'document_unreadable', 'learning_incomplete', 'cognition_gaps']) {
      assert.ok(types.has(t), 'missing blindspot type ' + t)
    }
    assert.ok(blind.items.some((i) => i.type === 'rule_without_basis' && i.refId === 'no_evidence'))
    assert.ok(blind.items.some((i) => i.type === 'stale_verification' && i.refId === 'stale'))
    assert.ok(blind.items.some((i) => i.type === 'needs_revalidation' && i.refId === 'needs_reval'))
    assert.ok(blind.items.some((i) => i.type === 'conflict' && i.refId === 'rel_cf' && i.severity === 'high'))
    assert.ok(blind.items.some((i) => i.type === 'cognition_gaps' && i.refId === 'sys_sys_hunter'))
    assert.ok(blind.items.every((i) => i.reason && i.refId && ['high', 'medium', 'low'].includes(i.severity)))
    assert.equal(blind.summary.total, blind.items.length)

    const hotspots = discoverKnowledge(store, 'n2', { type: 'hotspots', range: '30d', now: NOW })
    assert.equal(hotspots.type, 'hotspots')
    assert.ok(Array.isArray(hotspots.items))
    assert.ok(hotspots.items.some((h) => h.system === '示例系统' && h.count >= 1 && Array.isArray(h.entryIds)))
    assert.ok(hotspots.events.length <= 200)
    assert.ok(hotspots.digest)
    assert.ok(hotspots.summary.added >= 1)

    const overview = discoverKnowledge(store, 'n2', { type: 'overview', now: NOW })
    assert.equal(overview.type, 'overview')
    assert.equal(overview.counts.activeEntries, 9)
    assert.ok(overview.counts.nodes >= 2)
    assert.ok(overview.counts.relations >= 1)
    assert.equal(overview.orphans.total, orphans.total)
    assert.equal(overview.blindspots.total, blind.summary.total)
    assert.ok(overview.suggestions.some((s) => s.type === 'orphans'))
    assert.match(overview.weeklyDigest, /本周/)
    await assert.rejects(async () => discoverKnowledge(store, 'n2', { type: 'nope', now: NOW }), /unknown discovery type/)
  } finally { store.close() }
})

test('insight: system context, proposal and handoff include only confirmed relations and real files/work', async () => {
  const { store, n2, other } = await setup('context')
  try {
    n2.putNode(node('sys_hunter', '示例系统', { relatedMemoryIds: ['rule1', 'rule2', 'risk'] }))
    n2.putNode(node('sys_equip', '装备突破'))
    n2.putNode(node('sys_shop', '商城礼包'))
    n2.putNode(node('sys_lonely', '空系统'))
    n2.putEntry(entry('rule1', '示例系统机体培养规则', {
      brief: '每次培养消耗 10 个突破材料', content: '每次培养消耗 10 个突破材料，升级后返还部分。',
      tags: ['示例系统'], nodeIds: ['sys_hunter'], protectionLevel: 'confirmed', type: 'rule',
      sourceDocumentId: 'doc_cfg', sourceDocumentPath: 'config/hunter.xlsx',
      evidence: [{ id: 'ev_r1', content: 'hunter.xlsx!A2:B2', filePath: 'config/hunter.xlsx', locator: 'A2:B2' }]
    }))
    n2.putEntry(entry('rule2', '示例系统抽卡保底', {
      brief: '每 10 抽保底并清零计数', tags: ['示例系统'], nodeIds: ['sys_hunter'], type: 'rule',
      evidence: [{ id: 'ev_r2', content: '评审记录：10 抽保底' }]
    }))
    n2.putEntry(entry('risk', '示例系统礼包解锁待核验', {
      brief: '系统开放 3 天，礼包可能 5 天解锁', tags: ['示例系统'], nodeIds: ['sys_hunter'], needsRevalidation: true,
      evidence: [{ id: 'ev_risk', content: '配置与界面条件疑似不一致' }]
    }))
    n2.putDocument({
      id: 'doc_cfg', path: 'C:/Demo/config/hunter.xlsx', relPath: 'config/hunter.xlsx', ext: '.xlsx', contentHash: 'h_cfg',
      status: 'ready', summary: '示例系统机体培养配置：pity、cost', lastLearnedAt: NOW
    })
    n2.putRelation(relation('rel_equip', 'sys_hunter', 'sys_equip', 'depends_on', { sourceType: 'node', targetType: 'node', description: '示例系统培养依赖装备突破材料' }))
    n2.putRelation(relation('rel_shop_suggested', 'sys_hunter', 'sys_shop', 'affects', { sourceType: 'node', targetType: 'node', status: 'suggested', description: 'AI 猜测可能影响礼包' }))
    n2.putRelation(relation('rel_rejected', 'rule1', 'sys_shop', 'affects', { targetType: 'node', status: 'rejected', description: '曾建议培养影响商城，已拒绝' }))
    n2.putRelation(relation('rel_conflict', 'rule1', 'rule2', 'conflicts_with', { description: '培养与保底数值口径已确认冲突' }))
    n2.saveWorkState({ id: 'work_open', title: '示例系统平衡调整', system: '示例系统', status: 'open', stage: '验证难度', currentTasks: ['补测 10 抽保底'], linkedMemoryIds: ['rule1'], createdAt: '2026-12-30T09:00:00.000Z', updatedAt: '2026-12-31T09:00:00.000Z' })
    n2.saveWorkState({ id: 'work_done', title: '示例系统已完成工作', system: '示例系统', status: 'done', currentTasks: ['已交付'], linkedMemoryIds: ['rule2'], createdAt: '2026-12-20T09:00:00.000Z', updatedAt: '2026-12-21T09:00:00.000Z' })

    const ctx = getSystemContext(store, 'n2', { targetId: 'sys_hunter', format: 'context', now: NOW })
    assert.equal(ctx.target.id, 'sys_hunter')
    assert.equal(ctx.target.title, '示例系统')
    assert.deepEqual(ctx.sections.map((s) => s.key), ['overview', 'current_rules', 'constraints', 'recent_changes', 'files', 'open_work', 'risks', 'related_systems'])
    const byKey = Object.fromEntries(ctx.sections.map((s) => [s.key, s.items]))
    assert.ok(byKey.current_rules.some((i) => i.id === 'rule1'))
    assert.ok(byKey.current_rules.some((i) => i.id === 'rule2'))
    assert.ok(byKey.current_rules.some((i) => i.id === 'risk'))
    assert.ok(byKey.constraints.some((i) => i.id === 'rule1'))
    assert.ok(byKey.recent_changes.length > 0)
    assert.ok(byKey.files.some((i) => i.id === 'doc_cfg' && i.title === 'config/hunter.xlsx'))
    assert.ok(byKey.open_work.some((i) => i.id === 'work_open'))
    assert.ok(!byKey.open_work.some((i) => i.id === 'work_done'))
    assert.ok(byKey.risks.some((i) => i.id === 'risk' && i.riskType === 'revalidation'))
    assert.ok(byKey.risks.some((i) => i.id === 'rel_conflict' && i.riskType === 'confirmed_conflict'))
    assert.ok(byKey.risks.some((i) => i.id === 'rel_rejected' && i.riskType === 'rejected_relation'))
    assert.deepEqual(byKey.related_systems.map((i) => i.id), ['sys_equip'], 'suggested relation must not become a related system')
    assert.match(ctx.markdown, /# 系统上下文：示例系统/)
    assert.match(ctx.markdown, /已确认/)
    assert.match(ctx.markdown, /推断\/未验证/)
    assert.match(ctx.markdown, /示例系统机体培养规则/)
    assert.match(ctx.markdown, /config\/hunter\.xlsx/)
    assert.match(ctx.markdown, /示例系统平衡调整/)
    assert.match(ctx.markdown, /已确认冲突/)
    assert.ok(ctx.counts.currentRules >= 3)
    assert.ok(ctx.missing.includes('related_systems') === false)
    assert.ok(ctx.counts.risks >= 3)

    const fromEntry = getSystemContext(store, 'n2', { targetId: 'rule2', format: 'context', now: NOW })
    assert.equal(fromEntry.target.id, 'rule2')
    assert.equal(fromEntry.target.kind, 'entry')
    assert.equal(fromEntry.target.anchorId, 'sys_hunter')
    assert.ok(fromEntry.sections.find((s) => s.key === 'current_rules').items.some((i) => i.id === 'rule1'))

    const proposal = getSystemContext(store, 'n2', { targetId: 'sys_hunter', format: 'proposal', now: NOW })
    assert.match(proposal.markdown, /系统策划案骨架：示例系统/)
    assert.match(proposal.markdown, /当前生效规则/)
    assert.match(proposal.markdown, /待确认问题/)
    assert.doesNotMatch(proposal.markdown, /商城礼包.*已确认关联/)
    assert.match(proposal.markdown, /不虚构/)

    const handoff = getSystemContext(store, 'n2', { targetId: 'sys_hunter', format: 'handoff', now: NOW })
    assert.match(handoff.markdown, /交接摘要：示例系统/)
    assert.match(handoff.markdown, /当前生效规则/)
    assert.ok(handoff.markdown.length < ctx.markdown.length || handoff.markdown.length < proposal.markdown.length)

    const empty = getSystemContext(store, 'n2', { targetId: 'sys_lonely', format: 'context', now: NOW })
    assert.ok(empty.missing.includes('current_rules'))
    assert.match(empty.markdown, /暂无记录/)

    await assert.rejects(async () => getSystemContext(store, 'n2', { targetId: 'missing_target', now: NOW }), /target not found/)
    // 空间隔离：n2 的目标在其他空间不可见；查询也不串数据。
    await assert.rejects(async () => getSystemContext(store, 'other', { targetId: 'sys_hunter', now: NOW }), /target not found/)
    const otherSearch = answerProjectQuestion(store, 'other', { query: '示例系统', now: NOW })
    assert.equal(otherSearch.kind, 'search')
    assert.equal(otherSearch.highlightIds.length, 0)
    assert.ok(!otherSearch.answer.includes('现行记忆、'))
    assert.equal(other.listEntries().length, 0)
  } finally { store.close() }
})
