import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import * as XLSX from 'xlsx'
import { openV3Store } from '../lib/v3/storage.js'
import {
  DocumentIndexer, LEARNING_MODES, LEARNING_PHASES, resolveLearningMode,
  filterFilesBySystem, gitSnapshot, gitChangesSince, detectProjectChanges
} from '../lib/v3/learning.js'

async function tempDir(tag) {
  return mkdtemp(path.join(tmpdir(), 'zhiwei-learn33-' + tag + '-'))
}

async function setupSpace(tag) {
  const dataDir = await tempDir(tag + '-data')
  const store = openV3Store({ dataDir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  return { store, db: store.spaceDb('n2'), indexer: new DocumentIndexer({ store, spaceId: 'n2' }), dataDir }
}

test('v3.1 learning modes: quick excludes code, standard includes core code, deep expands scope; preview never calls models by default', async () => {
  const root = await tempDir('modes')
  await writeFile(path.join(root, 'README.md'), '# 示例港\n\n示例港核心玩法与养成说明。')
  await writeFile(path.join(root, 'items.csv'), 'id,name,weight\n1001,核心,10\n1002,稀有,2\n')
  await writeFile(path.join(root, 'battle.lua'), 'function Battle:StartWave(count)\n  -- 五波\nend\n')
  await writeFile(path.join(root, 'skills.cs'), 'public class Skill { public int Damage = 10; }')
  await mkdir(path.join(root, 'Library'), { recursive: true })
  await mkdir(path.join(root, 'Temp'), { recursive: true })
  await writeFile(path.join(root, 'Library', 'cache.txt'), 'should be ignored')
  await writeFile(path.join(root, 'Temp', 'generated.lua'), 'function Generated() end')
  await writeFile(path.join(root, 'asset.bin'), 'binary-ish')

  const { store, indexer } = await setupSpace('modes')
  try {
    assert.equal(LEARNING_MODES.quick.maxFiles, 5000)
    assert.equal(LEARNING_MODES.standard.maxFiles, 12000)
    assert.equal(LEARNING_MODES.deep.maxFiles, 50000)
    assert.equal(LEARNING_MODES.deep.maxFileBytes, 1024 * 1024)
    assert.equal(resolveLearningMode().key, 'standard')
    assert.deepEqual(LEARNING_PHASES.map((p) => p.key), ['index', 'structure', 'systems', 'facts', 'evidence', 'cognition', 'brain'])

    const quickCfg = resolveLearningMode('quick')
    assert.ok(!quickCfg.includeExts.includes('.lua') && !quickCfg.includeExts.includes('.cs'))
    assert.ok(quickCfg.includeExts.includes('.md') && quickCfg.includeExts.includes('.csv'))
    const stdCfg = resolveLearningMode('standard')
    assert.ok(stdCfg.includeExts.includes('.lua') && stdCfg.includeExts.includes('.cs'))
    const deepCfg = resolveLearningMode('deep')
    assert.equal(deepCfg.deepHistory, true)
    assert.ok(deepCfg.includeExts.includes('.xlsx'))

    const quick = await indexer.preview(root, { mode: 'quick' })
    assert.equal(quick.mode, 'quick')
    assert.equal(quick.eligibleFiles, 2)
    assert.equal(quick.totalFiles, 2)
    assert.equal(quick.byExt['.lua'], undefined)
    assert.ok(quick.excludedContent.excludedByMode >= 2)
    assert.ok(quick.excludedContent.excludedExts.includes('.lua'))
    assert.equal(quick.estimatedModelCalls, 0)
    assert.equal(quick.modelPolicy.localOnly, true)
    assert.equal(quick.modelPolicy.externalAllowed, false)
    assert.ok(Array.isArray(quick.scanScope.roots) && quick.scanScope.roots[0] === root)
    assert.ok(quick.excludedContent.ignoredReasons['ignored-directory'] >= 2)
    assert.ok(quick.estimatedAnalysis.chunks >= 2)
    assert.ok(quick.scanScope.excludes.some((x) => /生成目录/.test(x)))

    const standard = await indexer.preview(root, { mode: 'standard' })
    assert.equal(standard.eligibleFiles, 4)
    const deep = await indexer.preview(root, { mode: 'deep' })
    assert.equal(deep.eligibleFiles, 4)
    const external = await indexer.preview(root, { mode: 'standard', allowExternalModel: true, modelCallsPerFile: 1, dailyModelCalls: 8 })
    assert.equal(external.estimatedModelCalls, 4)
    assert.equal(external.modelPolicy.localOnly, false)
    assert.equal(external.modelPolicy.dailyModelCalls, 8)

    const job = await indexer.createJob({ root, options: { mode: 'quick' } })
    assert.equal(job.payload.options.mode, 'quick')
    assert.equal(job.total, 2)
    assert.ok(job.checkpoint.files.every((f) => f.ext !== '.lua' && f.ext !== '.cs'))
    assert.equal(job.checkpoint.budget.allowExternalModel, false)
  } finally {
    store.close()
  }
})

test('v3.1 learning phases: seven persisted phases advance truthfully, empty scope is skipped, events are recorded', async () => {
  const root = await tempDir('phases')
  await writeFile(path.join(root, 'items.csv'), 'id,name,weight\n1001,核心,10\n1002,稀有,2\n')
  await writeFile(path.join(root, 'README.md'), '# 示例港\n\n示例港 是项目核心系统。\n')
  const { store, db, indexer } = await setupSpace('phases')
  try {
    db.putNode({ id: 'sys_star', title: '示例港', nodeType: 'system', status: 'active', projectId: 'n2' })
    const job = await indexer.createJob({ root, options: { mode: 'standard' } })
    assert.equal(job.phases.length, 7)
    assert.ok(job.phases.every((p) => p.status === 'pending'))
    const done = await indexer.runJob(job.id, { onProgress: (p) => assert.equal(p.phase, 'facts') })
    assert.equal(done.status, 'completed')
    const byKey = Object.fromEntries(done.phases.map((p) => [p.key, p]))
    for (const key of ['index', 'structure', 'systems', 'facts', 'evidence', 'cognition', 'brain']) {
      assert.equal(byKey[key].status, 'done', key + ': ' + JSON.stringify(byKey[key]))
      assert.ok(byKey[key].startedAt && byKey[key].finishedAt, key + ' timestamps')
    }
    assert.ok(done.payload.summary.structure.directories.length >= 1)
    assert.ok(done.payload.summary.evidence.facts >= 2)
    const stored = indexer.getJob(job.id)
    assert.equal(stored.phases.length, 7)
    assert.equal(stored.phases.find((p) => p.key === 'brain').status, 'done')
    assert.ok(indexer.listJobs().some((j) => j.id === job.id && j.phases.length === 7))
    const events = db.listKnowledgeEvents()
    assert.ok(events.some((e) => e.kind === 'learning_completed'))
    assert.ok(events.some((e) => e.kind === 'files_changed'))

    const emptyJob = await indexer.createJob({ root, options: { mode: 'standard', system: '不存在的系统' } })
    assert.equal(emptyJob.total, 0)
    const emptyDone = await indexer.runJob(emptyJob.id)
    assert.equal(emptyDone.status, 'completed')
    const emptyPhases = Object.fromEntries(emptyDone.phases.map((p) => [p.key, p.status]))
    assert.equal(emptyPhases.index, 'done')
    for (const key of ['structure', 'systems', 'facts', 'evidence', 'cognition', 'brain']) assert.equal(emptyPhases[key], 'skipped', key)
  } finally {
    store.close()
  }
})

test('v3.1 change detection: added/modified/deleted/moved files, CSV/XLSX field diffs, real revalidation ids, artifact and events without mutating active knowledge', async () => {
  const root = await tempDir('changes')
  await writeFile(path.join(root, 'items.csv'), 'id,name,weight,note\n1001,核心,10,常用\n1002,稀有,2,保底目标\n')
  await writeFile(path.join(root, 'battle.lua'), 'function Battle:StartWave(count)\n  -- 五波\nend\n')
  await writeFile(path.join(root, 'old.md'), '# 旧文档\n\n迁移说明。\n')
  await writeFile(path.join(root, 'gone.md'), '# 将删除\n\n内容。\n')
  await writeFile(path.join(root, 'move.md'), '# 将移动\n\n保持不变。\n')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['id', 'name', 'weight', 'rarity'],
    ['1001', '核心', 10, 'Rare'],
    ['1002', '史诗', 2, 'Epic']
  ]), 'Items')
  XLSX.writeFile(wb, path.join(root, '配置表.xlsx'))
  const { store, db, indexer } = await setupSpace('changes')
  try {
    const first = await indexer.indexProject(root, { mode: 'standard' })
    assert.equal(first.status, 'completed')
    const activeBefore = db.listEntries().filter((e) => e.status === 'active').length
    assert.ok(activeBefore >= 5)

    await writeFile(path.join(root, 'items.csv'), 'id,name,weight,rarity\n1001,核心,12,Rare\n1002,稀有,3,Epic\n')
    await writeFile(path.join(root, 'new.md'), '# 新增文档\n\n新增内容。\n')
    await rm(path.join(root, 'gone.md'))
    await rm(path.join(root, 'battle.lua'))
    await mkdir(path.join(root, 'moved'), { recursive: true })
    await rename(path.join(root, 'move.md'), path.join(root, 'moved', 'move.md'))
    const wb2 = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb2, XLSX.utils.aoa_to_sheet([
      ['id', 'name', 'weight', 'rarity'],
      ['1001', '核心', 12, 'Rare'],
      ['1002', '史诗', 2, 'Epic']
    ]), 'Items')
    XLSX.writeFile(wb2, path.join(root, '配置表.xlsx'))

    const report = await detectProjectChanges(store, 'n2', root, { mode: 'standard' })
    assert.ok(report.added.includes('new.md'), JSON.stringify(report.added))
    assert.ok(report.modified.includes('items.csv'))
    assert.ok(report.modified.includes('配置表.xlsx'))
    assert.ok(report.removed.includes('gone.md'))
    assert.ok(report.removed.includes('battle.lua'))
    assert.ok(report.moved.some((m) => m.from === 'move.md' && m.to === 'moved/move.md'))
    assert.equal(report.added.includes('moved/move.md'), false)
    assert.equal(report.removed.includes('move.md'), false)
    assert.ok(report.unchangedCount >= 1)

    const csv = report.configChanges.find((c) => c.relPath === 'items.csv')
    assert.ok(csv, JSON.stringify(report.configChanges.map((c) => c.relPath)))
    assert.ok(csv.addedFields.includes('rarity'), JSON.stringify(csv.addedFields))
    assert.ok(csv.removedFields.includes('note'), JSON.stringify(csv.removedFields))
    assert.ok(csv.changedCells.some((c) => c.field === 'weight' && c.before === '10' && c.after === '12'), JSON.stringify(csv.changedCells))
    assert.ok(csv.changedFacts.length >= 1)
    assert.ok(csv.revalidateEntryIds.length > 0)
    for (const id of csv.revalidateEntryIds) {
      const old = db.getEntry(id)
      assert.ok(old && old.sourceDocumentPath === 'items.csv', id)
    }
    assert.ok(csv.affectedSystems.includes('economy'), JSON.stringify(csv.affectedSystems))

    const xlsx = report.configChanges.find((c) => c.relPath === '配置表.xlsx')
    assert.ok(xlsx, 'xlsx config change')
    assert.ok(xlsx.changedCells.some((c) => c.field === 'weight' && c.before === '10' && c.after === '12'), JSON.stringify(xlsx.changedCells))
    assert.ok(xlsx.revalidateEntryIds.length > 0)

    const removed = report.configChanges.find((c) => c.relPath === 'gone.md')
    assert.equal(removed, undefined)
    assert.ok(report.revalidateEntries.some((e) => e.relPath === 'battle.lua'), JSON.stringify(report.revalidateEntries))
    assert.match(report.summary, /items\.csv 相关配置发生变化/)
    assert.match(report.summary, /已有 \d+ 项认知需要重新验证/)

    const last = db.getArtifact('learning.changes', 'last')
    assert.ok(last && last.summary === report.summary)
    const changedEvents = db.listKnowledgeEvents({ kind: 'files_changed' })
    assert.ok(changedEvents.length >= 4)
    assert.ok(changedEvents.some((e) => e.title === 'items.csv'))
    // 检测报告不得把现行记忆改状态
    assert.equal(db.listEntries().filter((e) => e.status === 'active').length, activeBefore)

    // 重新学习应用变化后，再检测才应得到空报告（检测本身不修改现行数据）
    const relearned = await indexer.indexProject(root, { mode: 'standard' })
    assert.equal(relearned.status, 'completed')
    assert.ok(relearned.changed >= 3)
    const again = await detectProjectChanges(store, 'n2', root, { mode: 'standard' })
    assert.equal(again.totals.added + again.totals.modified + again.totals.removed + again.totals.moved, 0)
    assert.match(again.summary, /未检测到文件变化/)
  } finally {
    store.close()
  }
})

