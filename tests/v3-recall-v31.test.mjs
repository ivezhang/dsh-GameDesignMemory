import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { openV3Store } from '../lib/v3/storage.js'
import {
  recall, formatRecallContext, expandRecallItems, classifyRecallTask, TASK_RECALL_POLICY,
  recordRecallExposure
} from '../lib/v3/recall.js'
import { estimateTokens } from '../lib/v3/text.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

async function tempDir(tag) {
  return mkdtemp(path.join(tmpdir(), 'zhiwei-recall-v31-' + tag + '-'))
}

function entry(id, title, over = {}) {
  const now = new Date().toISOString()
  return {
    id, title, brief: over.brief || title, content: over.content || title, deep: over.deep || '',
    type: over.type || 'rule', domains: over.domains || ['combat'], tags: over.tags || [],
    status: over.status || 'active', scope: 'project', projectId: over.projectId || 'n2',
    protectionLevel: over.protectionLevel || 'normal', confidence: 0.9, importance: 0.5, pinned: false,
    createdAt: over.createdAt || now, updatedAt: over.updatedAt || now,
    validFrom: over.validFrom || now, validTo: over.validTo || '',
    supersedes: over.supersedes || '', supersededBy: over.supersededBy || '',
    facts: over.facts || [], evidence: over.evidence || [{ id: 'ev1', content: over.evidenceText || title }],
    versions: over.versions || [], sourceVersion: over.sourceVersion || '', ...over
  }
}

test('recall v3.1: task classifier and policy table cover six task types plus general', () => {
  const cases = [
    ['修改冷却配置字段', 'config'],
    ['核对奖励表外键和数值', 'config'],
    ['设计新玩法时冷却方案怎么取舍', 'design'],
    ['战斗玩法设计原则是什么', 'design'],
    ['玩家反馈无法领取奖励怎么处理', 'player'],
    ['玩家投诉 移动端 领取没反应', 'player'],
    ['节日活动礼包怎么投放', 'operation'],
    ['活动礼包长期经济价值怎么评估', 'operation'],
    ['编写示例系统策划案需要哪些系统认知', 'doc'],
    ['活动文档写作规范是什么', 'doc'],
    ['修复存档写不上 bug', 'fix'],
    ['奖励发放报错怎么排查', 'fix'],
    ['能量条累计阈值是多少', 'general'],
    ['', 'general']
  ]
  for (const [text, expected] of cases) assert.equal(classifyRecallTask(text), expected, text)
  assert.equal(classifyRecallTask({ query: '生成系统交接摘要要包含什么' }), 'doc')
  assert.equal(classifyRecallTask({ task: '玩家投诉奖励不到账' }), 'player')
  for (const key of ['config', 'design', 'player', 'operation', 'doc', 'fix', 'general']) {
    const policy = TASK_RECALL_POLICY[key]
    assert.ok(policy, key)
    assert.ok(Array.isArray(policy.preferredTypes))
    assert.ok(Array.isArray(policy.preferredDomains))
    assert.ok(Array.isArray(policy.expansionTerms))
    assert.equal(typeof policy.typeWeights, 'object')
    assert.equal(typeof policy.domainWeights, 'object')
    assert.equal(typeof policy.preferHistory, 'boolean')
    assert.ok(policy.typeWeights && policy.domainWeights && typeof policy.expansionWeight === 'number' && typeof policy.maxExpansionBoost === 'number')
  }
  assert.equal(TASK_RECALL_POLICY.design.preferHistory, true)
  assert.equal(TASK_RECALL_POLICY.config.preferHistory, false)
  assert.deepEqual(TASK_RECALL_POLICY.general.expansionTerms, [])
})

