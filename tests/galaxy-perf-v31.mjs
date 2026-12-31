// 知微 3.1 知识星系性能基线：100 / 500 / 1000 / 5000 / 10000 条现行记忆。
// 纯内存数据与页面，不连接 DSH、不写数据库；结果以 JSON 输出到 stdout。
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const base = fileURLToPath(new URL('../lib/v3/workbench/', import.meta.url))
const DAY = 86400000
const now = Date.now()
const GROUP_NAMES = ['战斗系统', '养成系统', '经济系统', '运营活动', '商业化', '技术实现', '关卡', '界面交互', '社交', '其他模块']
const DOMAINS = ['combat', 'growth', 'economy', 'event', 'monetization', 'tech', 'level', 'uiux', 'social', 'operation']

function makeData(n) {
  const entries = [], nodes = [], relations = []
  const groups = 10
  for (let g = 0; g < groups; g++) {
    nodes.push({ id: 'n' + g, title: GROUP_NAMES[g], nodeType: 'system', status: g === 3 ? 'inferred' : 'active', structureState: g === 3 ? 'inferred' : 'confirmed', relatedMemoryIds: [], createdAt: new Date(now - 60 * DAY).toISOString(), spaceId: 'perf' })
  }
  const prevByGroup = new Array(groups).fill('')
  for (let i = 0; i < n; i++) {
    const g = i % groups
    const id = 'm' + i
    const created = now - ((i % 120) * DAY + (i % 23) * 60000)
    entries.push({
      id, title: '知识条目 ' + i + ' · ' + GROUP_NAMES[g], brief: '第 ' + i + ' 条现行知识的简短结论', summary: '知识 ' + i,
      content: '用于性能基线测试的真实结构样本，第 ' + i + ' 条。', deep: '', type: i % 3 === 0 ? 'rule' : i % 3 === 1 ? 'decision' : 'metric',
      domains: [DOMAINS[g]], tags: [GROUP_NAMES[g]], status: 'active', scope: 'project', projectId: 'perf', spaceId: 'perf',
      protectionLevel: i % 37 === 0 ? 'protected' : 'normal', importance: (i % 9) / 10, pinned: i % 53 === 0,
      createdAt: new Date(created).toISOString(), updatedAt: new Date(created + 3600000).toISOString(),
      validFrom: new Date(created).toISOString(), validTo: '', nodeIds: ['n' + g],
      evidence: [{ id: 'ev' + i, content: '证据 ' + i }], versions: []
    })
    nodes[g].relatedMemoryIds.push(id)
    if (prevByGroup[g] && i % 2 === 0) {
      const rn = relations.length
      relations.push({
        id: 'r' + rn, sourceType: 'memory', sourceId: prevByGroup[g], targetType: 'memory', targetId: id,
        relationType: rn % 11 === 0 ? 'depends_on' : 'references', status: 'confirmed',
        createdAt: new Date(created + 3600000).toISOString(), updatedAt: new Date(created + 3600000).toISOString()
      })
    }
    prevByGroup[g] = id
  }
  return { spaceId: 'perf', entries, nodes, collections: [], relations, timelineEvents: [], now: new Date(now).toISOString(), prefs: {} }
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const results = []
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(6000)
  page.on('pageerror', e => errors.push(e.message))
  await page.route('**/*', route => {
    const u = new URL(route.request().url())
    if (u.pathname === '/' || u.pathname === '/test') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/galaxy.css"><style>body{margin:0;background:#0a1220}#root{width:min(1180px,calc(100vw - 32px));margin:16px auto}</style></head><body><section id="root" class="zg"></section><script src="/galaxy.js"></script></body></html>' })
    if (u.pathname === '/galaxy.js') return route.fulfill({ contentType: 'application/javascript; charset=utf-8', path: path.join(base, 'galaxy.js') })
    if (u.pathname === '/galaxy.css') return route.fulfill({ contentType: 'text/css; charset=utf-8', path: path.join(base, 'galaxy.css') })
    return route.abort()
  })
  await page.goto('http://localhost/test')
  for (const n of [100, 500, 1000, 5000, 10000]) {
    const data = makeData(n)
    const row = await page.evaluate(async data => {
      const G = window.ZhiweiGalaxy
      const root = document.getElementById('root')
      if (window.__pview) { try { window.__pview.dispose() } catch (e) {} }
      root.innerHTML = ''
      const t0 = performance.now()
      const m = G.model(data, { noCache: true })
      const modelMs = performance.now() - t0
      const t1 = performance.now()
      window.__pview = G.mount(root, { data })
      const mountMs = performance.now() - t1
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const firstPaintMs = performance.now() - t1
      const canvas = root.querySelector('.zg-stage canvas')
      const rect = canvas.getBoundingClientRect()
      const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2
      // 滚轮缩放（组件监听 wheel；合成事件只读操作，不写入）
      for (let k = 0; k < 12; k++) canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: k % 2 ? 70 : -90, clientX: cx, clientY: cy, bubbles: true, cancelable: true }))
      await new Promise(resolve => requestAnimationFrame(resolve))
      // 拖动旋转 + Shift 平移
      const pe = (type, x, y, extra = {}) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true, cancelable: true, ...extra }))
      pe('pointerdown', cx + 90, cy + 70)
      for (let k = 1; k <= 8; k++) pe('pointermove', cx + 90 + k * 7, cy + 70 + k * 3)
      pe('pointerup', cx + 146, cy + 94)
      pe('pointerdown', cx + 80, cy + 60, { shiftKey: true })
      for (let k = 1; k <= 6; k++) pe('pointermove', cx + 80 + k * 5, cy + 60 + k * 2, { shiftKey: true })
      pe('pointerup', cx + 110, cy + 72, { shiftKey: true })
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const s = window.__pview.getStats()
      return {
        model: { groups: m.list.length, stars: m.stars.size, edges: m.edges.length, inferred: m.inferredEdges.length },
        modelMs: Math.round(modelMs * 100) / 100,
        mountMs: Math.round(mountMs * 100) / 100,
        firstPaintMs: Math.round(firstPaintMs * 100) / 100,
        interactionMaxPaintMs: s.maxPaintMs,
        lastPaintMs: s.lastPaintMs,
        paintCount: s.paintCount,
        painted: s.rendered,
        total: s.total
      }
    }, data)
    results.push({ memories: n, ...row })
  }
  await page.evaluate(() => { if (window.__pview) window.__pview.dispose() })
  assert.deepEqual(errors, [])
  const last = results[results.length - 1]
  assert.equal(results[0].model.stars, 100)
  assert.equal(last.model.stars, 10000)
  assert.equal(last.total, 10000)
  assert.ok(last.painted < last.total, '10000 条时应使用采样聚合，且 HUD 仍显示真实总数')
  assert.ok(last.modelMs < 1500, '10000 条模型构建应低于 1500ms')
  assert.ok(last.mountMs < 3000, '10000 条首次挂载应低于 3000ms')
  assert.ok(results.every(r => r.firstPaintMs < 3000), '各规模首帧应低于 3000ms')
  console.log(JSON.stringify({ note: '纯内存；model 为 noCache 构建；mount 为同步挂载；firstPaintMs 含两帧 rAF；交互包含滚轮/旋转/平移', thresholds: { model10000Ms: 1500, mount10000Ms: 3000 }, results }, null, 2))
} finally {
  await browser.close()
}
