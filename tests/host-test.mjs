#!/usr/bin/env node
/**
 * Host-side test suite for the 知微 / design-memory DSH plugin (../index.js).
 *
 * Dependency-free (Node builtins only, node >= 18). Each boot:
 *   - creates a fresh temp DSH_HOME and points process.env.DSH_HOME at it
 *   - imports the plugin with a cache-busting query
 *   - applies it against a mock ctx that captures the three tools and the
 *     webServer prefix handler
 *   - drives the handler through a fake req/res HTTP layer (GET + POST)
 *
 * Run: node tests/host-test.mjs
 * Set ZHIWEI_KEEP_TEMP=1 to keep the temp DSH_HOME dirs for inspection.
 */

import { Readable } from 'node:stream'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_PATH = path.resolve(HERE, '..', 'index.js')
const ROUTE = '/design-memory/api'
const STORE_VERSION = 8

const ENTRY_TYPES = ['decision', 'rule', 'assumption', 'question', 'proposal', 'reference', 'metric', 'retro', 'process']
const RELATION_TYPES = ['belongs_to', 'depends_on', 'affects', 'derived_from', 'references', 'conflicts_with', 'supersedes', 'refines']
const COLLECTION_COLORS = ['violet', 'blue', 'teal', 'amber', 'rose', 'lime']

// ---------------------------------------------------------------------------
// tiny assertion helpers
// ---------------------------------------------------------------------------

function fail(message) {
  throw new Error(message)
}

let workspaceChecks = 0
function check(condition, message) {
  workspaceChecks += 1
  ok(condition, message)
}

function ok(condition, message) {
  if (!condition) fail(message)
}

function show(value) {
  try {
    const text = JSON.stringify(value)
    return text === undefined ? String(value) : text
  } catch {
    return String(value)
  }
}

function brief(value, max = 200) {
  const text = String(value)
  return text.length > max ? text.slice(0, max) + '…' : text
}

function eq(actual, expected, what) {
  if (show(actual) !== show(expected)) {
    fail(what + ': expected ' + brief(show(expected)) + ', got ' + brief(show(actual)))
  }
}

function notEq(actual, expected, what) {
  if (show(actual) === show(expected)) fail(what + ': did not expect ' + brief(show(actual)))
}

function includes(haystack, needle, what) {
  if (!haystack.includes(needle)) fail(what + ': missing ' + brief(show(needle)) + ' in ' + brief(show(haystack)))
}

function typeOf(value, expected, what) {
  if (typeof value !== expected) fail(what + ': expected ' + expected + ', got ' + typeof value)
}

function isArray(value, what) {
  if (!Array.isArray(value)) fail(what + ': expected array, got ' + show(value))
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---------------------------------------------------------------------------
// per-test runner
// ---------------------------------------------------------------------------

let passed = 0
let failed = 0
const failedTests = []

async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log('PASS  ' + name)
  } catch (error) {
    failed += 1
    const message = error && error.message ? error.message : String(error)
    failedTests.push({ name, message })
    console.log('FAIL  ' + name)
    console.log('      ' + message.replace(/\r?\n/g, '\n      '))
  }
}

// ---------------------------------------------------------------------------
// fake HTTP layer
// ---------------------------------------------------------------------------

function toBuffer(chunk) {
  return Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
}

class Api {
  constructor(handler) {
    this.handler = handler
  }

  request(options = {}) {
    const method = options.method || 'GET'
    const url = options.url || ROUTE
    const headers = {}
    for (const [key, value] of Object.entries(options.headers || {})) {
      headers[String(key).toLowerCase()] = value
    }
    let body = options.body
    if (body !== undefined && typeof body !== 'string') {
      body = JSON.stringify(body)
      if (!Object.prototype.hasOwnProperty.call(headers, 'content-type')) {
        headers['content-type'] = 'application/json'
      }
    }

    return new Promise((resolve, reject) => {
      const chunks = []
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        reject(new Error('handler timed out for ' + method + ' ' + url))
      }, 5000)
      if (typeof timer.unref === 'function') timer.unref()

      const res = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
          this.headers[String(name).toLowerCase()] = value
        },
        getHeader(name) {
          return this.headers[String(name).toLowerCase()]
        },
        write(chunk) {
          if (chunk !== undefined && chunk !== null) chunks.push(toBuffer(chunk))
          return true
        },
        end(chunk) {
          if (chunk !== undefined && chunk !== null) chunks.push(toBuffer(chunk))
          if (settled) return
          settled = true
          clearTimeout(timer)
          const text = Buffer.concat(chunks).toString('utf8')
          let json = null
          try {
            json = text ? JSON.parse(text) : null
          } catch {
            json = null
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json })
        }
      }

      const req = new Readable({ read() {} })
      req.method = method
      req.url = url
      req.headers = headers
      if (body !== undefined) req.push(Buffer.from(body, 'utf8'))
      req.push(null)

      Promise.resolve()
        .then(() => this.handler(req, res))
        .catch((error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(error)
        })
    })
  }

  get(extra = {}) {
    return this.request({ method: 'GET', ...extra })
  }

  post(body, extra = {}) {
    return this.request({ method: 'POST', body, ...extra })
  }
}

// ---------------------------------------------------------------------------
// plugin boot helper (one isolated DSH_HOME per boot)
// ---------------------------------------------------------------------------

const tempRoots = []
let importSeq = 0

async function makeHome(tag) {
  const root = await mkdtemp(path.join(tmpdir(), 'zhiwei-' + tag + '-'))
  tempRoots.push(root)
  return root
}

async function boot(dshHome) {
  process.env.DSH_HOME = dshHome

  importSeq += 1
  const href = pathToFileURL(PLUGIN_PATH).href + '?hostTest=' + importSeq + '_' + Date.now()
  const mod = await import(href)

  const toolDefs = []
  const promptSections = []
  const promptContexts = []
  let capturedRoute = null
  // 准入层的替身：测试通过改这两个值，模拟「没会话 / 来源不对 / 不是 owner」。
  const access = {
    rejection: undefined,
    admission: { peer: { principal: { kind: 'owner' } } }
  }
  // 会话事件是宿主推给插件的：测试里手动 emit，验证自动观察被触发/被关掉。
  const listeners = []
  // 模型替身：测试按顺序塞回答，askModel 每次取一条。
  const llmAnswers = []
  const emitSession = (name, session, event) => {
    for (const item of listeners) {
      if (item.name === name) item.run(session, event)
    }
  }
  const mockCtx = {
    tools: {
      list: toolDefs,
      register(def) {
        this.list.push(def)
      }
    },
    on(name, run) {
      listeners.push({ name, run })
    },
    effect(run) {
      run()
    },
    inject(services, callback) {
      if (!Array.isArray(services)) return
      if (services.includes('webServer')) {
        callback({
          effect(run) {
            run()
          },
          webServer: {
            register(def) {
              capturedRoute = def
            }
          },
          connection: {
            requestRejection() {
              return access.rejection
            },
            admit() {
              return access.admission
            }
          }
        })
        return
      }
      if (services.includes('llm')) {
        callback({
          llm: {
            stream() {
              const answer = llmAnswers.length ? llmAnswers.shift() : ''
              return (async function* emit() {
                if (answer) yield { text: answer }
              })()
            }
          }
        })
        return
      }
      if (services.includes('systemPrompt')) {
        callback({
          effect(run) {
            run()
          },
          systemPrompt: {
            section(section) {
              if (!section || typeof section.name !== 'string') throw new TypeError('section needs a name')
              if (!Number.isFinite(section.order)) throw new TypeError('section needs a finite order')
              promptSections.push(section)
              return () => {}
            },
            // 2.11.0：动态上下文。真宿主每轮重读 text，测试里手动调用 text() 取当前卡。
            context(context) {
              if (!context || typeof context.name !== 'string') throw new TypeError('context needs a name')
              if (!Number.isFinite(context.order)) throw new TypeError('context needs a finite order')
              promptContexts.push(context)
              return () => {}
            },
            getContextOrder(name) {
              return name === 'SUBAGENT_DELEGATION' ? 120 : 100
            }
          }
        })
      }
    }
  }

  await mod.apply(mockCtx)
  if (!capturedRoute || typeof capturedRoute.handler !== 'function') {
    throw new Error('plugin did not register the /design-memory prefix handler')
  }

  const api = new Api(capturedRoute.handler)
  const deadline = Date.now() + 5000
  let snapshot = null
  while (Date.now() < deadline) {
    const res = await api.get()
    if (res.status === 200 && res.json) {
      snapshot = res.json
      break
    }
    await delay(10)
  }
  if (!snapshot) throw new Error('store did not become ready within 5s')

  return {
    mod,
    mockCtx,
    access,
    listeners,
    llmAnswers,
    emitSession,
    toolDefs,
    promptSections,
    promptContexts,
    route: capturedRoute,
    api,
    snapshot,
    home: dshHome,
    storeFile: path.join(dshHome, 'design-memory', 'memories.json')
  }
}

// ---------------------------------------------------------------------------
// suite: fresh store
// ---------------------------------------------------------------------------