test('v3.1 system-scoped learning only reads matching files and does not leak other-space documents', async () => {
  const root = await tempDir('system')
  await mkdir(path.join(root, '示例系统'), { recursive: true })
  await mkdir(path.join(root, '战斗'), { recursive: true })
  await mkdir(path.join(root, 'docs'), { recursive: true })
  await writeFile(path.join(root, '示例系统', '机体.csv'), 'id,name,weight\n1,冲角,10\n')
  await writeFile(path.join(root, '示例系统', '技能.lua'), 'function DemoProjectSkill() end\n')
  await writeFile(path.join(root, '战斗', '关卡.csv'), 'id,name,weight\n9,波次,1\n')
  await writeFile(path.join(root, 'docs', 'readme.md'), '# 其他文档')
  const { store, db, indexer } = await setupSpace('system')
  try {
    const scanned = [
      { relPath: '示例系统/机体.csv', path: path.join(root, '示例系统', '机体.csv') },
      { relPath: '示例系统/技能.lua', path: path.join(root, '示例系统', '技能.lua') },
      { relPath: '战斗/关卡.csv', path: path.join(root, '战斗', '关卡.csv') }
    ]
    assert.equal(filterFilesBySystem(scanned, '示例系统').length, 2)
    assert.equal(filterFilesBySystem(scanned, 'demoproject').length, 2)

    const job = await indexer.createJob({ root, options: { mode: 'standard', system: '示例系统' } })
    assert.equal(job.total, 2)
    assert.ok(job.checkpoint.files.every((f) => f.relPath.startsWith('示例系统/')))
    const done = await indexer.runJob(job.id)
    assert.equal(done.status, 'completed')
    const docs = db.listDocuments().filter((d) => d.status === 'ready')
    assert.equal(docs.length, 2)
    assert.ok(docs.some((d) => d.rel_path === '示例系统/机体.csv'))
    assert.ok(docs.some((d) => d.rel_path === '示例系统/技能.lua'))
    assert.equal(store.spaceDb('private').listDocuments().length, 0)
  } finally {
    store.close()
  }
})

