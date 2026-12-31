import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openV3Store } from '../lib/v3/storage.js'
import {
  classifyDecisionState,
  extractPassiveCandidates,
  candidateSubjectKey,
  findCandidateMergeTarget,
  isPrivateContent,
  sanitizeTurns,
  filterProjectTurns
} from '../lib/v3/passive.js'
import {
  canonicalWorkStatus,
  saveWorkState,
  listWorkStates,
  findMatchingWorkState,
  resumeWork,
  workResumeMarkdown,
  inferWorkSuggestion,
  applyWorkConversation
} from '../lib/v3/cognition.js'

async function tempDir(tag) {
  return mkdtemp(path.join(tmpdir(), 'zhiwei-v31-' + tag + '-'))
}

test('v31 decision state: exploration, discussion, prototype, confirmed, rejected and temporary are distinct', () => {
  const cases = [
    ['我感觉可以试试', 'exploring'],
    ['要不改成这样？', 'discussion'],
    ['先按这个做原型', 'prototype'],
    ['就这么定了', 'confirmed'],
    ['就用第一版', 'confirmed'],
    ['第三种好，放进计划里', 'confirmed'],
    ['冷却改成10秒', 'confirmed'],
    ['以后都这么做', 'confirmed'],
    ['这个取消', 'rejected'],
    ['之前那个不用了', 'rejected'],
    ['暂时先这样', 'temporary'],
    ['暂时先不改', 'temporary']
  ]
  for (const [text, expected] of cases) assert.equal(classifyDecisionState(text), expected, text)
  assert.equal(classifyDecisionState('保底怎么算？'), 'none')
  assert.equal(classifyDecisionState('这个系统怎么设计？'), 'none')
})

test('v31 passive extraction: all short decisions resolve context; exploration never becomes long-term rule', () => {
  const context = [
    { role: 'assistant', text: '冷却方案有三个版本：第一版即时冷却，第二版蓄力冷却，第三版无冷却。' }
  ]
  const phrases = [
    '就用第一版', '这个取消', '冷却改成10秒', '以后都这么做', '暂时先不改',
    '第三种好，放进计划里', '我感觉可以试试', '要不改成这样？', '先按这个做原型',
    '就这么定了', '之前那个不用了', '暂时先这样'
  ]
  const items = extractPassiveCandidates([...context, ...phrases.map((text) => ({ role: 'user', text }))])
  const byQuote = (q) => items.find((i) => i.evidenceQuote.includes(q))
  for (const phrase of phrases) assert.ok(byQuote(phrase), 'missing candidate: ' + phrase)
  // 短句意图清晰，且前文有可定位的“冷却方案”。
  for (const phrase of ['就用第一版', '这个取消', '以后都这么做', '第三种好', '就这么定了', '之前那个不用了']) {
    assert.equal(byQuote(phrase).needsReview, false, phrase)
  }
  assert.equal(byQuote('就用第一版').decisionState, 'confirmed')
  assert.equal(byQuote('就用第一版').recordPolicy, 'long_term')
  assert.equal(byQuote('就用第一版').kind, 'durable')
  assert.equal(byQuote('就用第一版').subjectKey, 'topic:冷却')
  assert.equal(byQuote('用第一版').value, '第一版')
  assert.equal(byQuote('用第一版').contextQuotes[0].role, 'assistant')

  assert.equal(byQuote('这个取消').decisionState, 'rejected')
  assert.equal(byQuote('这个取消').action, 'reject')
  assert.match(byQuote('这个取消').title, /否决：冷却/)
  assert.equal(byQuote('之前那个不用了').decisionState, 'rejected')

  const cooldown = byQuote('冷却改成10秒')
  assert.equal(cooldown.decisionState, 'confirmed')
  assert.equal(cooldown.subject, '冷却')
  assert.equal(cooldown.value, '10秒')
  assert.equal(cooldown.type, 'rule')
  assert.equal(cooldown.subjectKey, 'topic:冷却')

  assert.equal(byQuote('第三种好').decisionState, 'confirmed')
  assert.equal(byQuote('第三种好').value, '第三种')
  assert.match(byQuote('第三种好').title, /纳入计划/)
  assert.equal(byQuote('以后都这么做').recordPolicy, 'long_term')

  for (const phrase of ['我感觉可以试试', '要不改成这样？', '先按这个做原型', '暂时先不改', '暂时先这样']) {
    const c = byQuote(phrase)
    assert.equal(c.decisionState === 'temporary' ? 'temporary' : c.decisionState, c.decisionState)
    assert.equal(c.kind, 'ephemeral', phrase)
    assert.equal(c.status, 'inbox', phrase)
    assert.equal(c.recordPolicy, 'working_state', phrase)
  }
  assert.equal(byQuote('我感觉可以试试').decisionState, 'exploring')
  assert.equal(byQuote('我感觉可以试试').type, 'proposal')
  assert.equal(byQuote('要不改成这样？').decisionState, 'discussion')
  assert.equal(byQuote('先按这个做原型').decisionState, 'prototype')
  assert.equal(byQuote('暂时先不改').decisionState, 'temporary')
})