async function runFreshSuite() {
  const home = await makeHome('fresh')
  const { api, toolDefs, route, storeFile, promptSections } = await boot(home)

  const getBody = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }

  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      fail((what || 'POST') + ' failed: HTTP ' + res.status + ' ' + brief(res.text, 400))
    }
    return res.json
  }

  await test('registers six tools and a prefix route at /design-memory', () => {
    eq(
      toolDefs.map((def) => def.name).sort(),
      [
        'design_memory_analyze',
        'design_memory_observe',
        'design_memory_recall',
        'design_memory_search',
        'design_memory_suggest',
        'design_memory_write'
      ],
      'registered tools'
    )
    eq(route.kind, 'prefix', 'route kind')
    eq(route.path, '/design-memory', 'route path')
    typeOf(route.handler, 'function', 'route handler')
  })

  await test('registers a zhiwei system prompt section that explains recall and observe', () => {
    eq(promptSections.length, 1, 'prompt section count')
    const section = promptSections[0]
    eq(section.name, 'design-memory:zhiwei', 'section name')
    ok(Number.isFinite(section.order), 'section order must be finite')
    ok(section.text.includes('design_memory_recall'), 'prompt should point at the recall tool')
    ok(section.text.includes('固有约定'), 'prompt should explain protected memories')
    ok(section.text.includes('记忆索引'), 'prompt should point at the memory index card')
    ok(section.text.includes('必须先召回'), 'prompt should make recall mandatory')
  })

  await test('fresh store: GET returns ok/version 8/full envelope', async () => {
    const body = await getBody()
    eq(body.ok, true, 'ok')
    eq(body.version, STORE_VERSION, 'version')
    for (const key of ['meta', 'projects', 'entries', 'relations', 'collections', 'views', 'stats', 'storagePath']) {
      ok(Object.prototype.hasOwnProperty.call(body, key), 'missing envelope key ' + key)
    }
    eq(body.storagePath, storeFile, 'storagePath')
    eq(body.projects.length, 1, 'default project count')
    eq(body.projects[0].id, 'prj_default', 'default project id')
    eq(body.entries.length, 0, 'entries')
    eq(body.relations.length, 0, 'relations')
    eq(body.collections.length, 0, 'collections')
    eq(body.views.length, 0, 'views')
    eq(body.stats.entries, 0, 'stats.entries')
    isArray(body.meta.entryTypes, 'meta.entryTypes')
  })

  await test('fresh store: memories.json created on disk with version 8', async () => {
    ok(existsSync(storeFile), 'store file was not created at ' + storeFile)
    const disk = JSON.parse(await readFile(storeFile, 'utf8'))
    eq(disk.version, STORE_VERSION, 'on-disk version')
    eq(disk.projects.length, 1, 'on-disk projects')
    eq(disk.entries.length, 0, 'on-disk entries')
  })

  await test('project-delete refuses to delete the last project (400 last-project)', async () => {
    const res = await api.post({ action: 'project-delete', id: 'prj_default' })
    eq(res.status, 400, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'last-project', 'error code')
    eq((await getBody()).projects.length, 1, 'project still present')
  })

  let idA = null
  await test('entry-save creates entry with derived summary and initial history', async () => {
    const body = await postOk(
      {
        action: 'entry-save',
        title: '技能冷却规则',
        content: '## 技能冷却\n每日技能释放上限为 5 次，冷却 8 秒。',
        type: 'rule',
        domains: ['combat'],
        tags: ['冷却', '技能'],
        status: 'active',
        facts: [{ label: '冷却', value: '8 秒' }],
        source: { kind: 'conversation', label: '组会' }
      },
      'entry-save create'
    )
    const entry = body.entry
    eq(body.created, true, 'created')
    ok(entry.id.startsWith('mem_'), 'entry id prefix, got ' + entry.id)
    eq(entry.title, '技能冷却规则', 'title')
    eq(entry.type, 'rule', 'type')
    eq(entry.status, 'active', 'status')
    eq(entry.domains, ['combat'], 'domains')
    eq(entry.tags, ['冷却', '技能'], 'tags')
    eq(entry.facts, [{ label: '冷却', value: '8 秒' }], 'facts')
    eq(entry.history.length, 1, 'history length')
    eq(entry.history[0].note, '创建', 'history note')
    eq(entry.updatedAt, entry.createdAt, 'updatedAt === createdAt on create')
    ok(entry.summary && entry.summary.includes('技能释放上限'), 'derived summary, got ' + show(entry.summary))
    ok(!entry.summary.includes('#'), 'summary should strip markdown heading, got ' + show(entry.summary))
    ok(entry.content.includes('每日技能释放上限'), 'content kept')
    idA = entry.id
  })

  await test('entry-save update bumps updatedAt, grows history and re-derives summary', async () => {
    const before = (await getBody()).entries.find((item) => item.id === idA)
    ok(before, 'entry A missing')
    await delay(10)
    const body = await postOk(
      {
        action: 'entry-save',
        id: idA,
        content: '冷却调整为 10 秒，每日上限保持 5 次。',
        note: '调整冷却'
      },
      'entry-save update'
    )
    const entry = body.entry
    eq(body.created, false, 'created flag')
    eq(entry.id, idA, 'id stable')
    eq(entry.title, '技能冷却规则', 'title preserved')
    ok(Date.parse(entry.updatedAt) > Date.parse(before.updatedAt), 'updatedAt should increase')
    eq(entry.history.length, 2, 'history length')
    eq(entry.history[0].note, '调整冷却', 'history note')
    eq(entry.content, '冷却调整为 10 秒，每日上限保持 5 次。', 'content')
    ok(entry.summary.includes('10 秒'), 'summary re-derived, got ' + show(entry.summary))
  })

  await test('[BUG] entry-save metadata-only update bumps updatedAt/history', async () => {
    const before = (await getBody()).entries.find((item) => item.id === idA)
    ok(before, 'entry A missing')
    await delay(10)
    const body = await postOk(
      { action: 'entry-save', id: idA, tags: ['冷却', '技能', '数值'], note: '补标签' },
      'entry-save metadata-only update'
    )
    const entry = body.entry
    eq(entry.tags, ['冷却', '技能', '数值'], 'tags updated')
    ok(
      Date.parse(entry.updatedAt) > Date.parse(before.updatedAt),
      'updatedAt should increase when tags change (serializeState sorts by updatedAt, index.js:1549)'
    )
    eq(entry.history.length, before.history.length + 1, 'history should record the edit')
  })

  await test('entry-status changes status and records history', async () => {
    await delay(5)
    const body = await postOk({ action: 'entry-status', id: idA, status: 'pending', note: '等确认' }, 'entry-status')
    eq(body.entry.status, 'pending', 'status')
    eq(body.entry.history[0].note.includes('候选'), true, 'history note mentions new status: ' + show(body.entry.history[0].note))
  })

  await test('entry-flag sets favorite and pinned', async () => {
    const favorite = await postOk({ action: 'entry-flag', id: idA, field: 'favorite', favorite: true }, 'entry-flag favorite')
    eq(favorite.entry.favorite, true, 'favorite')
    const pinned = await postOk({ action: 'entry-flag', id: idA, field: 'pinned', pinned: true }, 'entry-flag pinned')
    eq(pinned.entry.pinned, true, 'pinned')
    eq(pinned.entry.favorite, true, 'favorite preserved')
  })

  let idB = null
  await test('entry-save creates a second (metric) entry', async () => {
    const body = await postOk(
      {
        action: 'entry-save',
        title: '伤害公式',
        content: '伤害 = 攻击 × 系数 - 防御。',
        type: 'metric',
        domains: ['combat', 'economy'],
        tags: ['冷却', '伤害'],
        status: 'draft'
      },
      'entry-save B'
    )
    idB = body.entry.id
    eq(body.entry.type, 'metric', 'type')
    eq(body.entry.domains, ['combat', 'economy'], 'domains')
    eq(body.entry.status, 'draft', 'status')
  })

  let relAB = null
  await test('relation-create forward direction', async () => {
    const body = await postOk(
      {
        action: 'relation-create',
        sourceMemoryId: idA,
        targetMemoryId: idB,
        relationType: 'references',
        description: '参考伤害公式',
        status: 'confirmed'
      },
      'relation-create A→B'
    )
    relAB = body.relation
    eq(body.created, true, 'created')
    eq(relAB.sourceMemoryId, idA, 'source')
    eq(relAB.targetMemoryId, idB, 'target')
    eq(relAB.relationType, 'references', 'relationType')
    eq(relAB.status, 'confirmed', 'status')
    eq(relAB.description, '参考伤害公式', 'description')
  })

  let relReverse = null
  await test('relation-create reverse direction is allowed', async () => {
    const body = await postOk(
      {
        action: 'relation-create',
        sourceMemoryId: idB,
        targetMemoryId: idA,
        relationType: 'depends_on'
      },
      'relation-create B→A'
    )
    relReverse = body.relation
    eq(body.created, true, 'created')
    eq(relReverse.relationType, 'depends_on', 'relationType')
    eq(relReverse.status, 'suggested', 'default status')
    eq((await getBody()).relations.length, 2, 'relation count')
  })

  await test('relation-create rejects self relations (400 self-relation)', async () => {
    const res = await api.post({
      action: 'relation-create',
      sourceMemoryId: idA,
      targetMemoryId: idA,
      relationType: 'references'
    })
    eq(res.status, 400, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'self-relation', 'error code')
  })

  await test('relation-create duplicate does not add a second row', async () => {
    const before = (await getBody()).relations.length
    const res = await api.post({
      action: 'relation-create',
      sourceMemoryId: idA,
      targetMemoryId: idB,
      relationType: 'references'
    })
    eq(res.status, 200, 'HTTP status')
    eq(res.json.created, false, 'created')
    eq((await getBody()).relations.length, before, 'relation count unchanged')
  })

  await test('[BUG] duplicate relation-create demotes a confirmed relation to suggested', async () => {
    const rel = (await getBody()).relations.find((item) => item.id === relAB.id)
    ok(rel, 'relation A→B vanished')
    eq(rel.status, 'confirmed', 'duplicate relation-create without status must not downgrade confirmed')
  })

  let relDecide = null
  await test('relation-decide suggested → confirmed', async () => {
    relDecide = (
      await postOk(
        {
          action: 'relation-create',
          sourceMemoryId: idA,
          targetMemoryId: idB,
          relationType: 'affects',
          description: 'AI 建议'
        },
        'relation-create affects'
      )
    ).relation
    eq(relDecide.status, 'suggested', 'initial status')
    const body = await postOk(
      { action: 'relation-decide', id: relDecide.id, relationStatus: 'confirmed' },
      'relation-decide confirm'
    )
    eq(body.relation.status, 'confirmed', 'status after decide')
  })

  await test('relation-decide rejected keeps the row; remove:true purges it', async () => {
    const created = (
      await postOk(
        {
          action: 'relation-create',
          sourceMemoryId: idA,
          targetMemoryId: idB,
          relationType: 'conflicts_with'
        },
        'relation-create conflicts'
      )
    ).relation
    const rejected = await postOk(
      { action: 'relation-decide', id: created.id, relationStatus: 'rejected' },
      'relation-decide reject'
    )
    eq(rejected.relation.status, 'rejected', 'status rejected')
    const body = await getBody()
    ok(body.relations.some((item) => item.id === created.id), 'rejected relation should persist as a record')
    const removed = await postOk(
      { action: 'relation-decide', id: created.id, relationStatus: 'rejected', remove: 'true' },
      'relation-decide purge'
    )
    eq(removed.removed, created.id, 'removed id')
    ok(!(await getBody()).relations.some((item) => item.id === created.id), 'purged relation still present')
  })

  await test('relation-update edits type/description/status', async () => {
    const body = await postOk(
      {
        action: 'relation-update',
        id: relReverse.id,
        relationType: 'supersedes',
        description: '新的说明',
        status: 'confirmed'
      },
      'relation-update'
    )
    eq(body.relation.relationType, 'supersedes', 'relationType')
    eq(body.relation.description, '新的说明', 'description')
    eq(body.relation.status, 'confirmed', 'status')
  })

  await test('relation-delete removes the relation', async () => {
    const before = (await getBody()).relations.length
    const body = await postOk({ action: 'relation-delete', id: relReverse.id }, 'relation-delete')
    eq(body.deleted, relReverse.id, 'deleted id')
    const after = (await getBody()).relations.length
    eq(after, before - 1, 'relation count')
    ok(!(await getBody()).relations.some((item) => item.id === relReverse.id), 'relation still present')
  })

  let coll1 = null
  await test('collection-save creates a collection', async () => {
    const body = await postOk(
      { action: 'collection-save', name: '冷却主题', description: '冷却相关记忆', memberIds: [idA, idB] },
      'collection-save create'
    )
    coll1 = body.collection
    eq(body.created, true, 'created')
    ok(coll1.id.startsWith('col_'), 'collection id prefix')
    eq(coll1.name, '冷却主题', 'name')
    eq(coll1.description, '冷却相关记忆', 'description')
    eq(coll1.memberIds, [idA, idB], 'memberIds')
    eq(coll1.status, 'confirmed', 'status')
    eq(coll1.source, 'manual', 'source')
    ok(COLLECTION_COLORS.includes(coll1.color), 'color, got ' + show(coll1.color))
  })

  await test('collection-save updates name/description without touching members', async () => {
    await delay(5)
    const body = await postOk(
      { action: 'collection-save', id: coll1.id, name: '冷却与伤害', description: '更新后的说明' },
      'collection-save update'
    )
    eq(body.created, false, 'created')
    eq(body.collection.name, '冷却与伤害', 'name')
    eq(body.collection.description, '更新后的说明', 'description')
    eq(body.collection.memberIds, [idA, idB], 'memberIds unchanged')
    ok(Date.parse(body.collection.updatedAt) > Date.parse(coll1.updatedAt), 'updatedAt bumped')
  })

  let coll2 = null
  await test('collection-members add/remove; an entry can belong to multiple collections', async () => {
    coll2 = (
      await postOk({ action: 'collection-save', name: '第二集合', memberIds: [idA] }, 'collection-save 2')
    ).collection
    const added = await postOk(
      { action: 'collection-members', id: coll2.id, add: [idB] },
      'collection-members add'
    )
    eq(added.collection.memberIds, [idA, idB], 'members after add')
    const removed = await postOk(
      { action: 'collection-members', id: coll1.id, remove: [idB] },
      'collection-members remove'
    )
    eq(removed.collection.memberIds, [idA], 'members after remove')
    const body = await getBody()
    const entryA = body.entries.find((item) => item.id === idA)
    ok(entryA.relatedCollectionIds.includes(coll1.id), 'A in coll1')
    ok(entryA.relatedCollectionIds.includes(coll2.id), 'A in coll2')
    eq(entryA.relatedCollectionIds.length, 2, 'A collection count')
  })

  await test('entry-delete removes relations and collection memberships', async () => {
    const e = (
      await postOk({ action: 'entry-save', title: '待删记忆', content: '临时内容，用于删除测试。' }, 'create temp entry')
    ).entry
    await postOk(
      { action: 'relation-create', sourceMemoryId: idA, targetMemoryId: e.id, relationType: 'affects' },
      'temp relation'
    )
    await postOk({ action: 'collection-members', id: coll1.id, add: [e.id] }, 'temp membership')
    const deleted = await postOk({ action: 'entry-delete', id: e.id }, 'entry-delete')
    eq(deleted.deleted, e.id, 'deleted id')
    const body = await getBody()
    ok(!body.entries.some((item) => item.id === e.id), 'entry still present')
    ok(
      !body.relations.some((item) => item.sourceMemoryId === e.id || item.targetMemoryId === e.id),
      'dangling relation still present'
    )
    const coll = body.collections.find((item) => item.id === coll1.id)
    ok(coll && !coll.memberIds.includes(e.id), 'collection membership not cleaned')
  })

  await test('entry-bulk addCollection/removeCollection/status/delete', async () => {
    const b1 = (await postOk({ action: 'entry-save', title: '批量甲', content: '批量甲正文。' }, 'bulk create 1')).entry
    const b2 = (await postOk({ action: 'entry-save', title: '批量乙', content: '批量乙正文。' }, 'bulk create 2')).entry
    const coll = (await postOk({ action: 'collection-save', name: '批量集合' }, 'bulk collection')).collection

    const added = await postOk(
      { action: 'entry-bulk', ids: [b1.id, b2.id], op: 'addCollection', value: coll.id },
      'bulk addCollection'
    )
    eq(added.affected, 2, 'affected after add')
    let body = await getBody()
    let stored = body.collections.find((item) => item.id === coll.id)
    eq(stored.memberIds.sort(), [b1.id, b2.id].sort(), 'members after bulk add')

    await postOk({ action: 'entry-bulk', ids: [b1.id], op: 'removeCollection', value: coll.id }, 'bulk removeCollection')
    body = await getBody()
    stored = body.collections.find((item) => item.id === coll.id)
    eq(stored.memberIds, [b2.id], 'members after bulk remove')

    await postOk({ action: 'entry-bulk', ids: [b2.id], op: 'status', value: 'active' }, 'bulk status')
    body = await getBody()
    eq(body.entries.find((item) => item.id === b2.id).status, 'active', 'bulk status applied')

    const deleted = await postOk({ action: 'entry-bulk', ids: [b2.id], op: 'delete' }, 'bulk delete')
    eq(deleted.affected, 1, 'affected after bulk delete')
    body = await getBody()
    ok(!body.entries.some((item) => item.id === b2.id), 'bulk-deleted entry still present')
  })

  await test('entry-bulk addTag/removeTag change tags without touching the rest', async () => {
    const t1 = (await postOk({ action: 'entry-save', title: '标签甲', content: '标签甲正文。', tags: ['原有'] }, 'tag create 1')).entry
    const t2 = (await postOk({ action: 'entry-save', title: '标签乙', content: '标签乙正文。' }, 'tag create 2')).entry

    const tagged = await postOk({ action: 'entry-bulk', ids: [t1.id, t2.id], op: 'addTag', value: '批量标签' }, 'bulk addTag')
    eq(tagged.affected, 2, 'affected after addTag')
    let body = await getBody()
    eq(body.entries.find((item) => item.id === t1.id).tags.sort(), ['原有', '批量标签'].sort(), 'existing tag kept')
    eq(body.entries.find((item) => item.id === t2.id).tags, ['批量标签'], 'tag added to the second entry')

    await postOk({ action: 'entry-bulk', ids: [t1.id], op: 'removeTag', value: '原有' }, 'bulk removeTag')
    body = await getBody()
    eq(body.entries.find((item) => item.id === t1.id).tags, ['批量标签'], 'removeTag removed only the named tag')

    let failed = null
    try {
      await postOk({ action: 'entry-bulk', ids: [t1.id], op: 'addTag', value: '   ' }, 'empty tag')
    } catch (error) {
      failed = error
    }
    ok(Boolean(failed), 'empty tag should be rejected')
  })

  await test('collection-merge moves members and removes the source', async () => {
    const c = (await postOk({ action: 'entry-save', title: '合并甲', content: '合并甲正文。' }, 'merge entry c')).entry
    const d = (await postOk({ action: 'entry-save', title: '合并乙', content: '合并乙正文。' }, 'merge entry d')).entry
    const source = (
      await postOk({ action: 'collection-save', name: '合并源', memberIds: [c.id] }, 'merge source')
    ).collection
    const target = (
      await postOk({ action: 'collection-save', name: '合并目标', memberIds: [d.id] }, 'merge target')
    ).collection
    const body = await postOk(
      { action: 'collection-merge', id: source.id, intoId: target.id },
      'collection-merge'
    )
    eq(body.mergedFrom, '合并源', 'mergedFrom')
    const state = await getBody()
    ok(!state.collections.some((item) => item.id === source.id), 'source collection still present')
    const merged = state.collections.find((item) => item.id === target.id)
    eq(merged.memberIds.sort(), [c.id, d.id].sort(), 'target members')
    ok(state.entries.some((item) => item.id === c.id), 'merged entry deleted')
  })

  await test('collection-merge also accepts the front-end sourceId/targetId shape', async () => {
    const m = (await postOk({ action: 'entry-save', title: '前端合并甲', content: '前端合并甲正文。' }, 'fe merge a')).entry
    const n = (await postOk({ action: 'entry-save', title: '前端合并乙', content: '前端合并乙正文。' }, 'fe merge b')).entry
    const source = (
      await postOk({ action: 'collection-save', name: '前端合并源', memberIds: [m.id] }, 'fe source')
    ).collection
    const target = (
      await postOk({ action: 'collection-save', name: '前端合并目标', memberIds: [n.id] }, 'fe target')
    ).collection
    await postOk(
      { action: 'collection-merge', sourceId: source.id, targetId: target.id },
      'collection-merge with sourceId'
    )
    const state = await getBody()
    ok(!state.collections.some((item) => item.id === source.id), 'sourceId merge left the source behind')
    const merged = state.collections.find((item) => item.id === target.id)
    eq(merged.memberIds.sort(), [m.id, n.id].sort(), 'sourceId merge target members')
  })

  await test('view-delete accepts viewId from the saved-view delete button', async () => {
    const saved = await postOk(
      { action: 'view-save', name: '待删视图', kind: 'graph', config: { hiddenTypes: [] } },
      'view save for delete'
    )
    const viewId = (saved.view && saved.view.id) || (saved.views && saved.views[0] && saved.views[0].id)
    ok(Boolean(viewId), 'view-save did not return an id')
    const body = await postOk({ action: 'view-delete', viewId: viewId }, 'view-delete by viewId')
    eq(body.deleted, viewId, 'view-delete deleted id')
    const state = await getBody()
    ok(!state.views.some((item) => item.id === viewId), 'deleted view still in the list')
  })

  await test('collection-split moves members into a new collection', async () => {
    const a = (await postOk({ action: 'entry-save', title: '拆分甲', content: '拆分甲正文。' }, 'split entry a')).entry
    const b = (await postOk({ action: 'entry-save', title: '拆分乙', content: '拆分乙正文。' }, 'split entry b')).entry
    const source = (
      await postOk({ action: 'collection-save', name: '拆分源', memberIds: [a.id, b.id] }, 'split source')
    ).collection
    const body = await postOk(
      { action: 'collection-split', id: source.id, memberIds: [a.id], name: '拆出集合' },
      'collection-split'
    )
    eq(body.collection.name, '拆出集合', 'new name')
    eq(body.collection.memberIds, [a.id], 'new members')
    eq(body.source.memberIds, [b.id], 'source members')
    const state = await getBody()
    ok(state.collections.some((item) => item.id === body.collection.id), 'new collection missing')
  })

  await test('collection-delete removes the collection but not its members', async () => {
    const temp = (
      await postOk({ action: 'collection-save', name: '临时集合', memberIds: [idA] }, 'temp collection')
    ).collection
    const body = await postOk({ action: 'collection-delete', id: temp.id }, 'collection-delete')
    eq(body.deleted, temp.id, 'deleted id')
    const state = await getBody()
    ok(!state.collections.some((item) => item.id === temp.id), 'collection still present')
    ok(state.entries.some((item) => item.id === idA), 'collection member entry was deleted')
  })

  await test('emptied collection is not auto-removed (empty collections persist)', async () => {
    await postOk({ action: 'collection-members', id: coll2.id, remove: [idA, idB] }, 'empty collection')
    const state = await getBody()
    const stored = state.collections.find((item) => item.id === coll2.id)
    ok(stored, 'empty collection disappeared')
    eq(stored.memberIds, [], 'memberIds should be empty')
  })

  let project2 = null
  await test('project-save creates a project', async () => {
    const body = await postOk(
      { action: 'project-save', name: '项目二', description: '第二个项目', color: 'teal' },
      'project-save'
    )
    project2 = body.project
    eq(body.created, true, 'created')
    ok(project2.id.startsWith('prj_'), 'project id prefix')
    eq(project2.name, '项目二', 'name')
    eq(project2.description, '第二个项目', 'description')
    eq(project2.color, 'teal', 'color')
  })

  await test('project-delete reassigns its entries/collections to a surviving project', async () => {
    const doomed = (await postOk({ action: 'project-save', name: '待删项目' }, 'project-save doomed')).project
    const entry = (
      await postOk(
        { action: 'entry-save', title: '项目三记忆', content: '属于待删项目的记忆。', projectId: doomed.id },
        'project entry'
      )
    ).entry
    const collection = (
      await postOk(
        { action: 'collection-save', name: '项目三集合', projectId: doomed.id },
        'project collection'
      )
    ).collection
    const body = await postOk({ action: 'project-delete', id: doomed.id }, 'project-delete')
    eq(body.deleted, doomed.id, 'deleted id')
    eq(body.movedTo, 'prj_default', 'movedTo')
    const state = await getBody()
    ok(!state.projects.some((item) => item.id === doomed.id), 'deleted project still present')
    eq(state.entries.find((item) => item.id === entry.id).projectId, 'prj_default', 'entry projectId')
    eq(state.collections.find((item) => item.id === collection.id).projectId, 'prj_default', 'collection projectId')
  })

  await test('suggest.entry returns a full suggestion object', async () => {
    const res = await api.post({
      action: 'suggest.entry',
      content: '战斗技能冷却决定：每日技能释放上限 5 次，最终采用 8 秒冷却。'
    })
    eq(res.status, 200, 'HTTP status')
    const suggestion = res.json.suggestion
    ok(suggestion && typeof suggestion === 'object', 'suggestion missing')
    typeOf(suggestion.title, 'string', 'suggestion.title')
    ok(suggestion.title.length > 0, 'suggestion.title empty')
    ok(ENTRY_TYPES.includes(suggestion.type), 'suggestion.type, got ' + show(suggestion.type))
    isArray(suggestion.domains, 'suggestion.domains')
    ok(suggestion.domains.includes('combat'), 'domains should include combat, got ' + show(suggestion.domains))
    isArray(suggestion.tags, 'suggestion.tags')
    const projectIds = (await getBody()).projects.map((item) => item.id)
    ok(projectIds.includes(suggestion.projectId), 'suggestion.projectId not a real project: ' + show(suggestion.projectId))
    typeOf(suggestion.confidence, 'number', 'suggestion.confidence')
    ok(suggestion.confidence >= 0.2 && suggestion.confidence <= 0.95, 'confidence range, got ' + suggestion.confidence)
  })

  await test('suggest.relations returns candidates with a relationType', async () => {
    const res = await api.post({ action: 'suggest.relations', id: idA })
    eq(res.status, 200, 'HTTP status')
    isArray(res.json.suggestions, 'suggestions')
    ok(res.json.suggestions.length >= 1, 'expected at least one candidate')
    const candidate = res.json.suggestions[0]
    ok(RELATION_TYPES.includes(candidate.relationType), 'candidate.relationType, got ' + show(candidate.relationType))
    notEq(candidate.targetMemoryId, idA, 'candidate target is self')
    typeOf(candidate.confidence, 'number', 'candidate.confidence')
  })

  await test('suggest.collections returns proposal objects with reasons', async () => {
    for (let index = 1; index <= 3; index += 1) {
      await postOk(
        {
          action: 'entry-save',
          title: '经济口径 ' + index,
          content: '金币产出口径第 ' + index + ' 条。',
          domains: ['economy'],
          tags: ['产出']
        },
        'economy entry ' + index
      )
    }
    const res = await api.post({ action: 'suggest.collections' })
    eq(res.status, 200, 'HTTP status')
    isArray(res.json.suggestions, 'suggestions')
    ok(res.json.suggestions.length >= 1, 'expected at least one collection proposal')
    const proposal = res.json.suggestions[0]
    typeOf(proposal.name, 'string', 'proposal.name')
    typeOf(proposal.description, 'string', 'proposal.description')
    isArray(proposal.memberIds, 'proposal.memberIds')
    ok(proposal.memberIds.length >= 3, 'proposal.memberIds too small')
    isArray(proposal.reasons, 'proposal.reasons')
    ok(proposal.reasons.length >= 1, 'proposal.reasons empty')
  })

  await test('unknown action → HTTP 400 { ok:false, error:{code,message} }', async () => {
    const res = await api.post({ action: 'definitely-not-an-action' })
    eq(res.status, 400, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    typeOf(res.json.error, 'object', 'error')
    eq(res.json.error.code, 'unknown-action', 'error code')
    typeOf(res.json.error.message, 'string', 'error message')
  })

  await test('missing id → HTTP 404 entry-not-found', async () => {
    const res = await api.post({ action: 'entry-status', status: 'active' })
    eq(res.status, 404, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'entry-not-found', 'error code')
  })

  await test('non-JSON content-type → HTTP 415', async () => {
    const res = await api.post('{}', { headers: { 'content-type': 'text/plain' } })
    eq(res.status, 415, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'unsupported-media-type', 'error code')
  })

  await test('invalid JSON body → HTTP 400 invalid-json', async () => {
    const res = await api.post('{not json', { headers: { 'content-type': 'application/json' } })
    eq(res.status, 400, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'invalid-json', 'error code')
  })

  await test('non-loopback Origin → HTTP 403 forbidden-origin', async () => {
    const res = await api.get({ headers: { origin: 'https://evil.com' } })
    eq(res.status, 403, 'HTTP status')
    eq(res.json.ok, false, 'ok')
    eq(res.json.error.code, 'forbidden-origin', 'error code')
  })

  const tool = (name) => {
    const def = toolDefs.find((item) => item.name === name)
    ok(def, 'tool not registered: ' + name)
    return def
  }

  await test('design_memory_search by id returns full entry with id=', async () => {
    const text = await tool('design_memory_search').execute({ id: idA })
    typeOf(text, 'string', 'search result')
    includes(text, '技能冷却规则', 'full entry text')
    includes(text, 'id=' + idA, 'full entry text')
  })

  await test('design_memory_search by query returns the entry title', async () => {
    const text = await tool('design_memory_search').execute({ query: '技能冷却' })
    typeOf(text, 'string', 'search result')
    includes(text, '技能冷却规则', 'search list text')
  })

  await test('[BUG] design_memory_search list output omits ids (cannot follow "用 id 读取单条全文")', async () => {
    const text = await tool('design_memory_search').execute({ query: '技能冷却' })
    ok(text.includes('id='), 'search list output must expose entry ids; got: ' + brief(text, 500))
  })

  await test('design_memory_write rejects unknown actions with a thrown Error', async () => {
    let thrown = null
    try {
      await tool('design_memory_write').execute({ action: 'bogus-write-action' })
    } catch (error) {
      thrown = error
    }
    ok(thrown instanceof Error, 'expected the tool to throw')
    includes(thrown.message, '未知操作', 'thrown message')
  })

  await test('design_memory_write entry-save persists through the tool', async () => {
    const text = await tool('design_memory_write').execute({
      action: 'entry-save',
      title: '工具写入记忆',
      content: '通过工具创建的记忆内容。'
    })
    includes(text, '已保存记忆', 'tool result')
    includes(text, 'id=', 'tool result')
    const state = await getBody()
    ok(state.entries.some((item) => item.title === '工具写入记忆'), 'tool-created entry missing from store')
  })

  await test('design_memory_suggest returns suggestion text', async () => {
    const text = await tool('design_memory_suggest').execute({
      action: 'entry',
      text: '活动设计方案：限时赛季通行证，玩家完成任务获得奖励。'
    })
    typeOf(text, 'string', 'suggest result')
    includes(text, '建议标题', 'suggest text')
    includes(text, '置信度', 'suggest text')
    const relationsText = await tool('design_memory_suggest').execute({ action: 'relations', id: idA })
    typeOf(relationsText, 'string', 'suggest relations result')
    ok(relationsText.length > 0, 'suggest relations returned empty string')
  })

  await test('durability: on-disk JSON parses as version 8 and matches the API', async () => {
    const state = await getBody()
    const disk = JSON.parse(await readFile(storeFile, 'utf8'))
    eq(disk.version, STORE_VERSION, 'disk version')
    eq(disk.entries.length, state.entries.length, 'disk entries')
    eq(disk.relations.length, state.relations.length, 'disk relations')
    eq(disk.collections.length, state.collections.length, 'disk collections')
    ok(disk.entries.some((item) => item.id === idA), 'entry A missing from disk')
  })

  await test('entry-delete then entry-restore brings the memory back with its relations', async () => {
    const before = await getBody()
    const entry = before.entries.find((item) => item.id === idA)
    ok(entry, 'entry A missing')
    const snapshotRelations = before.relations.filter(
      (item) => item.sourceMemoryId === idA || item.targetMemoryId === idA
    )
    const snapshotCollections = before.collections
      .filter((item) => item.memberIds.includes(idA))
      .map((item) => item.id)

    await postOk({ action: 'entry-delete', id: idA }, 'entry-delete for restore')
    const gone = await getBody()
    ok(!gone.entries.some((item) => item.id === idA), 'entry A still present after delete')
    ok(
      !gone.relations.some((item) => item.sourceMemoryId === idA || item.targetMemoryId === idA),
      'relations of A survived the delete'
    )

    const restored = await postOk(
      {
        action: 'entry-restore',
        entry: entry,
        relations: snapshotRelations,
        collectionIds: snapshotCollections
      },
      'entry-restore'
    )
    eq(restored.restored, true, 'restored flag')
    eq(restored.entry.id, idA, 'restored id')
    eq(restored.entry.createdAt, entry.createdAt, 'createdAt preserved')
    eq(restored.restoredRelations.length, snapshotRelations.length, 'restored relation count')
    const after = await getBody()
    eq(after.entries.length, before.entries.length, 'entry count back to original')
    eq(after.relations.length, before.relations.length, 'relation count back to original')
  })

  await test('entry-restore refuses to duplicate an id that still exists', async () => {
    const body = await getBody()
    const entry = body.entries.find((item) => item.id === idA)
    const res = await api.post({ action: 'entry-restore', entry: entry })
    eq(res.status, 409, 'status for duplicate restore')
  })

  await test('collection-delete then collection-restore brings the collection back', async () => {
    const before = await getBody()
    const collection = before.collections.find((item) => item.name === '冷却与伤害')
    ok(collection, 'collection missing')
    await postOk({ action: 'collection-delete', id: collection.id }, 'collection-delete for restore')
    ok(!(await getBody()).collections.some((item) => item.id === collection.id), 'collection still present')
    const restored = await postOk({ action: 'collection-restore', collection: collection }, 'collection-restore')
    eq(restored.restored, true, 'restored flag')
    eq(restored.collection.id, collection.id, 'collection id kept')
    eq(restored.collection.memberIds, collection.memberIds, 'members kept')
  })

  await test('ai.analyze returns organize suggestions with reasons and segments', async () => {
    const res = await api.post({ action: 'ai.analyze', analysis: 'organize', id: idB })
    eq(res.status, 200, 'status')
    const result = res.json.result
    eq(result.kind, 'organize', 'kind')
    typeOf(result.title, 'string', 'title')
    typeOf(result.typeReason, 'string', 'typeReason')
    typeOf(result.domainReason, 'string', 'domainReason')
    isArray(result.segments, 'segments')
    isArray(result.relations, 'relations')
    isArray(result.collections, 'collections')
  })

  await test('ai.analyze covers similar / relations / conflicts / impact', async () => {
    for (const analysis of ['similar', 'relations', 'conflicts', 'impact']) {
      const res = await api.post({ action: 'ai.analyze', analysis: analysis, id: idA })
      eq(res.status, 200, analysis + ' status')
      eq(res.json.result.kind, analysis, analysis + ' kind')
    }
  })

  await test('ai.analyze summary works for a collection and for the whole project', async () => {
    const collection = (await getBody()).collections[0]
    const byCollection = await api.post({
      action: 'ai.analyze',
      analysis: 'summary',
      collectionId: collection.id
    })
    eq(byCollection.status, 200, 'collection summary status')
    eq(byCollection.json.result.kind, 'summary', 'collection summary kind')
    ok(byCollection.json.result.memberIds.length > 0, 'summary memberIds empty')
    const byProject = await api.post({ action: 'ai.analyze', analysis: 'summary' })
    eq(byProject.status, 200, 'project summary status')
    ok(byProject.json.result.overview.length > 0, 'summary overview empty')
  })

  await test('ai.analyze rejects unknown analysis types', async () => {
    const res = await api.post({ action: 'ai.analyze', analysis: 'nope', id: idA })
    eq(res.status, 400, 'status for unknown analysis')
  })

  await test('design_memory_analyze tool returns readable text', async () => {
    const text = await tool('design_memory_analyze').execute({ action: 'organize', id: idB })
    typeOf(text, 'string', 'analyze tool result')
    includes(text, '整理建议', 'analyze text')
  })
  await test('durability: a .bak snapshot exists after repeated saves', async () => {
    const bakFile = storeFile + '.bak'
    ok(existsSync(bakFile), '.bak file missing after repeated saves')
    const bak = JSON.parse(await readFile(bakFile, 'utf8'))
    eq(bak.version, STORE_VERSION, '.bak version')
    ok(Array.isArray(bak.entries), '.bak entries')
  })
}

