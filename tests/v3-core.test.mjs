import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { openV3Store, checksumJson } from '../lib/v3/storage.js'
import { recall, formatRecallContext } from '../lib/v3/recall.js'
import { extractPassiveCandidates, ObservationQueue } from '../lib/v3/passive.js'
import { DocumentIndexer } from '../lib/v3/learning.js'
import { refreshMentalModels, ensureMentalModels, updateMentalModel, mentalModelMarkdown } from '../lib/v3/mental.js'
import { saveWorkState, getWorkState, resumeWork, compressWorkState } from '../lib/v3/cognition.js'
import { LocalHashingEmbeddingProvider, cosine } from '../lib/v3/embedding.js'
import { migrateV3 } from '../tools/migrate-v3.mjs'
import * as XLSX from 'xlsx'
import { V3Runtime } from '../lib/v3/runtime.js'

async function tempDir(tag) {
  return mkdtemp(path.join(tmpdir(), 'zhiwei-v3-' + tag + '-'))
}

function entry(id, title, over = {}) {
  const now = new Date().toISOString()
  return {
    id, title, brief: over.brief || title, content: over.content || title, deep: '', type: over.type || 'rule',
    domains: over.domains || ['combat'], tags: over.tags || [], status: over.status || 'active', scope: 'project', projectId: over.projectId || 'n2',
    protectionLevel: over.protectionLevel || 'normal', confidence: 0.9, importance: 0.5, pinned: false,
    createdAt: over.createdAt || now, updatedAt: over.updatedAt || now, validFrom: over.validFrom || now, validTo: over.validTo || '',
    supersedes: over.supersedes || '', supersededBy: over.supersededBy || '', evidence: over.evidence || [{ id: 'ev1', content: over.evidenceText || title }],
    ...over
  }
}

test('v3 storage: per-space isolation, longest prefix, builtins and session binding', async () => {
  const dir = await tempDir('storage')
  const store = openV3Store({ dataDir: dir })
  const n2 = store.createSpace({ id: 'n2', name: 'Demo', kind: 'project', roots: ['C:/Project/Demo'] }).space
  const nested = store.createSpace({ id: 'n2_sub', name: 'Demo 子项目', kind: 'project', roots: ['C:/Project/Demo/Sub'] }).space
  assert.equal(store.resolveSpace({ cwd: 'c:/project/demo/client' }).space.id, 'n2')
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Demo/Sub/a' }).space.id, 'n2_sub')
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Other' }).space.id, 'temp')
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Other', explicitSpaceId: 'n2' }).reason, 'explicit')
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Demo/Sub/a', sessionId: 'sess1' }).space.id, 'n2_sub')
  store.bindSession('sess1', { spaceId: 'n2', cwd: 'C:/Project/Demo/Sub/a' })
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Demo/Sub/a', sessionId: 'sess1' }).reason, 'session-binding')
  store.bindSession('sess1', { spaceId: 'n2', mode: 'paused' })
  assert.equal(store.resolveSpace({ sessionId: 'sess1' }).paused, true)
  store.bindSession('sess1', { spaceId: 'n2', mode: 'off' })
  assert.equal(store.resolveSpace({ sessionId: 'sess1' }).reason, 'session-off')
  // 私人/通用空间不能通过 cwd 自动命中
  store.updateSpace('private', { roots: ['C:/Project/Demo'] })
  assert.equal(store.resolveSpace({ cwd: 'C:/Project/Demo' }).space.id, 'n2')
  const dbDemo = store.spaceDb('n2')
  const dbOther = store.spaceDb('private')
  dbDemo.putEntry(entry('m1', 'Demo 专属抽卡保底', { projectId: 'n2' }))
  dbOther.putEntry(entry('m2', '私人日程', { projectId: 'private', tags: ['private'] }))
  assert.equal(dbDemo.listEntries().length, 1)
  assert.equal(dbOther.listEntries().length, 1)
  assert.equal(dbDemo.getEntry('m2'), null)
  assert.notEqual(store.spaceDbFile('n2'), store.spaceDbFile('private'))
  assert.ok(existsSync(store.spaceDbFile('n2')))
  store.close()
})