test('v31 passive extraction: unresolved pronouns stay pending; pure knowledge questions are ignored', () => {
  const ambiguous = extractPassiveCandidates([
    { role: 'user', text: '就用第一版。' },
    { role: 'user', text: '第三种好，放进计划里。' },
    { role: 'user', text: '这个取消。' },
    { role: 'user', text: '之前那个不用了。' },
    { role: 'user', text: '暂时先不改。' }
  ])
  for (const item of ambiguous) {
    assert.equal(item.needsReview, true, item.evidenceQuote)
    assert.match(item.uncertaintyReason, /指代|上下文|前文/, item.evidenceQuote)
  }
  assert.ok(ambiguous.slice(0, 4).every((i) => i.status === 'pending'))
  assert.equal(ambiguous.find((i) => i.evidenceQuote.includes('暂时先不改')).status, 'inbox')

  const noContextWorking = extractPassiveCandidates([
    { role: 'user', text: '我感觉可以试试。' },
    { role: 'user', text: '要不改成这样？' },
    { role: 'user', text: '先按这个做原型。' }
  ])
  assert.equal(noContextWorking.length, 3)
  for (const item of noContextWorking) {
    assert.equal(item.kind, 'ephemeral')
    assert.equal(item.status, 'inbox')
    assert.equal(item.recordPolicy, 'working_state')
    assert.equal(item.needsReview, true)
  }

  const noise = extractPassiveCandidates([
    { role: 'user', text: '保底怎么算？' },
    { role: 'user', text: '这个系统怎么设计？' },
    { role: 'assistant', text: '建议把冷却改成10秒。' },
    { role: 'user', text: '已交付。' }
  ])
  assert.equal(noise.length, 0)
})

test('v31 passive dedupe: stable subject keys find same-topic targets and ignore unrelated memories', () => {
  const a = extractPassiveCandidates([{ role: 'user', text: '冷却改成10秒。' }])[0]
  const b = extractPassiveCandidates([{ role: 'user', text: '冷却改成8秒。' }])[0]
  const c = extractPassiveCandidates([{ role: 'user', text: '冷却暂时先不改。' }])[0]
  assert.equal(a.subjectKey, b.subjectKey)
  assert.equal(a.subjectKey, c.subjectKey)
  assert.equal(candidateSubjectKey(a), a.subjectKey)
  assert.match(a.subjectKey, /^topic:冷却$/)

  const target = findCandidateMergeTarget(b, [
    { id: 'other', title: '示例系统抽取概率', subjectKey: 'topic:示例系统', status: 'active' },
    { id: 'old', title: '冷却改为 8秒', subjectKey: 'topic:冷却', status: 'active' }
  ])
  assert.equal(target.id, 'old')
  assert.equal(findCandidateMergeTarget(b, [{ id: 'x', title: '示例系统抽取概率', status: 'active' }]), null)
  // 老条目即使没有显式 subjectKey，也从标题恢复主题。
  assert.equal(findCandidateMergeTarget(b, [{ id: 'legacy', title: '冷却改为12秒', status: 'active' }]).id, 'legacy')

  const rejected = extractPassiveCandidates([{ role: 'user', text: '这个方案不用了。' }, { role: 'assistant', text: '旧版冷却方案：每回合重置。' }]).find((i) => i.action === 'reject')
  assert.ok(rejected)
  assert.equal(rejected.supersedesSubject, rejected.subjectKey)
})