// ---------------------------------------------------------------------------
// suite: legacy v1 migration
// ---------------------------------------------------------------------------

async function runLegacySuite() {
  const home = await makeHome('legacy')
  const storeDir = path.join(home, 'design-memory')
  const storeFile = path.join(storeDir, 'memories.json')
  await mkdir(storeDir, { recursive: true })

  const stamp = '2024-01-01T00:00:00.000Z'
  const fixture = {
    version: 1,
    projects: [{ id: 'prj_old', name: '老项目', description: 'v1 数据', color: 'amber', createdAt: stamp }],
    entries: [
      {
        id: 'mem_a',
        title: '系统规则甲',
        body: '甲正文',
        category: 'system',
        status: 'confirmed',
        tags: ['规则'],
        createdAt: stamp,
        updatedAt: '2024-01-02T00:00:00.000Z',
        links: [{ to: 'mem_b', label: '说明乙' }]
      },
      {
        id: 'mem_b',
        title: '数值乙',
        summary: '乙摘要',
        category: 'numbers',
        status: 'draft',
        createdAt: stamp,
        updatedAt: stamp
      },
      {
        id: 'mem_c',
        title: '流程丙',
        content: '丙正文',
        category: 'workflow',
        status: 'deprecated',
        createdAt: stamp,
        updatedAt: stamp
      },
      {
        id: 'mem_d',
        title: '其他丁',
        content: '丁正文',
        category: 'other',
        status: 'draft',
        createdAt: stamp,
        updatedAt: stamp
      }
    ],
    regions: [{ id: 'reg_1', name: '老集合', note: '区域说明', color: 'violet', memberIds: ['mem_a', 'mem_b'] }]
  }
  await writeFile(storeFile, JSON.stringify(fixture, null, 2), 'utf8')

  const { snapshot } = await boot(home)
  const byId = new Map(snapshot.entries.map((entry) => [entry.id, entry]))

  await test('legacy migration: categories map to entry types', () => {
    eq(snapshot.entries.length, 4, 'entry count')
    eq(byId.get('mem_a').type, 'rule', 'system → rule')
    eq(byId.get('mem_b').type, 'metric', 'numbers → metric')
    eq(byId.get('mem_c').type, 'process', 'workflow → process')
    eq(byId.get('mem_d').type, 'reference', 'other → reference')
  })

  await test('legacy migration: statuses map (confirmed → active)', () => {
    eq(byId.get('mem_a').status, 'active', 'confirmed → active')
    eq(byId.get('mem_b').status, 'draft', 'draft stays draft')
    eq(byId.get('mem_c').status, 'deprecated', 'deprecated stays deprecated')
    eq(byId.get('mem_d').status, 'draft', 'draft stays draft')
    eq(byId.get('mem_b').summary, '乙摘要', 'legacy summary preserved')
    eq(byId.get('mem_a').content, '甲正文', 'legacy body preserved')
  })

  await test('legacy migration: links become confirmed references relations with label as description', () => {
    eq(snapshot.relations.length, 1, 'relation count')
    const relation = snapshot.relations[0]
    eq(relation.sourceMemoryId, 'mem_a', 'source')
    eq(relation.targetMemoryId, 'mem_b', 'target')
    eq(relation.relationType, 'references', 'relationType')
    eq(relation.status, 'confirmed', 'status')
    eq(relation.description, '说明乙', 'description from link.label')
  })

  await test('legacy migration: regions become confirmed manual collections', () => {
    eq(snapshot.collections.length, 1, 'collection count')
    const collection = snapshot.collections[0]
    eq(collection.id, 'reg_1', 'id')
    eq(collection.name, '老集合', 'name')
    eq(collection.description, '区域说明', 'description from region.note')
    eq(collection.status, 'confirmed', 'status')
    eq(collection.source, 'manual', 'source')
    eq(collection.color, 'violet', 'color')
    eq(collection.memberIds, ['mem_a', 'mem_b'], 'memberIds')
  })

  await test('legacy migration: file rewritten as version 8', async () => {
    const disk = JSON.parse(await readFile(storeFile, 'utf8'))
    eq(disk.version, STORE_VERSION, 'on-disk version')
    eq(disk.entries.length, 4, 'on-disk entries')
    eq(disk.relations.length, 1, 'on-disk relations')
    eq(disk.collections.length, 1, 'on-disk collections')
    const projectIds = new Set(disk.projects.map((item) => item.id))
    ok(projectIds.has('prj_old'), 'legacy project lost')
    for (const entry of disk.entries) {
      ok(projectIds.has(entry.projectId), 'entry ' + entry.id + ' points at unknown project ' + entry.projectId)
    }
    ok(existsSync(storeFile + '.bak'), 'migration should snapshot the v1 file as .bak')
  })
}

// ---------------------------------------------------------------------------
// suite: v2.1 evolution (versions / evidence / protection / proposals / recall)
// ---------------------------------------------------------------------------

async function runEvolutionSuite() {
  const home = await makeHome('evolve')
  const { api } = await boot(home)

  const getBody = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }

  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      fail((what || 'POST') + ' failed: HTTP ' + res.status + ' ' + brief(res.text, 400))
    }
    return res.json
  }

  const postFail = async (body, status, code, what) => {
    const res = await api.post(body)
    const label = what || 'POST'
    eq(res.status, status, label + ' status')
    ok(res.json && res.json.ok === false, label + ' should fail with ok:false')
    if (code) eq(res.json.error && res.json.error.code, code, label + ' error code')
    return res.json
  }

  const byId = async (id) => {
    const body = await getBody()
    return body.entries.find((item) => item.id === id)
  }

  let habitId = ''
  let conventionId = ''
  let numericId = ''
  let protectedMemoryId = ''

  await test('entry-save fills lifecycle fields, the first version and evidence', async () => {
    const body = await postOk({
      action: 'entry-save',
      title: '公告语气偏好',
      content: '公告语气要短句、平实，不用官腔，也不要堆感叹号。',
      type: 'habit',
      status: 'active',
      scope: 'global',
      confidence: 0.9,
      importance: 0.8,
      domains: ['operation'],
      tags: ['公告', '语气'],
      source: { kind: 'conversation', label: '和用户在 11 月确认过' }
    })
    const entry = body.entry
    habitId = entry.id
    eq(entry.scope, 'global', 'scope')
    eq(entry.status, 'active', 'status')
    eq(entry.protectionLevel, 'confirmed', 'active memory is confirmed by default')
    eq(entry.confidence, 0.9, 'confidence')
    eq(entry.currentVersion, 1, 'currentVersion')
    eq(entry.versions.length, 1, 'versions')
    eq(entry.versions[0].changeType, 'create', 'first version changeType')
    eq(entry.evidence.length, 1, 'source label becomes an evidence row')
    eq(entry.evidence[0].content.includes('确认过'), true, 'evidence keeps the source text')
  })

  await test('entry-save creates a project-scoped convention memory', async () => {
    const body = await postOk({
      action: 'entry-save',
      title: '活动规则术语规范',
      content: '活动规则里统一写「挑战券消耗」，不要写「挑战次数」。',
      type: 'convention',
      status: 'active',
      scope: 'project',
      domains: ['operation'],
      tags: ['公告', '术语'],
      source: { kind: 'conversation', label: '术语评审' }
    })
    conventionId = body.entry.id
    eq(body.entry.scope, 'project', 'scope')
    eq(body.entry.tags.includes('术语'), true, 'tags')
  })

  await test('entry-save creates a numeric rule used by the conflict path', async () => {
    const body = await postOk({
      action: 'entry-save',
      title: '金币产出规则',
      content: '金币产出每秒 12 个，单局上限 600。',
      type: 'rule',
      status: 'active',
      domains: ['economy'],
      tags: ['数值', '金币']
    })
    numericId = body.entry.id
    eq(body.entry.type, 'rule', 'type')
  })

  await test('entry-protect locks a memory and records a protect version', async () => {
    const before = await byId(habitId)
    const body = await postOk({ action: 'entry-protect', id: habitId, level: 'protected' }, 'protect')
    eq(body.entry.protectionLevel, 'protected', 'protectionLevel')
    eq(body.entry.versions.length, before.versions.length + 1, 'protect should append a version')
    eq(body.entry.versions[body.entry.versions.length - 1].changeType, 'protect', 'changeType')
  })

  await test('a protected memory refuses silent content edits with 409 protected', async () => {
    await postFail(
      { action: 'entry-save', id: habitId, content: '公告语气可以随便写。' },
      409,
      'protected',
      'protected edit'
    )
    const entry = await byId(habitId)
    eq(entry.content.includes('短句'), true, 'content must stay untouched')
  })

  await test('force edit applies and appends a version with a reason', async () => {
    const before = await byId(habitId)
    const body = await postOk({
      action: 'entry-save',
      id: habitId,
      content: '公告语气要短句、平实、对玩家友好，不用官腔。',
      force: true,
      changeType: 'correct',
      note: '用户明确要求改语气'
    })
    eq(body.entry.versions.length, before.versions.length + 1, 'force edit appends a version')
    const version = body.entry.versions[body.entry.versions.length - 1]
    eq(version.changeType, 'correct', 'changeType')
    eq(version.changeReason, '用户明确要求改语气', 'changeReason')
    eq(version.content.includes('对玩家友好'), true, 'version snapshots the new content')
  })

  await test('entry-version-restore rolls back and records a restore version', async () => {
    const entry = await byId(habitId)
    const first = entry.versions[0]
    const body = await postOk({ action: 'entry-version-restore', id: habitId, versionId: first.id, force: true })
    eq(body.entry.content, first.content, 'content rolled back')
    const last = body.entry.versions[body.entry.versions.length - 1]
    eq(last.changeType, 'restore', 'restore version changeType')
    eq(last.version, body.entry.currentVersion, 'currentVersion follows versions length')
  })

  await test('evidence-add appends an evidence row without touching content', async () => {
    const before = await byId(habitId)
    const body = await postOk({
      action: 'evidence-add',
      id: habitId,
      evidence: '11 月 20 日又说了一次不要官腔',
      evidenceType: 'confirmation',
      sourceConversation: 'conv-42'
    })
    eq(body.entry.evidence.length, before.evidence.length + 1, 'evidence grows')
    eq(body.entry.content, before.content, 'content untouched')
    eq(body.entry.evidence[body.entry.evidence.length - 1].sourceConversation, 'conv-42', 'sourceConversation')
  })

  await test('memory-observe creates pending candidates instead of dumping chat logs', async () => {
    const body = await postOk(
      {
        action: 'memory-observe',
        text: '每周三下午三点开项目同步会，会议纪要发到项目群。\n\n需求评审前一天要把原型发给主策。',
        conversationId: 'conv-obs'
      },
      'observe'
    )
    ok(body.created.length >= 1, 'observe should create at least one candidate')
    const created = body.created[0]
    const entry = await byId(created.id)
    ok(entry, 'candidate should exist in the store')
    eq(entry.status, 'pending', 'observations land as pending candidates')
    eq(entry.protectionLevel, 'normal', 'candidates are never protected automatically')
    eq(entry.source.kind, 'ai', 'source kind')
    ok(entry.evidence.length >= 1, 'candidate keeps its evidence')
    eq(entry.evidence[0].sourceConversation, 'conv-obs', 'evidence points at the conversation')
  })

  await test('memory-observe turns protected contradictions into proposals, not edits', async () => {
    const created = await postOk({
      action: 'entry-save',
      title: '秘境战斗节奏约定',
      content: '秘境战斗节奏：每波之间必须留 3 秒喘息，禁止连续刷怪。',
      type: 'convention',
      status: 'active',
      scope: 'project',
      domains: ['combat'],
      tags: ['秘境', '战斗节奏']
    })
    const protectedId = created.entry.id
    await postOk({ action: 'entry-protect', id: protectedId, level: 'protected' }, 'protect the pacing rule')
    const before = await byId(protectedId)

    const body = await postOk(
      {
        action: 'memory-observe',
        text: '秘境战斗节奏改成每波之间只留 1 秒，连续刷怪更刺激。',
        conversationId: 'conv-conflict'
      },
      'observe over a protected memory'
    )
    ok(body.proposed.length >= 1, 'protected memory change must become a proposal')
    const entry = await byId(protectedId)
    eq(entry.content, before.content, 'protected content must not change')
    const pending = body.proposals.filter((item) => item.memoryId === protectedId && item.status === 'pending')
    eq(pending.length >= 1, true, 'a pending proposal should exist')
    protectedMemoryId = protectedId
  })

  await test('proposal-decide accept applies the proposed content and keeps history', async () => {
    const snapshot = await getBody()
    const proposal = snapshot.proposals.find(
      (item) => item.memoryId === protectedMemoryId && item.status === 'pending'
    )
    ok(proposal, 'pending proposal missing')
    const before = snapshot.entries.find((item) => item.id === protectedMemoryId)
    const body = await postOk({ action: 'proposal-decide', proposalId: proposal.id, decision: 'accept' })
    eq(body.entry.content, proposal.proposedContent, 'accepted content applied')
    eq(body.entry.versions.length, before.versions.length + 1, 'accepted proposal appends a version')
    const decided = body.proposals.find((item) => item.id === proposal.id)
    eq(decided.status, 'accepted', 'proposal status')
  })

  await test('memory-recall ranks protected project rules first and records a real call', async () => {
    const body = await postOk({ action: 'memory-recall', task: '写活动公告，注意语气和术语' }, 'recall')
    ok(body.items && body.items.length >= 1, 'recall should serve at least one memory')
    for (const item of body.items) {
      ok(Number.isFinite(item.tier), 'every served item carries a tier')
    }
    const tiers = body.items.map((item) => item.tier)
    const sorted = tiers.slice().sort((left, right) => left - right)
    eq(tiers, sorted, 'recall items are ordered by tier')
    ok(typeof body.logged === 'string' && body.logged, 'recall should be logged')
    const recallLog = body.recalls[0]
    ok(recallLog && Array.isArray(recallLog.ids), 'recall log should keep the served ids')
    const loggedPaths = (recallLog && recallLog.paths) || []
    if (loggedPaths.length) {
      ok(
        loggedPaths.every((item) => typeof item.memoryId === 'string' && Array.isArray(item.hops) && item.hops.length >= 2),
        'recall keeps a structured relation path per memory'
      )
      ok(
        loggedPaths.every((item) => item.hops[0].kind === 'node'),
        'every recall path starts from the knowledge object that matched the task'
      )
    }
    const served = body.items[0]
    const entry = await byId(served.entryId)
    ok(entry.usageCount >= 1, 'served memory counts a real usage')
    ok(entry.lastUsedAt, 'served memory remembers when it was used')
  })

  await test('memory-merge folds duplicates and re-points relations', async () => {
    const first = await postOk({
      action: 'entry-save',
      title: '公告长度',
      content: '公告标题控制在 12 个字以内。',
      type: 'rule',
      status: 'active',
      tags: ['公告']
    })
    const second = await postOk({
      action: 'entry-save',
      title: '公告标题长度限制',
      content: '标题超过 12 个字会换行，尽量压短。',
      type: 'rule',
      status: 'active',
      tags: ['公告']
    })
    await postOk({
      action: 'relation-create',
      sourceMemoryId: first.entry.id,
      targetMemoryId: conventionId,
      relationType: 'references'
    })
    const body = await postOk({ action: 'memory-merge', ids: [first.entry.id, second.entry.id], targetId: first.entry.id })
    eq(body.merged.includes(second.entry.id), true, 'merged ids reported')
    eq(body.entry.content.includes('标题超过 12 个字'), true, 'merged content keeps both blocks')
    const last = body.entry.versions[body.entry.versions.length - 1]
    eq(last.changeType, 'merge', 'merge version changeType')
    const snapshot = await getBody()
    const stillThere = snapshot.entries.some((item) => item.id === second.entry.id)
    eq(stillThere, false, 'merged memory removed')
    const relation = snapshot.relations.find(
      (item) => item.sourceMemoryId === first.entry.id && item.targetMemoryId === conventionId
    )
    ok(relation, 'relation should survive the merge')
  })

  await test('memory-tidy reports pending work without mutating the store', async () => {
    const before = await getBody()
    const body = await postOk({ action: 'memory-tidy' }, 'tidy')
    ok(body.report && Array.isArray(body.report.duplicates), 'tidy should return a report')
    ok(Array.isArray(body.report.pendingProposals), 'report.pendingProposals')
    ok(Array.isArray(body.report.orphans), 'report.orphans')
    ok(Number.isFinite(body.report.protectedCount), 'report.protectedCount')
    // 两个页面分工之后：待整理要拿到候选原文，整理中心要拿到「还有多少条没显示」的总数。
    ok(Array.isArray(body.report.pendingEntries), 'report.pendingEntries')
    ok(Number.isFinite(body.report.pendingMemories), 'report.pendingMemories')
    ok(Number.isFinite(body.report.candidateNodeCount), 'report.candidateNodeCount')
    ok(Number.isFinite(body.report.duplicateCount), 'report.duplicateCount')
    ok(Number.isFinite(body.report.orphanCount), 'report.orphanCount')
    ok(Array.isArray(body.report.reviewEntries), 'report.reviewEntries')
    ok(Number.isFinite(body.report.duplicateNodeCount), 'report.duplicateNodeCount')
    const after = await getBody()
    eq(after.entries.length, before.entries.length, 'tidy must not change the memory count')
  })
}