test('v3 recall: status filter, relevance over protection, empty allowed, history opt-in, alias', async () => {
  const dir = await tempDir('recall')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  db.putEntry(entry('tool', '示例工具：本地程序合成', { brief: '可用脚本生成 30/80 秒循环曲', content: '示例程序合成工具位于本地目录，用于生成示例循环曲。', protectionLevel: 'protected', type: 'reference' }))
  db.putEntry(entry('gacha', '示例港 前3抽固定品质+每10抽保底口径', { brief: '前3抽固定品质；第10抽触发保底并清零计数', content: '示例港 抽卡自然出史诗也会重置保底，前 3 抽固定品质。', type: 'rule' }))
  db.putEntry(entry('pending', '示例港 保底候选', { status: 'pending', content: '未确认的保底规则，不应默认出现。' }))
  db.putEntry(entry('old', '旧保底方案：80抽', { status: 'deprecated', content: '旧方案，80 抽保底。' }))
  db.putEntry(entry('expired', '过期保底方案', { validTo: '2020-01-01T00:00:00.000Z', content: '已过期规则。' }))
  let r = recall(store, 'n2', { query: '示例港 保底怎么算', limit: 6 })
  assert.ok(r.items.length >= 1)
  assert.equal(r.items[0].id, 'gacha')
  assert.ok(r.items.every((i) => i.id !== 'pending' && i.id !== 'old' && i.id !== 'expired'))
  assert.ok(r.items.every((i) => i.id !== 'tool'), 'unrelated protected tool must not appear')
  r = recall(store, 'n2', { query: '示例程序合成工具在哪里', limit: 6 })
  assert.equal(r.items[0].id, 'tool')
  r = recall(store, 'n2', { query: '完全不存在的量子引擎' })
  assert.equal(r.items.length, 0)
  assert.equal(r.empty, true)
  assert.match(formatRecallContext(r), /无可召回/)
  r = recall(store, 'n2', { query: '旧保底方案', includeHistory: true })
  assert.ok(r.items.some((i) => i.id === 'old' || i.id === 'pending'))
  db.putLexicon('抽蛋', '机体抽取')
  db.putEntry(entry('alias', '机体抽取概率', { content: '机体抽取（抽蛋）概率规则。', type: 'rule' }))
  r = recall(store, 'n2', { query: '抽蛋概率' })
  assert.ok(r.items.some((i) => i.id === 'alias'))
  // 已确认关系扩展；suggested 关系不扩展
  db.putRelation({ id: 'rel1', sourceType: 'memory', sourceId: 'gacha', targetType: 'memory', targetId: 'alias', relationType: 'references', status: 'confirmed', confidence: 0.9 })
  r = recall(store, 'n2', { query: '示例港 前3抽固定品质' })
  assert.ok(r.items.some((i) => i.id === 'gacha'))
  store.spaceDb('n2').recordRecallSignal('gacha', 'exposure', { query: '保底' })
  assert.equal(store.spaceDb('n2').listRecallSignals('gacha').length, 1)
  store.close()
})

test('v3 passive: short decisions are extracted with quotes and context resolution', () => {
  const context = [
    { role: 'assistant', text: '方案有三个版本：第一版即时冷却，第二版蓄力冷却，第三版无冷却。' },
    { role: 'user', text: '不换位了，各自在原地动。' },
    { role: 'user', text: '就按第一版，第三版备用。' },
    { role: 'user', text: '冷却改成10秒。' },
    { role: 'user', text: '这个方案不用了。' },
    { role: 'user', text: '竞技场按Rank分匹配。' },
    { role: 'user', text: '每次手动出五波。' },
    { role: 'user', text: '以后都这么处理。' }
  ]
  const items = extractPassiveCandidates(context)
  const byQuote = (q) => items.find((i) => i.evidenceQuote.includes(q))
  assert.equal(byQuote('不换位了').subject, '换位')
  assert.equal(byQuote('不换位了').action, 'supersede')
  assert.match(byQuote('不换位了').content, /各自在原地动/)
  assert.equal(byQuote('第一版').value, '第一版 / 备用 第三版')
  assert.equal(byQuote('第一版').needsReview, false)
  assert.equal(byQuote('第一版').contextQuotes[0].role, 'assistant')
  assert.equal(byQuote('冷却改成10秒').subject, '冷却')
  assert.equal(byQuote('冷却改成10秒').value, '10秒')
  assert.equal(byQuote('这个方案不用了').action, 'reject')
  assert.equal(byQuote('这个方案不用了').needsReview, false)
  assert.equal(byQuote('Rank').type, 'rule')
  assert.equal(byQuote('五波').type, 'process')
  assert.equal(byQuote('以后都这么处理').least, undefined)
  assert.equal(byQuote('以后都这么处理').needsReview, false)
  // 无上下文的指代：保留待判断，禁止猜
  const ambiguous = extractPassiveCandidates([{ role: 'user', text: '就按第一版，第三版备用。' }, { role: 'user', text: '以后都这么处理。' }])
  assert.ok(ambiguous.every((i) => i.needsReview && i.status === 'pending'))
  // 噪音不进入
  const noise = extractPassiveCandidates([{ role: 'user', text: '你好。保底怎么算？已交付。' }, { role: 'assistant', text: '我建议把冷却改成 10 秒。' }])
  assert.equal(noise.length, 0)
})

