#!/usr/bin/env node
// 预览 3.0 工作台：用隔离的 DSH_HOME 启动真实插件路由（静态页 + 全部 /design-memory/api）。
// 只用于工作台 _tmp 验收副本；不会读取或写入用户主目录下的真实数据目录。
import http from 'node:http'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { access } from 'node:fs/promises'

const args = process.argv.slice(2)
let home = ''
let port = 8791
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--home') home = args[++i]
  if (args[i] === '--port') port = Number(args[++i]) || 8791
}
if (!home) {
  console.error('用法: node tools/preview-workbench.mjs --home <验收副本 home 目录> [--port 8791]')
  process.exit(1)
}
home = path.resolve(home)
if (!/[\\/]_tmp[\\/]/i.test(home)) {
  console.error('拒绝启动：预览 harness 只允许使用工作台 _tmp 下的验收副本。')
  process.exit(1)
}
await access(path.join(home, 'design-memory', 'config.json'))
process.env.DSH_HOME = home
const repoRoot = path.resolve(import.meta.dirname, '..')
const mod = await import(pathToFileURL(path.join(repoRoot, 'index.js')).href + '?preview=' + Date.now())
let route = null
const tools = []
await mod.apply({
  tools: { register(def) { tools.push(def) }, list: tools },
  on() {},
  effect(run) { run() },
  inject(services, callback) {
    if (!Array.isArray(services)) return
    if (services.includes('webServer')) {
      callback({
        effect(run) { run() },
        webServer: { register(def) { route = def } },
        connection: {
          requestRejection() { return undefined },
          admit() { return { peer: { principal: { kind: 'owner' } } } }
        }
      })
    }
  }
})
if (!route) throw new Error('插件没有注册路由')
const server = http.createServer((req, res) => {
  Promise.resolve(route.handler(req, res)).catch((err) => {
    try { res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ ok: false, error: { message: String(err && err.message || err) } })) } catch {}
  })
})
server.listen(port, '127.0.0.1', () => {
  console.log(JSON.stringify({ ok: true, url: 'http://127.0.0.1:' + port + '/design-memory/workbench', home, tools: tools.length }, null, 2))
})
process.on('SIGTERM', () => server.close(() => process.exit(0)))
process.on('SIGINT', () => server.close(() => process.exit(0)))