// ---------------------------------------------------------------------------
// 2.9.2 admission suite: 宿主准入层必须挡在所有读写之前
// ---------------------------------------------------------------------------

async function runAdmissionSuite() {
  const home = await makeHome('admission')
  const { api, access } = await boot(home)

  const restore = () => {
    access.rejection = undefined
    access.admission = { peer: { principal: { kind: 'owner' } } }
  }

  await test('a DSH owner session reads the store', async () => {
    const res = await api.get()
    eq(res.status, 200, 'owner GET status')
    ok(res.json && res.json.ok !== false, 'owner GET body should be a state snapshot')
  })

  await test('a request without a session is rejected with unauthorized', async () => {
    access.rejection = 401
    const res = await api.get()
    eq(res.status, 401, 'unauthenticated GET status')
    eq(res.json && res.json.error && res.json.error.code, 'unauthorized', 'unauthenticated error code')
    restore()
  })

  await test('a foreign origin is rejected with forbidden-origin', async () => {
    access.rejection = 403
    const res = await api.post({ action: 'entry-save', title: '不该进来', content: '外部网页不该能写进知微。' })
    eq(res.status, 403, 'foreign origin POST status')
    eq(res.json && res.json.error && res.json.error.code, 'forbidden-origin', 'foreign origin error code')
    restore()
    const snapshot = await api.get()
    const written = snapshot.json.entries.some((entry) => entry.title === '不该进来')
    eq(written, false, 'a rejected write must never reach the store')
  })

  await test('an admission that resolves no peer is rejected with unauthorized', async () => {
    access.admission = { rejection: 401 }
    const res = await api.get()
    eq(res.status, 401, 'no-peer status')
    eq(res.json && res.json.error && res.json.error.code, 'unauthorized', 'no-peer error code')
    restore()
  })

  await test('a peer that is not the owner is rejected', async () => {
    access.admission = { peer: { principal: { kind: 'visitor' } } }
    const res = await api.get()
    eq(res.status, 403, 'non-owner status')
    eq(res.json && res.json.error && res.json.error.code, 'forbidden-peer', 'non-owner error code')
    restore()
    const after = await api.get()
    eq(after.status, 200, 'the owner session still gets through')
  })
}

// ---------------------------------------------------------------------------
// suite: v7 → v8 migration (pending/review → inbox, roots, backups)
// ---------------------------------------------------------------------------

async function runV8MigrationSuite() {
  const home = await makeHome('v8-migration')
  const storeDir = path.join(home, 'design-memory')
  const storeFile = path.join(storeDir, 'memories.json')
  await mkdir(storeDir, { recursive: true })
  const stamp = '2026-12-01T00:00:00.000Z'
  const fixture = {
    version: 7,
    projects: [{ id: 'prj_default', name: 'Demo', description: '', color: 'blue', createdAt: stamp }],
    entries: [
      { id: 'mem_pending', title: '旧候选', content: '旧候选正文。', type: 'rule', status: 'pending', createdAt: stamp, updatedAt: stamp },
      { id: 'mem_review', title: '旧待复核', content: '旧待复核正文。', type: 'rule', status: 'review', createdAt: stamp, updatedAt: stamp },
      { id: 'mem_draft', title: '人工草稿', content: '人工草稿正文。', type: 'rule', status: 'draft', createdAt: stamp, updatedAt: stamp },
      { id: 'mem_active', title: '已生效', content: '已生效正文。', type: 'rule', status: 'active', createdAt: stamp, updatedAt: stamp },
      { id: 'mem_archived', title: '已归档', content: '已归档正文。', type: 'rule', status: 'archived', createdAt: stamp, updatedAt: stamp }
    ],
    relations: [],
    collections: [],
    nodes: [],
    views: [],
    proposals: [{ id: 'prop_1', memoryId: 'mem_active', title: '已生效', oldContent: '已生效正文。', proposedContent: '新正文', changeType: 'refine', status: 'pending', createdAt: stamp }],
    recalls: []
  }
  await writeFile(storeFile, JSON.stringify(fixture), 'utf8')
  const { api } = await boot(home)

  await test('v8 migration: old pending/review become inbox with legacy metadata', async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    const body = res.json
    eq(body.version, 8, 'version')
    const byId = new Map(body.entries.map((entry) => [entry.id, entry]))
    eq(byId.get('mem_pending').status, 'inbox', 'pending becomes inbox')
    eq(byId.get('mem_pending').intake.origin, 'legacy', 'pending origin')
    eq(byId.get('mem_pending').intake.legacyStatus, 'pending', 'pending legacyStatus')
    ok(byId.get('mem_pending').expiresAt, 'legacy inbox gets an expiry')
    eq(byId.get('mem_review').status, 'inbox', 'review becomes inbox')
    eq(byId.get('mem_review').intake.legacyStatus, 'review', 'review legacyStatus')
    eq(byId.get('mem_review').intake.origin, 'legacy', 'review origin')
  })

  await test('v8 migration: draft/active/archived untouched and fields kept', async () => {
    const body = (await api.get()).json
    const byId = new Map(body.entries.map((entry) => [entry.id, entry]))
    eq(byId.get('mem_draft').status, 'draft', 'draft untouched')
    eq(byId.get('mem_active').status, 'active', 'active untouched')
    eq(byId.get('mem_archived').status, 'archived', 'archived untouched')
    eq(byId.get('mem_active').content, '已生效正文。', 'active content kept')
    eq(byId.get('mem_pending').id, 'mem_pending', 'id kept')
    eq(body.proposals.length, 1, 'proposal kept')
    eq(body.projects[0].roots.length, 0, 'roots default empty')
    eq(body.stats.inboxEntries, 2, 'stats count inbox entries')
    eq(body.stats.pendingMemories, 0, 'no pending after migration')
    eq(body.stats.inbox, 1, 'badge excludes inbox and suggested relations; only pending proposal remains')
  })

  await test('v8 migration: timestamped backup and .bak exist', async () => {
    const files = await readdirSafe(storeDir)
    ok(files.some((name) => name.includes('.before-v8-')), 'timestamped before-v8 backup exists')
    ok(files.includes('memories.json.bak'), '.bak exists')
  })
}

async function readdirSafe(dir) {
  try {
    const { readdir } = await import('node:fs/promises')
    return await readdir(dir)
  } catch (error) {
    return []
  }
}

// ---------------------------------------------------------------------------
// suite: v2.14 automatic observation (inbox, batch, cwd, evidence, modes)
// ---------------------------------------------------------------------------

async function runAutoObserveSuite() {
  const home = await makeHome('auto-observe')
  const root = path.join(home, 'projects', 'Demo')
  const cwd = path.join(root, 'sub')
  const other = path.join(home, 'projects', 'other')
  const { api, emitSession, llmAnswers } = await boot(home)

  const stateOf = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }
  const flush = async () => {
    const res = await api.post({ action: 'auto.flush' })
    eq(res.status, 200, 'auto.flush status')
    return res.json
  }
  const autoOf = (snapshot) =>
    (snapshot.entries || []).filter(
      (entry) => entry.source && String(entry.source.label || '').indexOf('自动观察') === 0
    )
  const session = (id, cwdValue) => ({ id, header: { cwd: cwdValue } })
  const sayUser = (id, cwdValue, text, source) =>
    emitSession('session/event', session(id, cwdValue), {
      type: 'user/message',
      data: { role: 'user', source: source || { kind: 'user' }, content: [{ type: 'text', text }] }
    })
  const sayAssistant = (id, cwdValue, text) =>
    emitSession('session/event', session(id, cwdValue), {
      type: 'assistant/message',
      data: { message: { role: 'assistant', content: [{ type: 'text', text }] } }
    })
  const endTurn = (id, cwdValue, turn) =>
    emitSession('session/event', session(id, cwdValue), { type: 'turn/end', data: { turn } })

  const USER_TEXT =
    '这轮把战斗节奏定了：普通关卡的怪物血量按 90 秒击杀来配，精英怪最多给两次转场，Boss 在第三次换弹后进入狂暴，' +
    '狂暴期间伤害系数 1.35，但攻击间隔从 3.2 秒延长到 3.6 秒。另外确认掉落表按「关卡档位 + 稀有度」两层权重筛，' +
    '不再用单一随机池，避免重复刷同一件。关卡里的小怪不再单独配血量，统一走档位继承，只在精英以上才允许覆写数值，' +
    '这样后面调平衡只改档位表一处。'
  const QUOTE = '普通关卡的怪物血量按 90 秒击杀来配'
  const AI_TEXT =
    '结论：普通关卡按 90 秒击杀配血量；精英怪最多两次转场；Boss 第三次换弹后进入狂暴，伤害系数 1.35、攻击间隔 3.6 秒。'
  const conclusion =
    '普通关按 90 秒击杀配血量；精英怪最多两次转场；Boss 第三次换弹后狂暴，伤害系数 1.35、攻击间隔 3.6 秒。'
  const createItem = (over) =>
    Object.assign(
      {
        action: 'create',
        title: '战斗节奏与掉落表口径',
        type: 'rule',
        brief: '普通关按 90 秒击杀配血量，Boss 三阶段狂暴有固定系数',
        content: conclusion,
        basis: 'user-stated',
        kind: 'durable',
        evidenceQuote: QUOTE,
        reason: '新规则',
        suggestedAction: 'keep',
        suggestionReason: '用户明确说定'
      },
      over || {}
    )

  await test('v2.14 auto: smart mode only observes sessions under a registered project root', async () => {
    const saved = await api.post({ action: 'project-save', id: 'prj_default', roots: [root] })
    eq(saved.status, 200, 'save roots status')
    eq(saved.json.project.roots.length, 1, 'root saved')
    const settings = await api.post({ action: 'settings.get' })
    eq(settings.json.settings.autoPolicy.mode, 'smart', 'default mode smart')
    eq(settings.json.settings.projects[0].roots.length, 1, 'settings exposes roots')
  })

  await test('v2.14 auto: no model means no write even after flush', async () => {
    const before = (await stateOf()).entries.length
    sayUser('sess_nomodel', cwd, USER_TEXT)
    sayAssistant('sess_nomodel', cwd, AI_TEXT)
    endTurn('sess_nomodel', cwd, 1)
    await delay(120)
    eq((await stateOf()).entries.length, before, 'turn/end alone must not write')
    await flush()
    eq((await stateOf()).entries.length, before, 'no model must not write')
  })

  await test('v2.14 auto: session outside every project root is skipped', async () => {
    const on = await api.post({ action: 'settings.model', enabled: true, provider: 'demo', model: 'demo-1' })
    eq(on.status, 200, 'enable model')
    const before = (await stateOf()).entries.length
    sayUser('sess_other', other, USER_TEXT)
    sayAssistant('sess_other', other, AI_TEXT)
    endTurn('sess_other', other, 1)
    await flush()
    eq((await stateOf()).entries.length, before, 'unmatched cwd must not create memory')
  })

  await test('v2.14 auto: buffered session lands in inbox only after explicit flush', async () => {
    llmAnswers.push(JSON.stringify([createItem()]))
    const before = (await stateOf()).entries.length
    sayUser('sess_auto', cwd, USER_TEXT)
    sayAssistant('sess_auto', cwd, AI_TEXT)
    endTurn('sess_auto', cwd, 1)
    await delay(150)
    eq((await stateOf()).entries.length, before, 'turn/end only schedules, does not write immediately')
    const flushed = await flush()
    eq(flushed.created, 1, 'flush created one inbox entry')
    const snapshot = await stateOf()
    const created = autoOf(snapshot)
    eq(created.length, 1, 'one auto entry')
    const entry = created[0]
    eq(entry.status, 'inbox', 'auto observation lands in inbox, not pending')
    eq(entry.projectId, 'prj_default', 'cwd maps to Demo project')
    eq(entry.content, conclusion, 'conclusion kept')
    eq(entry.sourceConversation, 'dsh:sess_auto', 'source conversation kept')
    eq(entry.intake.basis, 'user-stated', 'basis kept')
    eq(entry.intake.origin, 'auto', 'origin auto')
    eq(entry.intake.evidenceQuote, QUOTE, 'quote kept')
    ok(entry.expiresAt, 'inbox entry has expiry')
    eq(entry.protectionLevel, 'normal', 'auto never mints protected')
    ok(entry.content.indexOf('这轮把战斗节奏定了') < 0, 'raw chat log must not be stored')
  })

  await test('v2.14 auto: injected context alone never creates entries', async () => {
    const before = autoOf(await stateOf()).length
    sayUser('sess_inject', cwd, USER_TEXT + ' 这段是宿主注入的上下文。', { kind: 'system-prompt' })
    endTurn('sess_inject', cwd, 1)
    await flush()
    eq(autoOf(await stateOf()).length, before, 'injected context must not buffer')
  })

  await test('v2.14 auto: forged evidence is rejected locally', async () => {
    llmAnswers.push(JSON.stringify([createItem({ title: '证据对不上的条目', evidenceQuote: '用户从没说过这句长话' })]))
    const before = autoOf(await stateOf()).length
    sayUser('sess_fake', cwd, USER_TEXT)
    sayAssistant('sess_fake', cwd, AI_TEXT)
    endTurn('sess_fake', cwd, 1)
    const flushed = await flush()
    eq(flushed.skipped >= 1, true, 'forged evidence counted as skipped')
    eq(autoOf(await stateOf()).length, before, 'forged evidence creates nothing')
  })

  await test('v2.14 auto: process kind and assistant-only evidence never become candidates', async () => {
    llmAnswers.push(JSON.stringify([createItem({ title: '过程流水不该记', kind: 'process' })]))
    sayUser('sess_process', cwd, USER_TEXT)
    sayAssistant('sess_process', cwd, AI_TEXT)
    endTurn('sess_process', cwd, 1)
    await flush()
    eq(autoOf(await stateOf()).some((entry) => entry.title === '过程流水不该记'), false, 'process skipped')

    const before = autoOf(await stateOf()).length
    llmAnswers.push(JSON.stringify([{ action: 'create', title: '助手推导条目', type: 'rule', content: conclusion, basis: 'assistant-derived', kind: 'durable', evidenceQuote: '普通关卡按 90 秒击杀配血量', suggestedAction: 'keep' }]))
    sayUser('sess_assistant', cwd, USER_TEXT)
    sayAssistant('sess_assistant', cwd, AI_TEXT)
    endTurn('sess_assistant', cwd, 1)
    await flush()
    const after = await stateOf()
    const derived = autoOf(after).find((entry) => entry.title === '助手推导条目')
    ok(Boolean(derived), 'assistant-derived may go to inbox as a lead')
    eq(derived.status, 'inbox', 'assistant-derived stays inbox')
    eq(derived.intake.basis, 'assistant-derived', 'basis retained')
    const promoted = await api.post({ action: 'inbox.promote' })
    eq(promoted.status, 200, 'promote status')
    eq(promoted.json.promoted.some((item) => item.id === derived.id), false, 'assistant-derived is never auto-promoted')
  })

  await test('v2.14 auto: one batch caps at perSessionMax and dedupes repeated titles', async () => {
    const batchTitles = ['镜头推近秒数口径', '精英怪护盾类型', '掉落分层权重', '活动商店轮换']
    const items = batchTitles.map((title) => createItem({ title: title }))
    llmAnswers.push(JSON.stringify(items))
    const before = autoOf(await stateOf()).length
    sayUser('sess_batch', cwd, USER_TEXT)
    sayAssistant('sess_batch', cwd, AI_TEXT)
    endTurn('sess_batch', cwd, 1)
    await flush()
    const after = await stateOf()
    eq(autoOf(after).length - before, 3, 'per session max 3 land')
    const target = after.entries.find((entry) => entry.title === batchTitles[0])
    ok(Boolean(target), 'first item exists')
    const hitsBefore = target.intake.hits
    llmAnswers.push(JSON.stringify([createItem({ title: batchTitles[0] })]))
    sayUser('sess_batch2', cwd, USER_TEXT)
    sayAssistant('sess_batch2', cwd, AI_TEXT)
    endTurn('sess_batch2', cwd, 1)
    await flush()
    const merged = (await stateOf()).entries.find((entry) => entry.title === batchTitles[0])
    eq(merged.intake.hits, hitsBefore + 1, 'similar title merges into existing inbox entry')
  })

  await test('v2.14 auto: switch off stops buffering, switch on restores smart mode', async () => {
    const off = await api.post({ action: 'settings.auto-observe', enabled: false })
    eq(off.status, 200, 'toggle off')
    eq(off.json.autoPolicy.mode, 'off', 'mode off')
    const before = autoOf(await stateOf()).length
    llmAnswers.push(JSON.stringify([createItem({ title: '关闭时不该出现' })]))
    sayUser('sess_off', cwd, USER_TEXT)
    sayAssistant('sess_off', cwd, AI_TEXT)
    endTurn('sess_off', cwd, 1)
    await flush()
    eq(autoOf(await stateOf()).length, before, 'off writes nothing')
    const on = await api.post({ action: 'settings.auto-observe', enabled: true })
    eq(on.json.autoPolicy.mode, 'smart', 'legacy toggle returns smart')
  })

  await test('v2.14 auto: per-session off overrides project mapping', async () => {
    const res = await api.post({ action: 'session.mode', sessionId: 'sess_muted', mode: 'off' })
    eq(res.status, 200, 'session mode status')
    eq(res.json.mode, 'off', 'session mode off')
    const before = autoOf(await stateOf()).length
    sayUser('sess_muted', cwd, USER_TEXT)
    sayAssistant('sess_muted', cwd, AI_TEXT)
    endTurn('sess_muted', cwd, 1)
    await flush()
    eq(autoOf(await stateOf()).length, before, 'muted session creates nothing')
    const on = await api.post({ action: 'session.mode', sessionId: 'sess_muted', mode: 'auto' })
    eq(on.json.mode, 'auto', 'session mode restored')
  })
}