test('v3 queue: persistent, idempotent, failure retains raw text and retries', async () => {
  const dir = await tempDir('queue')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const q = new ObservationQueue(store, 'n2')
  const first = q.enqueue({ sessionId: 's1', rawText: '冷却改成10秒。', idempotencyKey: 's1-1' })
  const dup = q.enqueue({ sessionId: 's1', rawText: '冷却改成10秒。', idempotencyKey: 's1-1' })
  assert.equal(first.inserted, true)
  assert.equal(dup.inserted, false)
  let failed = await q.processNext(async () => { throw new Error('network down') })
  assert.equal(failed.ok, false)
  let raw = store.spaceDb('n2').db.prepare('SELECT raw_text, attempts, status FROM ingestion_queue').get()
  assert.equal(raw.raw_text, '冷却改成10秒。')
  assert.equal(raw.attempts, 1)
  assert.equal(raw.status, 'queued')
  // 模拟租约过期
  store.spaceDb('n2').db.prepare("UPDATE ingestion_queue SET status='processing', lease_until='2020-01-01T00:00:00.000Z'").run()
  q.recover()
  let ok = await q.processNext(async (item) => ({ parsed: extractPassiveCandidates([{ role: 'user', text: item.raw_text }]).length }))
  assert.equal(ok.ok, true)
  raw = store.spaceDb('n2').db.prepare('SELECT status, attempts, raw_text FROM ingestion_queue').get()
  assert.equal(raw.status, 'done')
  assert.equal(raw.attempts, 2)
  assert.equal(raw.raw_text, '冷却改成10秒。')
  store.close()
})