test('v31 privacy: personal life content is isolated without flagging business health, combat, growth or economy wording', () => {
  const privateLines = [
    '我最近失眠很严重，想去医院看看。',
    '我头疼，先不聊工作。',
    '周末打算陪家人去旅游。',
    '我最近在减脂。',
    '孩子发烧了。',
    '房贷压力很大。',
    '我最近感情问题很烦。',
    '我想请假处理私事。'
  ]
  for (const line of privateLines) assert.equal(isPrivateContent(line), true, line)

  const businessLines = [
    '玩家健康指标偏低，需要调整新手保护。',
    '付费体验和经济效益需要平衡。',
    '系统健康度良好。',
    '战斗伤害系数和角色成长曲线要重算。',
    '我最近在研究玩家健康指标。',
    '我们项目的用户健康度指标要优化。',
    '我在分析游戏收入模型。',
    '项目收入模型需要和商业化节奏对齐。'
  ]
  for (const line of businessLines) assert.equal(isPrivateContent(line), false, line)

  const mixed = sanitizeTurns([{ role: 'user', text: '我最近失眠，先不聊这个。冷却改成10秒。' }])
  assert.equal(mixed[0].private, false)
  assert.equal(mixed[0].privateFiltered, true)
  assert.ok(mixed[0].text.includes('冷却改成10秒'))
  assert.ok(!mixed[0].text.includes('失眠'))

  const filtered = filterProjectTurns([
    { role: 'user', text: '我最近失眠很严重。' },
    { role: 'assistant', text: '先好好休息。' },
    { role: 'user', text: '我最近失眠，先不聊这个。冷却改成10秒。' }
  ])
  assert.equal(filtered.length, 1)
  assert.ok(filtered[0].text.includes('冷却改成10秒'))

  assert.equal(extractPassiveCandidates([{ role: 'user', text: '我最近失眠，周末打算陪家人旅游。' }]).length, 0)
  const mixedCandidates = extractPassiveCandidates([{ role: 'user', text: '我最近失眠，先不聊这个。冷却改成10秒。' }])
  assert.equal(mixedCandidates.length, 1)
  assert.equal(mixedCandidates[0].subject, '冷却')
  assert.ok(!/失眠/.test(mixedCandidates[0].content))
})

test('v31 work states: six canonical statuses, legacy aliases and auto-merge across sessions', async () => {
  assert.equal(canonicalWorkStatus('pending'), 'waiting')
  assert.equal(canonicalWorkStatus('todo'), 'waiting')
  assert.equal(canonicalWorkStatus('completed'), 'done')
  assert.equal(canonicalWorkStatus('in_progress'), 'open')
  assert.equal(canonicalWorkStatus('paused'), 'paused')
  assert.equal(canonicalWorkStatus('verify'), 'verify')
  assert.equal(canonicalWorkStatus('abandoned'), 'abandoned')

  const dir = await tempDir('work-merge')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const statuses = ['open', 'waiting', 'verify', 'done', 'paused', 'abandoned']
  for (let i = 0; i < statuses.length; i++) {
    const saved = saveWorkState(store, 'n2', { id: 'work_' + i, title: '状态示例 ' + i, status: statuses[i] })
    assert.equal(saved.status, statuses[i])
  }
  assert.deepEqual(listWorkStates(store, 'n2').map((s) => s.status).sort(), statuses.slice().sort())

  const first = saveWorkState(store, 'n2', {
    id: 'work_arena', taskKey: 'arena', title: '示例竞技场玩法迭代', status: 'open',
    goal: '优化晋级压力与付费体验', currentTasks: ['确定假人强度'], sessionId: 's1', confirmedConclusions: ['使用Rank匹配']
  })
  const merged = saveWorkState(store, 'n2', {
    title: '示例竞技场玩法迭代', status: 'verify', autoMerge: true,
    currentTasks: ['验证怪物血量'], openQuestions: ['玩家实力与付费梯度对应'], sessionId: 's2'
  })
  assert.equal(merged.id, first.id)
  assert.equal(merged.taskKey, 'arena')
  assert.equal(merged.status, 'verify')
  assert.deepEqual(merged.sessionIds, ['s1', 's2'])
  assert.deepEqual(merged.currentTasks, ['确定假人强度', '验证怪物血量'])
  assert.deepEqual(merged.confirmedConclusions, ['使用Rank匹配'])
  assert.equal(merged.goal, '优化晋级压力与付费体验')
  assert.equal(listWorkStates(store, 'n2').filter((s) => s.title === '示例竞技场玩法迭代').length, 1)
  assert.equal(findMatchingWorkState(store, 'n2', { title: '示例竞技场玩法迭代' }).id, 'work_arena')
  assert.equal(findMatchingWorkState(store, 'n2', { taskKey: 'arena' }).id, 'work_arena')
  // 显式新 id 不误合并。
  const explicitNew = saveWorkState(store, 'n2', { id: 'work_arena_copy', title: '示例竞技场玩法迭代', status: 'open' })
  assert.equal(explicitNew.id, 'work_arena_copy')
  assert.equal(listWorkStates(store, 'n2').filter((s) => s.title === '示例竞技场玩法迭代').length, 2)
  store.close()
})

