// 知微 3.1 真实工作台交互冒烟：需要已启动的隔离预览服务（默认 8793）。
// 运行：node tests/workbench-v31-smoke.mjs
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const base = process.env.ZHIWEI_PREVIEW_URL || 'http://127.0.0.1:8793/design-memory/workbench'
const shots = path.resolve(process.env.ZHIWEI_SHOTS || '_tmp/v31-workbench-shots')
fs.mkdirSync(shots, { recursive: true })
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
page.setDefaultTimeout(30000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const shot = (name) => page.screenshot({ path: path.join(shots, name + '.png') })
const click = (selector) => page.locator(selector).first().click()

try {
  await page.goto(base)
  await page.waitForSelector('.crumbs')
  await page.waitForTimeout(600)
  assert.match(await page.locator('.crumbs').innerText(), /项目大脑/)
  await shot('01-brain')

  // 知识地图三模式收敛 + 统一输入
  await click('[data-page=map]')
  await page.waitForSelector('.mapModes')
  assert.equal(await page.locator('.mapMode').count(), 3)
  assert.deepEqual((await page.locator('.mapMode b').allInnerTexts()).map((s) => s.trim()), ['浏览', '探索', '分析'])
  await page.locator('.mapMode[data-mode=explore]').click()
  await page.waitForSelector('#zhiweiGalaxy canvas')
  await page.waitForTimeout(900)
  const hud = await page.locator('.zg-hud').innerText()
  assert.match(hud, /\d+ 个星团\s*\/\s*\d+ 条现行记忆\s*\/\s*\d+ 条航线/)
  assert.equal(await page.locator('.zg-stage canvas').count(), 1)
  await shot('02-galaxy')

  // 自然语言分析：地图 + 右侧证据联动
  await page.locator('#mapAsk').fill('修改示例系统会影响哪些系统？')
  await click('[data-act=map-ask]')
  await page.waitForSelector('#detail:not(.closed) .briefBox')
  await page.waitForSelector('.mapAskResult')
  const analysis = await page.locator('#detail').innerText()
  assert.match(analysis, /项目分析/)
  assert.match(analysis, /简短结论/)
  assert.match(analysis, /已确认|确认的关系/)
  assert.match(analysis, /推断/)
  assert.match(analysis, /可追溯依据|依据/)
  await shot('03-map-ask')

  // 时间轴：真实事件与摘要
  await page.waitForSelector('.zg-tl-body')
  assert.ok(await page.locator('.zg-tl-digest').innerText())
  const ranges = await page.locator('[data-tl="range"] option').allInnerTexts()
  assert.ok(ranges.some((x) => /最近 7 天/.test(x)))
  await page.locator('[data-tl="range"]').selectOption('30d')
  await page.waitForTimeout(200)
  await page.locator('.zg-tl-body').scrollIntoViewIfNeeded()
  await page.waitForTimeout(150)
  await shot('04-galaxy-timeline')

  // 分析模式：知识发现与历史演化
  await page.locator('.mapMode[data-mode=analyze]').click()
  await page.waitForSelector('.discoveryCard')
  assert.ok(await page.locator('.mapSubTabs .tab').count() === 3)
  await click('[data-act="discovery-run"][data-type="hotspots"]')
  await page.waitForSelector('.discoveryResult')
  assert.match(await page.locator('.discoveryResult').innerText(), /事件|热点|暂无|知识变化/)
  await page.locator('.mapSubTabs .tab[data-sub=history]').click()
  await page.waitForSelector('.timelineItem')
  assert.match(await page.locator('#center').innerText(), /知识演化时间线/)
  assert.equal(await page.locator('.timelineItem').count() > 0, true)
  await shot('05-history')

  // 分诊台：三级事项与同主题关系处理
  await click('[data-page=triage]')
  await page.waitForSelector('.triageBrief')
  const triageText = await page.locator('.triageBrief').innerText()
  assert.match(triageText, /今天真正需要你处理的事/)
  assert.match(triageText, /必须处理|当前没有关键冲突/)
  assert.match(triageText, /建议处理|后台处理/)
  const relHead = page.locator('.sectionFoldHead[data-key=relations]')
  if (await relHead.count()) {
    await relHead.click()
    await page.waitForTimeout(200)
    const centerText = await page.locator('#center').innerText()
    assert.match(centerText, /同组全部建立|同主题|关系建议/)
  }
  await shot('06-triage')

  // 项目大脑：认知变化可见
  await click('[data-page=brain]')
  await page.waitForSelector('.overviewCard')
  const brainText = await page.locator('#center').innerText()
  assert.match(brainText, /项目认知/)
  if (brainText.includes('认知变化')) assert.match(brainText, /查看本次变化/)
  await shot('07-brain')

  // 学习中心：七阶段任务与真实增量检测
  await click('[data-page=learn]')
  await page.waitForSelector('.tabs .tab[data-sub=tasks]')
  await page.locator('.tabs .tab[data-sub=tasks]').click()
  await page.waitForTimeout(400)
  const taskText = await page.locator('#center').innerText()
  if (/学习任务/.test(taskText) && await page.locator('.phaseTrack').count()) {
    assert.equal(await page.locator('.phaseTrack').first().locator('.phasePill').count(), 7)
  }
  await shot('08-learn-tasks')
  await click('[data-act=learn-detect]')
  await page.waitForSelector('#modal #modalTextArea')
  const detectText = await page.locator('#modal #modalTextArea').inputValue()
  assert.match(detectText, /学习增量检测/)
  assert.match(detectText, /新增|未检测到文件变化|修改/)
  await shot('09-learn-detect')
  await click('#modal [data-act=modal-close]')

  // 系统级快捷操作：节点详情 → 更多操作 → 交接摘要
  await click('[data-page=map]')
  await page.locator('.mapMode[data-mode=browse]').click()
  await page.waitForSelector('.ovCardMain')
  await click('.ovCardMain')
  await page.waitForSelector('#detail:not(.closed) .sysMenu')
  await page.locator('#detail .sysMenu summary').click()
  await page.locator('#detail [data-act=system-action][data-sysact=handoff]').click()
  await page.waitForSelector('#modal #modalTextArea')
  const handoff = await page.locator('#modal #modalTextArea').inputValue()
  assert.match(handoff, /系统概况|交接|当前生效规则|暂无记录/)
  await shot('10-system-handoff')
  await click('#modal [data-act=modal-close]')

  assert.deepEqual(errors, [])
  console.log('PASS workbench-v31: three map modes, galaxy canvas, NL analysis + evidence, timeline, discovery, history, tiered triage, cognitive changes, learning phases + incremental detection, system handoff action')
} finally {
  await browser.close()
}