// ---------------------------------------------------------------------------
// suite: v2.14 triage (promotion, active proposals, TTL, snooze, settings)
// ---------------------------------------------------------------------------

async function runTriageSuite() {
  const home = await makeHome('triage')
  const root = path.join(home, 'projects', 'Demo')
  const cwd = path.join(root, 'plans')
  const { api, emitSession, llmAnswers } = await boot(home)

  const stateOf = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }
  const flush = async () => {
    const res = await api.post({ action: 'auto.flush' })
    eq(res.status, 200, 'auto.flush status')
    return res.json
  }
  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      fail((what || 'POST') + ' failed: HTTP ' + res.status + ' ' + brief(res.text, 400))
    }
    return res.json
  }
  const session = (id) => ({ id, header: { cwd } })
  const say = (id, text) => {
    emitSession('session/event', session(id), {
      type: 'user/message',
      data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
    })
    emitSession('session/event', session(id), {
      type: 'assistant/message',
      data: { message: { role: 'assistant', content: [{ type: 'text', text: '这一轮已经整理完成，没有别的动作。' }] } }
    })
    emitSession('session/event', session(id), { type: 'turn/end', data: { turn: 1 } })
  }
  const TEXT_A =
    '第一条先定下来：Boss 三阶段进场镜头推近 1.2 秒，期间不锁定玩家，结束时结算一次 40% 护甲穿透的范围伤害。' +
    '第二条也确认：精英怪的护盾只吸收子弹伤害，不吸收爆炸伤害，手雷流保留位置。' +
    '这两条后面都按这个口径配，不再临时改。'
  const TEXT_B =
    '再定两条长期规则：普通关卡的怪物血量继续走档位继承，不从单怪表里读；活动商店每周轮换两件核心材料，保证新玩家四个月内换满。' +
    '这两条以后都按这个默认执行。'
  const bad = (title, text, quote) =>
    JSON.stringify([
      {
        action: 'create',
        title,
        type: 'rule',
        brief: title,
        content: text,
        basis: 'user-stated',
        kind: 'durable',
        evidenceQuote: quote,
        reason: '测试',
        suggestedAction: 'keep',
        suggestionReason: '用户明确说定'
      }
    ])

  await test('v2.14 triage: setup root, model and policy', async () => {
    await postOk({ action: 'project-save', id: 'prj_default', roots: [root] }, 'save roots')
    await postOk({ action: 'settings.model', enabled: true, provider: 'demo', model: 'demo-1' }, 'enable model')
    const policy = await postOk({ action: 'settings.auto-policy', policy: { dailyCandidateMax: 1, inboxTtlDays: 7, candidateTtlDays: 14 } }, 'save policy')
    eq(policy.autoPolicy.dailyCandidateMax, 1, 'daily cap saved')
    eq(policy.autoPolicy.idleMinutes, 15, 'unspecified fields keep defaults')
  })

  await test('v2.14 triage: daily cap promotes at most one, attaches relations only after promotion', async () => {
    llmAnswers.push(
      JSON.stringify([
        {
          action: 'create',
          title: 'Boss 三阶段镜头与伤害口径',
          type: 'rule',
          brief: '三阶段镜头推近 1.2 秒并结算 40% 穿透伤害',
          content: 'Boss 三阶段进场镜头推近 1.2 秒且不锁定玩家，结束时结算一次 40% 护甲穿透的范围伤害。',
          basis: 'user-stated',
          kind: 'durable',
          evidenceQuote: 'Boss 三阶段进场镜头推近 1.2 秒',
          suggestedAction: 'keep',
          suggestionReason: '用户明确拍板'
        }
      ])
    )
    say('sess_a', TEXT_A)
    await flush()
    const inbox = (await stateOf()).entries.filter((entry) => entry.status === 'inbox')
    eq(inbox.length, 1, 'one inbox entry')
    const relationsOfInbox = (await stateOf()).relations.filter((relation) => relation.sourceId === inbox[0].id || relation.targetId === inbox[0].id)
    eq(relationsOfInbox.length, 0, 'inbox entries get no relation suggestions')

    llmAnswers.push(
      JSON.stringify([
        {
          action: 'create',
          title: '精英怪护盾只吸子弹',
          type: 'rule',
          brief: '护盾只吸子弹，不吸爆炸',
          content: '精英怪护盾只吸收子弹伤害，不吸收爆炸伤害。',
          basis: 'user-stated',
          kind: 'durable',
          evidenceQuote: '精英怪的护盾只吸收子弹伤害',
          suggestedAction: 'keep',
          suggestionReason: '用户明确拍板'
        }
      ])
    )
    say('sess_b', TEXT_A)
    await flush()
    eq((await stateOf()).entries.filter((entry) => entry.status === 'inbox').length, 2, 'two inbox entries')
    const promoted = await postOk({ action: 'inbox.promote' }, 'promote')
    eq(promoted.promoted.length, 1, 'daily cap allows one')
    const after = await stateOf()
    eq(after.stats.pendingMemories, 1, 'one pending')
    eq(after.stats.inboxEntries, 1, 'one still in inbox')
    eq(after.stats.inbox, 1, 'badge counts pending candidates, not inbox')
    const pending = after.entries.find((entry) => entry.status === 'pending')
    eq(pending.intake.basis, 'user-stated', 'only user-stated promoted')
    ok(Boolean(pending.intake.promotedAt), 'promotedAt recorded')
  })

  await test('v2.14 triage: pending candidate can be updated in place by auto observation', async () => {
    const pending = (await stateOf()).entries.find((entry) => entry.status === 'pending')
    const beforeContent = pending.content
    const quote = 'Boss 三阶段进场镜头推近 1.2 秒'
    llmAnswers.push(
      JSON.stringify([
        {
          action: 'merge',
          targetId: pending.id,
          title: pending.title,
          type: 'rule',
          content: 'Boss 三阶段进场镜头推近 1.2 秒，期间不锁定玩家，结束结算 40% 护甲穿透的范围伤害；二阶段不改。',
          basis: 'user-stated',
          kind: 'durable',
          evidenceQuote: quote,
          reason: '补充二阶段边界'
        }
      ])
    )
    say('sess_update_pending', TEXT_A)
    await flush()
    const after = (await stateOf()).entries.find((entry) => entry.id === pending.id)
    includes(after.content, '二阶段不改', 'pending content updated in place')
    notEq(after.content, beforeContent, 'content changed')
    eq(after.status, 'pending', 'still pending')
    ok(after.intake.hits >= 2, 'hits incremented')
  })

  await test('v2.14 triage: auto update to active memory becomes a proposal, never overwrites it', async () => {
    const made = await postOk(
      {
        action: 'entry-save',
        title: '已生效的掉落规则',
        brief: '掉落表按两层权重筛',
        content: '掉落表按关卡档位 + 稀有度两层权重筛选，不使用单一随机池。',
        type: 'rule',
        status: 'active'
      },
      'save active'
    )
    const target = made.entry
    llmAnswers.push(
      JSON.stringify([
        {
          action: 'merge',
          targetId: target.id,
          title: target.title,
          type: 'rule',
          content: '掉落表按关卡档位 + 稀有度 + 保底计数三层筛选，保底计数只在十连后重置。',
          basis: 'user-stated',
          kind: 'durable',
          evidenceQuote: 'Boss 三阶段进场镜头推近 1.2 秒',
          reason: '新口径'
        }
      ])
    )
    say('sess_active_update', TEXT_A)
    await flush()
    const after = await stateOf()
    const active = after.entries.find((entry) => entry.id === target.id)
    eq(active.content, '掉落表按关卡档位 + 稀有度两层权重筛选，不使用单一随机池。', 'active body not overwritten')
    const proposal = after.proposals.find((item) => item.memoryId === target.id && item.status === 'pending')
    ok(Boolean(proposal), 'proposal created for active memory')
    includes(proposal.proposedContent, '保底计数', 'proposal carries new content')
  })

  await test('v2.14 triage: assistant-derived update cannot touch active memory', async () => {
    const active = (await stateOf()).entries.find((entry) => entry.title === '已生效的掉落规则')
    const proposalsBefore = (await stateOf()).proposals.filter((item) => item.memoryId === active.id && item.status === 'pending').length
    llmAnswers.push(
      JSON.stringify([
        {
          action: 'merge',
          targetId: active.id,
          title: active.title,
          type: 'rule',
          content: '助手的推测不应改写已生效规则。',
          basis: 'assistant-derived',
          kind: 'durable',
          evidenceQuote: '这一轮已经整理完成',
          reason: '推测'
        }
      ])
    )
    say('sess_active_assistant', TEXT_A)
    await flush()
    const after = await stateOf()
    eq(after.entries.find((entry) => entry.id === active.id).content, active.content, 'active content unchanged')
    eq(after.proposals.filter((item) => item.memoryId === active.id && item.status === 'pending').length, proposalsBefore, 'no new proposal for assistant-only')
  })

  await test('v2.14 triage: snooze suppresses promotion until due', async () => {
    const inbox = (await stateOf()).entries.find((entry) => entry.status === 'inbox')
    const snoozed = await postOk({ action: 'entry-snooze', id: inbox.id, days: 3 }, 'snooze')
    ok(Boolean(snoozed.snoozeUntil), 'snoozeUntil returned')
    await postOk({ action: 'settings.auto-policy', dailyCandidateMax: 3 }, 'raise cap')
    const promoted = await postOk({ action: 'inbox.promote' }, 'promote again')
    ok(promoted.promoted.every((item) => item.id !== inbox.id), 'snoozed inbox entry not promoted')
    eq((await stateOf()).entries.find((entry) => entry.id === inbox.id).status, 'inbox', 'still inbox')
  })

  await test('v2.14 triage: expiry sweep archives inbox and candidate, keeps pinned/protected', async () => {
    const before = await stateOf()
    const inbox = await postOk(
      { action: 'entry-save', title: '到期的收件箱条目', content: '这是一条会过期的收件箱条目。', type: 'rule', status: 'inbox', expiresAt: '2020-01-01T00:00:00.000Z' },
      'expired inbox'
    )
    const pending = before.entries.find((entry) => entry.status === 'pending')
    await postOk({ action: 'entry-save', id: pending.id, expiresAt: '2020-01-01T00:00:00.000Z' }, 'expire pending')
    const pinned = await postOk(
      { action: 'entry-save', title: '置顶的收件箱条目', content: '这条置顶后不应被自动归档。', type: 'rule', status: 'inbox', expiresAt: '2020-01-01T00:00:00.000Z' },
      'pinned inbox'
    )
    await postOk({ action: 'entry-flag', id: pinned.entry.id, field: 'pinned', pinned: true }, 'pin inbox')
    const swept = await postOk({ action: 'inbox.sweep' }, 'sweep')
    ok(swept.archived >= 2, 'at least inbox and pending archived')
    const after = await stateOf()
    eq(after.entries.find((entry) => entry.id === inbox.entry.id).status, 'archived', 'inbox expired → archived')
    eq(after.entries.find((entry) => entry.id === inbox.entry.id).intake.archiveReason, 'inbox-expired', 'archive reason inbox')
    eq(after.entries.find((entry) => entry.id === pending.id).status, 'archived', 'pending expired → archived')
    eq(after.entries.find((entry) => entry.id === pending.id).intake.archiveReason, 'candidate-expired', 'archive reason candidate')
    eq(after.entries.find((entry) => entry.id === pinned.entry.id).status, 'inbox', 'pinned stays inbox')
  })

  await test('v2.14 triage: tidy report exposes inbox entries and candidate suggestion fields', async () => {
    const res = await api.post({ action: 'memory-tidy' })
    eq(res.status, 200, 'tidy report status')
    const report = res.json.report
    ok(Array.isArray(report.inboxEntries), 'inboxEntries list exists')
    ok(report.inboxEntryCount >= 1, 'inboxEntryCount present')
    const all = report.inboxEntries.concat(report.pendingEntries || [])
    ok(all.some((entry) => entry.intake && entry.intake.suggestedAction), 'suggestion fields exposed')
  })
}