test('v31 resume: specific continuation finds the right work, generic continuation is ambiguous only when recent candidates are close', async () => {
  const dir = await tempDir('work-resume')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const old = new Date(Date.now() - 48 * 3600 * 1000).toISOString()
  saveWorkState(store, 'n2', {
    id: 'work_arena', taskKey: 'arena', title: '示例竞技场玩法迭代', system: '示例竞技场', status: 'open',
    goal: '优化晋级压力与付费体验', currentTasks: ['确定假人强度与怪物血量'], confirmedConclusions: ['使用Rank匹配'],
    openQuestions: ['玩家实际实力与目标付费梯度的对应'], nextSteps: ['验证难度曲线'], relatedFiles: ['arena.xlsx'],
    linkedMemoryIds: ['mem_rank'], sessionIds: ['s1'], updatedAt: new Date().toISOString()
  })
  saveWorkState(store, 'n2', {
    id: 'work_hunter', taskKey: 'hunter', title: '示例系统升星优化', system: '示例系统', status: 'open',
    goal: '降低升星材料压力', currentTasks: ['盘点升星消耗'], sessionIds: ['s0'], updatedAt: old
  })
  let res = resumeWork(store, 'n2', '继续昨天那个竞技场')
  assert.equal(res.status, 'found')
  assert.equal(res.candidates[0].id, 'work_arena')
  res = resumeWork(store, 'n2', '继续上次的示例竞技场')
  assert.equal(res.status, 'found')
  assert.equal(res.candidates[0].id, 'work_arena')
  res = resumeWork(store, 'n2', '继续昨天那个示例系统')
  assert.equal(res.status, 'found')
  assert.equal(res.candidates[0].id, 'work_hunter')
  res = resumeWork(store, 'n2', '完全无关的内容 xyz')
  assert.equal(res.status, 'none')
  res = resumeWork(store, 'n2', '继续')
  assert.equal(res.status, 'found')
  assert.equal(res.candidates[0].id, 'work_arena')

  const markdown = workResumeMarkdown(res.candidates[0].state)
  assert.match(markdown, /示例竞技场玩法迭代/)
  assert.match(markdown, /优化晋级压力与付费体验/)
  assert.match(markdown, /确定假人强度与怪物血量/)
  assert.match(markdown, /使用Rank匹配/)
  assert.match(markdown, /玩家实际实力与目标付费梯度的对应/)
  assert.match(markdown, /验证难度曲线/)
  assert.match(markdown, /arena\.xlsx/)

  // 两个几乎同时更新的未完成工作：泛化继续不猜测，返回 ambiguous。
  saveWorkState(store, 'n2', { id: 'work_recent', taskKey: 'recent', title: '装备突破方案', status: 'open', updatedAt: new Date().toISOString() })
  store.spaceDb('n2').db.prepare("UPDATE work_states SET updated_at=? WHERE id='work_arena'").run(new Date().toISOString())
  res = resumeWork(store, 'n2', '继续昨天那个')
  assert.equal(res.status, 'ambiguous')
  assert.ok(res.candidates.length >= 2)
  store.close()
})

