#!/usr/bin/env node
// 知微 3.1 正式召回评测：隔离临时库 + 内置数据集，覆盖任务策略、三层上下文、反馈与状态过滤。
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

const here = path.dirname(fileURLToPath(import.meta.url))
const { openV3Store } = await import(pathToFileURL(path.resolve(here, '../lib/v3/storage.js')).href)
const { recall, formatRecallContext, classifyRecallTask } = await import(pathToFileURL(path.resolve(here, '../lib/v3/recall.js')).href)
const { estimateTokens } = await import(pathToFileURL(path.resolve(here, '../lib/v3/text.js')).href)

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) { out[key] = next; i++ } else out[key] = true
  }
  return out
}

function n(value, digits = 3) {
  return Number(Number(value || 0).toFixed(digits))
}

function dcg(gains) {
  return gains.reduce((sum, gain, index) => sum + gain / Math.log2(index + 2), 0)
}

function ndcgAt3(expected, acceptable, itemIds) {
  const exp = new Set(expected || [])
  const acc = new Set(acceptable || [])
  const ideal = [...Array(exp.size).fill(1), ...Array(acc.size).fill(0.5)].sort((a, b) => b - a).slice(0, 3)
  const idealDcg = dcg(ideal)
  if (idealDcg === 0) return 0
  const actual = itemIds.slice(0, 3).filter((id) => exp.has(id) || acc.has(id)).map((id) => exp.has(id) ? 1 : 0.5)
  return dcg(actual) / idealDcg
}

async function seedStore(dataset) {
  const dir = await mkdtemp(path.join(tmpdir(), 'zhiwei-recall-v31-'))
  const store = openV3Store({ dataDir: dir })
  const spaceId = dataset.spaceId || 'eval'
  if (!store.getSpace(spaceId)) store.createSpace({ id: spaceId, name: '召回评测隔离空间', kind: 'project' })
  const db = store.spaceDb(spaceId)
  const now = new Date().toISOString()
  for (const raw of dataset.entries || []) {
    const entry = {
      scope: 'project', projectId: spaceId, protectionLevel: 'normal', pinned: false, confidence: 0.92,
      importance: 0.5, tags: [], domains: [], facts: [], evidence: [], versions: [],
      createdAt: now, updatedAt: now, validFrom: raw.createdAt || now, validTo: '', supersededBy: '', supersedes: '',
      ...raw
    }
    db.putEntry(entry)
  }
  for (const relation of dataset.relations || []) {
    db.putRelation({
      sourceType: 'memory', targetType: 'memory', confidence: 0.8, description: '', status: 'suggested',
      createdAt: now, updatedAt: now, ...relation
    })
  }
  for (const pair of dataset.lexicon || []) db.putLexicon(pair.term, pair.alias, pair.weight || 1)
  const nowMs = Date.now()
  for (const feedback of dataset.feedback || []) {
    const at = new Date(nowMs - Math.max(0, Number(feedback.daysAgo) || 0) * 86400000).toISOString()
    const id = db.recordRecallSignal(feedback.entryId, feedback.signal, { query: feedback.query || '', task: feedback.task || '', sessionId: 'eval' })
    if (feedback.id) {
      // 保持数据集里显式 id 的可复核性；时间仍需回填到 daysAgo 才能测衰减。
      db.db.prepare('UPDATE recall_signals SET id=?, created_at=?, query=?, task=? WHERE id=?').run(feedback.id, at, feedback.query || '', feedback.task || '', id)
    } else {
      db.db.prepare('UPDATE recall_signals SET created_at=?, query=?, task=? WHERE id=?').run(at, feedback.query || '', feedback.task || '', id)
    }
  }
  return { store, db, spaceId, dir }
}