async function runCondenseSuite() {
  const home = await makeHome('condense')
  const { api, llmAnswers } = await boot(home)
  const RAW =
    '这轮把普通关的节奏定了，玩家平均 90 秒打完一关，所以怪物血量就按这个来配；精英怪最多给两次转场，' +
    '不然玩家会觉得很拖；Boss 在第三次换弹之后进入狂暴，狂暴期间伤害系数 1.35，攻击间隔从 3.2 秒延长到 3.6 秒。'
  const CONDENSED =
    '普通关按 90 秒击杀配血量；精英怪最多两次转场；Boss 第三次换弹后狂暴，伤害系数 1.35、攻击间隔 3.6 秒。'
  const SECOND = '普通关按 90 秒击杀配血量；精英怪只给两次转场。'

  const stateOf = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }

  await test('observation notes are rewritten before they are stored', async () => {
    const on = await api.post({ action: 'settings.model', enabled: true, provider: 'demo', model: 'demo-1' })
    eq(on.status, 200, 'enable model status')
    llmAnswers.push(CONDENSED)
    const res = await api.post({ action: 'memory-observe', text: RAW, conversationId: 'dsh:manual' })
    eq(res.status, 200, 'observe status')
    ok(res.json.rewritten >= 1, 'the observation is rewritten on the way in')
    const snapshot = await stateOf()
    const entry = (snapshot.entries || []).find((item) => item.content === CONDENSED)
    ok(Boolean(entry), 'the stored body is the condensed text')
    if (entry) {
      ok(entry.content.indexOf('这轮把普通关的节奏定了') < 0, 'the raw sentence is not stored verbatim')
    }
  })

  await test('an older memory can be rewritten on demand', async () => {
    const snapshot = await stateOf()
    const target = (snapshot.entries || []).find((item) => item.content === CONDENSED)
    ok(Boolean(target), 'the rewritten candidate exists')
    if (!target) return
    llmAnswers.push('正文：' + SECOND)
    const res = await api.post({ action: 'entry-condense', id: target.id })
    eq(res.status, 200, 'condense status')
    eq(res.json.entry.content, SECOND, 'the body is replaced with the rewritten text')
    const after = await stateOf()
    const refreshed = (after.entries || []).find((item) => item.id === target.id)
    eq(refreshed.content, SECOND, 'the new body is persisted')
    ok(String((refreshed.history[0] && refreshed.history[0].note) || '').includes('整理成人话三层'), 'the history says why the body changed')
  })

  await test('standing agreements are never rewritten', async () => {
    const snapshot = await stateOf()
    const target = (snapshot.entries || []).find((item) => item.content === SECOND)
    ok(Boolean(target), 'the target memory exists')
    if (!target) return
    await api.post({ action: 'entry-protect', id: target.id, level: 'protected' })
    const res = await api.post({ action: 'entry-condense', id: target.id })
    eq(res.status, 400, 'protected entries reject rewriting')
    eq(res.json.error.code, 'protected-entry', 'the refusal says why')
  })

  await test('model reasoning never becomes memory text', async () => {
    const made = await api.post({
      action: 'entry-save',
      title: '推理泄漏不该入库',
      content: '示例战区血量只配在 mission_crisis 单表，代码按 _hpPercent 换算。',
      type: 'rule',
      status: 'active'
    })
    const id = made.json.entry.id
    llmAnswers.push('We need to produce JSON with brief, detail, deep. The user asks to organize into three layers…')
    const res = await api.post({ action: 'entry-organize', ids: [id] })
    eq(res.status, 200, 'organize status')
    const after = await stateOf()
    const entry = (after.entries || []).find((item) => item.id === id)
    ok(Boolean(entry), 'entry still exists after the organize attempt')
    eq(entry.content, '示例战区血量只配在 mission_crisis 单表，代码按 _hpPercent 换算。', 'content is kept when the model leaks reasoning')
    ok(!/We need/i.test(entry.brief || ''), 'brief is not reasoning text')
  })

  await test('without a model rewriting is refused', async () => {
    await api.post({
      action: 'entry-save',
      title: '没模型时也不能重写',
      content: '这条记忆只是用来验证没有模型时重写会被拒绝。',
      type: 'rule',
      status: 'pending'
    })
    await api.post({ action: 'settings.model', enabled: false, provider: '', model: '' })
    const snapshot = await stateOf()
    const target = (snapshot.entries || []).find((item) => item.title === '没模型时也不能重写')
    ok(Boolean(target), 'a writable memory exists')
    if (!target) return
    const res = await api.post({ action: 'entry-condense', id: target.id })
    eq(res.status, 400, 'no model means no rewriting')
    eq(res.json.error.code, 'no-model', 'the refusal points at the setting')
  })

  await test('the inbox can rewrite pending candidates in one go', async () => {
    const on = await api.post({ action: 'settings.model', enabled: true, provider: 'demo', model: 'demo-1' })
    eq(on.status, 200, 're-enable model status')
    await api.post({
      action: 'entry-save',
      title: '待重写候选一',
      content: '这轮还顺手定了一件事，副本首通奖励按周计算，每周重置一次，重复通关只给材料不给抽卡券。',
      type: 'rule',
      status: 'pending'
    })
    await api.post({
      action: 'entry-save',
      title: '待重写候选二',
      content: '活动商店每周轮换两件，保证新玩家四个月内能换满核心材料，重复材料按一比二折算。',
      type: 'rule',
      status: 'pending'
    })
    llmAnswers.push('活动商店每周轮换两件，新玩家四个月换满核心材料。')
    llmAnswers.push('副本首通奖励按周重置，重复通关只给材料。')
    const res = await api.post({ action: 'entry-condense-all', limit: 2 })
    eq(res.status, 200, 'condense-all status')
    eq(res.json.rewritten, 2, 'two pending candidates were rewritten')
    const snapshot = await stateOf()
    ok(
      (snapshot.entries || []).some((item) => item.content === '副本首通奖励按周重置，重复通关只给材料。'),
      'the batch rewrote the first pending candidate'
    )
    ok(
      (snapshot.entries || []).some((item) => item.content === '活动商店每周轮换两件，新玩家四个月换满核心材料。'),
      'the batch rewrote the second pending candidate'
    )
  })
}
async function runAutoCollectionsSuite() {
  const home = await makeHome('auto-collections')
  const { api } = await boot(home)
  let anchorId = ''

  const stateOf = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }

  await test('grouping by theme previews before it writes', async () => {
    const first = await api.post({
      action: 'entry-save',
      title: '普通关 90 秒击杀',
      content: '普通关按 90 秒击杀配血量，精英怪最多两次转场。',
      type: 'rule',
      status: 'active'
    })
    eq(first.status, 200, 'first entry status')
    const second = await api.post({
      action: 'entry-save',
      title: 'Boss 狂暴系数',
      content: 'Boss 第三次换弹后狂暴，伤害系数 1.35。',
      type: 'rule',
      status: 'active'
    })
    eq(second.status, 200, 'second entry status')
    const node = await api.post({
      action: 'node-save',
      title: '战斗节奏',
      nodeType: 'system',
      memoryIds: [first.json.entry.id, second.json.entry.id]
    })
    eq(node.status, 200, 'node status')
    anchorId = node.json.node.id

    const before = await stateOf()
    const preview = await api.post({ action: 'frame-auto', dryRun: true })
    eq(preview.status, 200, 'preview status')
    ok(Array.isArray(preview.json.groups) && preview.json.groups.length >= 1, 'a theme is offered')
    const group = (preview.json.groups || []).find((item) => item.nodeId === anchorId)
    ok(Boolean(group), 'the knowledge object becomes one group')
    if (group) {
      eq(group.count, 2, 'both memories are counted')
      eq(group.anchorTitle, '战斗节奏', 'the group is named after its anchor')
    }
    eq((preview.json.created || []).length, 0, 'a preview creates nothing')
    const after = await stateOf()
    eq(after.frames.length, before.frames.length, 'no collection was created by the preview')
  })

  await test('confirming builds one anchored collection with a box', async () => {
    const before = await stateOf()
    const res = await api.post({ action: 'frame-auto', dryRun: false })
    eq(res.status, 200, 'create status')
    ok((res.json.created || []).length >= 1, 'a collection is created')
    const after = await stateOf()
    eq(after.frames.length, before.frames.length + 1, 'exactly one more collection')
    const frame = (after.frames || []).find((item) => item.nodeId === anchorId)
    ok(Boolean(frame), 'the collection is anchored to the object')
    if (frame) {
      eq(frame.memberIds.length, 2, 'both memories are members')
      ok(frame.rect && frame.rect.w > 0 && frame.rect.h > 0, 'the collection has a box on the canvas')
      const positions = (after.layout && after.layout.positions) || {}
      ok(frame.memberIds.every((id) => positions[id]), 'every member got a position')
    }
  })

  await test('running it again adds nothing', async () => {
    const res = await api.post({ action: 'frame-auto', dryRun: false })
    eq(res.status, 200, 'second run status')
    eq((res.json.created || []).length, 0, 'already grouped memories are left alone')
  })

  await test('an existing collection is preferred over domain grouping', async () => {
    const third = await api.post({
      action: 'entry-save',
      title: '技能冷却 8 秒',
      content: '主动技能冷却固定 8 秒，受击不缩减。',
      type: 'rule',
      status: 'active',
      domains: ['combat']
    })
    eq(third.status, 200, 'third entry status')
    const fourth = await api.post({
      action: 'entry-save',
      title: '读条末段可打断',
      content: 'Boss 读条最后 0.6 秒可被打断。',
      type: 'rule',
      status: 'active',
      domains: ['combat']
    })
    eq(fourth.status, 200, 'fourth entry status')
    const coll = await api.post({
      action: 'collection-save',
      name: '战斗细节',
      memberIds: [third.json.entry.id, fourth.json.entry.id]
    })
    eq(coll.status, 200, 'collection create status')

    const preview = await api.post({ action: 'frame-auto', dryRun: true })
    eq(preview.status, 200, 'preview status 2')
    const group = (preview.json.groups || []).find((item) =>
      String(item.key || '').startsWith('collection:')
    )
    ok(Boolean(group), 'the collection becomes one group')
    if (group) {
      eq(group.name, '战斗细节', 'the group keeps the collection name')
      eq(group.count, 2, 'both collection members are counted')
    }
  })
}
async function runV3BridgeSuite() {
  const home = await makeHome('v3-bridge')
  const storeDir = path.join(home, 'design-memory')
  await mkdir(storeDir, { recursive: true })
  await writeFile(path.join(storeDir, 'config.json'), JSON.stringify({ v3: { enabled: true, dataDir: storeDir } }, null, 2))
  const { api } = await boot(home)
  const getBody = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }
  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) fail((what || 'POST') + ' failed: ' + res.status + ' ' + brief(res.text, 400))
    return res.json
  }
  await test('v3 bridge: GET payload exposes v3.enabled for the 3.0 workbench host', async () => {
    const body = await getBody()
    ok(body.v3 && body.v3.enabled === true, 'GET payload carries v3.enabled=true')
  })
  await test('v3 bridge: legacy entry writes and deletes mirror to SQLite', async () => {
    const made = await postOk({ action: 'entry-save', title: '桥接测试记忆', content: '桥接测试记忆：这是一条跨存储验证规则。', type: 'rule', status: 'active' }, 'save legacy')
    const id = made.entry.id
    const rec = await postOk({ action: 'v3.recall.search', spaceId: 'prj_default', task: '桥接测试记忆', limit: 6 }, 'v3 recall')
    ok(rec.result.items.some((i) => i.id === id), 'legacy write appears in v3 recall')
    await postOk({ action: 'entry-delete', id }, 'delete legacy')
    const rec2 = await postOk({ action: 'v3.recall.search', spaceId: 'prj_default', task: '桥接测试记忆', limit: 6 }, 'v3 recall after delete')
    ok(!rec2.result.items.some((i) => i.id === id), 'legacy delete disappears from v3 recall')
  })
  await test('v3 bridge: v3 passive candidates flow back into legacy JSON state', async () => {
    const res = await postOk({ action: 'v3.passive.extract', spaceId: 'prj_default', text: '冷却改成10秒。' }, 'v3 passive')
    eq(res.candidates.length, 1, 'one passive candidate')
    const state = await getBody()
    const entry = state.entries.find((e) => e.title === '冷却改为 10秒')
    ok(Boolean(entry), 'v3 entry synced into legacy state')
    eq(entry.status, 'inbox', 'passive entry lands in inbox')
    eq(entry.intake.origin, 'passive', 'intake origin kept')
    const rec = await postOk({ action: 'v3.recall.search', spaceId: 'prj_default', task: '冷却 10秒', limit: 6 }, 'v3 recall passive')
    eq(rec.result.items.length, 0, 'inbox entry is not default-recalled even in v3')
    const onDisk = JSON.parse(await readFile(path.join(storeDir, 'memories.json'), 'utf8'))
    ok(onDisk.entries.some((e) => e.title === '冷却改为 10秒'), 'JSON projection also updated')
  })
  await test('v3 bridge: v3 learning facts flow back to legacy state and survive mirror', async () => {
    const root = path.join(home, 'sample-project')
    await mkdir(root, { recursive: true })
    await writeFile(path.join(root, 'config.csv'), 'id,value\n1001,42\n')
    const started = await postOk({ action: 'v3.learn.start', spaceId: 'prj_default', root }, 'learn start')
    const ran = await postOk({ action: 'v3.learn.run', spaceId: 'prj_default', jobId: started.job.id }, 'learn run')
    eq(ran.job.status, 'completed', 'learn job completed')
    const state = await getBody()
    ok(state.entries.some((e) => e.sourceDocumentPath === 'config.csv' && e.epistemic === 'config-fact'), 'learned fact mirrored into legacy state')
    const rec = await postOk({ action: 'v3.recall.search', spaceId: 'prj_default', task: 'config.csv 1001 42', limit: 6 }, 'recall learned')
    ok(rec.result.items.some((i) => /config\.csv/.test(i.title) || /1001/.test(i.title)), 'learned fact searchable in v3 after round trip')
  })
  await test('v3 bridge: restart loads the SQLite projection, not a stale JSON snapshot', async () => {
    const second = await boot(home)
    const res = await second.api.get()
    eq(res.status, 200, 'second boot GET status')
    ok(res.json.entries.some((e) => e.sourceDocumentPath === 'config.csv' && e.epistemic === 'config-fact'), 'learned fact still present after restart')
    const generated = res.json.entries.find((e) => e.title === '冷却改为 10秒')
    ok(Boolean(generated), 'passive entry still present after restart')
    await rm(home, { recursive: true, force: true }).catch(() => {})
  })
}

async function main() {
  ok(existsSync(PLUGIN_PATH), 'plugin not found at ' + PLUGIN_PATH)
  await runFreshSuite()
  await runPromptIndexSuite()
  await runLegacySuite()
  await runEvolutionSuite()
  await runWorkspaceSuite()
  await runKnowledgeSuite()
  await runAdmissionSuite()
  await runV8MigrationSuite()
  await runAutoObserveSuite()
  await runTriageSuite()
  await runV3BridgeSuite()
  await runCondenseSuite()
  await runAutoCollectionsSuite()

  const total = passed + failed
  console.log('')
  console.log('SUMMARY  ' + total + ' tests · ' + passed + ' passed · ' + failed + ' failed')
  if (failed) {
    console.log('FAILED:')
    for (const item of failedTests) console.log('  - ' + item.name)
    process.exitCode = 1
  }
}

main()
  .catch((error) => {
    console.error('SUITE CRASH: ' + (error && error.stack ? error.stack : error))
    process.exitCode = 2
  })
  .finally(async () => {
    if (process.env.ZHIWEI_KEEP_TEMP) return
    for (const root of tempRoots) {
      await rm(root, { recursive: true, force: true }).catch(() => {})
    }
  })

// ---------------------------------------------------------------------------
// 2.2.0 workspace suite: frames, layout, project order, import, settings, model
// ---------------------------------------------------------------------------

async function runWorkspaceSuite() {
  const dshHome = await makeHome('workspace')
  const app = await boot(dshHome)
  const api = app.api
  const searchTool = (app.toolDefs || []).find((def) => def.name === 'design_memory_search')
  const searchFor = async (params) => (searchTool ? await searchTool.execute(params) : '')

  await api.post({ action: 'entry-save', title: '第一条', content: '战斗数值：暴击率 12%。', status: 'active' })
  await api.post({ action: 'entry-save', title: '第二条', content: '战斗数值：暴击率 15%。', status: 'active' })
  let state = (await api.get()).json
  const idA = state.entries[0].id
  const idB = state.entries[1].id

  const frame = await api.post({ action: 'frame-save', name: '战斗框', memberIds: [idA, idB], color: 'teal' })
  check(frame.json.ok === true, 'frame-save creates a frame')
  check(frame.json.frame.memberIds.length === 2, 'frame keeps its members')
  state = (await api.get()).json
  check(state.frames.length === 1, 'frames are serialized to the client')

  const renamed = await api.post({ action: 'frame-save', id: state.frames[0].id, name: '战斗框（改）' })
  check(renamed.json.frame.name === '战斗框（改）', 'frame-save can rename an existing frame')
  const frameId = state.frames[0].id

  // 记忆框本身也是关系网的节点：框 → 记忆、记忆 → 框、框 → 框
  const toFrame = await api.post({ action: 'relation-create', sourceMemoryId: idA, targetMemoryId: frameId, relationType: 'belongs_to' })
  check(toFrame.json.ok === true, 'a relation can point at a frame')
  const fromFrame = await api.post({ action: 'relation-create', sourceMemoryId: frameId, targetMemoryId: idB, relationType: 'references' })
  check(fromFrame.json.ok === true, 'a frame can be the source of a relation')
  const otherFrame = await api.post({ action: 'frame-save', name: '系统框', memberIds: [idA], color: 'blue' })
  const otherFrameId = otherFrame.json.frame.id
  const frameToFrame = await api.post({ action: 'relation-create', sourceMemoryId: frameId, targetMemoryId: otherFrameId, relationType: 'depends_on' })
  check(frameToFrame.json.ok === true, 'frames can relate to other frames')
  state = (await api.get()).json
  check(state.relations.length === 3, 'frame relations are persisted')

  const frameLayout = await api.post({ action: 'layout-save', positions: { [frameId]: { x: 260, y: 140 } } })
  check(frameLayout.json.ok === true, 'layout-save accepts a frame position')
  state = (await api.get()).json
  check(Boolean(state.layout.positions[frameId]), 'a frame keeps its saved position')

  const otherRemoved = await api.post({ action: 'frame-delete', id: otherFrameId })
  check(otherRemoved.json.ok === true, 'a second frame can be deleted')
  state = (await api.get()).json
  check(
    !state.relations.some((relation) => relation.sourceMemoryId === otherFrameId || relation.targetMemoryId === otherFrameId),
    'deleting a frame also drops its relations'
  )

  const removed = await api.post({ action: 'frame-delete', id: state.frames[0].id })
  check(removed.json.ok === true, 'frame-delete removes the frame')
  state = (await api.get()).json
  check(state.frames.length === 0, 'deleted frame is gone')

  const layout = await api.post({ action: 'layout-save', positions: { [idA]: { x: 120, y: 80 }, [idB]: { x: -40, y: 33 }, ghost: { x: 1, y: 2 } } })
  check(layout.json.ok === true, 'layout-save accepts positions')
  state = (await api.get()).json
  check(Boolean(state.layout.positions[idA]), 'saved layout keeps a real entry')
  check(!state.layout.positions.ghost, 'layout drops positions for unknown entries')

  const layoutNode = await api.post({ action: 'node-save', title: '布局用对象', nodeType: 'concept' })
  const layoutNodeId = layoutNode.json.node.id
  const hiddenSave = await api.post({
    action: 'layout-save',
    positions: Object.assign({}, state.layout.positions, { [layoutNodeId]: { x: 120, y: -60 } }),
    hidden: [layoutNodeId, 'ghost-id']
  })
  check(hiddenSave.json.ok === true, 'layout-save accepts hidden ids')
  state = (await api.get()).json
  check(Boolean(state.layout.positions[layoutNodeId]), 'knowledge node keeps its saved position')
  check(
    Array.isArray(state.layout.hidden) && state.layout.hidden.length === 1 && state.layout.hidden[0] === layoutNodeId,
    'hidden list filtered to known ids'
  )
  const hiddenKeep = await api.post({ action: 'layout-save', positions: state.layout.positions })
  check(hiddenKeep.json.ok === true, 'layout-save without hidden field still works')
  state = (await api.get()).json
  check(state.layout.hidden.indexOf(layoutNodeId) >= 0, 'hidden survives a save without the hidden field')

  const cleared = await api.post({ action: 'layout-clear' })
  check(cleared.json.ok === true, 'layout-clear resets the layout')
  state = (await api.get()).json
  check(Object.keys(state.layout.positions).length === 0, 'layout is empty after clearing')

  const second = await api.post({ action: 'project-save', name: '第二项目' })
  const third = await api.post({ action: 'project-save', name: '第三项目' })
  const ids = [third.json.project.id, second.json.project.id, state.projects[0].id]
  const reordered = await api.post({ action: 'project-reorder', ids: ids })
  check(reordered.json.ok === true, 'project-reorder accepts an id list')
  state = (await api.get()).json
  check(state.projects[0].id === ids[0], 'project order is persisted')

  // 删项目 / 合并项目都要把对象层一起搬走，不能留下挂着已删项目 id 的孤儿。
  const doomedProject = (await api.post({ action: 'project-save', name: '待删对象项目' })).json.project
  await api.post({ action: 'node-save', title: '删项目前建的对象', nodeType: 'concept', projectId: doomedProject.id })
  const deletedProject = await api.post({ action: 'project-delete', id: doomedProject.id })
  check(deletedProject.json.ok === true, 'project-delete succeeds with knowledge objects inside')
  state = (await api.get()).json
  check(
    state.nodes.some((node) => node.title === '删项目前建的对象' && node.projectId !== doomedProject.id),
    'deleting a project moves its knowledge objects instead of orphaning them'
  )

  await api.post({ action: 'node-save', title: '迁移用对象', nodeType: 'concept', projectId: ids[1] })
  const mergedProject = await api.post({ action: 'project-merge', sourceIds: [ids[1]], targetId: ids[0] })
  check(mergedProject.json.ok === true, 'project-merge accepts a source list and a target')
  check(Array.isArray(mergedProject.json.mergedFrom) && mergedProject.json.mergedFrom.length === 1, 'project-merge reports what it merged')
  state = (await api.get()).json
  check(!state.projects.some((project) => project.id === ids[1]), 'the merged project disappears')
  check(
    state.nodes.some((node) => node.title === '迁移用对象' && node.projectId === ids[0]),
    'knowledge objects move to the target project'
  )
  check(
    state.entries.every((entry) => entry.projectId !== ids[1]),
    'no memory keeps the merged project id'
  )
  check(
    state.nodes.filter((node) => node.nodeType === 'project').every((node) => node.projectId !== ids[1]),
    'the merged project node is gone instead of dangling'
  )
  check(
    state.relations.every((relation) => {
      const ends = [relation.sourceType === 'node' ? relation.sourceId : '', relation.targetType === 'node' ? relation.targetId : '']
      return !ends.some((id) => id && !state.nodes.some((node) => node.id === id))
    }),
    'no relation is left pointing at a dropped project node'
  )
  const selfMerge = await api.post({ action: 'project-merge', sourceIds: [ids[0]], targetId: ids[0] })
  check(selfMerge.status === 400, 'project-merge rejects merging a project into itself')
  const emptyMerge = await api.post({ action: 'project-merge', sourceIds: [], targetId: ids[0] })
  check(emptyMerge.status === 400, 'project-merge rejects an empty source list')

  const exported = await api.post({ action: 'export' })
  check(exported.json.data && exported.json.data.entries.length === 2, 'export returns a full snapshot')
  check(Array.isArray(exported.json.data.frames), 'export includes frames')

  const merged = await api.post({ action: 'import', mode: 'merge', data: { entries: [{ id: 'mem_imported', title: '导入的', content: '导入内容', type: 'rule' }], projects: [], collections: [] } })
  check(merged.json.ok === true, 'import merge works')
  state = (await api.get()).json
  check(state.entries.some((entry) => entry.id === 'mem_imported'), 'import merge adds missing memories')

  const info = await api.post({ action: 'settings.get' })
  check(Boolean(info.json.settings && info.json.settings.storagePath), 'settings.get reveals the storage path')
  check(info.json.settings.model && info.json.settings.model.enabled === false, 'settings.get exposes the model route')

  const models = await api.post({ action: 'models.list' })
  check(models.json.ok === true, 'models.list answers without throwing')
  check(typeof models.json.available === 'boolean', 'models.list reports availability')

  const picked = await api.post({ action: 'settings.model', provider: 'demo', model: 'demo-1', enabled: true })
  check(picked.json.model.enabled === true, 'settings.model stores the choice')
  check(picked.json.model.provider === 'demo', 'settings.model keeps the provider')

  // 记忆区 = 空间容器：框内节点自动归属，可以嵌套，检索与召回可以指定区域。
  const areaBox = await api.post({
    action: 'frame-save',
    name: '星云区',
    color: 'amber',
    rect: { x: 0, y: 0, w: 400, h: 300 },
    memberIds: []
  })
  check(areaBox.json.ok === true, 'frame-save accepts a rect')
  check(areaBox.json.frame.rect && areaBox.json.frame.rect.w === 400, 'frame keeps its rect')
  const areaId = areaBox.json.frame.id

  // 两个节点落在框内，一个在框外：保存布局后按 rect 重算归属。
  const inner = await api.post({ action: 'entry-save', title: '框内记忆', content: '框内内容', type: 'rule' })
  const outer = await api.post({ action: 'entry-save', title: '框外记忆', content: '框外内容', type: 'rule' })
  await api.post({
    action: 'layout-save',
    positions: {
      [inner.json.entry.id]: { x: 120, y: 100 },
      [outer.json.entry.id]: { x: 900, y: 900 },
      [idA]: { x: 180, y: 160 },
      [idB]: { x: 300, y: 200 }
    }
  })
  state = (await api.get()).json
  const area = state.frames.find((item) => item.id === areaId)
  check(Boolean(area), 'memory area survives a layout save')
  check(area.memberIds.length === 0, 'saving the layout never rewrites a collection on its own')
  const collected = await api.post({
    action: 'frame-sync',
    frames: [{ id: areaId, memberIds: [inner.json.entry.id, idA] }]
  })
  check(collected.json.ok === true, 'frame-sync is the explicit way to collect members')
  state = (await api.get()).json
  const collectedArea = state.frames.find((item) => item.id === areaId)
  check(
    collectedArea.memberIds.includes(inner.json.entry.id) && collectedArea.memberIds.includes(idA),
    'collected members stick to the collection'
  )
  check(!collectedArea.memberIds.includes(outer.json.entry.id), 'memories left outside stay out')

  const inArea = await searchFor({ frameId: areaId })
  check(inArea.includes('框内记忆'), 'search by frameId finds memories inside the area')
  check(!inArea.includes('框外记忆'), 'search by frameId hides memories outside the area')

  const recallInArea = await api.post({ action: 'memory-recall', task: '框内规则', frameId: areaId })
  check(recallInArea.json.ok === true, 'memory-recall accepts a frameId scope')
  const recallRows = recallInArea.json.items || (recallInArea.json.result && recallInArea.json.result.items) || []
  check(
    recallRows.every((row) => !row.entry || collectedArea.memberIds.includes(row.entry.id)),
    'frame-scoped recall only returns memories inside the area'
  )

  // 嵌套：子框落在父框里，父框子树会把子框成员一并纳入。
  const childBox = await api.post({
    action: 'frame-save',
    name: '子区',
    color: 'blue',
    rect: { x: 40, y: 40, w: 180, h: 140 },
    memberIds: []
  })
  check(Boolean(childBox.json.frame.id), 'a child area can be created inside a parent')
  const nestedSync = await api.post({
    action: 'frame-sync',
    frames: [{ id: areaId, memberIds: [childBox.json.frame.id, inner.json.entry.id] }]
  })
  check(nestedSync.json.ok === true, 'frame-sync accepts a nested area id')
  const nestedSearch = await searchFor({ frameId: areaId })
  check(nestedSearch.includes('框内记忆'), 'search expands nested areas')

  // 集合的成员由人决定：只改 rect 的同步只挪位置，成员一个都不动。
  const sync = await api.post({
    action: 'frame-sync',
    frames: [{ id: areaId, rect: { x: 100, y: 80, w: 120, h: 90 } }]
  })
  check(sync.json.ok === true, 'frame-sync updates the area rect')
  state = (await api.get()).json
  const syncedArea = state.frames.find((item) => item.id === areaId)
  check(syncedArea.rect.w === 120, 'the new rect is stored')
  check(
    syncedArea.memberIds.includes(inner.json.entry.id) && !syncedArea.memberIds.includes(idA),
    'a rect-only sync moves the area without touching its members'
  )
  check(
    !syncedArea.memberIds.includes(idB),
    'members only change when the client submits them explicitly'
  )

  // 拖动整块集合走的是 frame-save：移动后成员仍然一个都不变。
  const moved = await api.post({
    action: 'frame-save',
    id: areaId,
    rect: { x: 0, y: 0, w: 420, h: 320 }
  })
  check(moved.json.ok === true, 'frame-save accepts a moved rect')
  state = (await api.get()).json
  const movedArea = state.frames.find((item) => item.id === areaId)
  check(
    movedArea.memberIds.includes(inner.json.entry.id) && movedArea.rect.w === 420,
    'moving a collection keeps its members'
  )

  // 命名集合挂到知识对象下面：合法锚点存得住，乱填的锚点会被清成空。
  const anchorNode = await api.post({ action: 'node-save', title: '挂靠用对象', nodeType: 'system' })
  const anchorNodeId = anchorNode.json.node.id
  const anchored = await api.post({
    action: 'frame-save',
    id: areaId,
    name: '星云区',
    nodeId: anchorNodeId
  })
  check(anchored.json.ok === true, 'frame-save accepts a node anchor')
  check(anchored.json.frame.nodeId === anchorNodeId, 'a collection keeps the object it is anchored to')
  const bogus = await api.post({ action: 'frame-save', id: areaId, nodeId: 'knd_does_not_exist' })
  check(bogus.json.ok === true, 'frame-save tolerates an anchor that points nowhere')
  check(bogus.json.frame.nodeId === '', 'an anchor to a missing object is cleared')
  const reAnchored = await api.post({ action: 'frame-save', id: areaId, nodeId: anchorNodeId })
  check(reAnchored.json.frame.nodeId === anchorNodeId, 'a collection can be anchored again')

  // 删掉一块记忆区：区域没了，里面的记忆还在。
  const areaGone = await api.post({ action: 'frame-delete', id: areaId })
  check(areaGone.json.ok === true, 'frame-delete removes the area')
  state = (await api.get()).json
  check(
    !state.frames.some((item) => item.id === areaId) && state.entries.some((item) => item.id === inner.json.entry.id),
    'deleting an area keeps the memories inside it'
  )

  console.log('WORKSPACE ' + workspaceChecks + ' checks · 0 failed')
  rm(dshHome, { recursive: true, force: true })
}

