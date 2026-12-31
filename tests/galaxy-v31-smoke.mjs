// 知微 3.1 知识星系：独立组件交互验收。全部为内存数据，只加载 galaxy.js / galaxy.css，不连接本机 DSH、不写任何存储。
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const base = fileURLToPath(new URL('../lib/v3/workbench/', import.meta.url))
const DAY = 86400000
const now = Date.now()
const iso = (ms) => new Date(ms).toISOString()

function richData() {
  const entry = (id, title, extra = {}) => ({
    id, title, brief: extra.brief || title, summary: title, content: extra.content || title, deep: '',
    type: extra.type || 'rule', domains: extra.domains || ['combat'], tags: extra.tags || [],
    status: extra.status || 'active', scope: 'project', projectId: 'sandbox', protectionLevel: extra.protectionLevel || 'normal',
    importance: extra.importance == null ? 0.5 : extra.importance, pinned: Boolean(extra.pinned),
    createdAt: extra.createdAt || iso(now - 30 * DAY), updatedAt: extra.updatedAt || iso(now - 30 * DAY),
    validFrom: extra.validFrom || extra.createdAt || iso(now - 30 * DAY), validTo: extra.validTo || '',
    supersededBy: extra.supersededBy || '', mergedIntoId: extra.mergedIntoId || '', spaceId: extra.spaceId || 'sandbox',
    evidence: extra.evidence || [{ id: 'ev_' + id, content: title }],
    versions: extra.versions || [{ version: 1, status: 'active', createdAt: extra.createdAt || iso(now - 30 * DAY) }]
  })
  const entries = [
    entry('a', '机体保底', { createdAt: iso(now - 30 * DAY), updatedAt: iso(now - 2 * DAY), importance: 0.9, domains: ['combat'] }),
    entry('b', '抽取说明', { createdAt: iso(now - 25 * DAY), updatedAt: iso(now - 25 * DAY), domains: ['combat'] }),
    entry('c', '导弹联动', { createdAt: iso(now - 20 * DAY), updatedAt: iso(now - 20 * DAY), domains: ['combat'] }),
    entry('i', '装备突破规则', { createdAt: iso(now - 25 * DAY), updatedAt: iso(now - 25 * DAY), domains: ['growth'] }),
    entry('j', '旧冷却规则', { status: 'deprecated', createdAt: iso(now - 12 * DAY), updatedAt: iso(now - 5 * DAY), validTo: iso(now - 5 * DAY), domains: ['growth'], everActive: true }),
    entry('k', '新规则', { createdAt: iso(now - 2 * DAY), updatedAt: iso(now - 2 * DAY), domains: ['combat'] }),
    entry('l', '冲突规则', { createdAt: iso(now - 15 * DAY), updatedAt: iso(now - DAY), domains: ['economy'], conflict: true }),
    entry('n', '新条目', { createdAt: iso(now - DAY), updatedAt: iso(now - DAY), domains: ['combat'] }),
    entry('m', '待合并规则', { createdAt: iso(now - 10 * DAY), updatedAt: iso(now - 10 * DAY), domains: ['combat'] }),
    entry('draft', '不应显示的草稿', { status: 'draft' }),
    entry('expired', '失效规则', { createdAt: iso(now - 100 * DAY), validTo: iso(now - DAY) }),
    entry('superseded', '被替代规则', { supersededBy: 'a' }),
    entry('inbox', '候选', { status: 'inbox' }),
    entry('other', '外部空间', { spaceId: 'another' })
  ]
  const nodes = [
    { id: 'n1', title: '战斗系统', nodeType: 'system', status: 'active', structureState: 'confirmed', relatedMemoryIds: ['a', 'b'], createdAt: iso(now - 30 * DAY), updatedAt: iso(now - 30 * DAY), spaceId: 'sandbox' },
    { id: 'n2', title: '养成系统', nodeType: 'system', status: 'inferred', structureState: 'inferred', relatedMemoryIds: ['i'], createdAt: iso(now - 20 * DAY), updatedAt: iso(now - 20 * DAY), spaceId: 'sandbox' }
  ]
  const collections = [{ id: 'c1', name: '示例系统', description: '', status: 'confirmed', memberIds: ['c'], createdAt: iso(now - 30 * DAY), spaceId: 'sandbox' }]
  const relations = [
    { id: 'r1', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'c', relationType: 'references', status: 'confirmed', createdAt: iso(now - 20 * DAY), validFrom: iso(now - 20 * DAY) },
    { id: 'r2', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'draft', relationType: 'references', status: 'confirmed', createdAt: iso(now - 20 * DAY) },
    { id: 'r3', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'i', relationType: 'affects', status: 'suggested', createdAt: iso(now - 15 * DAY), description: 'AI 推断可能影响装备突破' },
    { id: 'r4', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'c', relationType: 'refines', status: 'rejected', createdAt: iso(now - 15 * DAY), updatedAt: iso(now - 14 * DAY) },
    { id: 'r5', sourceType: 'memory', sourceId: 'i', targetType: 'memory', targetId: 'k', relationType: 'depends_on', status: 'confirmed', createdAt: iso(now - 2 * DAY) },
    { id: 'r6', sourceType: 'memory', sourceId: 'i', targetType: 'memory', targetId: 'l', relationType: 'conflicts_with', status: 'confirmed', createdAt: iso(now - DAY), description: '设计口径与现行实现冲突' },
    { id: 'r7', sourceType: 'memory', sourceId: 'j', targetType: 'memory', targetId: 'i', relationType: 'references', status: 'confirmed', createdAt: iso(now - 8 * DAY), validTo: iso(now - 3 * DAY) }
  ]
  const timelineEvents = [
    { id: 'ev1', kind: 'system.formed', at: iso(now - 20 * DAY), system: '养成系统', title: '形成养成系统', refType: 'system', refId: 'n2' },
    { id: 'ev2', kind: 'entry.added', at: iso(now - 12 * DAY), system: '养成系统', title: '新增旧冷却规则', refType: 'entry', refId: 'j' },
    { id: 'ev3', kind: 'relation.added', at: iso(now - 8 * DAY), system: '战斗系统', title: '建立旧规则依赖', refType: 'relation', refId: 'r7' },
    { id: 'ev4', kind: 'entry.updated', at: iso(now - 6 * DAY), system: '养成系统', title: '更新旧冷却规则', refType: 'entry', refId: 'j' },
    { id: 'ev5', kind: 'entry.superseded', at: iso(now - 5 * DAY), system: '养成系统', title: '旧冷却规则被替代', refType: 'entry', refId: 'j' },
    { id: 'ev6', kind: 'entry.added', at: iso(now - 2 * DAY), system: '战斗系统', title: '新增规则', refType: 'entry', refId: 'k' },
    { id: 'ev7', kind: 'relation.added', at: iso(now - 2 * DAY + 1000), system: '战斗系统', title: '建立依赖关系', refType: 'relation', refId: 'r5' },
    { id: 'ev8', kind: 'entry.updated', at: iso(now - DAY), system: '经济系统', title: '更新冲突规则', refType: 'entry', refId: 'l', summary: '与养成系统口径不一致' }
  ]
  return { spaceId: 'sandbox', entries, nodes, collections, relations, timelineEvents, now: iso(now), mapFocusId: '', prefs: {} }
}