test('recall v3.1: task strategy re-ranks relevant knowledge, never admits unrelated policy-term matches', async () => {
  const dir = await tempDir('policy')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  db.putEntry(entry('cool', '冷却配置字段 cooldownMs 现行规则', {
    brief: '冷却配置字段 cooldownMs 单位为毫秒；默认 10000，上限 60000。',
    content: '冷却配置字段 cooldownMs 为整数毫秒，默认 10000，上限 60000，按技能 ID 生效。',
    domains: ['combat', 'tech'], tags: ['冷却', '配置', '字段', 'cooldownMs']
  }))
  db.putEntry(entry('generic_field', '字段定义规范：字段命名与默认值', {
    brief: '字段定义规范描述默认值、上限与命名约定。',
    content: '这里只讨论字段定义、默认值和上限的通用命名规范，不涉及任何技能冷却。',
    type: 'rule', domains: ['tech'], tags: ['字段定义', '默认值']
  }))
  db.putEntry(entry('protected_backup', '修改配置前先备份', {
    brief: '修改配置前必须先备份。', content: '修改配置前先备份。', type: 'convention',
    protectionLevel: 'protected', domains: ['tech'], tags: ['配置', '备份']
  }))
  db.putEntry(entry('protected_unrelated', '季度汇报模板', {
    brief: '季度汇报模板：蓝白配色。', content: '季度汇报模板与功能配置无关。', type: 'convention',
    protectionLevel: 'protected', domains: ['operation'], tags: ['汇报']
  }))
  let r = recall(store, 'n2', { query: '修改冷却配置会涉及哪些字段', limit: 6 })
  assert.equal(r.taskType, 'config')
  assert.equal(r.strategy.taskType, 'config')
  assert.equal(r.items[0].id, 'cool')
  assert.ok(r.items[0].reasons.some((reason) => reason.includes('任务策略')))
  assert.ok(r.items[0].reasons.some((reason) => reason.includes('FTS5/BM25')))
  assert.equal(r.items.some((item) => item.id === 'generic_field'), false, '策略词“字段定义/默认值”不得把无关条目带入')
  assert.equal(r.items.some((item) => item.id === 'protected_unrelated'), false)
  // 受保护只加 0.15 的微调，不能越权压过直接相关条目；真正相关的受保护约定仍可正常召回。
  assert.equal(r.items[0].id, 'cool')
  const protectedResult = recall(store, 'n2', { query: '修改配置前必须先备份吗', limit: 6 })
  assert.equal(protectedResult.items[0].id, 'protected_backup')
  // 设计策略：同样相关时优先历史方案/决策并给出策略理由。
  db.putEntry(entry('hist', '示例系统冷却方案历史决策与取舍', {
    brief: '历史方案比较即时冷却与蓄力冷却，最终选择即时冷却。',
    content: '冷却方案历史决策：比较即时冷却与蓄力冷却的取舍，原因是连续手感。',
    type: 'decision', domains: ['combat'], tags: ['冷却方案', '历史决策', '取舍']
  }))
  db.putEntry(entry('plain', '示例系统冷却方案说明', {
    brief: '冷却方案说明：默认冷却 10 秒。', content: '冷却方案说明，默认冷却 10 秒。',
    type: 'reference', domains: ['combat'], tags: ['冷却方案']
  }))
  r = recall(store, 'n2', { query: '设计新玩法时冷却方案怎么取舍', limit: 6 })
  assert.equal(r.taskType, 'design')
  assert.equal(r.items[0].id, 'hist')
  assert.ok(r.items[0].reasons.some((reason) => reason.includes('偏好') || reason.includes('历史')))
  // 显式 taskType 覆盖只在合法枚举内生效。
  r = recall(store, 'n2', { query: '冷却方案', taskType: 'doc', limit: 3 })
  assert.equal(r.taskType, 'doc')
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('recall v3.1: level 1/2/3 progressive fields, token budget, and context rendering', async () => {
  const dir = await tempDir('levels')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  const facts = Array.from({ length: 9 }, (_, i) => ({ label: '字段' + i, value: '值' + i }))
  const evidence = Array.from({ length: 8 }, (_, i) => ({
    id: 'ev' + i, content: '证据摘录 ' + i + '：' + '配置校验通过。'.repeat(6), filePath: 'config/table.csv', locator: 'row ' + i
  }))
  const versions = Array.from({ length: 6 }, (_, i) => ({
    version: i + 1, title: '规则 v' + (i + 1), changeType: i ? 'refine' : 'create', changeReason: '原因 ' + (i + 1), createdAt: '2026-12-' + String(10 + i).padStart(2, '0') + 'T00:00:00.000Z'
  }))
  db.putEntry(entry('deep_rule', '冷却配置字段与保底规则详细说明', {
    brief: '冷却配置字段默认 10000 毫秒，上限 60000。',
    content: '这是第二层内容：冷却配置字段的完整规则与使用条件。'.repeat(4),
    deep: '这是第三层细节：什么时候用、为什么、如何执行，以及坑和例外。'.repeat(3),
    type: 'rule', domains: ['combat', 'tech'], tags: ['冷却', '配置', '保底'],
    facts, evidence, versions, sourceVersion: 'cfg-20261220'
  }))
  const common = { query: '冷却配置字段 保底规则说明', tokenBudget: 5000, limit: 3 }
  const l1 = recall(store, 'n2', { ...common, level: 1 })
  const l2 = recall(store, 'n2', { ...common, level: 2 })
  const l3 = recall(store, 'n2', { ...common, level: 3 })
  assert.equal(l1.items.length, 1)
  assert.equal(l1.level, 1)
  assert.equal('content' in l1.items[0], false)
  assert.equal('facts' in l1.items[0], false)
  assert.equal('deep' in l1.items[0], false)
  assert.equal('evidence' in l1.items[0], false)
  assert.ok(l1.items[0].brief)
  assert.equal(l2.level, 2)
  assert.ok(l2.items[0].content.includes('第二层内容'))
  assert.equal(l2.items[0].facts.length, 6, 'facts 摘要最多 6 条')
  assert.equal('deep' in l2.items[0], false)
  assert.equal('evidence' in l2.items[0], false)
  assert.equal('versions' in l2.items[0], false)
  assert.equal(l3.level, 3)
  assert.ok(l3.items[0].deep.includes('第三层细节'))
  assert.equal(l3.items[0].evidence.length, 5, '证据摘录最多 5 条')
  assert.equal(l3.items[0].versions.length, 3, '版本摘要最多 3 版')
  assert.equal(l3.items[0].versions[0].version, 6, '版本摘要按最新在前')
  assert.equal(l3.items[0].sourceVersion, 'cfg-20261220')
  assert.ok(l1.tokensEstimate < l2.tokensEstimate && l2.tokensEstimate < l3.tokensEstimate)
  for (const r of [l1, l2, l3]) assert.ok(r.tokensEstimate <= 5000)
  const ctx1 = formatRecallContext(l1), ctx2 = formatRecallContext(l2), ctx3 = formatRecallContext(l3)
  assert.ok(!ctx1.includes('内容：') && !ctx1.includes('要点：'))
  assert.ok(ctx2.includes('内容：') && ctx2.includes('要点：') && !ctx2.includes('细节：') && !ctx2.includes('依据：'))
  assert.ok(ctx3.includes('细节：') && ctx3.includes('依据：') && ctx3.includes('版本：') && ctx3.includes('来源版本：'))
  assert.ok(estimateTokens(ctx1) < estimateTokens(ctx2) && estimateTokens(ctx2) < estimateTokens(ctx3))
  // 紧预算：仍然只保留一层可承受的信息量，并且 tokensEstimate 不越界。
  const tight = recall(store, 'n2', { ...common, level: 3, tokenBudget: 140 })
  assert.equal(tight.items.length >= 1, true)
  assert.ok(tight.tokensEstimate <= 140, 'strict token budget: ' + tight.tokensEstimate)
  assert.ok(tight.items[0].title && tight.items[0].brief)
  assert.equal(tight.level, 3)
  // 空结果的上下文提示保持兼容。
  const empty = recall(store, 'n2', { query: '空结果专用词条' })
  assert.equal(empty.empty, true)
  assert.match(formatRecallContext(empty), /无可召回/)
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('recall v3.1: expandRecallItems is space-isolated, ordered, validity-aware and budgeted', async () => {
  const dir = await tempDir('expand')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  store.createSpace({ id: 'other', name: 'Other', kind: 'project' })
  const n2 = store.spaceDb('n2')
  const other = store.spaceDb('other')
  n2.putEntry(entry('current', '当前有效规则', {
    brief: '当前规则摘要', content: '当前规则详细内容。'.repeat(20), deep: '第三层执行细节。',
    facts: [{ label: '上限', value: '100' }],
    evidence: Array.from({ length: 7 }, (_, i) => ({ id: 'e' + i, content: '当前证据 ' + i })), versions: [{ version: 1, changeReason: '创建' }]
  }))
  n2.putEntry(entry('expired', '已过期规则', { status: 'active', validTo: '2020-01-01T00:00:00.000Z' }))
  n2.putEntry(entry('deprecated', '已废弃规则', { status: 'deprecated' }))
  n2.putEntry(entry('draft', '草稿规则', { status: 'draft' }))
  other.putEntry(entry('leak', '其他空间规则', { projectId: 'other' }))
  let out = expandRecallItems(store, 'n2', ['current', 'expired', 'missing', 'leak', 'current'], 3, { tokenBudget: 3000 })
  assert.equal(out.spaceId, 'n2')
  assert.equal(out.level, 3)
  assert.deepEqual(out.items.map((item) => item.id), ['current', 'expired'])
  assert.equal(out.items[0].validity, 'current')
  assert.equal(out.items[0].deep, '第三层执行细节。')
  assert.equal(out.items[0].evidence.length, 5)
  assert.equal(out.items[1].validity, 'expired')
  assert.notEqual(out.items[1].validity, 'current')
  assert.deepEqual(out.missingIds, ['missing', 'leak'])
  assert.equal(out.items.some((item) => item.id === 'leak'), false)
  assert.ok(out.tokensEstimate <= 3000)
  out = expandRecallItems(store, 'n2', ['deprecated', 'draft'], 2, { tokenBudget: 2000 })
  assert.deepEqual(out.items.map((item) => [item.id, item.validity]), [['deprecated', 'deprecated'], ['draft', 'draft']])
  assert.equal('deep' in out.items[0], false)
  const tight = expandRecallItems(store, 'n2', ['current'], 3, { tokenBudget: 100 })
  assert.ok(tight.tokensEstimate <= 100)
  assert.equal(tight.items[0].id, 'current')
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('recall v3.1: explicit feedback adjusts bounded score, decays over time; exposure is ignored', async () => {
  const dir = await tempDir('feedback')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  const base = { brief: '保底抽取规则说明：每 10 抽触发保底并清零计数。', content: '保底抽取规则说明：每 10 抽触发保底并清零计数。' }
  db.putEntry(entry('fa', '保底抽取规则说明 A', { ...base, updatedAt: '2026-12-22T00:00:00.000Z' }))
  db.putEntry(entry('fb', '保底抽取规则说明 B', { ...base, updatedAt: '2026-12-17T00:00:00.000Z' }))
  const query = '保底抽取规则说明'
  let before = recall(store, 'n2', { query, limit: 3 })
  assert.equal(before.items[0].id, 'fa')
  const scoreA0 = before.items.find((item) => item.id === 'fa').score
  const scoreB0 = before.items.find((item) => item.id === 'fb').score
  // 100 次曝光不改变分数、不生成反馈理由、也不把 exposure 当价值。
  for (let i = 0; i < 100; i++) recordRecallExposure(store, 'n2', { query, items: [{ id: 'fb' }] })
  let afterExposure = recall(store, 'n2', { query, limit: 3 })
  assert.equal(afterExposure.items[0].id, 'fa')
  const itemA = afterExposure.items.find((item) => item.id === 'fa')
  const itemB = afterExposure.items.find((item) => item.id === 'fb')
  assert.equal(itemA.feedback, null)
  assert.equal(itemB.feedback, null)
  assert.equal(itemA.score, scoreA0)
  assert.equal(itemB.score, scoreB0)
  assert.ok(itemA.reasons.every((reason) => !reason.includes('用户反馈')))
  // 显式反馈：B 有用，A 记错，排序翻转且幅度受限。
  db.recordRecallSignal('fb', 'useful', { query })
  db.recordRecallSignal('fa', 'wrong', { query })
  const adjusted = recall(store, 'n2', { query, limit: 3 })
  assert.equal(adjusted.items[0].id, 'fb')
  const a = adjusted.items.find((item) => item.id === 'fa')
  const b = adjusted.items.find((item) => item.id === 'fb')
  assert.equal(b.feedback.counts.useful, 1)
  assert.equal(a.feedback.counts.wrong, 1)
  assert.ok(b.feedback.multiplier > 1 && b.feedback.multiplier <= 1.15)
  assert.ok(a.feedback.multiplier >= 0.75 && a.feedback.multiplier < 1)
  assert.ok(b.reasons.some((reason) => reason.includes('用户反馈：') && reason.includes('有帮助')))
  assert.ok(a.reasons.some((reason) => reason.includes('用户反馈：') && reason.includes('记错')))
  // 极端重复反馈也不能超出 0.75～1.15 的边界。
  for (let i = 0; i < 80; i++) {
    db.recordRecallSignal('fb', 'unrelated', { query })
    db.recordRecallSignal('fa', 'useful', { query })
  }
  const bounded = recall(store, 'n2', { query, limit: 3 })
  for (const item of bounded.items) {
    assert.ok(item.feedback.multiplier >= 0.75 && item.feedback.multiplier <= 1.15)
  }
  // 缺关键内容为轻微负反馈并给出明确提示。
  db.putEntry(entry('miss', '能量恢复速率补充说明', { brief: '能量恢复速率补充说明：每秒 2 点。', content: '能量恢复速率补充说明：每秒 2 点。' }))
  db.recordRecallSignal('miss', 'missing', { query: '能量恢复速率' })
  const missResult = recall(store, 'n2', { query: '能量恢复速率', limit: 3 })
  const miss = missResult.items.find((item) => item.id === 'miss')
  assert.equal(miss.feedback.counts.missing, 1)
  assert.ok(miss.feedback.multiplier < 1 && miss.feedback.multiplier >= 0.75)
  assert.ok(miss.reasons.some((reason) => reason.includes('缺少关键内容')))
  // 旧反馈按约 90 天半衰衰减：同样一条 useful，新反馈权重高于 400 天前反馈，且仍受限。
  db.putEntry(entry('fresh', '反馈衰减测试 规则 新鲜', { ...base, brief: '反馈衰减测试 规则 新鲜。', content: '反馈衰减测试 规则 新鲜。' }))
  db.putEntry(entry('stale', '反馈衰减测试 规则 陈旧', { ...base, brief: '反馈衰减测试 规则 陈旧。', content: '反馈衰减测试 规则 陈旧。' }))
  const freshId = db.recordRecallSignal('fresh', 'useful', { query: '反馈衰减测试 规则' })
  const staleId = db.recordRecallSignal('stale', 'useful', { query: '反馈衰减测试 规则' })
  const oldStamp = new Date(Date.now() - 400 * 86400000).toISOString()
  db.db.prepare('UPDATE recall_signals SET created_at=? WHERE id=?').run(oldStamp, staleId)
  const decay = recall(store, 'n2', { query: '反馈衰减测试 规则', limit: 5 })
  const freshItem = decay.items.find((item) => item.id === 'fresh')
  const staleItem = decay.items.find((item) => item.id === 'stale')
  assert.ok(freshItem && staleItem)
  assert.ok(freshItem.feedback.weightedImpact > staleItem.feedback.weightedImpact, 'fresh ' + freshId + ' > stale ' + staleId)
  assert.ok(freshItem.feedback.multiplier > staleItem.feedback.multiplier)
  assert.ok(staleItem.feedback.multiplier >= 1 && freshItem.feedback.multiplier <= 1.15)
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('recall v3.1: only confirmed relations expand results; suggested/rejected and inactive targets do not', async () => {
  const dir = await tempDir('relations')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  db.putEntry(entry('seed', '关系扩展种子规则', { brief: '关系扩展种子规则说明。', content: '关系扩展种子规则说明。' }))
  db.putEntry(entry('target', '关系扩展目标规则', { brief: '关系扩展目标规则说明。', content: '关系扩展目标规则说明。' }))
  db.putRelation({ id: 'rel1', sourceType: 'memory', sourceId: 'seed', targetType: 'memory', targetId: 'target', relationType: 'references', status: 'suggested', confidence: 0.6 })
  // 仅让 FTS 找到 seed，确保 target 只能通过已确认关系扩展进入，而不是词面直接命中。
  const realSearch = db.ftsSearch.bind(db)
  db.ftsSearch = (query, opts) => realSearch(query, opts).filter((hit) => hit.entry.id === 'seed')
  let r = recall(store, 'n2', { query: '关系扩展目标', limit: 6 })
  assert.deepEqual(r.items.map((item) => item.id), ['seed'])
  db.putRelation({ id: 'rel1', sourceType: 'memory', sourceId: 'seed', targetType: 'memory', targetId: 'target', relationType: 'references', status: 'rejected', confidence: 0.6, updatedAt: new Date().toISOString() })
  r = recall(store, 'n2', { query: '关系扩展目标', limit: 6 })
  assert.deepEqual(r.items.map((item) => item.id), ['seed'])
  db.putRelation({ id: 'rel1', sourceType: 'memory', sourceId: 'seed', targetType: 'memory', targetId: 'target', relationType: 'references', status: 'confirmed', confidence: 0.9, validTo: '' })
  r = recall(store, 'n2', { query: '关系扩展目标', limit: 6 })
  assert.deepEqual(r.items.map((item) => item.id).sort(), ['seed', 'target'])
  const target = r.items.find((item) => item.id === 'target')
  assert.equal(target.direct, false)
  assert.ok(target.reasons.some((reason) => reason.includes('已确认关系扩展')))
  // 目标失效后不得再通过关系进入现行召回。
  db.putEntry(entry('target', '关系扩展目标规则', { brief: '关系扩展目标规则说明。', content: '关系扩展目标规则说明。', validTo: '2020-01-01T00:00:00.000Z' }))
  r = recall(store, 'n2', { query: '关系扩展目标', limit: 6 })
  assert.equal(r.items.some((item) => item.id === 'target'), false)
  store.close()
  await rm(dir, { recursive: true, force: true })
})

test('recall v3.1: standalone evaluation tool runs with built-in dataset and writes report', async () => {
  const dir = await tempDir('eval')
  const out = path.join(dir, 'report.json')
  const run = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'eval-recall-v31.mjs'), '--format', 'json', '--out', out], {
    cwd: ROOT, encoding: 'utf8', timeout: 60000
  })
  assert.equal(run.status, 0, run.stderr || run.stdout)
  const report = JSON.parse(run.stdout)
  assert.ok(report.metrics.queries >= 20)
  assert.ok(report.metrics.queries > 0)
  assert.ok(report.dataset)
  for (const type of ['config', 'design', 'player', 'operation', 'doc', 'fix']) {
    assert.ok(report.metrics.byTaskType[type] && report.metrics.byTaskType[type].queries > 0, type)
  }
  assert.ok(report.metrics.hitAt1 >= 0.9, 'hit@1 ' + report.metrics.hitAt1)
  assert.ok(report.metrics.hitAt3 >= report.metrics.hitAt1)
  assert.ok(report.metrics.mrr >= 0.9)
  assert.ok(report.metrics.ndcgAt3 >= 0.8)
  assert.equal(report.metrics.emptyResultAccuracy, 1)
  assert.equal(report.metrics.forbiddenLeakageCount, 0)
  assert.equal(report.metrics.inactiveLeakageCount, 0)
  assert.ok(report.metrics.taskClassificationAccuracy >= 0.95)
  const lv = report.compression.levels
  assert.ok(lv.level1.resultTokens < lv.level2.resultTokens && lv.level2.resultTokens < lv.level3.resultTokens)
  assert.equal(lv.level1.hasDeep, false)
  assert.equal(lv.level2.hasEvidence, false)
  assert.equal(lv.level3.hasDeep, true)
  assert.equal(lv.level3.hasEvidence, true)
  assert.ok(report.markdown.includes('# 知微 3.1 召回评测摘要'))
  const saved = JSON.parse(await readFile(out, 'utf8'))
  assert.deepEqual(saved.metrics, report.metrics)
  // 内置数据集至少 20 条查询，且包含状态、关系、保护、反馈、三层压缩用例。
  const dataset = JSON.parse(await readFile(path.join(ROOT, 'tools', 'recall-dataset-v31.json'), 'utf8'))
  assert.ok(dataset.queries.length >= 20)
  assert.ok(dataset.feedback.length >= 3)
  assert.ok(dataset.relations.some((rel) => rel.status === 'suggested'))
  assert.ok(dataset.relations.some((rel) => rel.status === 'rejected'))
  assert.ok(dataset.entries.some((item) => item.protectionLevel === 'protected'))
  assert.ok(dataset.entries.some((item) => item.validTo && new Date(item.validTo).getTime() < Date.now()))
  assert.ok(dataset.queries.some((q) => q.options && q.options.level === 3))
  await rm(dir, { recursive: true, force: true })
})