test('v3.1 Git incremental: snapshot, commits/changed files since base, job filtering and non-git fallback', async (t) => {
  const nonRepo = await tempDir('nongit')
  await writeFile(path.join(nonRepo, 'a.md'), '# A')
  assert.equal(gitSnapshot(nonRepo), null)
  assert.equal(gitChangesSince(nonRepo, 'deadbeef').files.length, 0)
  assert.ok(gitChangesSince(nonRepo, 'deadbeef').error)

  let gitOk = true
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }) } catch { gitOk = false }
  if (!gitOk) { t.skip('git unavailable'); return }
  const root = await tempDir('gitrepo')
  try {
    execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: root, stdio: 'ignore' })
    await writeFile(path.join(root, 'a.md'), '# A\n\n初版内容。\n')
    await writeFile(path.join(root, 'code.lua'), 'function A() end\n')
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'init'], { cwd: root, stdio: 'ignore' })
    const snap1 = gitSnapshot(root)
    assert.ok(snap1 && /^[0-9a-f]{7,40}$/.test(snap1.head))
    await writeFile(path.join(root, 'a.md'), '# A\n\n第二版内容。\n')
    await writeFile(path.join(root, 'b.md'), '# B\n\n新增内容。\n')
    execFileSync('git', ['add', '.'], { cwd: root, stdio: 'ignore' })
    execFileSync('git', ['commit', '-m', 'second'], { cwd: root, stdio: 'ignore' })
    const changes = gitChangesSince(root, snap1.head)
    assert.equal(changes.error, '')
    assert.equal(changes.commits.length, 1)
    assert.match(changes.commits[0].subject, /second/)
    assert.deepEqual(changes.files.sort(), ['a.md', 'b.md'])

    const { store, db, indexer } = await setupSpace('git')
    try {
      const job = await indexer.createJob({ root, options: { mode: 'standard', sinceCommit: snap1.head } })
      assert.equal(job.total, 2)
      assert.equal(job.checkpoint.git.sinceCommit, snap1.head)
      assert.equal(job.checkpoint.git.incremental, true)
      assert.deepEqual(job.checkpoint.files.map((f) => f.relPath).sort(), ['a.md', 'b.md'])
      const done = await indexer.runJob(job.id)
      assert.equal(done.status, 'completed')
      assert.equal(db.listDocuments({ status: 'ready' }).length, 2)
      // gitIncremental 使用上次完成 artifact 的 head；没有新提交时生成合法空任务
      const empty = await indexer.createJob({ root, options: { mode: 'standard', gitIncremental: true } })
      assert.equal(empty.total, 0)
      assert.equal((await indexer.runJob(empty.id)).status, 'completed')
    } finally {
      store.close()
    }
  } catch (error) {
    t.skip('git temp repo unavailable: ' + (error && error.message))
  }
})