// ---------------------------------------------------------------------------
// suite: knowledge nodes (v2.4 P0)
// ---------------------------------------------------------------------------

async function runKnowledgeSuite() {
  const home = await makeHome('knowledge')
  const { api, toolDefs } = await boot(home)

  const getBody = async () => {
    const res = await api.get()
    eq(res.status, 200, 'GET status')
    return res.json
  }
  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      fail((what || 'POST') + ' failed: HTTP ' + res.status + ' ' + brief(res.text, 400))
    }
    return res.json
  }
  const postFail = async (body, expectedCode, what) => {
    const res = await api.post(body)
    if (res.status === 200) fail((what || 'POST') + ' unexpectedly succeeded')
    const code = res.json && res.json.error && res.json.error.code
    if (expectedCode && code !== expectedCode) {
      fail((what || 'POST') + ': expected error ' + expectedCode + ', got ' + code + ' / ' + brief(res.text, 300))
    }
    return res.json
  }

  await test('migration seeds one project node per project and exposes nodes', async () => {
    const body = await getBody()
    eq(body.version, 8, 'store version')
    isArray(body.nodes, 'nodes')
    ok(body.nodes.length >= 1, 'expected at least one project node')
    const projectNode = body.nodes.find((node) => node.nodeType === 'project')
    ok(projectNode, 'project node missing')
    eq(projectNode.projectId, body.projects[0].id, 'project node projectId')
    eq(projectNode.title, body.projects[0].name, 'project node title')
  })

  await test('node-save creates a concept with parent, attributes and memory links', async () => {
    const before = await getBody()
    const projectNode = before.nodes.find((node) => node.nodeType === 'project')
    const body = await postOk(
      {
        action: 'node-save',
        title: '哥布林',
        nodeType: 'concept',
        description: '哥布林洞窟里的基础近战怪物',
        parentNodeId: projectNode.id,
        projectId: before.projects[0].id,
        aliases: ['Goblin'],
        attributes: { 阵营: '敌对', 战斗定位: '近战' }
      },
      'node-save concept'
    )
    ok(body.node && body.node.id, 'node missing')
    eq(body.node.nodeType, 'concept', 'nodeType')
    eq(body.node.parentNodeId, projectNode.id, 'parentNodeId')
    eq(body.node.attributes.length, 2, 'attributes count')
    eq(body.created, true, 'created flag')
    globalThis.__goblinId = body.node.id
    globalThis.__projectNodeId = projectNode.id
  })

  await test('node-save reports similar objects before duplicating', async () => {
    const body = await postOk({ action: 'node-save', title: '哥布林', nodeType: 'concept' }, 'duplicate probe')
    ok(Array.isArray(body.duplicate) && body.duplicate.length >= 1, 'expected duplicate suggestions')
    eq(body.created, false, 'should not create duplicate silently')
  })

  await test('node-save allowDuplicate creates a second node', async () => {
    const body = await postOk(
      { action: 'node-save', title: '哥布林', nodeType: 'concept', allowDuplicate: true, description: '强化哥布林' },
      'node-save allowDuplicate'
    )
    eq(body.created, true, 'created')
    globalThis.__strongGoblinId = body.node.id
  })

  await test('node edits keep a version history and can be rolled back', async () => {
    const created = await postOk(
      { action: 'node-save', title: '铁矿石', nodeType: 'concept', description: '第一种说明' },
      'node for versions'
    )
    const nodeId = created.node.id
    eq(created.node.versions.length, 1, 'fresh node has one version')
    eq(created.node.currentVersion, 1, 'fresh node version counter')
    const edited = await postOk(
      { action: 'node-save', id: nodeId, description: '第二种说明', changeReason: '补上掉落位' },
      'node edit version'
    )
    ok(edited.node.versions.length >= 2, 'editing should append a version')
    ok(edited.node.currentVersion >= 2, 'current version should advance')
    const last = edited.node.versions[edited.node.versions.length - 1]
    includes(last.changeReason, '补上掉落位', 'version keeps the reason')
    const restored = await postOk(
      { action: 'node-version-restore', nodeId: nodeId, versionId: edited.node.versions[0].id },
      'node version restore'
    )
    eq(restored.node.description, '第一种说明', 'description rolled back')
    ok(restored.node.versions.length >= 3, 'restore also records a version')
    const renamed = await postOk({ action: 'node-save', id: nodeId, title: '铁矿石（改）' }, 'node rename')
    const types = renamed.node.versions.map((version) => version.changeType)
    ok(types.indexOf('renamed') >= 0, 'rename should be recorded as its own change type')
  })

  await test('relation-create links nodes with a typed relation', async () => {
    const body = await postOk(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__projectNodeId,
        targetType: 'node',
        targetId: globalThis.__goblinId,
        relationType: 'contains',
        description: '项目包含哥布林'
      },
      'node relation'
    )
    eq(body.created, true, 'relation created')
    eq(body.relation.sourceType, 'node', 'sourceType')
    eq(body.relation.relationType, 'contains', 'relationType')
    globalThis.__containsRelationId = body.relation.id
    const again = await postOk(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__projectNodeId,
        targetType: 'node',
        targetId: globalThis.__goblinId,
        relationType: 'contains'
      },
      'duplicate relation'
    )
    eq(again.created, false, 'duplicate relation should reuse existing row')
  })

  await test('relation-create rejects self relation and hierarchy cycles', async () => {
    await postFail(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__goblinId,
        targetType: 'node',
        targetId: globalThis.__goblinId,
        relationType: 'related_to'
      },
      'self-relation',
      'self relation'
    )
    await postFail(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__goblinId,
        targetType: 'node',
        targetId: globalThis.__projectNodeId,
        relationType: 'contains'
      },
      'relation-cycle',
      'hierarchy cycle'
    )
  })

  await test('relation-create rejects meaningless endpoint types', async () => {
    await postFail(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__projectNodeId,
        targetType: 'node',
        targetId: globalThis.__goblinId,
        relationType: 'drops'
      },
      'relation-not-applicable',
      'drops from a project'
    )
  })

  await test('node-link-memory links a memory and mirrors nodeIds on the memory', async () => {
    const entry = await postOk(
      { action: 'entry-save', title: '哥布林掉落规则', content: '哥布林死亡后有 12% 概率掉落铁矿石。', type: 'rule', status: 'active' },
      'entry'
    )
    const memoryId = entry.entry.id
    globalThis.__goblinMemoryId = memoryId
    const linked = await postOk({ action: 'node-link-memory', nodeId: globalThis.__goblinId, memoryId }, 'link memory')
    ok(linked.node.relatedMemoryIds.includes(memoryId), 'node should list the memory')
    const body = await getBody()
    const saved = body.entries.find((item) => item.id === memoryId)
    ok(saved.nodeIds.includes(globalThis.__goblinId), 'memory should list the node')
    const relation = await postOk(
      {
        action: 'relation-create',
        sourceType: 'node',
        sourceId: globalThis.__goblinId,
        targetType: 'memory',
        targetId: memoryId,
        relationType: 'applies_to'
      },
      'node to memory relation'
    )
    eq(relation.created, true, 'node to memory relation created')
  })

  await test('node-unlink-memory keeps the memory itself', async () => {
    const body = await postOk(
      { action: 'node-unlink-memory', nodeId: globalThis.__goblinId, memoryId: globalThis.__goblinMemoryId },
      'unlink memory'
    )
    ok(body.unlinked, 'unlinked flag')
    const after = await getBody()
    ok(after.entries.some((item) => item.id === globalThis.__goblinMemoryId), 'memory must survive unlink')
  })

  await test('node-merge migrates relations and memories into the target', async () => {
    await postOk({ action: 'node-link-memory', nodeId: globalThis.__strongGoblinId, memoryId: globalThis.__goblinMemoryId }, 'link to strong goblin')
    const body = await postOk(
      { action: 'node-merge', targetId: globalThis.__goblinId, sourceId: globalThis.__strongGoblinId },
      'node merge'
    )
    eq(body.node.id, globalThis.__goblinId, 'target id kept')
    eq(body.mergedFrom.status, 'merged', 'source status')
    eq(body.mergedFrom.mergedIntoId, globalThis.__goblinId, 'mergedInto')
    const after = await getBody()
    ok(
      after.nodes.find((node) => node.id === globalThis.__goblinId).relatedMemoryIds.includes(globalThis.__goblinMemoryId),
      'memory migrated'
    )
    const merged = after.nodes.find((node) => node.id === globalThis.__strongGoblinId)
    eq(merged.status, 'merged', 'merged source retained')
  })

  await test('node-archive and node-restore keep the node recoverable', async () => {
    const archived = await postOk({ action: 'node-archive', id: globalThis.__goblinId }, 'archive')
    eq(archived.node.status, 'archived', 'archived status')
    const restored = await postOk({ action: 'node-restore', id: globalThis.__goblinId }, 'restore')
    eq(restored.node.status, 'active', 'restored status')
  })

  await test('search tool returns knowledge objects with ids', async () => {
    const tool = toolDefs.find((def) => def.name === 'design_memory_search')
    const text = await tool.execute({ query: '哥布林', nodeType: 'concept', limit: 5 })
    includes(text, '知识对象', 'search output should mention knowledge objects')
    includes(text, globalThis.__goblinId, 'search output should include the node id')
  })

  await test('recall goes through the knowledge object and records the path', async () => {
    await postOk({ action: 'node-link-memory', nodeId: globalThis.__goblinId, memoryId: globalThis.__goblinMemoryId }, 'relink')
    const tool = toolDefs.find((def) => def.name === 'design_memory_recall')
    const body = await postOk({ action: 'memory-recall', task: '哥布林洞窟的掉落怎么配', limit: 6 }, 'recall')
    ok(Array.isArray(body.nodes), 'recall should report matched nodes')
    ok(body.nodes.some((node) => node.id === globalThis.__goblinId), 'recall should match the goblin node')
    ok(body.items.some((item) => item.entryId === globalThis.__goblinMemoryId), 'recall should surface its memory')
    const afterRecall = await api.get()
    const kept = (afterRecall.json.recalls || []).find((row) => row.task === '哥布林洞窟的掉落怎么配')
    ok(Boolean(kept), 'recall record should be persisted')
    ok(Boolean(kept) && Array.isArray(kept.nodes) && kept.nodes.length > 0, 'recall record should keep the matched nodes')
    ok(
      Boolean(kept && kept.nodes[0] && kept.nodes[0].title),
      'recall record node entries should carry a title'
    )
    ok(
      Boolean(kept && Array.isArray(kept.paths) && kept.paths.length > 0),
      'recall record keeps the relation path'
    )
    const keptPath = (kept && Array.isArray(kept.paths) ? kept.paths[0] : null) || null
    ok(Boolean(keptPath && keptPath.memoryId), 'relation path names the memory it led to')
    ok(
      Boolean(keptPath && Array.isArray(keptPath.hops) && keptPath.hops[0] && keptPath.hops[0].kind === 'node'),
      'relation path starts at the knowledge object'
    )
    const text = await tool.execute({ task: '哥布林洞窟的掉落怎么配' })
    includes(text, '哥布林', 'recall text should mention the node')
  })

  await test('node-delete accepts the nodeId shape used by the tool schema', async () => {
    const made = await postOk({ action: 'node-save', title: '待删对象 ' + Date.now().toString(36), nodeType: 'concept' }, 'made')
    const id = made.node.id
    const byNodeId = await postOk({ action: 'node-delete', nodeId: id, mode: 'hard' }, 'gone')
    ok(byNodeId.deleted === id || (byNodeId.node && byNodeId.node.id === id), 'node-delete should accept nodeId')
    const list = await api.get()
    ok(!(list.json.nodes || []).some((node) => node.id === id), 'the node is gone from the store')
  })

  await test('node-archive and node-restore accept nodeId too', async () => {
    const made = await postOk({ action: 'node-save', title: '归档对象 ' + Date.now().toString(36), nodeType: 'concept' }, 'made')
    const id = made.node.id
    const archived = await postOk({ action: 'node-archive', nodeId: id }, 'arch')
    ok(Boolean(archived.node) && archived.node.status === 'archived', 'node-archive should accept nodeId')
    const restored = await postOk({ action: 'node-restore', nodeId: id }, 'res')
    ok(Boolean(restored.node) && restored.node.status !== 'archived', 'node-restore should accept nodeId')
  })

  await test('collections accept knowledge objects as members', async () => {
    const created = await postOk(
      { action: 'collection-save', name: '战斗对象', memberIds: [globalThis.__goblinId] },
      'collection with node'
    )
    ok(created.collection.memberIds.includes(globalThis.__goblinId), 'node should be a collection member')
  })

  await test('observe suggests node links or node candidates for new memories', async () => {
    const body = await postOk(
      { action: 'memory-observe', text: '哥布林是洞窟里最常见的近战怪物。哥布林死后掉落铁矿石。', conversationId: 'conv-knowledge', autoCreate: true },
      'observe'
    )
    ok(Array.isArray(body.nodeLinks), 'nodeLinks array')
    ok(Array.isArray(body.nodeCandidates), 'nodeCandidates array')
    ok(body.nodeLinks.length + body.nodeCandidates.length > 0, 'observe should say where the memory belongs')
  })

  await test('recall does not leak memories from other projects', async () => {
    const projectB = (await postOk({ action: 'project-save', name: '另一个项目' }, 'project b')).project
    const other = (
      await postOk(
        {
          action: 'entry-save',
          title: '哥布林洞窟的掉落配置（另一个项目）',
          content: '哥布林洞窟 掉落 铁矿石 走另一套表',
          projectId: projectB.id
        },
        'entry b'
      )
    ).entry
    const shared = (
      await postOk(
        {
          action: 'entry-save',
          title: '全局掉落约定',
          content: '哥布林洞窟 掉落 铁矿石 默认走全局掉落表',
          scope: 'global'
        },
        'entry global'
      )
    ).entry
    const snapshot = await api.get()
    const projectA = snapshot.json.projects.find((project) => project.id !== projectB.id)
    ok(Boolean(projectA), 'there should be another project to scope to')
    const scoped = await postOk(
      { action: 'memory-recall', task: '哥布林洞窟 掉落', projectId: projectA.id, limit: 10 },
      'recall scoped'
    )
    const ids = scoped.items.map((item) => item.entryId)
    ok(!ids.includes(other.id), 'recall must not leak memories that belong to another project')
    ok(ids.includes(shared.id), 'global memories still take part in a scoped recall')
  })

  await test('observe turns a step list into a workflow candidate', async () => {
    const steps = [
      '先打开活动配置表，找到「示例勘探」这一行。',
      '然后把掉落权重从 10 调到 25，保存。',
      '接着在客户端确认掉落预览。',
      '最后把截图发到群里并登记版本号。'
    ].join('\n')
    const digest = await postOk(
      { action: 'memory-observe', text: steps, conversationId: 'c-workflow' },
      'observe workflow'
    )
    const candidate = digest.nodeCandidates.find((item) => item.kind === 'workflow')
    ok(Boolean(candidate), 'a workflow candidate should be proposed')
    ok(Number(candidate.stepCount) >= 3, 'the candidate should carry the detected steps')
    const snapshot = await api.get()
    const node = (snapshot.json.nodes || []).find((item) => item.id === candidate.nodeId)
    ok(Boolean(node), 'the workflow candidate is stored as a knowledge node')
    eq(node.nodeType, 'workflow', 'node type')
    eq(node.status, 'candidate', 'candidate nodes wait for confirmation')
    ok((node.steps || []).length >= 3, 'steps are stored on the node')

    const again = await postOk(
      { action: 'memory-observe', text: steps, conversationId: 'c-workflow' },
      'observe workflow again'
    )
    ok(again.workflowCandidate && again.workflowCandidate.skipped === true, 'a similar workflow is not created twice')
    const after = await api.get()
    const workflows = (after.json.nodes || []).filter((item) => item.nodeType === 'workflow')
    eq(workflows.length, 1, 'no duplicate workflow nodes')

    const plan = await postOk({ action: 'memory-tidy' }, 'tidy workflow')
    const report = plan.report || plan.result
    const listed = (report.candidateNodes || []).some((item) => item.id === node.id)
    ok(listed, 'the workflow candidate shows up in the tidy center')
  })

  await test('a later observation merges new steps into the same workflow', async () => {
    const extended = [
      '先打开活动配置表，找到「示例勘探」这一行。',
      '然后把掉落权重从 10 调到 25，保存。',
      '接着在客户端确认掉落预览。',
      '最后把截图发到群里并登记版本号。',
      '再把改动补进迭代日志，注明影响的关卡。',
      '最后请主策复核一次权重表。'
    ].join('\n')
    const digest = await postOk({ action: 'memory-observe', text: extended, conversationId: 'c-workflow' }, 'observe workflow extension')
    const merged = digest.workflowCandidate
    ok(merged && merged.merged === true, 'the extra steps are merged into the existing workflow')
    eq(merged.addedSteps, 2, 'two new steps are appended')
    const snapshot = await api.get()
    const workflows = (snapshot.json.nodes || []).filter((item) => item.nodeType === 'workflow')
    eq(workflows.length, 1, 'still a single workflow node')
    eq(workflows[0].steps.length, merged.stepCount, 'stored steps match the merged count')
    ok(workflows[0].steps.length >= 6, 'all six steps are stored')
    ok((workflows[0].versions || []).length >= 2, 'the merge is recorded in the version history')
  })
  await test('export carries knowledge nodes and can be scoped to one project', async () => {
    const created = await postOk(
      { action: 'node-save', title: '导出用对象', nodeType: 'concept', status: 'active' },
      'save node for export'
    )
    const dump = await postOk({ action: 'export' }, 'export full store')
    const nodes = (dump.data && dump.data.nodes) || []
    ok(nodes.some((node) => node.id === created.node.id), 'full export includes knowledge nodes')
    const project = await postOk({ action: 'project-save', name: '导出测试项目' }, 'create export project')
    const projectId = project.project.id
    await postOk(
      { action: 'node-save', title: '项目内对象', nodeType: 'system', projectId: projectId, status: 'active' },
      'save node inside the export project'
    )
    const scoped = await postOk({ action: 'export', projectId: projectId }, 'export one project')
    eq(scoped.scope, 'project', 'the dump is scoped to a project')
    const scopedNodes = scoped.data.nodes || []
    ok(scopedNodes.length > 0, 'the project dump carries its nodes')
    ok(scopedNodes.every((node) => node.projectId === projectId), 'only that project object comes along')
    ok(!scopedNodes.some((node) => node.id === created.node.id), 'objects from other projects stay out')
    ok((scoped.data.entries || []).every((entry) => entry.projectId === projectId), 'entries are scoped too')
  })

  await test('tidy flags two workflows whose steps overlap', async () => {
    const stepsA = [
      { title: '打开活动配置表，找到示例勘探这一行' },
      { title: '把掉落权重从 10 调到 25 并保存' },
      { title: '在客户端确认掉落预览' }
    ]
    const stepsB = [
      { title: '打开活动配置表，找到示例勘探这一行' },
      { title: '在客户端确认掉落预览' },
      { title: '把改动补进迭代日志' }
    ]
    const a = await postOk(
      { action: 'node-save', title: '工作流程：改掉落权重', nodeType: 'workflow', steps: stepsA, status: 'active' },
      'save workflow a'
    )
    const b = await postOk(
      { action: 'node-save', title: '工作流程：调整掉落并记录', nodeType: 'workflow', steps: stepsB, status: 'active' },
      'save workflow b'
    )
    const plan = await postOk({ action: 'memory-tidy' }, 'tidy workflow duplicates')
    const report = plan.report || plan.result
    const pairs = report.duplicateNodes || []
    const ids = [a.node.id, b.node.id].sort().join('|')
    const found = pairs.some((pair) => [pair.a.id, pair.b.id].sort().join('|') === ids)
    ok(found, 'two workflows sharing two steps are flagged as duplicates')
    const hit = pairs.find((pair) => [pair.a.id, pair.b.id].sort().join('|') === ids)
    ok(hit && /步骤/.test(hit.reason), 'the reason mentions the overlapping steps')
  })

  await test('tidy-apply merges near-identical memories and leaves protected ones alone', async () => {
    const tags = ['示例勘探', '掉落', '数值', '活动']
    const a = await postOk(
      {
        action: 'entry-save',
        title: '示例勘探：掉落权重调整规则',
        type: 'reference',
        tags: tags,
        domains: ['level'],
        content: '示例勘探 活动 掉落 权重 从 10 调到 25，记得同步客户端预览。'
      },
      'tidy apply a'
    )
    const b = await postOk(
      {
        action: 'entry-save',
        title: '示例勘探：掉落权重调整',
        type: 'reference',
        tags: tags,
        domains: ['level'],
        content: '示例勘探 活动 掉落 权重 调到 25 之后要同步客户端预览。'
      },
      'tidy apply b'
    )
    const guarded = await postOk(
      {
        action: 'entry-save',
        title: '示例勘探：掉落权重调整底线',
        type: 'reference',
        tags: tags,
        domains: ['level'],
        content: '示例勘探 活动 掉落 权重 任何时候不许低于 5，这是硬底线。'
      },
      'tidy apply guarded'
    )
    await postOk({ action: 'entry-protect', id: guarded.entry.id, level: 'protected' }, 'protect guarded entry')
    const ids = [a.entry.id, b.entry.id]
    const preview = await postOk({ action: 'tidy-apply', dryRun: true }, 'tidy apply preview')
    ok(preview.dryRun === true, 'tidy-apply previews by default')
    const planned = (preview.merges || []).filter((item) => ids.includes(item.targetId) || ids.includes(item.removedId))
    ok(planned.length >= 1, 'tidy-apply plans to merge the near-identical pair')
    ok(
      !(preview.merges || []).some((item) => item.targetId === guarded.entry.id || item.removedId === guarded.entry.id),
      'tidy-apply never plans to touch a protected memory'
    )
    const still = await getBody()
    ok(
      still.entries.some((entry) => entry.id === ids[0]) && still.entries.some((entry) => entry.id === ids[1]),
      'preview does not change anything'
    )
    const applied = await postOk({ action: 'tidy-apply', dryRun: false }, 'tidy apply run')
    ok((applied.counts || {}).merges >= 1, 'tidy-apply reports the merged count')
    const after = await getBody()
    const survivors = ids.filter((id) => after.entries.some((entry) => entry.id === id))
    ok(survivors.length === 1, 'exactly one of the duplicate pair survives')
    ok(after.entries.some((entry) => entry.id === guarded.entry.id), 'the protected memory is still there')
  })

  await test('tag suggestions reuse real terms and never slice fragments', async () => {
    const body = await postOk(
      {
        action: 'suggest.entry',
        title: '战令：道具映射',
        content: '10003016 才是其豪华档（T311）；战令道具映射到 levelPrice，配置表改动走 gen.bat。战令道具映射要同步客户端。'
      },
      'suggest tags'
    )
    const tags = (body.suggestion || {}).tags || []
    ok(!tags.includes('才是其豪') && !tags.includes('是其豪华'), 'no sliding-window fragments in suggested tags')
    ok(tags.includes('战令'), 'a real term from the title becomes a tag')
  })

  await test('full tidy cleans tags, one-liners, fragments and files memories', async () => {
    const collection = (await postOk({ action: 'collection-save', name: '全库整理测试集' }, 'tidy-full collection')).collection
    const messy = (
      await postOk(
        {
          action: 'entry-save',
          title: '全库整理测试集：标签与一句话',
          brief: '这是一句会被截断的话…',
          content: '全库整理测试集 的正文：先结论后依据。10003016 才是其豪华档，配置表 T311。',
          status: 'active',
          tags: ['的普通档', '才是其豪', '战令', '配置表', '配置']
        },
        'tidy-full messy entry'
      )
    ).entry
    const fragment = (
      await postOk(
        {
          action: 'entry-save',
          title: '4. 仓库片段标题…',
          content: '4. 仓库片段，很短。',
          status: 'archived'
        },
        'tidy-full fragment'
      )
    ).entry
    const preview = await postOk({ action: 'tidy-full', dryRun: true }, 'tidy-full preview')
    ok(preview.dryRun === true, 'tidy-full previews by default')
    const counts = preview.counts || {}
    ok(counts.fragments >= 1, 'tidy-full plans to remove archived fragments')
    ok(counts.tags >= 1, 'tidy-full plans to clean tag fragments')
    ok(counts.briefs >= 1, 'tidy-full plans to rewrite clipped one-liners')
    const before = await getBody()
    ok(before.entries.some((entry) => entry.id === fragment.id), 'preview changes nothing')
    const applied = await postOk({ action: 'tidy-full', dryRun: false }, 'tidy-full run')
    ok((applied.applied || {}).fragments >= 1, 'tidy-full reports removed fragments')
    const after = await getBody()
    const cleaned = after.entries.find((entry) => entry.id === messy.id)
    ok(cleaned, 'the messy memory survives')
    ok(!cleaned.tags.includes('的普通档') && !cleaned.tags.includes('才是其豪'), 'fragment tags are gone')
    ok(cleaned.tags.includes('战令'), 'real tags are kept')
    ok(!/…$/.test(cleaned.brief || ''), 'the clipped one-liner is rewritten')
    ok(!after.entries.some((entry) => entry.id === fragment.id), 'the archived fragment is removed')
    const filed = after.collections.find((item) => item.id === collection.id)
    ok(filed && filed.memberIds.includes(messy.id), 'the unfiled active memory is put into the matching collection')
  })

  await test('undo restores a deleted entry and rolls back the create', async () => {
    const before = (await getBody()).entries.length
    const created = await postOk({ action: 'entry-save', title: '撤销测试记忆', content: '这条用来验证撤销能整条恢复。' }, 'undo create')
    const id = created.entry && created.entry.id
    ok(id, 'undo: entry created')
    ok(created.undo && created.undo.count >= 1, 'undo: stack grows after write')
    await postOk({ action: 'entry-delete', id: id }, 'undo delete')
    eq((await getBody()).entries.length, before, 'undo: entry deleted')
    const undone = await postOk({ action: 'undo' }, 'undo once')
    ok(undone.undone === true, 'undo: response marks undone')
    const body = await getBody()
    ok(body.entries.some((entry) => entry.id === id), 'undo: deleted entry comes back')
    eq(body.undo.count, Math.min(5, created.undo.count + 1) - 1, 'undo: stack shrinks by one')
    await postOk({ action: 'undo' }, 'undo twice')
    const after = await getBody()
    ok(!after.entries.some((entry) => entry.id === id), 'undo: second undo rolls back the create')
    eq(after.entries.length, before, 'undo: entry count back to where it started')
  })

  await test('import restores exported knowledge nodes', async () => {
    const dump = await postOk({ action: 'export' }, 'export for round trip')
    const beforeIds = (dump.data.nodes || []).map((node) => node.id)
    ok(beforeIds.length > 0, 'there is something to restore')
    const result = await postOk({ action: 'import', mode: 'replace', data: dump.data }, 'import the dump back')
    ok(result.imported.nodes >= beforeIds.length, 'every exported object is imported')
    const after = await api.get()
    const afterIds = new Set((after.json.nodes || []).map((node) => node.id))
    const missing = beforeIds.filter((id) => !afterIds.has(id))
    eq(missing.length, 0, 'no exported knowledge object is lost')
  })
}

