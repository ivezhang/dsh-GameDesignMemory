// 真实工作台 + 仅内存的模拟状态，禁止接入本机 DSH 服务或写入记忆。
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const base = fileURLToPath(new URL('../lib/v3/workbench/', import.meta.url))
const space = { id: 'sandbox', name: '测试空间', kind: 'project', roots: [] }
const time = new Date().toISOString()
const entry = (id, title, extra = {}) => ({
  id, title, brief: title, content: title, domains: ['combat'], tags: [], status: 'active',
  type: 'decision', createdAt: time, updatedAt: time, ...extra
})
const entries = [
  entry('a', '机体保底'), entry('b', '抽取说明'), entry('c', '导弹联动'),
  entry('d', '不应显示的草稿', { status: 'draft' }), entry('e', '失效规则', {validTo: '2021-01-01'}),
  entry('f', '被替代', {supersededBy:'a'}), entry('g', '候选', {status:'inbox'}), entry('h', '外部空间', {spaceId:'another'})
]
const result = {
  space, spaces:[space], spaceId:space.id, state:{
    entries, nodes:[], collections:[{id:'c1', name:'示例系统',memberIds:['a','b']}],
    relations: ['confirmed','suggested','rejected','confirmed'].map((status,i) => ({
      id:'r'+i,sourceId:'a',targetId:['c','b','b','d'][i],relationType:'references',status
    })), proposals:[], recalls:[], views:[], frames:[]
  }, documents:[],jobs:[],models:[{id:'m',question:'测试'}],workStates:[],recallSignals:[]
}
const errors=[]
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'})
try {
  const p=await browser.newPage({viewport:{width:978,height:755},reducedMotion:'reduce'})
  p.setDefaultTimeout(3500)
  p.on('pageerror',e=>errors.push(e.message))
  await p.route('**/*',route=>{
    const file=path.basename(new URL(route.request().url()).pathname)
    if(file==='api'){
      const action=route.request().postDataJSON().action
      if(action!=='v3.workbench.state')errors.push(action)
      return route.fulfill({json:result})
    }
    if(['index.html','app.js','style.css','galaxy.js','galaxy.css'].includes(file))return route.fulfill({path:path.join(base,file)})
    return route.abort()
  })
  await p.goto('http://localhost/design-memory/workbench/index.html')
  const click=s=>p.locator(s).first().click()
  const galaxy='[data-sub=galaxy]'
  await click('[data-page=map]')
  await click(galaxy)
  const hud=p.locator('.zg-hud'),canvas=p.locator('.zg-stage canvas')
  assert.match(await hud.innerText(),/2 个星团.*3 条现行记忆.*1 条航线/)
  const box=await canvas.boundingBox(), x=box.x+box.width/2, y=box.y+box.height/2-8
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+90,y+40,{steps:8});await p.mouse.up()
  assert.match(await hud.innerText(),/2 个星团/)
  await p.mouse.wheel(0,-100)
  await click('[data-z=reset]')
  await p.waitForTimeout(80)
  await p.mouse.click(x,y)
  assert.match(await hud.innerText(),/集合.*2 条记忆/)
  await p.keyboard.press('Escape')
  await p.locator('.zg-search input').fill('保底')
  await p.locator('.zg-search input').press('Enter')
  assert.equal(await p.locator('.zg-list h3').innerText(),'机体保底')
  await click('.zg-item[data-id=c]')
  assert.equal(await p.locator('.zg-list h3').innerText(),'导弹联动')
  await click('[data-z=detail]')
  assert(await p.locator('#detail').isVisible())
  await p.keyboard.press('Escape')
  await click('[data-z=home]')
  await click('[data-z=list]')
  await click('[data-z=group]')
  await click('[data-z=list]')
  await click('.zg-item[data-id=a]')
  await click('[data-z=network]')
  assert(await p.locator('#mapSvg').isVisible())
  assert.equal(await canvas.count(),0)
  await click(galaxy)
  await p.setViewportSize({width:1440,height:960})
  assert(await canvas.isVisible())
  await click('[data-z=home]')
  await p.reload()
  assert.match(await hud.innerText(),/2 个星团/)
  result.state.entries=[]
  await p.reload()
  await p.locator('#zhiweiGalaxy .empty').waitFor()
  assert.equal(await canvas.count(),0)
  assert.deepEqual(errors,[])
  console.log('PASS galaxy: state filtering, duplicate-free groups, confirmed routes, drag, zoom, cluster, search, hop, detail, Escape, 2D, resize, reload, empty state, no writes')
} finally {await browser.close()}