function legacyData() {
  const entry = (id, title, extra = {}) => ({
    id, title, brief: title, content: title, domains: ['combat'], tags: [], status: 'active',
    type: 'decision', createdAt: iso(now), updatedAt: iso(now), spaceId: 'sandbox', ...extra
  })
  const entries = [
    entry('a', '机体保底'), entry('b', '抽取说明'), entry('c', '导弹联动'),
    entry('d', '不应显示的草稿', { status: 'draft' }), entry('e', '失效规则', { validTo: '2021-01-01' }),
    entry('f', '被替代', { supersededBy: 'a' }), entry('g', '候选', { status: 'inbox' }), entry('h', '外部空间', { spaceId: 'another' })
  ]
  return {
    spaceId: 'sandbox', entries, nodes: [], collections: [{ id: 'c1', name: '示例系统', memberIds: ['a', 'b'] }],
    relations: ['confirmed', 'suggested', 'rejected', 'confirmed'].map((status, i) => ({
      id: 'r' + i, sourceId: 'a', targetId: ['c', 'b', 'b', 'd'][i], relationType: 'references', status
    })), timelineEvents: [], now: iso(now), mapFocusId: '', prefs: {}
  }
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 900 }, reducedMotion: 'no-preference' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  const requestedWrites = []
  page.on('request', req => { if (['fetch', 'xhr'].includes(req.resourceType())) requestedWrites.push(req.url()) })
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.pathname === '/' || u.pathname === '/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/galaxy.css"><style>body{margin:0;background:#0a1220}#root{width:min(1120px,calc(100vw - 32px));margin:18px auto}</style></head><body><section id="root" class="zg"></section><script src="/galaxy.js"></script></body></html>' })
    if (u.pathname === '/galaxy.js') return route.fulfill({ contentType: 'application/javascript; charset=utf-8', path: path.join(base, 'galaxy.js') })
    if (u.pathname === '/galaxy.css') return route.fulfill({ contentType: 'text/css; charset=utf-8', path: path.join(base, 'galaxy.css') })
    return route.abort()
  })
  await page.goto('http://localhost/test')
  await page.evaluate(() => {
    window.__calls = []; window.__prefs = {}; window.__writes = 0
    const of = window.fetch
    window.fetch = function (...a) { window.__writes += 1; return of.apply(this, a) }
    const ox = XMLHttpRequest.prototype.open
    XMLHttpRequest.prototype.open = function (...a) { window.__writes += 1; return ox.apply(this, a) }
    const st = Storage.prototype.setItem
    Storage.prototype.setItem = function (...a) { window.__writes += 1; return st.apply(this, a) }
  })

  // 1) 旧版兼容契约（原 tests/galaxy-smoke.mjs 的纯内存夹具）
  await page.evaluate(data => {
    window.__data = data
    window.__view = window.ZhiweiGalaxy.mount(document.getElementById('root'), {
      onOpenDetail: id => window.__calls.push(['detail', id]),
      onLocate2D: id => window.__calls.push(['locate2d', id]),
      onAsk: query => window.__calls.push(['ask', query]),
      onSavePrefs: prefs => { window.__prefs = prefs }
    }, data)
  }, legacyData())
  await page.waitForTimeout(80)
  const hud = page.locator('.zg-hud')
  assert.match(await hud.innerText(), /2 个星团.*3 条现行记忆.*1 条航线/)
  const legacyCanvas = page.locator('.zg-stage canvas')
  const legacyBox = await legacyCanvas.boundingBox()
  await page.mouse.click(legacyBox.x + legacyBox.width / 2, legacyBox.y + legacyBox.height / 2 - 8)
  await page.waitForTimeout(40)
  assert.match(await hud.innerText(), /集合.*2 条记忆/)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(50)
  assert.match(await hud.innerText(), /2 个星团/)
  await page.locator('.zg-search input').fill('保底')
  await page.locator('.zg-search input').press('Enter')
  await page.waitForTimeout(50)
  assert.equal((await page.locator('.zg-list h3').innerText()).trim(), '机体保底')
  await page.locator('.zg-item[data-id="c"]').click()
  await page.waitForTimeout(40)
  assert.equal((await page.locator('.zg-list h3').innerText()).trim(), '导弹联动')
  await page.locator('[data-z="network"]').click()
  await page.locator('[data-z="detail"]').click()
  assert.deepEqual(await page.evaluate(() => window.__calls.filter(c => c[0] !== 'ask')), [['locate2d', 'c'], ['detail', 'c']])
  await page.locator('[data-z="home"]').first().click()
  await page.evaluate(() => window.__view.dispose())
  await page.waitForTimeout(40)
  assert.equal(await page.locator('canvas').count(), 0)

  // 2) 新版数据：模型、筛选、星团、推断航线、搜索、详情、平移缩放
  await page.evaluate(() => { window.__calls = []; window.__prefs = {}; document.getElementById('root').innerHTML = '' })
  await page.evaluate(data => {
    window.__data = data
    window.__view = window.ZhiweiGalaxy.mount(document.getElementById('root'), {
      onOpenDetail: id => window.__calls.push(['detail', id]),
      onLocate2D: id => window.__calls.push(['locate2d', id]),
      onAsk: (query, opts) => window.__calls.push(['ask', query, opts && opts.source]),
      onSavePrefs: prefs => { window.__prefs = prefs }
    }, data)
  }, richData())
  await page.waitForTimeout(90)
  assert.match(await hud.innerText(), /5 个星团.*8 条现行记忆.*3 条航线/)
  const stats0 = await page.evaluate(() => window.__view.getStats())
  assert.equal(stats0.stars, 8); assert.equal(stats0.groups, 5); assert.equal(stats0.confirmedEdges, 3); assert.equal(stats0.inferredEdges, 1)
  assert.equal(await page.locator('#root').getAttribute('data-risk'), '2')
  const canvas = page.locator('.zg-stage canvas')
  const box = await canvas.boundingBox()
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2 - 8
  await page.mouse.click(cx, cy)
  await page.waitForTimeout(60)
  assert.equal(await page.locator('#root').getAttribute('data-group'), 'd:combat')
  assert.match(await hud.innerText(), /按领域临时分组.*3 条记忆/)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(50)
  assert.match(await hud.innerText(), /5 个星团/)

  // 拖动旋转 / Shift 平移 / 滚轮缩放
  const prefsBefore = await page.evaluate(() => window.__prefs)
  await page.mouse.move(box.x + box.width * 0.66, box.y + box.height * 0.72)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.66 + 70, box.y + box.height * 0.72 + 36, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(40)
  const prefsRot = await page.evaluate(() => window.__prefs)
  assert.notEqual(prefsRot.yaw, prefsBefore.yaw || 0)
  await page.keyboard.down('Shift')
  await page.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.7)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.58 + 55, box.y + box.height * 0.7 + 25, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await page.waitForTimeout(40)
  const prefsPan = await page.evaluate(() => window.__prefs)
  assert.ok(Math.abs(prefsPan.panX || 0) > 2 || Math.abs(prefsPan.panY || 0) > 2)
  await page.mouse.move(cx, cy); await page.mouse.wheel(0, -180)
  await page.waitForTimeout(50)
  const prefsZoom = await page.evaluate(() => window.__prefs)
  assert.ok((prefsZoom.zoom || 1) > 1)
  await page.locator('[data-z="reset"]').click()
  await page.waitForTimeout(40)
  assert.equal((await page.evaluate(() => window.__prefs)).zoom, 1)

  // 推断航线：默认关闭，打开后出现虚线航线标识与 HUD 计数；不参与确认统计
  assert.equal(await page.locator('[data-z="inferred"]').getAttribute('aria-pressed'), 'false')
  assert.doesNotMatch(await hud.innerText(), /推断/)
  await page.locator('[data-z="inferred"]').click()
  await page.waitForTimeout(50)
  assert.equal(await page.locator('[data-z="inferred"]').getAttribute('aria-pressed'), 'true')
  assert.match(await hud.innerText(), /推断 1 条/)
  await page.locator('[data-z="inferred"]').click()

  // 目录进入 AI 推断星团；搜索选中后侧栏显示来源徽标与证据数
  await page.locator('[data-z="list"]').click()
  await page.locator('.zg-item[data-z="group"][data-id="n:n2"]').click()
  await page.waitForTimeout(70)
  assert.match(await hud.innerText(), /知识对象 · AI 推断 · 1 条记忆/)
  await page.locator('[data-z="home"]').first().click()
  await page.waitForTimeout(40)
  await page.locator('.zg-search input').fill('装备突破')
  await page.locator('.zg-search input').press('Enter')
  await page.waitForTimeout(50)
  assert.equal((await page.locator('.zg-list h3').innerText()).trim(), '装备突破规则')
  assert.match(await page.locator('.zg-infer-note').innerText(), /AI 推断结构/)
  assert.match(await page.locator('.zg-evidence').innerText(), /证据 1 条/)
  await page.locator('[data-z="network"]').click()
  await page.locator('[data-z="detail"]').click()
  assert.deepEqual(await page.evaluate(() => window.__calls.filter(c => c[0] !== 'ask')), [['locate2d', 'i'], ['detail', 'i']])
  // 项目提问：问句式 Enter / 问项目按钮回调；普通关键词 Enter 仍走本地搜索
  await page.locator('.zg-search input').fill('如果我加强示例系统，会影响哪些系统？')
  await page.locator('.zg-search input').press('Enter')
  await page.waitForTimeout(30)
  assert.equal(await page.locator('.zg-list').isVisible(), false)
  await page.locator('.zg-search input').fill('示例系统')
  await page.locator('[data-z="ask"]').click()
  await page.waitForTimeout(20)
  const asks = await page.evaluate(() => window.__calls.filter(c => c[0] === 'ask'))
  assert.deepEqual(asks.map(a => a[1]), ['如果我加强示例系统，会影响哪些系统？', '示例系统'])
  assert.ok(asks.every(a => a[2] === 'galaxy'))
  await page.locator('[data-z="home"]').first().click()
  await page.waitForTimeout(40)

  // 3) 时间轴：真实事件、真实范围摘要、回放、播放/暂停、倍速、跳转、折叠
  assert.equal(await page.locator('.zg-tl-body').isVisible(), true)
  const allDigest = await page.locator('.zg-tl-digest').innerText()
  assert.match(allDigest, /本周新增 1 条项目知识/)
  assert.match(allDigest, /更新 2 条现行规则/)
  assert.doesNotMatch(allDigest, /形成 \d+ 个系统模块/)
  await page.locator('[data-tl="range"]').selectOption('7d')
  await page.waitForTimeout(40)
  assert.equal(await page.locator('.zg-tl-event').count(), 5)
  await page.locator('[data-tl="range"]').selectOption('all')
  await page.waitForTimeout(40)
  assert.equal(await page.locator('.zg-tl-event').count(), 8)
  await page.evaluate(t => window.__view.setTimeline({ range: 'all', asOf: t }), now - 7 * DAY)
  await page.waitForTimeout(60)
  assert.match(await hud.innerText(), /6 个星团.*8 条当时有效记忆.*2 条航线/)
  assert.equal(await page.locator('#root').getAttribute('data-replay'), '1')
  assert.equal(await page.locator('#root').getAttribute('data-historical'), '2')
  assert.equal(await page.locator('[data-z="play"]').getAttribute('aria-pressed'), 'false')
  await page.locator('[data-z="timeline-now"]').click()
  await page.waitForTimeout(50)
  assert.match(await hud.innerText(), /5 个星团.*8 条现行记忆.*3 条航线/)
  const beforePlay = (await page.evaluate(() => window.__view.getStats())).asOf
  await page.locator('[data-z="play"]').click()
  await page.waitForTimeout(220)
  const duringPlay = await page.evaluate(() => window.__view.getStats())
  assert.equal(duringPlay.playing, true)
  assert.notEqual(duringPlay.asOf, beforePlay)
  await page.locator('[data-z="speed"]').click()
  assert.equal((await page.locator('[data-z="speed"]').innerText()).trim(), '2×')
  await page.locator('[data-z="play"]').click()
  await page.waitForTimeout(70)
  const pausedA = await page.evaluate(() => window.__view.getStats())
  await page.waitForTimeout(120)
  const pausedB = await page.evaluate(() => window.__view.getStats())
  assert.equal(pausedA.playing, false)
  assert.equal(pausedA.asOf, pausedB.asOf)
  await page.locator('[data-z="event-next"]').click()
  await page.waitForTimeout(50)
  assert.equal(await page.locator('#root').getAttribute('data-replay'), '1')
  await page.locator('[data-z="timeline-now"]').click()
  await page.waitForTimeout(40)
  await page.locator('[data-z="timeline-toggle"]').click()
  await page.waitForTimeout(30)
  assert.equal(await page.locator('.zg-tl-body').isVisible(), false)
  assert.equal(await page.locator('[data-z="timeline-toggle"]').getAttribute('aria-expanded'), 'false')
  await page.locator('[data-z="timeline-toggle"]').click()
  assert.equal(await page.locator('.zg-tl-body').isVisible(), true)
  // 低性能模式 / 减少动态效果
  await page.locator('[data-z="perf"]').click()
  assert.equal(await page.locator('#root').getAttribute('data-perf'), 'low')
  await page.locator('[data-z="motion"]').click()
  assert.equal(await page.locator('#root').getAttribute('data-motion'), 'reduce')
  await page.locator('[data-z="motion"]').click()
  await page.locator('[data-z="perf"]').click()

  // 4) update：真实新增星体、更新 pulse、新增航线、新系统从旧星团形成、合并收拢
  const newData = richData()
  const nNow = Date.now()
  newData.now = iso(nNow)
  newData.entries.push({
    id: 'o', title: '新增规则', brief: '新增规则', content: '新增规则', deep: '', type: 'rule', domains: ['combat'], tags: [],
    status: 'active', projectId: 'sandbox', spaceId: 'sandbox', createdAt: iso(nNow - 3600000), updatedAt: iso(nNow - 3600000),
    validFrom: iso(nNow - 3600000), validTo: '', evidence: [{ id: 'ev_o', content: '新增规则' }], versions: []
  })
  const ea = newData.entries.find(e => e.id === 'a')
  ea.updatedAt = iso(nNow - 500); ea.brief = '机体保底（更新）'
  const em = newData.entries.find(e => e.id === 'm')
  em.status = 'archived'; em.updatedAt = iso(nNow - 800); em.validTo = iso(nNow - 800); em.mergedIntoId = 'a'; em.everActive = true
  newData.nodes.push({ id: 'n3', title: '运营系统', nodeType: 'system', status: 'active', structureState: 'confirmed', relatedMemoryIds: ['k', 'n'], createdAt: iso(nNow - 600), updatedAt: iso(nNow - 600), spaceId: 'sandbox' })
  newData.relations.push({ id: 'r8', sourceType: 'memory', sourceId: 'a', targetType: 'memory', targetId: 'o', relationType: 'affects', status: 'confirmed', createdAt: iso(nNow - 500) })
  newData.timelineEvents.push({ id: 'ev9', kind: 'entry.added', at: iso(nNow - 3600000), system: '战斗系统', title: '新增规则', refType: 'entry', refId: 'o' })
  await page.evaluate(data => window.__view.update(data), newData)
  await page.waitForTimeout(90)
  const delta = JSON.parse(await page.locator('#root').getAttribute('data-last-delta'))
  assert.deepEqual(delta, { addedStars: 1, updatedStars: 1, addedEdges: 1, newRisk: 0, formedGroups: 1, merged: 1 })
  assert.match(await hud.innerText(), /6 个星团.*8 条现行记忆.*4 条航线/)
  // 动画真实存在，但短暂且不持续占用 rAF
  await page.waitForTimeout(1500)
  const idle1 = await page.evaluate(() => window.__view.getStats())
  await page.waitForTimeout(350)
  const idle2 = await page.evaluate(() => window.__view.getStats())
  assert.equal(idle2.paintCount, idle1.paintCount, '静止后不应持续 rAF 重绘 ' + JSON.stringify(idle2))
  assert.equal(idle2.frameActive, false)
  assert.ok(idle2.lastPaintMs >= 0)

  // 5) 空状态与恢复：空记忆显示空状态且没有 canvas；再次 update 恢复可交互
  const emptyData = { spaceId: 'sandbox', entries: [], nodes: [], collections: [], relations: [], timelineEvents: [], now: iso(Date.now()), prefs: {} }
  await page.evaluate(data => window.__view.update(data), emptyData)
  await page.waitForTimeout(50)
  assert.match(await page.locator('#root .empty').innerText(), /这个空间还没有现行记忆/)
  assert.equal(await page.locator('canvas').count(), 0)
  await page.evaluate(data => window.__view.update(data), newData)
  await page.waitForTimeout(100)
  assert.equal(await page.locator('.zg-stage canvas').count(), 1)
  assert.match(await hud.innerText(), /6 个星团.*8 条现行记忆.*4 条航线/)

  // 6) 空时间轴：不能编造记录，控件禁用
  await page.evaluate(data => window.__view.update(data), { ...newData, timelineEvents: [] })
  await page.waitForTimeout(60)
  assert.equal((await page.locator('.zg-tl-digest').innerText()).trim(), '暂无事件记录')
  assert.equal(await page.locator('[data-tl="slider"]').isDisabled(), true)
  assert.equal(await page.locator('[data-z="play"]').isDisabled(), true)

  // 7) dispose：取消 rAF、移除 canvas、不留下循环
  await page.evaluate(() => window.__view.dispose())
  await page.waitForTimeout(120)
  assert.equal(await page.locator('#root canvas').count(), 0)
  const afterDispose = await page.evaluate(() => ({ writes: window.__writes, calls: window.__calls.length }))
  assert.equal(afterDispose.writes, 0)
  assert.deepEqual(requestedWrites, [])
  assert.deepEqual(errors, [])
  console.log('PASS galaxy-v31: filtering, grouping, inferred routes, search/ask, detail/2d callbacks, rotate/pan/zoom, timeline replay/playback/summary, low-perf/reduced-motion, real update growth/merge, empty state, dispose, no writes')
} finally {
  await browser.close()
}