test('v3 active learning: preview, parse, incremental add/change/delete/move, ignore secrets, jobs', async () => {
  const root = await tempDir('project')
  const dataDir = await tempDir('learn-data')
  await writeFile(path.join(root, 'README.md'), '# 示例港\n\n示例港 是项目核心系统。\n\n## 保底\n前10抽保底，自然出史诗重置保底计数。\n')
  await writeFile(path.join(root, 'items.csv'), 'id,name,weight,note\n1001,核心,10,常用\n1002,稀有,2,保底目标\n')
  await writeFile(path.join(root, 'battle.lua'), 'function Battle:StartWave(count)\n  -- 每次手动出五波\nend\n')
  await writeFile(path.join(root, '.env'), 'API_KEY=sk-1234567890abcdefghijklmnop')
  await mkdir(path.join(root, 'Library'), { recursive: true })
  await writeFile(path.join(root, 'Library', 'cache.txt'), 'should be ignored')
  await mkdir(path.join(root, 'Sub'), { recursive: true })
  await writeFile(path.join(root, 'Sub', 'move.md'), '# 要移动的文档\n\n内容保持不变。')
  const store = openV3Store({ dataDir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const indexer = new DocumentIndexer({ store, spaceId: 'n2' })
  const preview = await indexer.preview(root)
  assert.equal(preview.eligibleFiles, 4)
  assert.ok(preview.ignoredCount >= 2)
  assert.equal(preview.estimatedModelCalls, 0)
  let job = await indexer.createJob({ root })
  job = await indexer.runJob(job.id)
  assert.equal(job.status, 'completed')
  assert.equal(job.processed, 4)
  const db = store.spaceDb('n2')
  assert.equal(db.listDocuments({ status: 'ready' }).length, 4)
  assert.ok(db.listEntries().length >= 2)
  assert.ok(db.listEntries().some((e) => e.epistemic === 'config-fact' && /items\.csv/.test(e.title)))
  assert.ok(db.chunkSearch('保底', { limit: 5 }).length >= 1)
  // 无变化扫描
  const beforeEntries = db.listEntries().length
  job = await indexer.indexProject(root)
  assert.equal(job.changed, 0)
  assert.equal(db.listEntries().length, beforeEntries)
  // 修改 CSV：旧事实进入历史，新事实生效
  const oldFact = db.listEntries().find((e) => /items\.csv/.test(e.sourceDocumentPath || '') && e.status === 'active')
  assert.ok(oldFact)
  await writeFile(path.join(root, 'items.csv'), 'id,name,weight,note\n1001,核心,12,常用\n1002,稀有,3,保底目标\n')
  const modJob = await indexer.indexProject(root)
  assert.equal(modJob.changed, 1)
  const oldAfter = db.getEntry(oldFact.id)
  assert.equal(oldAfter.status, 'deprecated')
  assert.ok(oldAfter.validTo)
  assert.ok(db.listEntries().some((e) => /items\.csv/.test(e.sourceDocumentPath || '') && e.status === 'active' && /12/.test(e.content)))
  // 删除：不删除数据，只标记来源失效
  const readmeDoc = db.getDocumentByPath(path.join(root, 'README.md'))
  await rm(path.join(root, 'README.md'))
  const delJob = await indexer.indexProject(root)
  assert.ok(delJob.checkpoint.removed.includes('README.md'))
  assert.equal(db.getDocument(readmeDoc.id).status, 'missing')
  assert.ok(db.listEntries().filter((e) => e.sourceDocumentId === readmeDoc.id).every((e) => e.sourceStatus === 'missing' || e.status === 'deprecated'))
  // 移动：保留文档 id
  const moveDoc = db.getDocumentByPath(path.join(root, 'Sub', 'move.md'))
  await mkdir(path.join(root, 'Moved'), { recursive: true })
  const rn = await import('node:fs/promises').then((m) => m.rename)
  await rn(path.join(root, 'Sub', 'move.md'), path.join(root, 'Moved', 'move.md'))
  const moveJob = await indexer.indexProject(root)
  assert.ok(moveJob.checkpoint.moved.some((m) => m.to === 'Moved/move.md'))
  assert.equal(db.getDocument(moveDoc.id).rel_path, 'Moved/move.md')
  // 人工暂停 / 继续 / 取消
  await writeFile(path.join(root, 'new.md'), '# 新文档\n\n内容。')
  const pjob = await indexer.createJob({ root })
  let paused = false
  const runP = indexer.runJob(pjob.id, { onProgress: () => { if (!paused) { paused = true; indexer.pause(pjob.id) } } })
  await runP
  let stored = indexer.getJob(pjob.id)
  assert.equal(stored.status, 'paused')
  indexer.resume(pjob.id)
  stored = await indexer.runJob(pjob.id)
  assert.equal(stored.status, 'completed')
  const cjob = await indexer.createJob({ root })
  indexer.cancel(cjob.id)
  assert.equal((await indexer.runJob(cjob.id)).status, 'cancelled')
  // 预算：mock 摘要器，1 次调用后暂停在断点
  for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) await writeFile(path.join(root, name), '# ' + name + '\n\n摘要测试内容。')
  const bIndexer = new DocumentIndexer({ store, spaceId: 'n2', summarizer: async (t) => '摘要' })
  const bjob = await bIndexer.createJob({ root, options: { dailyModelCalls: 1 } })
  const bdone = await bIndexer.runJob(bjob.id)
  assert.equal(bdone.status, 'paused_budget', 'budget job: ' + JSON.stringify({ status: bdone.status, modelCalls: bdone.modelCalls, failed: bdone.failed, error: bdone.error, cursor: bdone.cursor, total: bdone.total, processed: bdone.processed, budget: bdone.checkpoint && bdone.checkpoint.budget }))
  assert.ok(bdone.cursor > 0 && bdone.cursor < bdone.total)
  assert.equal(bdone.modelCalls, 1)
  assert.ok(existsSync(path.join(root, 'README.md')) === false)
  store.close()
})

test('v3 active learning: XLSX parsed by worksheet with field preview and sampled facts', async () => {
  const root = await tempDir('xlsx-src')
  const dataDir = await tempDir('xlsx-data')
  const rows = [
    ['id', 'name', 'weight', 'rarity'],
    ['1001', '核心', 10, 'Rare'],
    ['1002', '史诗', 2, 'Epic'],
    ['1003', '传奇', 0.5, 'Legend']
  ]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Items')
  XLSX.writeFile(wb, path.join(root, '配置表.xlsx'))
  const store = openV3Store({ dataDir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const indexer = new DocumentIndexer({ store, spaceId: 'n2' })
  const preview = await indexer.preview(root)
  assert.equal(preview.eligibleFiles, 1)
  const job = await indexer.indexProject(root)
  assert.equal(job.status, 'completed')
  const db = store.spaceDb('n2')
  const doc = db.getDocumentByPath(path.join(root, '配置表.xlsx'))
  assert.ok(doc && doc.status === 'ready')
  const chunks = db.listChunks(doc.id)
  assert.equal(chunks.length, 1)
  assert.match(chunks[0].content, /工作表 Items/)
  assert.match(chunks[0].content, /字段：id、name、weight、rarity/)
  assert.match(chunks[0].content, /1002 \| 史诗 \| 2/)
  const facts = db.listEntries().filter((e) => e.sourceDocumentId === doc.id)
  assert.ok(facts.length >= 2 && facts.length <= 6)
  assert.ok(facts.some((f) => /weight=2/.test(f.content) && f.epistemic === 'config-fact'))
  store.close()
})

test('v3 mental models: default 14, evidence/gaps, manual lock, history, markdown', async () => {
  const dir = await tempDir('mental')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  const db = store.spaceDb('n2')
  db.putEntry(entry('e1', '示例港 是科幻射击手游', { brief: '项目定位为科幻题材弹幕射击手游', type: 'context', domains: ['combat'] }))
  db.putEntry(entry('e2', '核心玩法是自动射击与机体养成', { brief: '核心循环：战斗掉落资源 → 机体养成 → 抽取新机体 → 更高难度战斗', type: 'decision' }))
  db.putEntry(entry('e3', '前十抽保底规则', { brief: '每 10 抽必出史诗，自然出史诗会重置保底计数', type: 'rule' }))
  db.putNode({ id: 'sys_star', title: '示例港', nodeType: 'system', status: 'active', projectId: 'n2' })
  db.putNode({ id: 'sys_equip', title: '装备系统', nodeType: 'system', status: 'active', projectId: 'n2' })
  db.putRelation({ id: 'r1', sourceType: 'node', sourceId: 'sys_star', targetType: 'node', targetId: 'sys_equip', relationType: 'uses', status: 'confirmed', description: '机体使用装备' })
  const first = refreshMentalModels(store, 'n2')
  assert.ok(first.models.length >= 16)
  const defaultProject = db.listModels().filter((m) => m.scope === 'project')
  assert.equal(defaultProject.length, 14)
  assert.ok(defaultProject.some((m) => m.answer && m.answer !== '未知（当前空间暂无足够依据）'))
  assert.ok(defaultProject.some((m) => m.gaps.length > 0))
  const star = db.getModel('sys_sys_star')
  assert.ok(star)
  assert.match(star.answer, /系统目标/)
  assert.match(star.answer, /已确认关系/)
  // 人工修改 + 锁定后自动刷新不会覆盖
  const q1 = db.getModel('pm_q01')
  const edited = updateMentalModel(store, 'n2', q1.id, { answer: '人工纠正：这是一个科幻题材弹幕射击游戏。', locked: true, reason: '用户确认' })
  assert.equal(edited.version, 2)
  refreshMentalModels(store, 'n2')
  assert.equal(db.getModel(q1.id).answer, '人工纠正：这是一个科幻题材弹幕射击游戏。')
  assert.ok(db.listModelVersions(q1.id).length >= 2)
  const md = mentalModelMarkdown(store, 'n2', q1.id)
  assert.match(md, /人工纠正/)
  assert.match(md, /更新时间/)
  store.close()
})

test('v3 work state: save, resume single/ambiguous, compress without files', async () => {
  const dir = await tempDir('workstate')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  saveWorkState(store, 'n2', { id: 'work_a', title: '节日活动 H5', currentTasks: ['配置轮盘奖励'], confirmedConclusions: ['轮盘每抽消耗 1 个雪球', '雪球物品键为 CC_Snowball'], lastCompleted: ['配置表已交付'], relatedFiles: ['activity.xlsx', 'ui.prefab'], sessionId: 's1' })
  await new Promise((r) => setTimeout(r, 5))
  saveWorkState(store, 'n2', { id: 'work_b', title: '示例港 平衡调整', currentTasks: ['调整机体 3 数值'], confirmedConclusions: ['攻击系数下调 5%'], relatedFiles: ['hero.xlsx'], sessionId: 's2' })
  assert.equal(listWorkStatesCount(store, 'n2'), 2)
  let res = resumeWork(store, 'n2', '继续昨天那个节日活动')
  assert.equal(res.status, 'found')
  assert.equal(res.candidates[0].id, 'work_a')
  res = resumeWork(store, 'n2', '继续')
  assert.equal(res.status, 'ambiguous')
  assert.equal(res.candidates.length, 2)
  res = resumeWork(store, 'n2', '完全无关的内容 xyz')
  assert.equal(res.status, 'none')
  const comp = compressWorkState(store, 'n2', 'work_a')
  assert.ok(comp.length >= 2)
  assert.ok(comp.every((c) => !/activity\.xlsx/.test(c.content)))
  assert.equal(getWorkState(store, 'n2', 'work_a').title, '节日活动 H5')
  store.close()
})

function listWorkStatesCount(store, spaceId) {
  return store.spaceDb(spaceId).listWorkStates().length
}

test('v3 embedding: deterministic local adapter and pluggable factory', async () => {
  const p = new LocalHashingEmbeddingProvider({ dimensions: 128 })
  const a = await p.embed('示例港 抽卡保底 10 抽')
  const b = await p.embed('抽卡保底规则')
  const c = await p.embed('节日活动音频合成')
  assert.equal(a.length, 128)
  assert.ok(Math.abs(cosine(a, a) - 1) < 1e-6)
  assert.ok(cosine(a, b) >= cosine(a, c))
})

test('v3 runtime API: space switch, passive queue, recall context, brain, learn, map', async () => {
  const dir = await tempDir('runtime')
  const rt = new V3Runtime({ dataDir: dir })
  const created = await rt.handle({ action: 'v3.space.create', id: 'n2', name: 'Demo', kind: 'project' })
  assert.equal(created.created, true)
  await rt.handle({ action: 'v3.space.select', spaceId: 'n2' })
  const status = await rt.handle({ action: 'v3.status' })
  assert.equal(status.status.activeSpaceId, 'n2')
  const ext = await rt.handle({ action: 'v3.passive.extract', text: '冷却改成10秒。', spaceId: 'n2' })
  assert.equal(ext.candidates.length, 1)
  assert.equal(ext.saved.length, 1)
  const q = await rt.handle({ action: 'v3.observe.enqueue', text: '以后都这么处理。', sessionId: 's1', spaceId: 'n2' })
  assert.equal(q.queued.inserted, true)
  const processed = await rt.handle({ action: 'v3.observe.process', spaceId: 'n2' })
  assert.ok(processed.outcome.ok)
  // 无已生效知识时召回空，不把收件箱读出来
  const rec = await rt.handle({ action: 'v3.recall.context', task: '冷却改成10秒', spaceId: 'n2' })
  assert.equal(rec.result.empty, true)
  const brain = await rt.handle({ action: 'v3.brain.list', spaceId: 'n2' })
  assert.equal(brain.models.filter((m) => m.scope === 'project').length, 14)
  const refreshed = await rt.handle({ action: 'v3.brain.refresh', spaceId: 'n2' })
  assert.ok(refreshed.models.length >= 14)
  const saved = await rt.handle({ action: 'v3.brain.save', spaceId: 'n2', modelId: 'pm_q01', patch: { answer: '人工认知', locked: true } })
  assert.equal(saved.model.answer, '人工认知')
  const md = await rt.handle({ action: 'v3.brain.export', spaceId: 'n2', modelId: 'pm_q01' })
  assert.match(md.markdown, /人工认知/)
  const work = await rt.handle({ action: 'v3.work.save', spaceId: 'n2', state: { id: 'work_current', title: '当前任务', currentTasks: ['测试'], confirmedConclusions: ['阶段结论：冷却改成 10 秒'] } })
  assert.equal(work.state.title, '当前任务')
  const resumed = await rt.handle({ action: 'v3.work.resume', spaceId: 'n2', query: '继续当前任务' })
  assert.equal(resumed.result.status, 'found')
  const map = await rt.handle({ action: 'v3.map.view', spaceId: 'n2' })
  assert.ok(map.view.layers.panorama)
  const root = await tempDir('runtime-learn')
  await writeFile(path.join(root, 'a.md'), '# 系统\n\n冷却改成 10 秒。')
  const preview = await rt.handle({ action: 'v3.learn.preview', root, spaceId: 'n2' })
  assert.equal(preview.preview.eligibleFiles, 1)
  const started = await rt.handle({ action: 'v3.learn.start', root, spaceId: 'n2' })
  const ran = await rt.handle({ action: 'v3.learn.run', jobId: started.job.id, spaceId: 'n2' })
  assert.equal(ran.job.status, 'completed')
  rt.close()
})

test('v3 bridge: replaceLegacyState mirrors edits/deletes and keeps v3-only tables', async () => {
  const dir = await tempDir('bridge')
  const store = openV3Store({ dataDir: dir })
  store.createSpace({ id: 'prj_default', name: 'Demo', kind: 'project', roots: ['C:/Demo'] })
  const db = store.spaceDb('prj_default')
  db.putDocument({ id: 'doc_keep', path: 'C:/Demo/readme.md', relPath: 'readme.md', ext: '.md', contentHash: 'h', status: 'ready' })
  db.saveModel({ id: 'pm_q01', question: '项目是什么？', answer: '保留', status: 'open' })
  const base = {
    version: 8,
    projects: [{ id: 'prj_default', name: 'Demo', roots: ['C:/Demo'] }],
    entries: [
      { id: 'a', title: 'A', brief: 'A', content: 'A', type: 'rule', status: 'active', projectId: 'prj_default', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', title: 'B', brief: 'B', content: 'B', type: 'rule', status: 'active', projectId: 'prj_default', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
    ],
    nodes: [{ id: 'n', title: '系统', nodeType: 'system', status: 'active', projectId: 'prj_default' }],
    relations: [{ id: 'r', sourceType: 'node', sourceId: 'n', targetType: 'memory', targetId: 'a', relationType: 'guides', status: 'confirmed' }],
    collections: [{ id: 'c', name: '集合', projectId: 'prj_default', memberIds: ['a'] }], frames: [], proposals: [], recalls: [], views: [], layout: { positions: { a: { x: 10, y: 20 } }, hidden: [], updatedAt: '' }
  }
  store.replaceLegacyState(base)
  assert.equal(store.exportLegacyState().entries.length, 2)
  const next = {
    ...base,
    entries: [
      { ...base.entries[0], title: 'A 更新', content: 'A 更新' },
      { id: 'c_new', title: 'C', brief: 'C', content: 'C', type: 'decision', status: 'active', projectId: 'prj_default', createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' }
    ],
    relations: [],
    collections: [{ id: 'c', name: '集合', projectId: 'prj_default', memberIds: ['c_new'] }]
  }
  const res = store.replaceLegacyState(next)
  assert.equal(res.entries, 2)
  const exported = store.exportLegacyState()
  assert.deepEqual(exported.entries.map((e) => e.id).sort(), ['a', 'c_new'])
  assert.equal(exported.entries.find((e) => e.id === 'a').title, 'A 更新')
  assert.equal(exported.nodes.length, 1)
  assert.equal(exported.relations.length, 0)
  assert.equal(exported.collections[0].memberIds[0], 'c_new')
  assert.deepEqual(exported.entries.find((e) => e.id === 'a').validFrom, '2026-01-01T00:00:00.000Z')
  // v3 专有表不被 legacy 同步覆盖
  assert.ok(db.getDocument('doc_keep'))
  assert.equal(db.getModel('pm_q01').answer, '保留')
  // 再次执行幂等
  store.replaceLegacyState(next)
  assert.equal(store.exportLegacyState().entries.length, 2)
  store.close()
})

test('v3 workbench runtime APIs: entries, flags, proposals, relations, work merge, collections', async () => {
  const dir = await tempDir('wb-api')
  const rt = new V3Runtime({ dataDir: dir })
  await rt.handle({ action: 'v3.space.create', id: 'n2', name: 'Demo', kind: 'project' })
  await rt.handle({ action: 'v3.space.select', spaceId: 'n2' })
  const p = await rt.handle({ action: 'v3.space.profile.save', spaceId: 'n2', profile: { positioning: '项目定位', stage: '验收' } })
  assert.equal(p.profile.positioning, '项目定位')

  const first = await rt.handle({ action: 'v3.entry.save', spaceId: 'n2', title: '冷却规则', brief: '冷却 10 秒', content: '冷却时间为 10 秒', type: 'rule', status: 'active', tags: ['战斗'] })
  assert.ok(first.entry.id.startsWith('mem_'))
  assert.equal(first.created, true)
  const updated = await rt.handle({ action: 'v3.entry.save', spaceId: 'n2', id: first.entry.id, deep: '用于连招节奏', note: '补充深层说明' })
  assert.ok(updated.entry.versions.length >= 2)
  const second = await rt.handle({ action: 'v3.entry.save', spaceId: 'n2', title: '另一条规则', brief: 'B', content: 'B 正文', status: 'pending', intake: { suggestedAction: 'keep', suggestionReason: '待确认', origin: 'passive' } })
  await rt.handle({ action: 'v3.entry.flag', spaceId: 'n2', id: first.entry.id, favorite: true, pinned: true })
  await rt.handle({ action: 'v3.entry.snooze', spaceId: 'n2', id: second.entry.id, days: 3 })
  let state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  let e1 = state.state.entries.find((e) => e.id === first.entry.id)
  let e2 = state.state.entries.find((e) => e.id === second.entry.id)
  assert.equal(e1.favorite, true)
  assert.equal(e1.pinned, true)
  assert.equal(e1.deep, '用于连招节奏')
  assert.ok(e2.intake.snoozeUntil)
  const bulk = await rt.handle({ action: 'v3.entry.bulk', spaceId: 'n2', ids: [first.entry.id, second.entry.id], op: 'favorite', value: true })
  assert.equal(bulk.affected, 2)
  const status = await rt.handle({ action: 'v3.entry.status', spaceId: 'n2', id: second.entry.id, status: 'active' })
  assert.equal(status.entry.status, 'active')

  // 提案接受：写回目标记忆并生成新版本
  const baseVer = e1.versions.length
  rt.store.spaceDb('n2').putRecord('proposals', { id: 'prp_1', memoryId: first.entry.id, title: '冷却规则', oldContent: e1.content, proposedContent: '冷却时间为 8 秒', reason: '新证据', status: 'pending', evidenceIds: ['ev_1'], createdAt: new Date().toISOString() })
  await rt.handle({ action: 'v3.proposal.decide', spaceId: 'n2', proposalId: 'prp_1', decision: 'accept' })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  e1 = state.state.entries.find((e) => e.id === first.entry.id)
  assert.equal(e1.content, '冷却时间为 8 秒')
  assert.equal(e1.versions.length, baseVer + 1)

  // 关系建议的接受/拒绝
  rt.store.spaceDb('n2').putRelation({ id: 'rel_1', sourceType: 'memory', sourceId: first.entry.id, targetType: 'memory', targetId: second.entry.id, relationType: 'references', status: 'suggested', confidence: 0.7, createdAt: new Date().toISOString() })
  await rt.handle({ action: 'v3.relation.decide', spaceId: 'n2', relationId: 'rel_1', decision: 'confirm' })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.equal(state.state.relations.find((r) => r.id === 'rel_1').status, 'confirmed')

  // 集合：创建、加成员、移出成员
  const col = await rt.handle({ action: 'v3.collection.save', spaceId: 'n2', name: '战斗规则', description: '测试集合' })
  await rt.handle({ action: 'v3.collection.members', spaceId: 'n2', collectionId: col.collection.id, add: [first.entry.id, second.entry.id] })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.deepEqual(state.state.collections.find((c) => c.id === col.collection.id).memberIds.sort(), [first.entry.id, second.entry.id].sort())
  await rt.handle({ action: 'v3.collection.members', spaceId: 'n2', collectionId: col.collection.id, remove: [second.entry.id] })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.deepEqual(state.state.collections.find((c) => c.id === col.collection.id).memberIds, [first.entry.id])

  // 对象 ↔ 记忆挂接：双向写入、幂等、可取消，且不新增/修改任何关系（包括 AI 建议）
  const nodeId = 'knd_link_test'
  rt.store.spaceDb('n2').putNode({ id: nodeId, nodeType: 'workflow', status: 'active', title: '测试流程', relatedMemoryIds: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
  const relBefore = JSON.stringify(state.state.relations.map((r) => ({ id: r.id, status: r.status })).sort((a, b) => a.id.localeCompare(b.id)))
  await rt.handle({ action: 'v3.node.linkMemory', spaceId: 'n2', nodeId, entryId: first.entry.id, link: true })
  await rt.handle({ action: 'v3.node.linkMemory', spaceId: 'n2', nodeId, entryId: first.entry.id, link: true })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.deepEqual(state.state.nodes.find((n) => n.id === nodeId).relatedMemoryIds, [first.entry.id])
  assert.ok(state.state.entries.find((e) => e.id === first.entry.id).nodeIds.includes(nodeId))
  assert.equal(JSON.stringify(state.state.relations.map((r) => ({ id: r.id, status: r.status })).sort((a, b) => a.id.localeCompare(b.id))), relBefore)
  await rt.handle({ action: 'v3.node.linkMemory', spaceId: 'n2', nodeId, entryId: first.entry.id, link: false })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.equal((state.state.nodes.find((n) => n.id === nodeId).relatedMemoryIds || []).includes(first.entry.id), false)
  assert.equal((state.state.entries.find((e) => e.id === first.entry.id).nodeIds || []).includes(nodeId), false)
  await assert.rejects(() => rt.handle({ action: 'v3.node.linkMemory', spaceId: 'n2', nodeId: 'missing_node', entryId: first.entry.id, link: true }), /node not found/)

  // 工作状态：扩展字段、verify 状态、跨会话合并、压缩为候选知识
  await rt.handle({ action: 'v3.work.save', spaceId: 'n2', state: { id: 'work_1', title: '冷却验收', status: 'verify', system: '战斗', goal: '确认冷却时间', stage: '待验证', currentTasks: ['回归连招'], confirmedConclusions: ['冷却时间确认为 8 秒'], linkedMemoryIds: [first.entry.id], sessionId: 's1', sessionIds: ['s1'] } })
  await rt.handle({ action: 'v3.work.save', spaceId: 'n2', state: { id: 'work_1', title: '冷却验收', status: 'open', merge: true, currentTasks: ['补充测试'], sessionId: 's2', sessionIds: ['s2'] } })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  const w = state.workStates.find((x) => x.id === 'work_1')
  assert.equal(w.status, 'open')
  assert.deepEqual(w.sessionIds.sort(), ['s1', 's2'])
  assert.equal(w.system, '战斗')
  assert.equal(w.currentTasks.length, 2)
  const toK = await rt.handle({ action: 'v3.work.toKnowledge', spaceId: 'n2', workId: 'work_1' })
  assert.ok(toK.created.length >= 1)
  await rt.handle({ action: 'v3.entry.delete', spaceId: 'n2', id: second.entry.id })
  state = await rt.handle({ action: 'v3.workbench.state', spaceId: 'n2' })
  assert.equal(state.state.entries.some((e) => e.id === second.entry.id), false)
  assert.equal(state.spaceId, 'n2')
  rt.close()
})

test('v3 migration: preview leaves target untouched, apply writes config/backup and is idempotent', async () => {
  const target = await tempDir('migrate-target')
  const source = path.join(target, 'memories.json')
  const cfg = path.join(target, 'config.json')
  const legacy = {
    version: 7,
    projects: [{ id: 'prj_n2', name: 'Demo', roots: [] }],
    entries: [
      { id: 'a', title: '现行规则', content: '规则正文', brief: '规则', type: 'rule', status: 'active', projectId: 'prj_n2', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', title: '旧候选', content: '候选正文', brief: '候选', type: 'rule', status: 'pending', projectId: 'prj_n2', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'c', title: '旧待复核', content: '复核正文', brief: '复核', type: 'rule', status: 'review', projectId: 'prj_n2', createdAt: '2026-01-01T00:00:00.000Z' }
    ],
    nodes: [{ id: 'n1', title: '系统', nodeType: 'system', projectId: 'prj_n2', status: 'active' }],
    relations: [{ id: 'r1', sourceType: 'node', sourceId: 'n1', targetType: 'memory', targetId: 'a', relationType: 'guides', status: 'confirmed', createdAt: '2026-01-01T00:00:00.000Z' }],
    proposals: [], recalls: [], collections: [], views: [], frames: [], layout: { positions: {}, hidden: [] }
  }
  await writeFile(source, JSON.stringify(legacy, null, 2))
  await writeFile(cfg, JSON.stringify({ storageFile: source, keep: true }))
  const checksumBefore = checksumJson(JSON.parse(await readFile(source, 'utf8')))
  const preview = await migrateV3({ source, dataDir: target, apply: false })
  assert.equal(preview.countsMatch, true)
  assert.equal(preview.idsEqual, true)
  assert.equal(JSON.parse(await readFile(cfg, 'utf8')).v3, undefined)
  assert.notEqual(preview.targetDir, target)
  const applied = await migrateV3({ source, dataDir: target, apply: true, activate: true })
  assert.equal(applied.countsMatch, true)
  assert.equal(applied.applied, true)
  assert.equal(checksumJson(JSON.parse(await readFile(source, 'utf8'))), checksumBefore)
  const nextCfg = JSON.parse(await readFile(cfg, 'utf8'))
  assert.equal(nextCfg.v3.enabled, true)
  assert.equal(nextCfg.v3.dataDir, target)
  assert.equal(nextCfg.storage.driver, 'sqlite')
  assert.equal(nextCfg.keep, true)
  assert.ok(existsSync(path.join(target, 'v3', 'management.sqlite')))
  // 幂等：再次 apply 不产生重复记录
  const again = await migrateV3({ source, dataDir: target, apply: true, activate: true })
  assert.equal(again.exportedEntries, 3)
  const store = openV3Store({ dataDir: target })
  assert.equal(store.spaceDb('prj_n2').stats().entries, 3)
  assert.equal(store.spaceDb('prj_n2').getEntry('b').status, 'inbox')
  assert.equal(store.spaceDb('prj_n2').getEntry('b').intake.legacyStatus, 'pending')
  assert.equal(store.spaceDb('prj_n2').getEntry('a').status, 'active')
  store.close()
})