export async function evaluateRecall(dataset) {
  const seeded = await seedStore(dataset)
  const { store, spaceId, dir } = seeded
  try {
    const rows = []
    for (const q of dataset.queries || []) {
      const options = q.options || {}
      const started = performance.now()
      const result = recall(store, spaceId, {
        query: q.query, task: q.query, limit: options.limit || 6, tokenBudget: options.tokenBudget || 1800,
        level: options.level || 1, includeHistory: options.includeHistory === true
      })
      const latencyMs = performance.now() - started
      const expected = q.expected || []
      const acceptable = q.acceptable || []
      const forbidden = new Set(q.forbidden || [])
      const ids = result.items.map((item) => item.id)
      const primaryRank = ids.findIndex((id) => expected.includes(id)) + 1
      const relevantRank = ids.findIndex((id) => expected.includes(id) || acceptable.includes(id)) + 1
      const expectedTaskType = q.taskType || 'general'
      const irrelevantItems = ids.filter((id) => !expected.includes(id) && !acceptable.includes(id))
      const forbiddenHits = ids.filter((id) => forbidden.has(id))
      const context = formatRecallContext(result)
      rows.push({
        id: q.id, query: q.query, expectedTaskType, taskType: result.taskType,
        taskTypeCorrect: result.taskType === expectedTaskType,
        expected, acceptable, ids, primaryRank, relevantRank,
        expectedCount: expected.length, acceptableCount: acceptable.length,
        irrelevantItems, forbiddenHits,
        forbiddenSetIds: [...forbidden],
        latencyMs: n(latencyMs, 2), resultTokens: result.tokensEstimate, contextTokens: estimateTokens(context),
        tokensEstimateField: result.tokensEstimate,
        level: result.level, itemCount: ids.length,
        historyAllowed: options.includeHistory === true,
        statuses: result.items.map((item) => ({ id: item.id, status: item.status, validity: item.validity })),
        feedback: result.items.map((item) => ({ id: item.id, feedback: item.feedback || null })),
        note: q.note || ''
      })
    }
    const answerable = rows.filter((row) => row.expectedCount > 0)
    const unanswerable = rows.filter((row) => row.expectedCount === 0 && row.acceptableCount === 0)
    const totalReturned = rows.reduce((sum, row) => sum + row.itemCount, 0)
    const totalIrrelevant = rows.reduce((sum, row) => sum + row.irrelevantItems.length, 0)
    const totalGain = rows.reduce((sum, row) => sum + ndcgAt3(row.expected, row.acceptable, row.ids), 0)
    const countsByTask = {}
    for (const row of rows) {
      const key = row.expectedTaskType
      if (!countsByTask[key]) countsByTask[key] = { queries: 0, hit1: 0, hit3: 0 }
      countsByTask[key].queries += 1
      if (row.primaryRank > 0 && row.primaryRank <= 1) countsByTask[key].hit1 += 1
      if (row.primaryRank > 0 && row.primaryRank <= 3) countsByTask[key].hit3 += 1
    }
    const metrics = {
      queries: rows.length,
      answerable: answerable.length,
      unanswerable: unanswerable.length,
      hitAt1: n(answerable.filter((row) => row.primaryRank > 0 && row.primaryRank <= 1).length / Math.max(1, answerable.length)),
      hitAt3: n(answerable.filter((row) => row.primaryRank > 0 && row.primaryRank <= 3).length / Math.max(1, answerable.length)),
      mrr: n(answerable.reduce((sum, row) => sum + (row.primaryRank > 0 ? 1 / row.primaryRank : 0), 0) / Math.max(1, answerable.length)),
      ndcgAt3: n(totalGain / Math.max(1, answerable.length)),
      emptyResultAccuracy: n(unanswerable.filter((row) => row.itemCount === 0).length / Math.max(1, unanswerable.length)),
      irrelevantLeakageRate: n(totalReturned ? totalIrrelevant / totalReturned : 0),
      irrelevantLeakageCount: totalIrrelevant,
      forbiddenLeakageCount: rows.reduce((sum, row) => sum + row.forbiddenHits.length, 0),
      inactiveLeakageCount: rows.filter((row) => !row.historyAllowed).reduce((sum, row) => sum + row.statuses.filter((item) => item.status !== 'active' || ['expired', 'superseded', 'deprecated', 'archived', 'pending'].includes(item.validity)).length, 0),
      avgResultTokens: n(rows.reduce((sum, row) => sum + row.resultTokens, 0) / Math.max(1, rows.length), 1),
      avgContextTokens: n(rows.reduce((sum, row) => sum + row.contextTokens, 0) / Math.max(1, rows.length), 1),
      avgLatencyMs: n(rows.reduce((sum, row) => sum + row.latencyMs, 0) / Math.max(1, rows.length), 2),
      taskClassificationAccuracy: n(rows.filter((row) => row.taskTypeCorrect).length / Math.max(1, rows.length)),
      byTaskType: countsByTask
    }
    // 同一查询的 1/2/3 层压缩对比：验证信息量递增而 token 预算可控。
    const compressionQuery = dataset.queries.find((q) => q.options && q.options.level === 3)?.query
      || dataset.queries.find((q) => q.options && q.options.level === 2)?.query || dataset.queries[0]?.query || ''
    const compression = {}
    for (const level of [1, 2, 3]) {
      const result = recall(store, spaceId, { query: compressionQuery, task: compressionQuery, level, tokenBudget: 2000, limit: 3 })
      const context = formatRecallContext(result)
      compression['level' + level] = {
        resultTokens: result.tokensEstimate,
        contextTokens: estimateTokens(context),
        itemFields: result.items.map((item) => Object.keys(item).sort()),
        hasDeep: result.items.some((item) => Object.prototype.hasOwnProperty.call(item, 'deep')),
        hasEvidence: result.items.some((item) => Object.prototype.hasOwnProperty.call(item, 'evidence')),
        contextChars: context.length
      }
    }
    const report = {
      generatedAt: new Date().toISOString(),
      dataset: dataset.name || 'recall-dataset-v31',
      note: '隔离临时库评测；查询同时作为 task/query 传入，因此同时校验任务分类。反馈数据仅来自 dataset.feedback。',
      metrics,
      compression: { query: compressionQuery, levels: compression },
      rows
    }
    report.markdown = renderMarkdown(report)
    return report
  } finally {
    store.close()
    await rm(dir, { recursive: true, force: true })
  }
}