test('v31 work inference: clear goals/progress are captured; simple queries, greetings, field questions and private life do not create work', async () => {
  const dir = await tempDir('work-infer')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const acceptance = '我在做示例竞技场玩法迭代，目标是优化晋级压力与付费体验。已确认事项：使用Rank匹配。当前进度：正在确定假人强度与怪物血量。待解决问题：玩家实际实力与目标付费梯度的对应。下一步：验证难度曲线。'
  const suggestion = inferWorkSuggestion([{ role: 'user', text: acceptance }, { role: 'assistant', text: '收到。' }], [])
  assert.ok(suggestion)
  assert.equal(suggestion.title, '示例竞技场玩法迭代')
  assert.equal(suggestion.goal, '优化晋级压力与付费体验')
  assert.ok(suggestion.currentTasks.includes('确定假人强度与怪物血量'))
  assert.ok(suggestion.confirmedConclusions.includes('使用Rank匹配'))
  assert.ok(suggestion.openQuestions.includes('玩家实际实力与目标付费梯度的对应'))
  assert.ok(suggestion.nextSteps.includes('验证难度曲线'))
  assert.equal(suggestion.system, '竞技场玩法')
  assert.equal(suggestion.patch.title, suggestion.title)

  for (const line of [
    '示例系统的保底怎么算？',
    '帮我查一下冷却时间。',
    '冷却时间是多少？',
    '这个系统是怎么设计的？',
    '下一步是什么？',
    '你好。',
    '今天天气怎么样？'
  ]) {
    assert.equal(inferWorkSuggestion([{ role: 'user', text: line }], []), null, line)
  }
  assert.equal(inferWorkSuggestion([{ role: 'user', text: '我最近失眠很严重，想去医院。' }], []), null)

  const created = applyWorkConversation(store, 'n2', { turns: [{ role: 'user', text: acceptance }], sessionId: 's1' })
  assert.equal(created.action, 'created')
  assert.equal(created.state.title, '示例竞技场玩法迭代')
  const createdId = created.state.id
  assert.equal(listWorkStates(store, 'n2').length, 1)

  const pureContinue = inferWorkSuggestion([{ role: 'user', text: '继续昨天那个竞技场。' }], listWorkStates(store, 'n2'))
  assert.ok(pureContinue)
  assert.equal(pureContinue.patch.id, createdId)
  assert.match(pureContinue.reason, /续接|已有工作/)

  const resumed = applyWorkConversation(store, 'n2', { turns: [{ role: 'user', text: '继续昨天那个竞技场。' }], sessionId: 's2' })
  assert.equal(resumed.action, 'merged')
  assert.equal(resumed.state.id, createdId)
  assert.ok(resumed.state.sessionIds.includes('s1') && resumed.state.sessionIds.includes('s2'))
  assert.equal(listWorkStates(store, 'n2').length, 1)

  const continued = applyWorkConversation(store, 'n2', {
    turns: [{ role: 'user', text: '继续昨天那个竞技场，目前正在确定假人强度，下一步：验证难度曲线。' }], sessionId: 's3'
  })
  assert.equal(continued.action, 'merged')
  assert.equal(continued.state.id, createdId)
  assert.ok(continued.state.currentTasks.includes('确定假人强度'))
  assert.ok(continued.state.nextSteps.includes('验证难度曲线'))
  assert.equal(listWorkStates(store, 'n2').length, 1)

  const beforeSimple = listWorkStates(store, 'n2').length
  const simple = applyWorkConversation(store, 'n2', { turns: [{ role: 'user', text: '示例系统保底怎么算？' }], sessionId: 's4' })
  assert.equal(simple.action, 'none')
  assert.equal(listWorkStates(store, 'n2').length, beforeSimple)
  const privateAttempt = applyWorkConversation(store, 'n2', { turns: [{ role: 'user', text: '我最近失眠，周末打算陪家人去旅游。' }], sessionId: 's5' })
  assert.equal(privateAttempt.action, 'none')
  assert.equal(listWorkStates(store, 'n2').length, beforeSimple)

  // 泛化继续遇到多个接近的进行中任务时只返回候选，不新建也不乱合并。
  const dir2 = await tempDir('work-ambiguous')
  const store2 = openV3Store({ dataDir: dir2 })
  store2.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  saveWorkState(store2, 'n2', { id: 'work_1', title: '示例竞技场玩法迭代', status: 'open', updatedAt: new Date().toISOString() })
  saveWorkState(store2, 'n2', { id: 'work_2', title: '装备突破方案', status: 'open', updatedAt: new Date().toISOString() })
  const generic = applyWorkConversation(store2, 'n2', { turns: [{ role: 'user', text: '继续。' }], sessionId: 's9' })
  assert.equal(generic.action, 'none')
  assert.ok(generic.candidates && generic.candidates.length >= 2)
  assert.equal(listWorkStates(store2, 'n2').length, 2)

  // 明确推进信号但没有显式工作名，也能自动建立有标题的任务。
  const auto = applyWorkConversation(store2, 'n2', { turns: [{ role: 'user', text: '我正在优化示例系统的抽取保底体验，下一步验证10抽保底。' }], sessionId: 's10' })
  assert.equal(auto.action, 'created')
  assert.match(auto.state.title, /示例系统/)
  assert.ok(auto.state.nextSteps.includes('验证10抽保底'))
  store.close()
  store2.close()
})