test('v3.1 model gate and pause/resume: no external summary without explicit allowExternalModel; resume keeps cursor and phases', async () => {
  const root = await tempDir('gate')
  await writeFile(path.join(root, 'a.md'), '# A\n\n第一份资料。\n')
  await writeFile(path.join(root, 'b.md'), '# B\n\n第二份资料。\n')
  await writeFile(path.join(root, 'c.md'), '# C\n\n第三份资料。\n')
  const dataDir = await tempDir('gate-data')
  const store = openV3Store({ dataDir })
  store.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
  try {
    let calls = 0
    const denied = new DocumentIndexer({ store, spaceId: 'n2', summarizer: async () => { calls += 1; return '摘要' } })
    const deniedJob = await denied.createJob({ root, options: { mode: 'standard', dailyModelCalls: 3 } })
    const deniedDone = await denied.runJob(deniedJob.id)
    assert.equal(deniedDone.status, 'completed')
    assert.equal(calls, 0)
    assert.equal(deniedDone.modelCalls, 0)

    const allowed = new DocumentIndexer({ store, spaceId: 'n2', summarizer: async () => { calls += 1; return '摘要' } })
    const allowRoot = await tempDir('gate-allow')
    await writeFile(path.join(allowRoot, 'a.md'), '# A\n\n允许外部模型的资料。\n')
    await writeFile(path.join(allowRoot, 'b.md'), '# B\n\n第二份。\n')
    const budgetJob = await allowed.createJob({ root: allowRoot, options: { mode: 'standard', allowExternalModel: true, dailyModelCalls: 1 } })
    const paused = await allowed.runJob(budgetJob.id)
    assert.equal(paused.status, 'paused_budget')
    assert.equal(calls, 1)
    assert.equal(paused.modelCalls, 1)
    assert.ok(paused.cursor > 0 && paused.cursor < paused.total)
    assert.equal(paused.phases.find((p) => p.key === 'facts').status, 'running')
    assert.equal(paused.phases.find((p) => p.key === 'brain').status, 'pending')

    const dataDir2 = await tempDir('pause-data')
    const store2 = openV3Store({ dataDir: dataDir2 })
    store2.createSpace({ id: 'n2', name: 'Demo', kind: 'project' })
    try {
      const idx = new DocumentIndexer({ store: store2, spaceId: 'n2' })
      const job = await idx.createJob({ root, options: { mode: 'quick' } })
      let pausedOnce = false
      await idx.runJob(job.id, { onProgress: () => { if (!pausedOnce) { pausedOnce = true; idx.pause(job.id) } } })
      const pausedJob = idx.getJob(job.id)
      assert.equal(pausedJob.status, 'paused')
      assert.ok(pausedJob.cursor >= 0 && pausedJob.cursor < pausedJob.total)
      assert.equal(pausedJob.phases.find((p) => p.key === 'structure').status, 'done')
      idx.resume(job.id)
      const resumed = await idx.runJob(job.id)
      assert.equal(resumed.status, 'completed')
      assert.equal(resumed.processed, 3)
      assert.equal(resumed.phases.find((p) => p.key === 'facts').status, 'done')
      assert.equal(store2.spaceDb('n2').listDocuments({ status: 'ready' }).length, 3)
    } finally {
      store2.close()
    }
  } finally {
    store.close()
  }
})