export function renderMarkdown(report) {
  const m = report.metrics || report
  const lines = [
    '# 知微 3.1 召回评测摘要',
    '',
    `- 数据集：${report.dataset || '-'}`,
    `- 生成时间：${report.generatedAt || '-'}`,
    `- 查询数：${m.queries}（可回答 ${m.answerable} / 无依据 ${m.unanswerable}）`,
    '',
    '| 指标 | 结果 |',
    '| --- | ---: |',
    `| hit@1 | ${(m.hitAt1 * 100).toFixed(1)}% |`,
    `| hit@3 | ${(m.hitAt3 * 100).toFixed(1)}% |`,
    `| MRR | ${m.mrr.toFixed(3)} |`,
    `| nDCG@3 | ${m.ndcgAt3.toFixed(3)} |`,
    `| 空结果正确率 | ${(m.emptyResultAccuracy * 100).toFixed(1)}% |`,
    `| 无关项泄漏率 | ${(m.irrelevantLeakageRate * 100).toFixed(1)}%（${m.irrelevantLeakageCount} 条） |`,
    `| 禁用/失效项泄漏 | ${m.forbiddenLeakageCount} 条 |`,
    `| 非现行状态泄漏 | ${m.inactiveLeakageCount} 条 |`,
    `| 任务分类正确率 | ${(m.taskClassificationAccuracy * 100).toFixed(1)}% |`,
    `| 平均上下文 token | ${m.avgContextTokens} |`,
    `| 平均条目 token | ${m.avgResultTokens} |`,
    `| 平均召回耗时 | ${m.avgLatencyMs} ms |`
  ]
  if (report.compression && report.compression.levels) {
    lines.push('', '## 三层渐进式上下文对比', '')
    lines.push(`查询：${report.compression.query}`, '', '| 层 | 条目 token | 上下文 token | 字段 |', '| --- | ---: | ---: | --- |')
    for (const level of [1, 2, 3]) {
      const item = report.compression.levels['level' + level]
      lines.push(`| L${level} | ${item.resultTokens} | ${item.contextTokens} | ${item.itemFields[0] ? item.itemFields[0].join(', ') : '无命中'} |`)
    }
  }
  if (m.byTaskType) {
    lines.push('', '## 分类覆盖', '', '| 任务类型 | 查询数 | hit@1 | hit@3 |', '| --- | ---: | ---: | ---: |')
    for (const [type, value] of Object.entries(m.byTaskType)) {
      lines.push(`| ${type} | ${value.queries} | ${value.hit1}/${value.queries} | ${value.hit3}/${value.queries} |`)
    }
  }
  return lines.join('\n')
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const datasetPath = args.dataset ? path.resolve(String(args.dataset)) : path.resolve(here, 'recall-dataset-v31.json')
  const dataset = JSON.parse(await readFile(datasetPath, 'utf8'))
  const report = await evaluateRecall(dataset)
  if (args.out) await writeFile(path.resolve(String(args.out)), JSON.stringify(report, null, 2), 'utf8')
  const format = args.format || 'both'
  if (format === 'md') console.log(report.markdown)
  else if (format === 'json') console.log(JSON.stringify(report, null, 2))
  else console.log(report.markdown + '\n\n=== JSON ===\n' + JSON.stringify(report, null, 2))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('recall eval failed:', error && error.stack ? error.stack : error)
    process.exitCode = 1
  })
}