// ---------------------------------------------------------------------------
// 2.11.0 prompt suite: hard recall rules (section) + dynamic memory index (context)
// ---------------------------------------------------------------------------

async function runPromptIndexSuite() {
  const dshHome = await makeHome('prompt-index')
  const app = await boot(dshHome)
  const api = app.api
  const { promptSections, promptContexts } = app

  const postOk = async (body, what) => {
    const res = await api.post(body)
    if (res.status !== 200 || !res.json || res.json.ok !== true) {
      fail((what || 'POST') + ' failed: HTTP ' + res.status + ' ' + brief(res.text, 400))
    }
    return res.json
  }

  const sectionText = promptSections.length ? String(promptSections[0].text || '') : ''
  const readCard = () => {
    const index = promptContexts[0]
    if (!index) return ''
    return typeof index.text === 'function' ? String(index.text({}) || '') : String(index.text || '')
  }

  await test('2.11.0: section hangs the recall rule on the index instead of a task category', () => {
    eq(promptSections.length, 1, 'prompt section count')
    ok(sectionText.includes('记忆索引'), 'section should reference the memory index')
    ok(sectionText.includes('必须先召回'), 'section should make recall mandatory')
    ok(sectionText.includes('要写交付物'), 'section should name the deliverable trigger')
    ok(sectionText.includes('不必查'), 'section should keep the negative list')
    ok(!sectionText.includes('开始一个设计任务前'), 'the soft trigger wording must be gone')
  })

  await test('2.11.0: index card is a dynamic context and stays empty for an empty store', () => {
    eq(promptContexts.length, 1, 'prompt context count')
    const index = promptContexts[0]
    eq(index.name, 'design-memory:index', 'context name')
    ok(Number.isFinite(index.order), 'context order must be finite')
    typeOf(index.text, 'function', 'context text must be re-read each request')
    eq(readCard(), '', 'empty store produces no card')
  })

  await test('2.11.0: index card lists live titles, counts and the protected row', async () => {
    await postOk(
      { action: 'entry-save', status: 'active', title: '索引卡测试·战斗', domains: ['combat'], content: '索引卡测试用：战斗组一条。' },
      'save combat'
    )
    await postOk(
      { action: 'entry-save', status: 'active', title: '索引卡测试·经济', domains: ['economy'], content: '索引卡测试用：经济组一条。' },
      'save economy'
    )
    const guarded = await postOk(
      { action: 'entry-save', status: 'active', title: '索引卡测试·固有约定', domains: ['tech'], content: '索引卡测试用：这条是固有约定。' },
      'save guarded'
    )
    await postOk({ action: 'entry-protect', id: guarded.entry.id, level: 'protected' }, 'protect guarded')
    const card = readCard()
    ok(card.startsWith('记忆索引（3 条已生效'), 'card header counts live entries: ' + brief(card, 80))
    ok(card.includes('★ 固有约定：'), 'protected memories get their own row')
    ok(card.includes('索引卡测试·固有约定'), 'the protected title is listed')
    ok(card.includes('索引卡测试·战斗'), 'group row lists the combat title')
    ok(card.length < 960, 'card stays inside the char budget, got ' + card.length)
    ok(!card.includes('design_memory_search'), 'a short card needs no "look the rest up" line')
  })

  await test('2.11.0: a 32-memory library still fits the 600-token budget', async () => {
    const domains = ['combat', 'economy', 'event', 'uiux', 'tech', 'level']
    for (let i = 0; i < 29; i++) {
      await postOk(
        {
          action: 'entry-save',
          status: 'active',
          title: '预算测试条目' + (i + 1) + '：一条很长很长的记忆标题用来占位',
          domains: [domains[i % domains.length]],
          content: '预算测试用正文 ' + i
        },
        'save bulk ' + i
      )
    }
    const card = readCard()
    ok(card.startsWith('记忆索引（32 条已生效'), 'card header counts 32 live entries: ' + brief(card, 80))
    const approxTokens = Math.ceil(card.length / 1.6)
    ok(approxTokens < 600, '32 memories stay under 600 tokens, got ≈' + approxTokens)
    ok(card.includes('★ 固有约定：'), 'the protected row survives trimming')
    ok(card.includes('索引卡测试·固有约定'), 'a protected entry is never dropped')
    ok(card.includes('design_memory_search'), 'a trimmed card tells the model how to see the rest')
  })
}
