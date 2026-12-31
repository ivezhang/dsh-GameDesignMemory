/* 知微 3.1 知识星系 — 独立 Canvas 3D 投影组件（无构建、无外部依赖、无网络请求）。
 * 只做当前空间的内存投影；不写数据库、不调用 API。所有历史回放与动态生长均取自真实字段/事件。 */
(function (global) {
  'use strict'

  var DAY = 86400000
  var LEVEL_COLORS = {
    far: '#7187a8', mid: '#9bb4d8', near: '#cfe4ff', focus: '#ffffff'
  }
  var DOMAIN_META = {
    combat: { name: '战斗', color: '#70c9ff' },
    growth: { name: '养成', color: '#bfa1ff' },
    economy: { name: '经济系统', color: '#ffd17a' },
    operation: { name: '运营', color: '#62d9d1' },
    monetization: { name: '商业化', color: '#ffad73' },
    tech: { name: '技术实现', color: '#d7e5ff' },
    event: { name: '活动', color: '#64dec3' },
    level: { name: '关卡', color: '#7fb5ff' },
    uiux: { name: '界面交互', color: '#e6a6ce' },
    social: { name: '社交', color: '#a7d3c9' }
  }
  var TYPE_LABEL = { rule: '规则', decision: '设计决策', metric: '数值口径', process: '流程', convention: '约定', retro: '复盘', reference: '参考', proposal: '方案', assumption: '假设', question: '问题', context: '背景', habit: '习惯', task: '任务', config: '配置' }
  var REL_LABEL = { references: '参考', refines: '细化', depends_on: '依赖', derived_from: '来源', conflicts_with: '冲突', supersedes: '替代', affects: '影响', part_of: '属于', related_to: '相关', extends: '扩展', implements: '实现', uses: '使用', produces: '产出', requires: '需要', contains: '包含', includes: '包含' }
  var SOFT_PALETTE = ['#9db7ff', '#d8b4ff', '#ffd59a', '#9ce3df', '#ffc09d', '#c5d6f2', '#e7b8d6', '#b0d7a8']
  var modelCache = new Map()
  var modelCacheLimit = 10

  function nowMsOf(value) {
    var n = typeof value === 'number' ? value : Date.parse(value)
    return Number.isFinite(n) ? n : null
  }
  function asDate(v) { return nowMsOf(v) }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)) }
  function lerp(a, b, t) { return a + (b - a) * t }
  function easeInOut(t) { t = clamp(t, 0, 1); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2 }
  function easeOut(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3) }
  function clean(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim() }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] })
  }
  function trimText(value, max) {
    var s = clean(value)
    return s.length > max ? s.slice(0, max - 1) + '…' : s
  }
  function hashNum(str) {
    var h = 2166136261
    var s = String(str || '')
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
    return (h >>> 0) / 4294967296
  }
  function dayDate(ms) {
    var d = new Date(ms)
    var y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), da = String(d.getDate()).padStart(2, '0')
    return y + '-' + m + '-' + da
  }
  function fmtDateTime(ms) {
    if (!Number.isFinite(ms)) return '—'
    var d = new Date(ms)
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
  }
  function trimNum(v) { return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') }

  // ---------- 数据筛选与模型 ----------
  function inSpace(x, data) {
    if (!x || !data) return false
    if (x.spaceId && data.spaceId && x.spaceId !== data.spaceId) return false
    if (x.projectId && data.spaceId && x.projectId !== data.spaceId) return false
    return true
  }
  function entryStart(e) {
    var n = asDate(e.createdAt); if (n != null) return n
    n = asDate(e.validFrom); return n != null ? n : -Infinity
  }
  function entryEnd(e) {
    var end = null
    var v = asDate(e.validTo)
    if (v != null) end = v
    if (e.supersededBy) {
      var u = asDate(e.updatedAt)
      if (u != null) end = end == null ? u : Math.min(end, u)
    }
    if (e.expiresAt) {
      var x = asDate(e.expiresAt)
      if (x != null) end = end == null ? x : Math.min(end, x)
    }
    if ((e.status === 'deprecated' || e.status === 'archived') && end == null) {
      var u2 = asDate(e.updatedAt)
      if (u2 != null) end = u2
    }
    return end
  }
  function isCurrentEntry(e, data, nowMs) {
    if (!inSpace(e, data)) return false
    if (e.status !== 'active') return false
    if (e.supersededBy) return false
    var end = entryEnd(e)
    if (end != null && end <= nowMs) return false
    var start = asDate(e.validFrom)
    if (start != null && start > nowMs) return false
    return true
  }
  function everActive(e) {
    if (e.everActive === true) return true
    if (e.status === 'active' || e.status === 'deprecated') return true
    if (!Array.isArray(e.versions) && !Array.isArray(e.history)) {
      if (e.intake && /expired/.test(e.intake.archiveReason || '')) return false
      return e.status === 'archived' && (e.intake ? Boolean(e.intake.promotedAt) : true)
    }
    if ((e.versions || []).some(function (v) { return v && v.status === 'active' })) return true
    if ((e.history || []).some(function (h) { return /(生效|接受|启用|active|确认候选|promoted)/i.test(String(h && (h.note || h.text) || h || '')) })) return true
    if (e.status === 'archived' && e.validTo && !(e.intake && /expired/.test(e.intake.archiveReason || ''))) return true
    return false
  }
  function entryIncludedAt(e, data, asOf, nowMs) {
    if (!inSpace(e, data)) return false
    if (!['active', 'deprecated', 'archived'].includes(e.status)) return false
    if (!everActive(e)) return false
    var start = entryStart(e)
    if (start > asOf) return false
    var end = entryEnd(e)
    if (end != null && end <= asOf) return false
    return true
  }
  function collectionValidAt(c, data, at, currentOnly) {
    if (!inSpace(c, data)) return false
    if (c.status && !['active', 'confirmed', 'inferred'].includes(c.status)) return false
    var start = asDate(c.createdAt)
    if (start != null && start > at) return false
    var end = asDate(c.validTo)
    if (end != null && end <= at) return false
    return true
  }
  function nodeValidAt(n, data, at) {
    if (!inSpace(n, data)) return false
    if (!['active', 'inferred'].includes(n.status || 'active')) return false
    var start = asDate(n.createdAt)
    if (start != null && start > at) return false
    var end = asDate(n.validTo)
    if (end != null && end <= at) return false
    return true
  }
  function relationStart(r) {
    var n = asDate(r.createdAt); if (n != null) return n
    n = asDate(r.validFrom); if (n != null) return n
    n = asDate(r.confirmedAt); if (n != null) return n
    n = asDate(r.decidedAt); return n != null ? n : -Infinity
  }
  function relationEnd(r) {
    var n = asDate(r.validTo)
    if (r.status === 'rejected') {
      var u = asDate(r.updatedAt)
      if (u != null) n = n == null ? u : Math.min(n, u)
    }
    return n
  }
  function relationIncludedAt(r, at, currentOnly, inferred) {
    if (!r || r.self === true) return false
    var s = r.status || 'suggested'
    if (inferred) {
      if (s !== 'suggested') return false
    } else {
      if (s !== 'confirmed') {
        if (!(s === 'rejected' && (r.wasConfirmed === true || r.confirmedAt))) return false
      }
    }
    var start = relationStart(r)
    if (start > at) return false
    var end = relationEnd(r)
    if (end != null && end <= at) return false
    if (currentOnly && r.validTo && asDate(r.validTo) != null && asDate(r.validTo) <= at) return false
    return true
  }
  function entryText(e, gName) {
    return [e.title, e.brief, e.summary, e.content, e.deep, (e.tags || []).join(' '), (e.domains || []).join(' '), gName]
      .filter(Boolean).join(' ').toLowerCase()
  }
  function colorForGroup(g) {
    var key = String(g.key || ''), name = String(g.name || '')
    if (g.kind === 'domain') {
      var dm = DOMAIN_META[g.domain]
      if (dm) return dm.color
      if (!g.domain) return LEVEL_COLORS.far
    }
    if (g.kind === 'collection' && g.rawColor) {
      var c = String(g.rawColor)
      if (/^#[0-9a-f]{3,8}$/i.test(c)) return c
    }
    var hay = key + ' ' + name
    if (/战斗|combat|技能|关卡|怪物|level|星渊征召/.test(hay)) return DOMAIN_META.combat.color
    if (/养成|示例系统|DemoProject|星核|机体|装备|突破|模组|成长|growth/.test(hay)) return DOMAIN_META.growth.color
    if (/经济|商店|奖励|数值|货币|economy/.test(hay)) return DOMAIN_META.economy.color
    if (/运营|活动|节日|节日|周末|星云|event|operation/.test(hay)) return DOMAIN_META.operation.color
    if (/商业化|付费|礼包|商城|定价|monet/.test(hay)) return DOMAIN_META.monetization.color
    if (/技术|代码|配置|工具|插件|交付|工作台|tech|engineer/.test(hay)) return DOMAIN_META.tech.color
    if (/界面|交互|文案|本地化|社交|ui|social/.test(hay)) return '#e6a6ce'
    if (/策划工作法|协作|规范|方法/.test(hay)) return '#ffd59a'
    var soft = SOFT_PALETTE[Math.floor(hashNum(key || name) * SOFT_PALETTE.length) % SOFT_PALETTE.length]
    return soft
  }
  function fingerprint(data, asOf) {
    var h = 2166136261
    function mix(v) {
      var s = String(v == null ? '' : v)
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
      h ^= 31; h = Math.imul(h, 16777619)
    }
    mix(data.spaceId); mix(data.now == null ? '' : data.now); mix(asOf == null ? 'current' : asOf)
    var entries = data.entries || [], nodes = data.nodes || [], cols = data.collections || [], rels = data.relations || []
    mix(entries.length)
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i] || {}
      mix(e.id); mix(e.status); mix(e.updatedAt); mix(e.validFrom); mix(e.validTo); mix(e.supersededBy); mix(e.expiresAt); mix(e.createdAt)
      mix(Array.isArray(e.nodeIds) ? e.nodeIds.join(',') : ''); mix(Array.isArray(e.domains) ? e.domains[0] || '' : ''); mix(e.conflict === true || e.hasConflict === true ? '1' : '0')
      mix(e.protectionLevel); mix(e.pinned ? '1' : '0'); mix(e.importance)
    }
    mix(nodes.length)
    for (var j = 0; j < nodes.length; j++) {
      var n = nodes[j] || {}
      mix(n.id); mix(n.title); mix(n.status); mix(n.structureState); mix(n.validTo); mix(n.createdAt); mix(n.updatedAt)
      mix(Array.isArray(n.relatedMemoryIds) ? n.relatedMemoryIds.length : -1)
    }
    mix(cols.length)
    for (var k = 0; k < cols.length; k++) {
      var c = cols[k] || {}
      mix(c.id); mix(c.name); mix(c.status); mix(c.validTo); mix(c.createdAt); mix(Array.isArray(c.memberIds) ? c.memberIds.length : 0)
    }
    mix(rels.length)
    for (var m = 0; m < rels.length; m++) {
      var r = rels[m] || {}
      mix(r.id); mix(r.status); mix(r.relationType); mix(r.sourceId); mix(r.targetId); mix(r.createdAt); mix(r.validTo); mix(r.updatedAt); mix(r.wasConfirmed ? '1' : '0')
    }
    return (h >>> 0).toString(36) + ':' + entries.length + ':' + nodes.length + ':' + cols.length + ':' + rels.length
  }

  function buildModel(data, opts) {
    opts = opts || {}
    var nowMs = asDate(data && data.now)
    if (nowMs == null) nowMs = Date.now()
    var asOf = opts.asOf != null && Number.isFinite(Number(opts.asOf)) ? Number(opts.asOf) : null
    var usingAsOf = asOf != null && asOf < nowMs
    var at = usingAsOf ? asOf : nowMs
    var currentOnly = !usingAsOf
    var entries = Array.isArray(data.entries) ? data.entries : []
    var nodes = Array.isArray(data.nodes) ? data.nodes : []
    var cols = Array.isArray(data.collections) ? data.collections : []
    var rels = Array.isArray(data.relations) ? data.relations : []

    var included = []
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i]
      if (!e || !e.id) continue
      if (currentOnly ? isCurrentEntry(e, data, nowMs) : entryIncludedAt(e, data, at, nowMs)) included.push(e)
    }
    var includedIds = new Set(included.map(function (e) { return e.id }))

    var groups = new Map()
    var membership = new Map()
    function put(ids, meta) {
      if (!Array.isArray(ids)) return
      for (var q = 0; q < ids.length; q++) {
        var id = ids[q]
        if (!includedIds.has(id) || membership.has(id)) continue
        membership.set(id, meta)
      }
    }
    var validNodes = nodes.filter(function (n) { return n && n.id && nodeValidAt(n, data, at) })
    var nodeById = new Map(validNodes.map(function (n) { return [n.id, n] }))
    function nodeDepth(n) {
      var depth = 0, cur = n, seen = {}
      while (cur && cur.parentNodeId && !seen[cur.id] && depth < 20) {
        var parent = nodeById.get(cur.parentNodeId)
        if (!parent) break
        seen[cur.id] = true; cur = parent; depth++
      }
      return depth
    }
    // 用户确认的对象优先；同为推断结构时，子系统/模块先于宽泛的领域系统领取记忆，避免大主题被顶层系统吞掉。
    validNodes.sort(function (a, b) {
      var ia = (a.structureState || (a.status === 'inferred' ? 'inferred' : 'confirmed')) === 'inferred' ? 1 : 0
      var ib = (b.structureState || (b.status === 'inferred' ? 'inferred' : 'confirmed')) === 'inferred' ? 1 : 0
      return ia - ib || nodeDepth(b) - nodeDepth(a) || String(a.id).localeCompare(String(b.id))
    })
    // 明确写在 entry.nodeIds 上的手工归属优先于推断归属（不改变原数据，只影响投影到哪个星团）。
    for (var pre = 0; pre < included.length; pre++) {
      var preEntry = included[pre]
      if (!Array.isArray(preEntry.nodeIds)) continue
      for (var pn = 0; pn < preEntry.nodeIds.length; pn++) {
        var preOwner = nodeById.get(preEntry.nodeIds[pn])
        if (!preOwner || preOwner.nodeType === 'project') continue
        var preState = preOwner.structureState || (preOwner.status === 'inferred' ? 'inferred' : 'confirmed')
        if (preState !== 'confirmed') continue
        if (!membership.has(preEntry.id)) put([preEntry.id], { key: 'n:' + preOwner.id, name: preOwner.title || preOwner.id, kind: 'node', nodeId: preOwner.id, source: '知识对象', structureState: 'confirmed', stateLabel: '已确认' })
      }
    }
    // 先记录显式对象归属（node.relatedMemoryIds），兼容 entry.nodeIds 的旧数据。
    for (var ni = 0; ni < validNodes.length; ni++) {
      var n = validNodes[ni]
      if (n.nodeType === 'project') continue
      var state = n.structureState || (n.status === 'inferred' ? 'inferred' : 'confirmed')
      var nm = {
        key: 'n:' + n.id, name: n.title || n.id, kind: 'node', nodeId: n.id,
        source: '知识对象', structureState: state, stateLabel: state === 'inferred' ? 'AI 推断' : '已确认'
      }
      put(n.relatedMemoryIds, nm)
    }
    for (var ei = 0; ei < included.length; ei++) {
      var en = included[ei]
      if (!Array.isArray(en.nodeIds)) continue
      for (var nj = 0; nj < en.nodeIds.length; nj++) {
        var nid = en.nodeIds[nj]
        var owner = nodeById.get(nid)
        if (!owner || owner.nodeType === 'project' || membership.has(en.id)) continue
        var st = owner.structureState || (owner.status === 'inferred' ? 'inferred' : 'confirmed')
        put([en.id], { key: 'n:' + owner.id, name: owner.title || owner.id, kind: 'node', nodeId: owner.id, source: '知识对象', structureState: st, stateLabel: st === 'inferred' ? 'AI 推断' : '已确认' })
      }
    }
    var validCols = cols.filter(function (c) { return c && c.id && collectionValidAt(c, data, at, currentOnly) })
    for (var ci = 0; ci < validCols.length; ci++) {
      var c = validCols[ci]
      put(c.memberIds, { key: 'c:' + c.id, name: c.name || c.id, kind: 'collection', collectionId: c.id, source: '集合', rawColor: c.color || '' })
    }
    var stars = new Map()
    for (var ai = 0; ai < included.length; ai++) {
      var ae = included[ai]
      var meta = membership.get(ae.id)
      if (!meta) {
        var dom = (ae.domains && ae.domains[0]) || ''
        var dm = DOMAIN_META[dom]
        meta = { key: 'd:' + dom, name: dm ? dm.name : (dom || '未归类'), kind: 'domain', domain: dom, source: '按领域临时分组' }
      }
      if (!groups.has(meta.key)) {
        var gg = {
          key: meta.key, name: meta.name, kind: meta.kind, source: meta.source,
          structureState: meta.structureState || '', stateLabel: meta.stateLabel || '',
          state: meta.structureState || '', nodeId: meta.nodeId || '', collectionId: meta.collectionId || '', domain: meta.domain || '',
          items: [], itemsTotal: 0, edges: 0, risk: false, historicalCount: 0, highlight: false
        }
        gg.color = colorForGroup({ key: meta.key, name: meta.name, kind: meta.kind, domain: meta.domain, rawColor: meta.rawColor })
        groups.set(meta.key, gg)
      }
      var g = groups.get(meta.key)
      // 位置由 id 哈希决定，新增条目不会把已有星体整体重排。
      var a = hashNum(ae.id + '|a') * Math.PI * 2
      var rr = 0.16 + 0.84 * Math.sqrt(hashNum(ae.id + '|r'))
      var zz = (hashNum(ae.id + '|z') - 0.5) * 0.77
      var created = asDate(ae.createdAt); if (created == null) created = asDate(ae.validFrom)
      var recent = created != null && created <= nowMs && nowMs - created < 7 * DAY
      var recent24 = created != null && created <= nowMs && nowMs - created < DAY
      var s = {
        e: ae, g: g, near: [], risk: Boolean(ae.conflict === true || ae.hasConflict === true || ae.validationState === 'conflict'),
        recent: recent, recent24: recent24, core: ae.protectionLevel === 'protected' || ae.pinned === true || Number(ae.importance) >= 0.8,
        historical: usingAsOf && !isCurrentEntry(ae, data, nowMs),
        hay: '', degree: 0, inferredDegree: 0, pos: [Math.cos(a) * rr, Math.sin(a) * rr, zz]
      }
      s.hay = entryText(ae, g.name)
      stars.set(ae.id, s)
      g.items.push(s)
      if (s.historical) g.historicalCount += 1
    }

    var edges = []
    var inferredEdges = []
    function addEdge(r, inferred) {
      if (!r || !r.id) return
      var st = r.sourceType || 'memory', tt = r.targetType || 'memory'
      if (st !== 'memory' || tt !== 'memory') return
      var a = stars.get(r.sourceId), b = stars.get(r.targetId)
      if (!a || !b || a === b) return
      var risk = !inferred && r.relationType === 'conflicts_with'
      var edge = { id: r.id, a: a, b: b, r: r, inferred: !!inferred, risk: risk, relationType: r.relationType || 'references', description: r.description || r.evidence || '' }
      if (inferred) {
        inferredEdges.push(edge); a.inferredDegree += 1; b.inferredDegree += 1
      } else {
        edges.push(edge); a.degree += 1; b.degree += 1; a.near.push({ other: b, r: r, out: true }); b.near.push({ other: a, r: r, out: false })
        if (risk) { a.risk = true; b.risk = true; a.g.risk = true; b.g.risk = true }
      }
    }
    for (var ri = 0; ri < rels.length; ri++) {
      var r = rels[ri]
      if (!relationIncludedAt(r, at, currentOnly, false)) continue
      addEdge(r, false)
    }
    for (var ii = 0; ii < rels.length; ii++) {
      var ir = rels[ii]
      if (!relationIncludedAt(ir, at, currentOnly, true)) continue
      addEdge(ir, true)
    }
    for (var gj = 0; gj < groups.size; gj++) { /* no-op: keep Map order */ }
    groups.forEach(function (gr) {
      gr.itemsTotal = gr.items.length
      gr.items.sort(function (x, y) { return String(x.e.id).localeCompare(String(y.e.id)) })
      gr.items.forEach(function (s) { if (s.degree >= 3) s.core = true; else if (gr.kind === 'node' && gr.structureState === 'confirmed' && s.degree > 0) s.core = true })
      gr.edges = edges.filter(function (ed) { return ed.a.g === gr || ed.b.g === gr }).length
    })
    var list = Array.from(groups.values()).sort(function (a, b) { return b.items.length - a.items.length || a.key.localeCompare(b.key) })
    list.forEach(function (gr, idx) { gr.order = idx })
    return {
      spaceId: data.spaceId || '', now: nowMs, asOf: usingAsOf ? asOf : null, replay: usingAsOf,
      list: list, groups: groups, stars: stars, edges: edges, inferredEdges: inferredEdges,
      stats: {
        groups: list.length, active: stars.size, confirmedEdges: edges.length, inferredEdges: inferredEdges.length,
        historical: Array.from(stars.values()).filter(function (s) { return s.historical }).length,
        risk: Array.from(stars.values()).filter(function (s) { return s.risk }).length
      }
    }
  }

  function model(data, opts) {
    data = data || {}
    opts = opts || {}
    var nowMs = asDate(data.now); if (nowMs == null) nowMs = Date.now()
    var asOf = opts.asOf != null && Number.isFinite(Number(opts.asOf)) ? Number(opts.asOf) : null
    var useAsOf = asOf != null && asOf < nowMs ? asOf : null
    var fingerprintValue = fingerprint(data, useAsOf)
    if (opts.noCache !== true && modelCache.has(fingerprintValue)) {
      var cached = modelCache.get(fingerprintValue)
      modelCache.delete(fingerprintValue); modelCache.set(fingerprintValue, cached)
      return cached
    }
    var built = buildModel(data, { asOf: useAsOf })
    if (opts.noCache !== true) {
      modelCache.set(fingerprintValue, built)
      while (modelCache.size > modelCacheLimit) modelCache.delete(modelCache.keys().next().value)
    }
    return built
  }

  // ---------- 时间轴摘要 ----------
  function eventBucket(ev) {
    var kind = String(ev && ev.kind || '').toLowerCase()
    var ref = String(ev && ev.refType || '').toLowerCase()
    // 注意：ev.system 是所属业务系统（如“战斗系统”），不能用来判断事件类型；
    // 只有 kind/refType 明确指向系统或结构时才计入“形成新系统模块”。
    var kHasSystem = /(system|structure|cluster|结构|星团)/.test(kind) || ['system', 'structure', 'cluster'].includes(ref)
    if (/(relation|关系)/.test(kind) || ref === 'relation') return /(add|create|confirm|建立|确认|新增)/.test(kind) ? 'relations' : 'relationRemoved'
    if (kHasSystem && /(formed|created|accepted|added|建立|形成|接受|新增)/.test(kind)) return 'systems'
    var knowledge = /(entry|memory|knowledge|rule|decision|记忆|知识|规则|决策)/.test(kind) || ['entry', 'memory', 'knowledge', 'rule', 'decision', 'work'].includes(ref) || !ref
    if (knowledge) {
      if (/(supersed|replac|retire|archiv|deprecat|否决|替代|废弃|归档|删除|remove|delete)/.test(kind)) return 'retired'
      if (/(update|updat|refine|revise|changed|modify|更新|修订|修改|修改)/.test(kind)) return 'updated'
      if (/(add|creat|new|enact|生效|新增|建立)/.test(kind)) return 'added'
      if (/(restore|rollback|撤销|恢复)/.test(kind)) return 'restored'
    }
    if (/(conflict|冲突)/.test(kind)) return 'conflicts'
    if (/(work|任务|工作)/.test(kind)) return 'work'
    return 'other'
  }
  function summarizeEvents(events, nowMs) {
    var list = (Array.isArray(events) ? events : []).filter(function (e) { return e && asDate(e.at) != null })
    var start = nowMs - 7 * DAY
    var week = list.filter(function (e) { var t = asDate(e.at); return t > start && t <= nowMs })
    if (!week.length) return { text: '本周暂无知识变化记录', total: 0, counts: { added: 0, updated: 0, retired: 0, relations: 0, systems: 0, restored: 0, conflicts: 0, other: 0 }, areas: [] }
    var counts = { added: 0, updated: 0, retired: 0, relations: 0, systems: 0, restored: 0, conflicts: 0, other: 0 }
    var areas = new Map()
    week.forEach(function (e) {
      var b = eventBucket(e)
      if (counts[b] == null) counts[b] = 0
      counts[b] += 1
      var area = clean(e.system)
      if (area) areas.set(area, (areas.get(area) || 0) + 1)
    })
    var clauses = []
    if (counts.added) clauses.push('新增 ' + counts.added + ' 条项目知识')
    if (counts.updated) clauses.push('更新 ' + counts.updated + ' 条现行规则')
    if (counts.systems) clauses.push('形成 ' + counts.systems + ' 个系统模块')
    if (counts.relations) clauses.push('建立 ' + counts.relations + ' 条知识关系')
    if (counts.retired) clauses.push('替代或废弃 ' + counts.retired + ' 条旧知识')
    if (counts.restored) clauses.push('恢复 ' + counts.restored + ' 条知识')
    if (counts.conflicts) clauses.push('发现 ' + counts.conflicts + ' 条冲突')
    if (counts.other) clauses.push('记录 ' + counts.other + ' 条其他变化')
    if (!clauses.length) clauses.push('记录 ' + week.length + ' 条变化')
    var topAreas = Array.from(areas.entries()).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]) }).slice(0, 2).map(function (x) { return x[0] })
    var text = '本周' + clauses.join('，') + (topAreas.length ? '，主要集中在' + topAreas.join('、') : '') + '。'
    return { text: text, total: week.length, counts: counts, areas: topAreas }
  }

  // ---------- 组件实例 ----------
  function mount(root, options, third) {
    if (!root) throw new Error('ZhiweiGalaxy.mount: root element is required')
    var opts = options || {}
    var inlineData
    if (third !== undefined) {
      if (Array.isArray(third.entries) || third.spaceId) inlineData = third
      else if (Array.isArray(opts.entries) || opts.spaceId) { inlineData = opts; opts = third || {} }
      else inlineData = (opts.data || (third.data || {}))
    } else if (opts.data) inlineData = opts.data
    else if (Array.isArray(opts.entries) || opts.spaceId) { inlineData = opts; opts = {} }
    else inlineData = {}
    options = opts
    var controller = {
      data: null, prefs: {}, inner: null,
      update: function (newData) {
        this.data = newData || {}
        var hasStars = model(this.data).stars.size > 0
        if (this.inner && this.inner.kind === 'empty' && hasStars) {
          this.inner.dispose()
          this.inner = buildInner(root, this, options)
        } else if (this.inner && this.inner.kind === 'main' && !hasStars) {
          this.inner.dispose()
          this.inner = buildEmpty(root, this)
        } else if (this.inner) {
          this.inner.update(newData || {})
        }
      },
      dispose: function () { if (this.inner) { this.inner.dispose(); this.inner = null } },
      back: function () { return this.inner && this.inner.back ? this.inner.back() : false },
      focus: function (id) { return this.inner && this.inner.focus ? this.inner.focus(id) : false },
      setTimeline: function (opts) { return this.inner && this.inner.setTimeline ? this.inner.setTimeline(opts || {}) : false },
      highlight: function (ids, mode) { return this.inner && this.inner.highlight ? this.inner.highlight(ids, mode) : false },
      getStats: function () { return this.inner && this.inner.getStats ? this.inner.getStats() : { kind: 'empty', stars: 0 } },
      getPrefs: function () { return Object.assign({}, this.prefs) }
    }
    controller.data = inlineData || {}
    controller.prefs = Object.assign({}, (controller.data && controller.data.prefs) || {})
    controller.inner = model(controller.data).stars.size > 0 ? buildInner(root, controller, options) : buildEmpty(root, controller)
    return controller
  }

  function buildEmpty(root, controller) {
    root.innerHTML = '<div class="empty">这个空间还没有现行记忆。记忆生效后，会在这里形成星团。</div>'
    return {
      kind: 'empty',
      update: function () {},
      dispose: function () { root.innerHTML = '' },
      back: function () { return false }, focus: function () { return false },
      setTimeline: function () { return false }, highlight: function () { return false },
      getStats: function () { return { kind: 'empty', stars: 0 } }
    }
  }

  function buildInner(root, controller, options) {
    var data = controller.data
    var prefs = controller.prefs || {}
    var nowMs = asDate(data.now); if (nowMs == null) nowMs = Date.now()
    var current = model(data)
    var desiredGroupKey = prefs.group || ''
    var selected = current.stars.get(data.mapFocusId) || null
    var group = selected ? selected.g : (current.groups.get(desiredGroupKey) || (data.mapFocusId ? current.groups.get('n:' + data.mapFocusId) : null) || null)
    if (!group) desiredGroupKey = ''
    else desiredGroupKey = group.key
    var yaw = Number(prefs.yaw) || 0
    var pitch = clamp(Number(prefs.pitch) || 0, -1.35, 1.35)
    var zoom = clamp(Number(prefs.zoom) || 1, 0.45, 5)
    var panX = Number(prefs.panX) || 0
    var panY = Number(prefs.panY) || 0
    var showInferred = Boolean(prefs.showInferred)
    var lowPerf = Boolean(prefs.lowPerf)
    var reduceMotionPref = Boolean(prefs.reduceMotion)
    var timelineRange = ['today', '7d', '30d', '90d', 'all', 'custom'].includes(prefs.timelineRange) ? prefs.timelineRange : '30d'
    var customFrom = prefs.timelineFrom || dayDate(nowMs - 30 * DAY)
    var customTo = prefs.timelineTo || dayDate(nowMs)
    var timelineCollapsed = prefs.timelineCollapsed === true
    var motionMedia = global.matchMedia ? global.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false }
    function effectiveReduceMotion() { return reduceMotionPref || Boolean(motionMedia.matches) }

    var modelNow = current
    var timelineEvents = normalizeEvents(data.timelineEvents)
    var viewAsOf = nowMs
    var replay = false
    var playing = false
    var speed = 1
    var playStartWall = 0
    var playStartAsOf = 0
    var playSpeed = 1
    var rangeFrom = nowMs, rangeTo = nowMs
    var visibleEvents = []
    var searchQuery = ''
    var searchMatches = []
    var showList = !!selected
    var listLimit = 200
    var hover = null
    var hoverFromList = null
    var highlightIds = new Set()
    var highlightMode = ''
    var trail = []
    var viewStack = []
    var homeView = null
    var targets = []
    var starScreen = new Map()
    var clusterScreen = new Map()
    var groupLayout = new Map()
    var disposed = false
    var hidden = (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    var frame = 0
    var transition = null
    var transitionLastHit = null
    var listOpen = showList
    var firstLoadAt = performance.now()
    var fx = {
      growAt: new Map(), pulseAt: new Map(), edgeAt: new Map(), riskAt: new Map(),
      groupFrom: new Map(), mergeAt: new Map(), selectedPulseAt: 0, lastDelta: null
    }
    var stats = { paintCount: 0, lastPaintMs: 0, maxPaintMs: 0, lastRendered: 0, lastTotal: 0 }
    var listeners = []
    var width = 0, height = 0, ratio = 1
    var unit = 1, sx = 60, sy = 60
    var bgFar = null, bgMid = null, bgNear = null
    var sprites = new Map()
    var rootEl = root
    var canvas = null, ctx = null, tip = null, panel = null, search = null, stage = null
    var rootRect = null
    var listTimer = 0

    function on(el, type, fn, opt) {
      if (!el) return
      el.addEventListener(type, fn, opt)
      listeners.push({ el: el, type: type, fn: fn, opt: opt })
    }
    function normalizeEvents(events) {
      return (Array.isArray(events) ? events : []).filter(function (e) { return e && asDate(e.at) != null }).map(function (e) {
        return { id: String(e.id || (e.kind + '|' + e.at + '|' + (e.title || ''))), kind: String(e.kind || 'change'), at: asDate(e.at), atIso: new Date(asDate(e.at)).toISOString(), system: clean(e.system || ''), title: clean(e.title || e.kind || '变化'), summary: clean(e.summary || ''), refType: e.refType || '', refId: e.refId || '', detail: e.detail || null }
      }).sort(function (a, b) { return a.at - b.at || a.id.localeCompare(b.id) })
    }

    // 初始化 DOM（保留旧工作台依赖的选择器）
    rootEl.innerHTML = [
      '<div class="zg-top"><div class="zg-path"><button data-z="home" aria-label="返回星系全景">✧　知识星系</button><span id="zgName"></span></div>',
      '<div class="zg-search" role="search"><input type="search" placeholder="搜索知识，或直接询问这个项目……" aria-label="搜索知识或询问项目" autocomplete="off">',
      '<button data-z="ask" class="zg-ask"' + (options.onAsk ? '' : ' hidden') + '>问项目</button><button data-z="list" aria-label="星团目录">目录</button></div></div>',
      '<div class="zg-stage"><canvas tabindex="0" aria-label="三维知识星系。拖动旋转，Shift 拖动平移，滚轮缩放，也可以使用目录、搜索或时间轴探索知识。"></canvas>',
      '<div class="zg-hud"></div><div class="zg-lod">LOD</div><div class="zg-tip" hidden></div>',
      '<div class="zg-tools"><button data-z="in" aria-label="放大" title="放大">＋</button><button data-z="out" aria-label="缩小" title="缩小">−</button>',
      '<button data-z="reset" title="重置视角" aria-label="重置视角">◎</button><button data-z="prev" title="返回上一次观察位置" aria-label="返回上一次观察位置">↶</button>',
      '<button data-z="home" title="返回项目全景" aria-label="返回项目全景">⌂</button></div>',
      '<div class="zg-options"><button data-z="inferred" aria-pressed="false" title="显示 AI 建议的推断航线（虚线，不参与确定性推断）">推断航线</button>',
      '<button data-z="motion" aria-pressed="false" title="减少镜头与生长动效">减少动效</button>',
      '<button data-z="perf" aria-pressed="false" title="降低粒子与聚合上限">低性能</button></div>',
      '<aside class="zg-list" hidden></aside></div>',
      '<div class="zg-foot"><span>拖动旋转 · 滚轮缩放 · Shift 拖动平移 · 点星团进入</span>',
      '<div class="zg-legend"><i></i>已确认关系 <i class="dash"></i>推断航线 <b>○</b> 近 7 天新增 <strong>◇</strong> 冲突 <em>●</em> 历史回放</div></div>',
      '<div class="zg-timeline"><div class="zg-tl-head"><button data-z="timeline-toggle" aria-expanded="false">▸ 知识生长时间轴</button>',
      '<span class="zg-tl-digest" aria-live="polite"></span><label class="zg-tl-range">范围 <select data-tl="range" aria-label="时间轴范围"><option value="today">今天</option><option value="7d">最近 7 天</option><option value="30d">最近 30 天</option><option value="90d">最近 90 天</option><option value="all">全部历史</option><option value="custom">自定义</option></select></label></div>',
      '<div class="zg-tl-body"><div class="zg-tl-controls"><button data-z="play" aria-pressed="false" title="播放/暂停">▶ 播放</button><button data-z="event-prev" title="上一重要事件">‹ 上一事件</button><button data-z="event-next" title="下一重要事件">下一事件 ›</button>',
      '<button data-z="timeline-now" title="回到当前">回到现在</button><button data-z="speed" title="切换倍速">1×</button><span class="zg-tl-date"></span></div>',
      '<input class="zg-tl-slider" data-tl="slider" type="range" aria-label="知识生长回放进度" min="0" max="1" value="1" step="1">',
      '<div class="zg-tl-custom" hidden><label>从 <input type="date" data-tl="from" aria-label="自定义开始日期"></label><label>到 <input type="date" data-tl="to" aria-label="自定义结束日期"></label><button data-z="apply-custom">应用</button></div>',
      '<div class="zg-tl-events" aria-label="重要事件列表"></div></div></div>'
    ].join('')
    canvas = rootEl.querySelector('canvas')
    ctx = canvas.getContext('2d')
    tip = rootEl.querySelector('.zg-tip')
    panel = rootEl.querySelector('.zg-list')
    search = rootEl.querySelector('.zg-search input')
    stage = rootEl.querySelector('.zg-stage')
    var hud = rootEl.querySelector('.zg-hud')
    var lodEl = rootEl.querySelector('.zg-lod')
    var nameEl = rootEl.querySelector('#zgName')
    var footText = rootEl.querySelector('.zg-foot span')
    var timelineEl = rootEl.querySelector('.zg-timeline')
    var timelineToggle = rootEl.querySelector('[data-z="timeline-toggle"]')
    var timelineBody = rootEl.querySelector('.zg-tl-body')
    var digestEl = rootEl.querySelector('.zg-tl-digest')
    var rangeSelect = rootEl.querySelector('[data-tl="range"]')
    var slider = rootEl.querySelector('[data-tl="slider"]')
    var dateLabel = rootEl.querySelector('.zg-tl-date')
    var eventsEl = rootEl.querySelector('.zg-tl-events')
    var customBox = rootEl.querySelector('.zg-tl-custom')
    var fromInput = rootEl.querySelector('[data-tl="from"]')
    var toInput = rootEl.querySelector('[data-tl="to"]')
    var playBtn = rootEl.querySelector('[data-z="play"]')
    var speedBtn = rootEl.querySelector('[data-z="speed"]')

    if (fromInput) fromInput.value = customFrom
    if (toInput) toInput.value = customTo
    if (rangeSelect) rangeSelect.value = timelineRange
    rootEl.classList.toggle('zg-low-perf', lowPerf)
    rootEl.classList.toggle('zg-reduce-motion', effectiveReduceMotion())
    rootEl.classList.toggle('zg-open', listOpen)
    rootEl.classList.toggle('zg-timeline-collapsed', timelineCollapsed)

    // ---------- 视图与选择 ----------
    function remember() {
      var payload = {
        group: desiredGroupKey || '', yaw: yaw, pitch: pitch, zoom: zoom, panX: panX, panY: panY,
        showInferred: showInferred, lowPerf: lowPerf, reduceMotion: reduceMotionPref,
        timelineCollapsed: timelineCollapsed, timelineRange: timelineRange, timelineFrom: customFrom, timelineTo: customTo,
        selectedId: selected ? selected.e.id : ''
      }
      controller.prefs = Object.assign({}, controller.prefs || {}, payload)
      if (typeof options.onSavePrefs === 'function') {
        try { options.onSavePrefs(payload) } catch (e) { /* 宿主存储失败不影响探索 */ }
      }
    }
    function pushSnapshot() {
      viewStack.push({ group: desiredGroupKey || '', selectedId: selected ? selected.e.id : '', yaw: yaw, pitch: pitch, zoom: zoom, panX: panX, panY: panY, homeView: homeView ? { yaw: homeView.yaw, pitch: homeView.pitch, zoom: homeView.zoom, panX: homeView.panX, panY: homeView.panY } : null })
      if (viewStack.length > 30) viewStack.shift()
    }
    function findStar(id) { return modelNow.stars.get(id) || null }
    function findGroup(key) { return modelNow.groups.get(key) || null }
    function refreshSearch() {
      var q = searchQuery.trim().toLowerCase()
      if (!q) { searchMatches = []; return }
      var arr = []
      modelNow.stars.forEach(function (s) { if (s.hay.indexOf(q) >= 0) arr.push(s) })
      arr.sort(function (a, b) {
        var at = String(a.e.title || '').toLowerCase().indexOf(q) >= 0 ? 1 : 0
        var bt = String(b.e.title || '').toLowerCase().indexOf(q) >= 0 ? 1 : 0
        return bt - at || (b.recent ? 1 : 0) - (a.recent ? 1 : 0) || String(a.e.id).localeCompare(String(b.e.id))
      })
      searchMatches = arr
    }
    function syncSelectionForModel() {
      var selId = selected ? selected.e.id : ''
      var nextSel = selId ? findStar(selId) : null
      selected = nextSel
      var g = desiredGroupKey ? findGroup(desiredGroupKey) : null
      if (!g && nextSel) g = nextSel.g
      if (nextSel && !desiredGroupKey) desiredGroupKey = nextSel.g.key
      group = g || null
      refreshSearch()
    }
    function applyModelAt(asOfMs, isReplay) {
      var next = model(data, isReplay && asOfMs < nowMs ? { asOf: asOfMs } : null)
      modelNow = next
      syncSelectionForModel()
      if (selected && selected.g !== group && group) selected = null
      rootEl.dataset.asOf = new Date(isReplay ? asOfMs : nowMs).toISOString()
      rootEl.dataset.replay = isReplay ? '1' : '0'
      schedule()
    }
    function change(nextGroup, nextStar, origin, open, fromHistory) {
      if (disposed) return
      if (!fromHistory) pushSnapshot()
      if (!group && nextGroup) homeView = { yaw: yaw, pitch: pitch, zoom: zoom, panX: panX, panY: panY }
      var g = nextGroup && nextGroup.key ? nextGroup : null
      var s = nextStar || null
      if (!g && s) g = s.g
      if (!group || !g || (group && g && g.key !== group.key)) resetCamera(false)
      if (group && !g && homeView && !fromHistory) {
        yaw = homeView.yaw; pitch = homeView.pitch; zoom = homeView.zoom; panX = homeView.panX || 0; panY = homeView.panY || 0; homeView = null
      }
      transition = null
      if (g && origin && !effectiveReduceMotion()) {
        var cross = group && g.key !== group.key
        transition = { start: performance.now(), duration: cross ? 960 : 720, from: origin, groupKey: g.key }
      }
      selected = s
      group = g
      desiredGroupKey = group ? group.key : ''
      if (s) {
        trail.push(s.e.id); if (trail.length > 40) trail.shift()
        fx.selectedPulseAt = performance.now()
        transitionLastHit = null
      } else fx.selectedPulseAt = 0
      searchQuery = ''; if (search) search.value = ''
      refreshSearch()
      tip.hidden = true; hover = null; listLimit = 200
      showList = Boolean(selected) || Boolean(open)
      remember(); chrome(); schedule()
    }
    function resetCamera(notify) {
      yaw = 0; pitch = 0; zoom = 1; panX = 0; panY = 0; transition = null; hover = null
      if (tip) tip.hidden = true
      if (notify) { remember(); chrome(); schedule() }
    }
    function back() {
      if (disposed) return false
      if (searchQuery) { searchQuery = ''; if (search) search.value = ''; refreshSearch(); showList = false; chrome(); schedule(); return true }
      if (selected) { change(group, null, null, false); return true }
      if (showList) { showList = false; chrome(); schedule(); return true }
      if (group) { change(null, null, null, false); return true }
      return false
    }
    function restoreSnapshot(snap) {
      if (!snap) return false
      selected = snap.selectedId ? findStar(snap.selectedId) : null
      group = (snap.group && findGroup(snap.group)) || (selected ? selected.g : null)
      desiredGroupKey = group ? group.key : ''
      yaw = snap.yaw; pitch = snap.pitch; zoom = snap.zoom; panX = snap.panX || 0; panY = snap.panY || 0
      homeView = snap.homeView ? Object.assign({}, snap.homeView) : null
      transition = null; showList = Boolean(selected); listLimit = 200; searchQuery = ''; if (search) search.value = ''
      refreshSearch(); remember(); chrome(); schedule(); return true
    }
    function focus(id) {
      if (disposed) return false
      if (group && group.nodeId === id) { change(group, null, null, true); return true }
      var g = findGroup('n:' + id) || findGroup(id) || findGroup('c:' + id)
      var s = findStar(id)
      if (s) { change(s.g, s, null, true); return true }
      if (g) { change(g, null, null, true); return true }
      return false
    }
    function highlight(ids, mode) {
      if (disposed) return false
      highlightIds = new Set((Array.isArray(ids) ? ids : (ids == null ? [] : [ids])).map(String))
      highlightMode = mode || 'insight'
      schedule(); return true
    }
    function groupHighlighted(g) {
      return highlightIds.has(g.key) || (g.nodeId && highlightIds.has(g.nodeId)) || g.items.some(function (s) {
        return highlightIds.has(s.e.id) || (s.e.nodeIds || []).some(function (id) { return highlightIds.has(id) })
      })
    }

    // ---------- 相机/布局/背景 ----------
    function layout() {
      var count = modelNow.list.length
      if (!count) return
      var rings = Math.max(1, Math.ceil((Math.sqrt(1 + 4 * (count - 1) / 3) - 1) / 2))
      var rx = Math.max(40, width * 0.5 - 73), ry = Math.max(70, height * 0.5 - 64)
      unit = Math.min(rx, ry) / rings
      var slots = [{ x: 0, y: 0 }]
      for (var layer = 1; layer <= rings; layer++) {
        var n = layer === rings ? count - slots.length : Math.max(1, Math.round((count - 1) * 2 * layer / (rings * (rings + 1))))
        for (var j = 0; j < n; j++) {
          var t = j * Math.PI * 2 / n + layer * 1.17 + (hashNum('slot' + (layer * 31 + j)) - 0.5) * 0.085
          slots.push({ x: Math.cos(t) * rx * layer / rings, y: Math.sin(t) * ry * layer / rings })
        }
      }
      modelNow.list.forEach(function (g, i) {
        var slot = slots[i] || slots[slots.length - 1]
        var z = (hashNum('z' + i) - 0.5) * unit * 1.38
        var correction = 1 - z / (1.7 * Math.max(width, height))
        var pos = [slot.x * correction + (hashNum('x' + i) - 0.5) * unit * 0.18, slot.y * correction + (hashNum('y' + i) - 0.5) * unit * 0.16, z]
        var size = Math.min(lowPerf ? 102 : 127, unit * (0.265 + 0.38 * Math.sqrt(g.items.length / Math.max(1, modelNow.list[0].items.length))))
        groupLayout.set(g.key, { pos: pos, size: size })
      })
      sx = Math.max(60, width * 0.39); sy = Math.max(55, height * 0.33)
    }
    function project(x, y, z) {
      var X = x * Math.cos(yaw) - z * Math.sin(yaw), Z = z * Math.cos(yaw) + x * Math.sin(yaw)
      var Y = y * Math.cos(pitch) - Z * Math.sin(pitch), depth = Z * Math.cos(pitch) + y * Math.sin(pitch)
      var f = zoom / (1 - clamp(depth / (1.7 * Math.max(width, height)), -0.65, 0.66))
      return { x: width / 2 + panX + X * f, y: height / 2 - 8 + panY + Y * f, f: f, z: depth }
    }
    function rand(i) {
      var z = Math.imul(i + 713, 0x9e3779b1)
      z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
      z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
      return ((z ^ (z >>> 15)) >>> 0) / 4294967296
    }
    function makeLayer(w, h, kind) {
      var c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h))
      var g = c.getContext('2d')
      g.scale(ratio, ratio)
      if (kind === 'far') {
        g.fillStyle = '#050916'; g.fillRect(0, 0, width, height)
        var n1 = lowPerf ? 22 : 46
        for (var i = 0; i < n1; i++) {
          var x = rand(i + 25) * width, y = rand(i + 75) * height
          var radius = (0.06 + 0.12 * rand(i + 130)) * Math.min(width, height)
          var grad = g.createRadialGradient(x, y, 0, x, y, radius)
          grad.addColorStop(0, i % 3 ? 'rgba(35,72,142,.11)' : 'rgba(92,57,154,.14)')
          grad.addColorStop(1, 'rgba(5,9,22,0)')
          g.fillStyle = grad; g.fillRect(x - radius, y - radius, radius * 2, radius * 2)
        }
        var stars = lowPerf ? 220 : Math.min(1400, Math.round(width * height / 620))
        for (var s = 1; s < stars; s++) {
          var sx0 = rand(s * 23) * width, sy0 = rand(s * 17 + 21) * height
          g.fillStyle = 'rgba(176,205,255,' + (0.08 + 0.42 * rand(s * 5)).toFixed(3) + ')'
          g.beginPath(); g.arc(sx0, sy0, 0.25 + Math.pow(rand(s * 19), 6) * 0.64, 0, Math.PI * 2); g.fill()
        }
      } else if (kind === 'mid') {
        var n2 = lowPerf ? 8 : 20
        for (var j = 0; j < n2; j++) {
          var bx = rand(j + 300) * width, by = rand(j + 400) * height
          var br = (0.12 + 0.26 * rand(j + 500)) * Math.max(width, height)
          var bg = g.createRadialGradient(bx, by, 0, bx, by, br)
          bg.addColorStop(0, j % 2 ? 'rgba(49,112,190,.055)' : 'rgba(119,72,185,.065)')
          bg.addColorStop(0.55, 'rgba(43,72,148,.022)')
          bg.addColorStop(1, 'rgba(5,9,22,0)')
          g.fillStyle = bg; g.fillRect(bx - br, by - br, br * 2, br * 2)
        }
        var dust = lowPerf ? 55 : 190
        for (var d = 0; d < dust; d++) {
          var dx = rand(d + 700) * width, dy = rand(d + 800) * height
          g.fillStyle = d % 4 ? 'rgba(144,183,255,.20)' : 'rgba(203,172,255,.24)'
          g.fillRect(dx, dy, 1 + rand(d + 900) * 1.2, 1 + rand(d + 950) * 1.2)
        }
      } else {
        var dust2 = lowPerf ? 18 : 70
        for (var k = 0; k < dust2; k++) {
          var fx0 = rand(k + 1100) * width, fy0 = rand(k + 1200) * height
          g.fillStyle = k % 3 ? 'rgba(190,216,255,.10)' : 'rgba(148,203,255,.16)'
          g.beginPath(); g.arc(fx0, fy0, 0.6 + rand(k + 1300) * 1.0, 0, Math.PI * 2); g.fill()
        }
      }
      return c
    }
    function renderBackdrop() {
      if (!width || !height) return
      var w = Math.round(width * ratio), h = Math.round(height * ratio)
      bgFar = makeLayer(w, h, 'far'); bgMid = makeLayer(w, h, 'mid'); bgNear = makeLayer(w, h, 'near')
    }
    function drawLayer(layer, ox) {
      if (!layer) return
      var w = width, h = height
      var shift = ((ox % w) + w) % w
      ctx.drawImage(layer, 0, 0, layer.width, layer.height, shift, 0, w, h)
      if (shift > 0.5) ctx.drawImage(layer, 0, 0, layer.width, layer.height, shift - w, 0, w, h)
    }
    function sprite(g) {
      var key = g.color + '|' + (lowPerf ? 'low' : 'std')
      if (sprites.has(key)) return sprites.get(key)
      var size = lowPerf ? 180 : 320
      var b = document.createElement('canvas'); b.width = b.height = size
      var c = b.getContext('2d'), half = size / 2
      c.translate(half, half)
      c.rotate((hashNum(g.key) - 0.5) * 1.55)
      c.scale(1, 0.46 + hashNum(g.name) * 0.26)
      var R = half * 0.96
      var glow = c.createRadialGradient(0, 0, 0, 0, 0, R)
      glow.addColorStop(0, g.color + 'c4'); glow.addColorStop(0.10, g.color + '70'); glow.addColorStop(0.36, g.color + '22'); glow.addColorStop(0.72, g.color + '08'); glow.addColorStop(1, g.color + '00')
      c.fillStyle = glow; c.fillRect(-half, -half, size, size)
      c.globalCompositeOperation = 'lighter'
      var count = lowPerf ? 380 : 1300
      for (var j = 1; j <= count; j++) {
        var r = R * 0.92 * Math.pow(rand(j * 13 + (g.order || 0)), 1.27)
        var a = r * 0.031 + (j % 2) * Math.PI + rand(j * 31) * 0.51
        var x = r * Math.cos(a) + (rand(j * 53) - 0.5) * R * 0.22
        var y = r * Math.sin(a) + (rand(j * 47) - 0.5) * R * 0.21
        c.fillStyle = j % 4 ? g.color : '#ffffff'
        c.globalAlpha = (1 - r / (R * 1.07)) * (0.08 + 0.33 * rand(j * 41))
        c.fillRect(x, y, rand(j * 71) * 1.5 + 0.3, rand(j * 73) * 1.5 + 0.4)
      }
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'
      // 核心恒星：只在星团中心，属于系统级标识，不是普通节点。
      var core = c.createRadialGradient(0, 0, 0, 0, 0, R * 0.18)
      core.addColorStop(0, 'rgba(255,255,255,.96)'); core.addColorStop(0.22, g.color + 'e8'); core.addColorStop(0.48, g.color + '52'); core.addColorStop(1, g.color + '00')
      c.fillStyle = core; c.beginPath(); c.arc(0, 0, R * 0.18, 0, Math.PI * 2); c.fill()
      sprites.set(key, b); return b
    }

    // ---------- 更新与真实变化动画 ----------
    function starIdsOf(m) { return new Set(m.stars.keys()) }
    function edgeKey(ed) { return ed.id + '|' + ed.relationType + '|' + ed.a.e.id + '>' + ed.b.e.id }
    function computeDelta(oldM, newM, newData) {
      var result = { addedStars: 0, updatedStars: 0, addedEdges: 0, newRisk: 0, formedGroups: 0, merged: 0 }
      var perfNow = performance.now()
      var oldStars = oldM.stars, newStars = newM.stars
      var oldStarIds = starIdsOf(oldM)
      newStars.forEach(function (s, id) {
        if (!oldStars.has(id)) {
          fx.growAt.set(id, perfNow)
          result.addedStars += 1
        } else {
          var prev = oldStars.get(id)
          var pe = prev.e, ne = s.e
          var changed = pe.updatedAt !== ne.updatedAt || pe.title !== ne.title || pe.brief !== ne.brief || pe.content !== ne.content || pe.status !== ne.status || pe.supersededBy !== ne.supersededBy || pe.validTo !== ne.validTo || pe.protectionLevel !== ne.protectionLevel || pe.pinned !== ne.pinned
          if (changed) { fx.pulseAt.set(id, perfNow); result.updatedStars += 1 }
          if (s.risk && !prev.risk) { fx.riskAt.set(id, perfNow); result.newRisk += 1 }
        }
      })
      var oldEdgeKeys = new Set(oldM.edges.map(edgeKey))
      newM.edges.forEach(function (ed) {
        var key = edgeKey(ed)
        if (!oldEdgeKeys.has(key)) {
          fx.edgeAt.set(ed.id, perfNow); result.addedEdges += 1
          if (ed.risk) {
            [ed.a.e.id, ed.b.e.id].forEach(function (id) { if (!oldStars.has(id) || !oldStars.get(id).risk) { fx.riskAt.set(id, perfNow); result.newRisk += 1 } })
          }
        }
      })
      // 已合并对象：只沿真实 mergedIntoId 收拢，依据由保留对象继续持有。
      var nextEntries = Array.isArray(newData.entries) ? newData.entries : []
      for (var i = 0; i < nextEntries.length; i++) {
        var me = nextEntries[i]
        if (!me || !me.mergedIntoId || newStars.has(me.id) || !newStars.has(me.mergedIntoId)) continue
        if (oldStars.has(me.id) && !fx.mergeAt.has(me.id)) { fx.mergeAt.set(me.id, { at: perfNow, fromId: me.id, targetId: me.mergedIntoId }); result.merged += 1 }
      }
      // 新形成的系统星团：必须由更新前已有的成员星体汇聚而来，首次加载不伪造。
      var oldMemberPos = new Map()
      oldM.stars.forEach(function (s) { oldMemberPos.set(s.e.id, s.g.key) })
      newM.list.forEach(function (g) {
        if (oldM.groups.has(g.key)) return
        var keys = new Set()
        g.items.forEach(function (s) { var oldKey = oldMemberPos.get(s.e.id); if (oldKey) keys.add(oldKey) })
        var anchors = Array.from(keys).map(function (key) { return clusterScreen.get(key) }).filter(Boolean)
        if (!anchors.length) return
        var ax = anchors.reduce(function (sum, a) { return sum + a.x }, 0) / anchors.length
        var ay = anchors.reduce(function (sum, a) { return sum + a.y }, 0) / anchors.length
        fx.groupFrom.set(g.key, { at: perfNow, x: ax, y: ay, size: anchors[0].size || 20, to: g.key })
        result.formedGroups += 1
      })
      fx.lastDelta = Object.assign({ at: new Date(nowMs).toISOString() }, result)
      rootEl.dataset.lastDelta = JSON.stringify(result)
      return result
    }
    function update(newData) {
      if (disposed) return
      var oldModel = modelNow
      var oldReplay = replay
      data = newData || {}
      nowMs = asDate(data.now); if (nowMs == null) nowMs = Date.now()
      timelineEvents = normalizeEvents(data.timelineEvents)
      if (searchQuery) refreshSearch()
      if (rangeSelect) rangeSelect.value = timelineRange
      // 回放过程中更新数据只更新投影，不播放生长动画。
      var newReplay = replay && viewAsOf < nowMs
      var nextModel = model(data, newReplay ? { asOf: viewAsOf } : null)
      if (!oldReplay && !newReplay && oldModel.stars.size) computeDelta(oldModel, nextModel, data)
      modelNow = nextModel
      syncSelectionForModel()
      refreshTimeline()
      rootEl.dataset.asOf = new Date(replay ? viewAsOf : nowMs).toISOString()
      remember(); chrome(); schedule()
    }

    // ---------- 时间轴 ----------
    function localStart(dateStr) {
      var p = String(dateStr || '').split('-').map(Number)
      if (p.length < 3 || !p[0] || !p[1] || !p[2]) return null
      var d = new Date(p[0], p[1] - 1, p[2], 0, 0, 0, 0)
      return Number.isFinite(d.getTime()) ? d.getTime() : null
    }
    function localEnd(dateStr) {
      var s = localStart(dateStr); if (s == null) return null
      var p = String(dateStr).split('-').map(Number)
      var d = new Date(p[0], p[1] - 1, p[2], 23, 59, 59, 999)
      return d.getTime()
    }
    function computeRange() {
      if (timelineRange === 'today') { var d = new Date(nowMs); return [new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime(), nowMs] }
      if (timelineRange === '7d') return [nowMs - 7 * DAY, nowMs]
      if (timelineRange === '30d') return [nowMs - 30 * DAY, nowMs]
      if (timelineRange === '90d') return [nowMs - 90 * DAY, nowMs]
      if (timelineRange === 'custom') {
        var f = localStart(customFrom), t = localEnd(customTo)
        if (f == null) f = nowMs - 30 * DAY
        if (t == null) t = nowMs
        if (t < f) { var tmp = f; f = t; t = tmp }
        return [f, t]
      }
      var min = nowMs
      timelineEvents.forEach(function (e) { if (e.at < min) min = e.at })
      ;(data.entries || []).forEach(function (e) {
        if (!inSpace(e, data)) return
        if (!['active', 'deprecated', 'archived'].includes(e.status) && !e.everActive) return
        var s = entryStart(e); if (Number.isFinite(s) && s < min) min = s
      })
      if (!Number.isFinite(min) || min > nowMs) min = nowMs
      return [min, nowMs]
    }
    function refreshTimeline() {
      var r = computeRange(); rangeFrom = r[0]; rangeTo = r[1]
      visibleEvents = timelineEvents.filter(function (e) { return e.at >= rangeFrom && e.at <= rangeTo })
      // 摘要始终对应真实“最近 7 天”，不受范围下拉影响；若宿主传入 digest/summary 则优先展示。
      var digest = null
      if (typeof data.digest === 'string' && data.digest.trim()) digest = { text: data.digest.trim() }
      else if (data.digest && typeof data.digest.text === 'string' && data.digest.text.trim()) digest = { text: data.digest.text.trim() }
      else if (typeof data.summary === 'string' && data.summary.trim()) digest = { text: data.summary.trim() }
      else if (data.summary && typeof data.summary.text === 'string' && data.summary.text.trim()) digest = { text: data.summary.text.trim() }
      if (!digest) digest = summarizeEvents(timelineEvents, nowMs)
      digestEl.textContent = digest.text
      digestEl.title = digest.text
      if (rangeSelect) rangeSelect.value = timelineRange
      customBox.hidden = timelineRange !== 'custom'
      var noEvents = timelineEvents.length === 0
      timelineEl.classList.toggle('zg-tl-empty', noEvents)
      if (noEvents) digestEl.textContent = '暂无事件记录'
      // 范围切换时回到“现在”视图（除非外部 setTimeline 指定 asOf 后再应用）
      if (!replay) viewAsOf = nowMs
      if (viewAsOf < rangeFrom) viewAsOf = rangeFrom
      if (viewAsOf > rangeTo) viewAsOf = rangeTo
      slider.min = String(Math.round(rangeFrom)); slider.max = String(Math.round(rangeTo)); slider.step = '1'
      slider.value = String(Math.round(clamp(viewAsOf, rangeFrom, rangeTo)))
      slider.disabled = noEvents || rangeTo <= rangeFrom
      playBtn.disabled = noEvents || visibleEvents.length === 0
      timelineBody.hidden = timelineCollapsed
      timelineToggle.setAttribute('aria-expanded', String(!timelineCollapsed))
      timelineToggle.textContent = (timelineCollapsed ? '▸' : '▾') + ' 知识生长时间轴'
      speedBtn.textContent = speed + '×'
      playBtn.textContent = playing ? '⏸ 暂停' : '▶ 播放'
      playBtn.setAttribute('aria-pressed', String(playing))
      customBox.hidden = timelineRange !== 'custom'
      var eventsHtml = ''
      if (noEvents) eventsHtml = '<span class="zg-tl-emptytext">暂无事件记录，无法回放。时间轴只展示真实事件、时间戳与版本记录。</span>'
      else if (!visibleEvents.length) eventsHtml = '<span class="zg-tl-emptytext">该时间范围内没有事件。</span>'
      else {
        eventsHtml = visibleEvents.slice(-160).map(function (ev) {
          return '<button class="zg-tl-event" data-z="event" data-id="' + esc(ev.id) + '" data-at="' + ev.at + '" title="' + esc(ev.title + (ev.summary ? '：' + ev.summary : '')) + '"><time>' + esc(dayDate(ev.at)) + '</time><span class="zg-tl-kind">' + esc(eventKindLabel(ev.kind)) + '</span><b>' + esc(trimText(ev.title, 30)) + '</b>' + (ev.system ? '<small>' + esc(ev.system) + '</small>' : '') + '</button>'
        }).join('')
      }
      eventsEl.innerHTML = eventsHtml
      syncTimelineProgress()
    }
    function eventKindLabel(kind) {
      var k = String(kind || '').toLowerCase()
      if (/conflict/.test(k)) return '冲突'
      if (/supersed|replace|retire|archiv/.test(k)) return '替代'
      if (/relation/.test(k)) return '关系'
      if (/system|structure|cluster/.test(k)) return '结构'
      if (/update|refin|revise/.test(k)) return '更新'
      if (/add|creat|new/.test(k)) return '新增'
      if (/restore|rollback/.test(k)) return '恢复'
      return '变化'
    }
    function syncTimelineProgress() {
      if (!slider || disposed) return
      var at = replay ? viewAsOf : nowMs
      slider.value = String(Math.round(clamp(at, rangeFrom, rangeTo)))
      dateLabel.textContent = replay ? '回放 · ' + fmtDateTime(at) : '当前 · ' + fmtDateTime(nowMs)
      var cls = 'zg-tl-event'
      var b = eventsEl.querySelectorAll('.zg-tl-event')
      for (var i = 0; i < b.length; i++) {
        var t = Number(b[i].dataset.at)
        b[i].classList.toggle('is-following', replay && t > at)
        b[i].classList.toggle('is-past', replay && t <= at)
        b[i].classList.toggle('is-active', Math.abs(t - at) < 60000)
      }
      timelineEl.classList.toggle('is-playing', playing)
      timelineEl.classList.toggle('is-replaying', replay)
      playBtn.textContent = playing ? '⏸ 暂停' : '▶ 播放'
      playBtn.setAttribute('aria-pressed', String(playing))
      speedBtn.textContent = speed + '×'
    }
    function setTime(newAsOf, shouldReplay, stopPlay) {
      if (stopPlay) playing = false
      var clamped = clamp(newAsOf, rangeFrom, rangeTo)
      var nextReplay = Boolean(shouldReplay) && clamped < nowMs
      var changed = clamped !== viewAsOf || nextReplay !== replay
      viewAsOf = clamped; replay = nextReplay
      if (changed) applyModelAt(viewAsOf, replay)
      else { rootEl.dataset.asOf = new Date(replay ? viewAsOf : nowMs).toISOString(); rootEl.dataset.replay = replay ? '1' : '0'; schedule() }
      syncTimelineProgress()
      chrome()
    }
    function startPlay() {
      if (!visibleEvents.length || noEventsGuard()) return
      if (viewAsOf >= rangeTo - 1) { viewAsOf = rangeFrom; replay = true; applyModelAt(viewAsOf, true) }
      playing = true; playStartWall = performance.now(); playStartAsOf = viewAsOf; playSpeed = speed
      syncTimelineProgress(); chrome(); remember(); schedule()
    }
    function noEventsGuard() { return !timelineEvents.length }
    function pausePlay() { playing = false; syncTimelineProgress(); chrome(); remember(); schedule() }
    function advancePlayback(ts) {
      if (!playing) return
      var span = rangeTo - rangeFrom
      var dt = (ts - playStartWall) / 18000 * playSpeed * span
      var next = playStartAsOf + dt
      if (next >= rangeTo) { next = rangeTo; playing = false }
      viewAsOf = next; replay = next < nowMs
      applyModelAt(viewAsOf, replay)
      syncTimelineProgress()
      if (!playing) { remember(); chrome() }
    }
    function stepEvent(dir) {
      if (!visibleEvents.length) return
      var at = replay ? viewAsOf : nowMs
      var ev = null
      if (dir < 0) {
        for (var i = visibleEvents.length - 1; i >= 0; i--) { if (visibleEvents[i].at < at - 500) { ev = visibleEvents[i]; break } }
        if (!ev) ev = visibleEvents[0]
      } else {
        for (var j = 0; j < visibleEvents.length; j++) { if (visibleEvents[j].at > at + 500) { ev = visibleEvents[j]; break } }
        if (!ev) ev = visibleEvents[visibleEvents.length - 1]
      }
      if (ev) setTime(ev.at, true, true)
    }
    function setTimeline(opts) {
      if (disposed) return false
      opts = opts || {}
      if (opts.range && ['today', '7d', '30d', '90d', 'all', 'custom'].includes(opts.range)) timelineRange = opts.range
      if (opts.from) customFrom = String(opts.from); if (opts.to) customTo = String(opts.to)
      if (fromInput) fromInput.value = customFrom
      if (toInput) toInput.value = customTo
      if (opts.speed && [1, 2, 4].includes(Number(opts.speed))) speed = Number(opts.speed)
      if (opts.collapsed !== undefined) timelineCollapsed = Boolean(opts.collapsed)
      refreshTimeline()
      if (opts.asOf !== undefined) {
        var a = asDate(opts.asOf)
        if (a != null) setTime(a, opts.replay !== false, true)
        if (opts.playing === true) startPlay()
        return true
      }
      if (opts.playing === true) startPlay()
      else if (opts.playing === false) pausePlay()
      if (opts.replay === false) setTime(nowMs, false, true)
      else if (opts.asOf === undefined && opts.range) setTime(rangeTo, false, true)
      remember(); chrome(); schedule(); return true
    }
    function findEvent(id) { for (var i = 0; i < timelineEvents.length; i++) if (timelineEvents[i].id === id) return timelineEvents[i]; return null }

    // ---------- 列表与提示 ----------
    function sourceBadge(s) {
      if (s.g.structureState === 'inferred') return '<span class="zg-badge zg-badge-inferred">AI 推断结构</span>'
      if (s.g.structureState === 'confirmed') return '<span class="zg-badge zg-badge-confirmed">已确认结构</span>'
      if (s.g.kind === 'collection') return '<span class="zg-badge">集合归属</span>'
      return '<span class="zg-badge">' + (s.g.domain ? '领域临时分组' : '未归类') + '</span>'
    }
    function itemHtml(s, sub) {
      return '<button class="zg-item" data-z="select" data-id="' + esc(s.e.id) + '"><span class="zg-dot" style="background:' + s.g.color + '"></span><span>' + esc(s.e.title) + '<small>' + esc(sub || (s.g.name + ' · ' + (TYPE_LABEL[s.e.type] || s.e.type || '知识'))) + '</small></span></button>'
    }
    function renderList() {
      if (!panel) return
      panel.hidden = !showList
      rootEl.classList.toggle('zg-open', showList)
      if (!showList) return
      var q = searchQuery.trim().toLowerCase()
      var html = '<div class="zg-lhead"><b>' + (q ? '搜索结果' : selected ? '记忆预览' : group ? '星团目录' : '全部星团') + '</b><button data-z="hide" aria-label="收起面板">×</button></div>'
      if (q) {
        var matches = searchMatches
        html += matches.length ? matches.slice(0, listLimit).map(function (s) { return itemHtml(s, s.g.name + ' · ' + (s.g.stateLabel || s.g.source) + ' · ' + (TYPE_LABEL[s.e.type] || s.e.type || '')) }).join('') : '<p>当前空间没有匹配的现行记忆。</p>'
        if (matches.length > listLimit) html += '<button class="zg-more" data-z="more">继续加载（已显示 ' + listLimit + ' / 共 ' + matches.length + ' 条）</button>'
      } else if (selected) {
        var s = selected, e = s.e
        html += '<button class="zg-back" data-z="members">‹ 返回星团目录</button><h3>' + esc(e.title) + '</h3>'
        html += '<div class="zg-selmeta">' + esc(TYPE_LABEL[e.type] || e.type || '知识') + ' · ' + esc(s.g.name) + ' ' + sourceBadge(s) + '</div>'
        html += '<p>' + esc(trimText(e.brief || e.summary || e.content, 180)) + '</p>'
        html += '<div class="zg-evidence">证据 ' + (Array.isArray(e.evidence) ? e.evidence.length : Number(e.evidenceCount) || 0) + ' 条' + (e.updatedAt ? ' · 更新 ' + esc(fmtDateTime(asDate(e.updatedAt))) : '') + (s.historical ? ' · 历史知识（回放）' : '') + '</div>'
        if (s.g.structureState === 'inferred') html += '<div class="zg-infer-note">AI 推断结构，可浏览与探索；尚未确认，不作为正式业务依赖。</div>'
        html += '<div class="zg-actions"><button data-z="detail">阅读全文</button><button data-z="network">二维定位</button></div>'
        var near = s.near.slice().sort(function (a, b) { return String(b.r.updatedAt || b.r.createdAt || '').localeCompare(String(a.r.updatedAt || a.r.createdAt || '')) })
        html += '<h4>已确认关系 · ' + near.length + '</h4>'
        html += near.map(function (n) { return itemHtml(n.other, (n.out ? '→ ' : '← ') + (REL_LABEL[n.r.relationType] || n.r.relationType || '关联') + ' · ' + n.other.g.name) }).join('') || '<small>还没有已确认的记忆关系。</small>'
        if (s.risk) html += '<div class="zg-risk-note">◇ 存在有效冲突信号，请核对依据。</div>'
      } else if (group) {
        html += '<button class="zg-back" data-z="all">‹ 全部星团</button>'
        html += '<div class="zg-groupnote">' + esc(group.source) + (group.stateLabel ? ' · ' + esc(group.stateLabel) : '') + ' · 共 ' + group.items.length + ' 条' + (group.historicalCount ? '（含 ' + group.historicalCount + ' 条历史）' : '') + '</div>'
        html += group.items.slice(0, listLimit).map(function (s) { return itemHtml(s) }).join('')
        if (group.items.length > listLimit) html += '<button class="zg-more" data-z="more">继续加载（已显示 ' + listLimit + ' / 共 ' + group.items.length + ' 条）</button>'
      } else {
        html += '<p>星团优先按有效知识对象归类，其次按集合、领域临时分组。每条记忆只显示一次；分组与回放不改变原库。</p>'
        html += modelNow.list.map(function (g) {
          return '<button class="zg-item" data-z="group" data-id="' + esc(g.key) + '"><span class="zg-dot" style="background:' + g.color + '"></span><span>' + esc(g.name) + '<small>' + esc(g.source) + (g.stateLabel ? ' · ' + esc(g.stateLabel) : '') + ' · ' + g.items.length + ' 条' + (g.risk ? ' · ◇ 冲突' : '') + '</small></span></button>'
        }).join('')
      }
      panel.innerHTML = html
      panel.scrollTop = 0
    }
    function chrome() {
      if (disposed) return
      var hudText
      var replayPrefix = replay ? '回放 ' + dayDate(viewAsOf) + ' · ' : ''
      if (group) {
        var sourceText = group.kind === 'node' ? (group.structureState === 'inferred' ? '知识对象 · AI 推断' : '知识对象') : group.source
        hudText = replayPrefix + sourceText + ' · ' + group.items.length + ' 条记忆' + (showInferred && countInferredForGroup(group) ? ' · 推断 ' + countInferredForGroup(group) + ' 条' : '')
      } else {
        hudText = replayPrefix + modelNow.list.length + ' 个星团  /  ' + modelNow.stars.size + ' 条' + (replay ? '当时有效' : '现行') + '记忆  /  ' + modelNow.edges.length + ' 条航线' + (showInferred ? '  ·  推断 ' + modelNow.inferredEdges.length + ' 条' : '')
      }
      hud.textContent = hudText
      var name = group ? ' / ' + group.name : ''
      nameEl.textContent = name
      footText.textContent = group ? '点星体查看 · 双击进一步聚焦 · Esc 返回上层 · Shift 拖动平移' : '拖动旋转 · 滚轮缩放 · Shift 拖动平移 · 点星团进入 · 双击深入'
      var lod = lodLevel()
      lodEl.textContent = 'LOD ' + lod.label
      rootEl.dataset.lod = lod.key
      rootEl.dataset.group = group ? group.key : ''
      rootEl.dataset.inferred = showInferred ? '1' : '0'
      rootEl.dataset.perf = lowPerf ? 'low' : 'std'
      rootEl.dataset.motion = effectiveReduceMotion() ? 'reduce' : 'full'
      rootEl.dataset.playing = playing ? '1' : '0'
      rootEl.dataset.risk = String(modelNow.stats.risk)
      rootEl.dataset.historical = String(modelNow.stats.historical)
      rootEl.dataset.replay = replay ? '1' : '0'
      rootEl.dataset.asOf = new Date(replay ? viewAsOf : nowMs).toISOString()
      rootEl.querySelector('[data-z="inferred"]').setAttribute('aria-pressed', String(showInferred))
      rootEl.querySelector('[data-z="motion"]').setAttribute('aria-pressed', String(reduceMotionPref))
      rootEl.querySelector('[data-z="perf"]').setAttribute('aria-pressed', String(lowPerf))
      rootEl.classList.toggle('zg-zb', showList)
      renderList()
    }
    function countInferredForGroup(g) {
      var ids = new Set(g.items.map(function (s) { return s.e.id }))
      return modelNow.inferredEdges.filter(function (ed) { return ids.has(ed.a.e.id) && ids.has(ed.b.e.id) }).length
    }

    // ---------- 命中/交互 ----------
    function hit(e) {
      if (!canvas) return null
      var rect = canvas.getBoundingClientRect()
      var x = e.clientX - rect.left, y = e.clientY - rect.top
      var best = null, score = Infinity
      for (var i = targets.length - 1; i >= 0; i--) {
        var t = targets[i], dx = x - t.x, dy = y - t.y
        if (t.w) { if (Math.abs(dx) <= t.w / 2 && Math.abs(dy) <= t.h / 2) return t; continue }
        var d = Math.hypot(dx, dy)
        if (d < t.r && d < score) { best = t; score = d }
      }
      return best
    }
    function pointerPos(e) {
      var rect = canvas.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }
    function magnify(f) {
      zoom = clamp(zoom * f, 0.45, 5)
      if (tip) tip.hidden = true
      schedule()
    }
    function showTip(t, e) {
      if (!tip) return
      if (!t) { tip.hidden = true; return }
      var pos = pointerPos(e)
      tip.textContent = t.s ? t.s.e.title + (t.s.historical ? ' · 历史' : t.s.recent ? ' · 近 7 天' : '') : t.g.name + ' · ' + t.g.items.length + ' 条 · ' + t.g.source + (t.g.stateLabel ? ' · ' + t.g.stateLabel : '')
      tip.hidden = false
      tip.style.left = clamp(pos.x + 12, 6, Math.max(6, width - tip.offsetWidth - 6)) + 'px'
      tip.style.top = clamp(pos.y - 48, 6, Math.max(6, height - tip.offsetHeight - 6)) + 'px'
    }
    var drag = null
    function bindEvents() {
      var moveHandler = function (e) {
        if (!drag) return
        if (e.pointerId !== drag.id) return
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y
        if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true
        if (!drag.moved) return
        if (drag.pan) {
          panX = clamp(drag.panX + dx, -width * 0.9, width * 0.9)
          panY = clamp(drag.panY + dy, -height * 0.9, height * 0.9)
        } else {
          yaw = drag.yaw + dx * 0.006
          pitch = clamp(drag.pitch + dy * 0.006, -1.35, 1.35)
        }
        hover = null; if (tip) tip.hidden = true
        schedule()
      }
      var upHandler = function (e) {
        if (!drag || drag.id !== e.pointerId) return
        var d = drag; drag = null
        if (canvas && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) { try { canvas.releasePointerCapture(e.pointerId) } catch (err) {} }
        if (canvas) canvas.style.cursor = 'grab'
        if (d.moved) { remember(); return }
        var t = hit(e)
        transitionLastHit = t || null
        if (t && t.s) change(t.s.g, t.s, null)
        else if (t && t.g) change(t.g, null, t)
        else if (selected || showList) change(group, null, null)
      }
      on(canvas, 'pointerdown', function (e) {
        if (e.button !== 0 && e.button !== 1 && e.button !== 2) return
        if (e.button === 2 || e.button === 1 || (e.button === 0 && e.shiftKey)) {
          e.preventDefault()
        }
        if (!e.isPrimary && e.button !== 2 && e.button !== 1) return
        if (canvas.focus) { try { canvas.focus({ preventScroll: true }) } catch (err) { canvas.focus() } }
        // 用户主动操作立即打断镜头过渡。
        transition = null
        try { canvas.setPointerCapture(e.pointerId) } catch (err) {}
        drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch, panX: panX, panY: panY, id: e.pointerId, moved: false, pan: e.button !== 0 || e.shiftKey, button: e.button }
        canvas.style.cursor = drag.pan ? 'move' : 'grabbing'
        if (tip) tip.hidden = true
      })
      on(canvas, 'pointermove', function (e) {
        if (drag) { moveHandler(e); return }
        var t = hit(e)
        var obj = t ? (t.s || t.g || null) : null
        if (hover !== obj) { hover = obj; schedule() }
        if (canvas) canvas.style.cursor = t ? 'pointer' : 'grab'
        showTip(t, e)
      })
      on(canvas, 'pointerup', upHandler)
      on(canvas, 'pointercancel', function () { drag = null; if (canvas) canvas.style.cursor = 'grab' })
      on(canvas, 'lostpointercapture', function () { drag = null; if (canvas) canvas.style.cursor = 'grab' })
      on(canvas, 'pointerleave', function () { if (!drag) { hover = null; if (tip) tip.hidden = true; schedule() } })
      on(canvas, 'contextmenu', function (e) { e.preventDefault() })
      on(canvas, 'dblclick', function (e) {
        e.preventDefault()
        transition = null
        var t = hit(e) || transitionLastHit
        transitionLastHit = null
        if (t && t.s) { change(t.s.g, t.s, null, true); magnify(1.25) }
        else if (t && t.g) { if (group && group.key === t.g.key) magnify(1.25); else { change(t.g, null, t); magnify(1.25) } }
        else if (group) magnify(1.25)
      })
      on(canvas, 'wheel', function (e) {
        if (e.ctrlKey || e.metaKey) return
        e.preventDefault()
        transition = null
        magnify(Math.exp(-clamp(e.deltaY, -120, 120) * 0.0022))
        remember()
      }, { passive: false })
      on(search, 'input', function () {
        searchQuery = search.value || ''
        refreshSearch()
        showList = Boolean(searchQuery.trim()) || Boolean(selected)
        listLimit = 200
        chrome(); schedule()
      })
      on(search, 'keydown', function (e) {
        if (e.key !== 'Enter' || e.isComposing) return
        var q = search.value.trim()
        if (!q) return
        if (options.onAsk && questionLike(q)) {
          e.preventDefault(); showList = false; chrome()
          try { options.onAsk(q, { source: 'galaxy' }) } catch (err) {}
          return
        }
        e.preventDefault()
        showList = true; chrome()
        var first = panel.querySelector('[data-z="select"]')
        if (first) first.click()
      })
      on(rootEl, 'click', function (e) {
        var btn = e.target.closest('[data-z]')
        if (!btn || btn.disabled) return
        var z = btn.dataset.z, id = btn.dataset.id
        if (z === 'home') { change(null, null, null); return }
        if (z === 'reset') { resetCamera(true); return }
        if (z === 'in' || z === 'out') { transition = null; magnify(z === 'in' ? 1.24 : 1 / 1.24); remember(); return }
        if (z === 'prev') { restoreSnapshot(viewStack.pop()); return }
        if (z === 'hide' || z === 'list') {
          if (z === 'list' && selected) { change(group, null, null, true); return }
          showList = z === 'list' ? !showList : false
          if (!showList) { searchQuery = ''; if (search) search.value = ''; refreshSearch() }
          chrome(); schedule(); return
        }
        if (z === 'more') { listLimit += 200; renderList(); return }
        if (z === 'all') { change(null, null, null, true); return }
        if (z === 'members') { change(group, null, null, true); return }
        if (z === 'group') { var g = findGroup(id); if (g) change(g, null, null); return }
        if (z === 'select') { var s = findStar(id); if (s) change(s.g, s, null); return }
        if (z === 'network' && selected) {
          if (typeof options.onLocate2D === 'function') { try { options.onLocate2D(selected.e.id) } catch (err) {} }
          return
        }
        if (z === 'detail' && selected) {
          showList = false; chrome()
          if (typeof options.onOpenDetail === 'function') { try { options.onOpenDetail(selected.e.id) } catch (err) {} }
          return
        }
        if (z === 'ask') {
          var query = search.value.trim()
          if (options.onAsk && query) { showList = false; chrome(); try { options.onAsk(query, { source: 'galaxy' }) } catch (err) {} }
          return
        }
        if (z === 'inferred') { showInferred = !showInferred; remember(); chrome(); schedule(); return }
        if (z === 'motion') {
          reduceMotionPref = !reduceMotionPref
          if (effectiveReduceMotion()) { transition = null; clearVisualFx() }
          rootEl.classList.toggle('zg-reduce-motion', effectiveReduceMotion()); remember(); chrome(); schedule(); return
        }
        if (z === 'perf') {
          lowPerf = !lowPerf
          rootEl.classList.toggle('zg-low-perf', lowPerf)
          sprites.clear(); layout(); renderBackdrop(); remember(); chrome(); schedule(); return
        }
        if (z === 'timeline-toggle') { timelineCollapsed = !timelineCollapsed; refreshTimeline(); remember(); schedule(); return }
        if (z === 'play') { if (playing) pausePlay(); else startPlay(); return }
        if (z === 'speed') { var ns = speed === 1 ? 2 : speed === 2 ? 4 : 1; if (playing) { advancePlayback(performance.now()); playStartWall = performance.now(); playStartAsOf = viewAsOf; playSpeed = ns } speed = ns; remember(); syncTimelineProgress(); chrome(); return }
        if (z === 'event-prev') { stepEvent(-1); return }
        if (z === 'event-next') { stepEvent(1); return }
        if (z === 'timeline-now') { playing = false; setTime(nowMs, false, true); remember(); return }
        if (z === 'event') { var ev = findEvent(id); if (ev) { setTime(ev.at, true, true); remember() } return }
        if (z === 'apply-custom') {
          customFrom = fromInput.value || customFrom; customTo = toInput.value || customTo
          timelineRange = 'custom'; refreshTimeline(); setTime(nowMs, false, true); remember(); chrome(); schedule(); return
        }
      })
      on(rangeSelect, 'change', function () {
        timelineRange = rangeSelect.value
        playing = false; transition = null
        refreshTimeline(); setTime(nowMs, false, true); remember(); chrome(); schedule()
      })
      on(slider, 'input', function () {
        var t = Number(slider.value)
        if (!Number.isFinite(t)) return
        playing = false
        setTime(t, true, true)
      })
      on(slider, 'change', function () { remember() })
      on(rootEl, 'keydown', function (e) {
        if (e.key === 'Escape') {
          if (back()) { e.preventDefault(); e.stopPropagation() }
        } else if (e.target === canvas && (e.key === '+' || e.key === '=')) { e.preventDefault(); magnify(1.24); remember() }
        else if (e.target === canvas && (e.key === '-' || e.key === '_')) { e.preventDefault(); magnify(1 / 1.24); remember() }
        else if (e.target === canvas && (e.key === '0' || e.key.toLowerCase() === 'h')) { e.preventDefault(); change(null, null, null); }
      })
      on(document, 'visibilitychange', function () {
        hidden = document.visibilityState === 'hidden'
        if (hidden) { if (frame) { cancelAnimationFrame(frame); frame = 0 } }
        else { schedule() }
      })
      if (motionMedia && motionMedia.addEventListener) on(motionMedia, 'change', function () {
        rootEl.classList.toggle('zg-reduce-motion', effectiveReduceMotion())
        if (effectiveReduceMotion()) clearVisualFx()
        schedule()
      })
    }
    function questionLike(q) {
      var s = String(q || '').trim()
      if (!s) return false
      if (/[?？]$/.test(s)) return true
      if (/^(如果|假如|哪些|哪几个|哪个|为什么|为何|怎么|如何|是否|有没有|能不能|会不会|请问|当初|最近|现在|哪些系统|这个系统)/.test(s)) return true
      return /(会影响|影响了|影响什么|不一致|过期|被否决|类似|变化|依赖|设计|怎么设计|为什么这么)/.test(s)
    }
    function clearVisualFx() {
      fx.growAt.clear(); fx.pulseAt.clear(); fx.edgeAt.clear(); fx.riskAt.clear(); fx.groupFrom.clear(); fx.mergeAt.clear()
    }

    // ---------- 绘制 ----------
    function lodLevel() {
      if (zoom < 0.72) return { key: 'far', label: '极远', index: 0 }
      if (zoom < 1.2) return { key: 'mid', label: '远景', index: 1 }
      if (zoom < 1.85) return { key: 'near', label: '中/近景', index: 2 }
      return { key: 'focus', label: '近景/聚焦', index: 3 }
    }
    function sampleItems(g, cap, q) {
      if (g.items.length <= cap) return g.items
      var chosen = new Set()
      var out = []
      function add(s) { if (s && !chosen.has(s) && out.length < cap) { chosen.add(s); out.push(s) } }
      if (selected) add(selected)
      if (hover) add(hover)
      g.items.forEach(function (s) {
        if (highlightIds.has(s.e.id) || fx.growAt.has(s.e.id) || fx.pulseAt.has(s.e.id) || s.risk) add(s)
      })
      if (q) {
        var hitCount = 0
        for (var qi = 0; qi < searchMatches.length && hitCount < Math.min(60, Math.floor(cap * 0.4)); qi++) {
          if (searchMatches[qi].g === g) { add(searchMatches[qi]); hitCount += 1 }
        }
      }
      // 先放关键星体，再均匀采样其余星体作为代表；真实数量仍显示在 HUD 与目录中。
      var remain = cap - out.length
      if (remain > 0) {
        for (var k = 0; k < remain; k++) {
          var idx = Math.floor((k + 0.5) * g.items.length / remain)
          add(g.items[Math.min(g.items.length - 1, idx)])
        }
        // 采样碰撞时补足
        var cursor = 0
        while (out.length < cap && cursor < g.items.length) { add(g.items[cursor]); cursor += Math.max(1, Math.floor(g.items.length / cap)) }
      }
      return out
    }
    function edgeScreenPath(a, b) {
      return { cx: (a.x + b.x) / 2 - (a.y - b.y) * 0.13, cy: (a.y + b.y) / 2 + (a.x - b.x) * 0.13 }
    }
    function bezier(a, b, ctrl, t) {
      var u = 1 - t
      return { x: u * u * a.x + 2 * u * t * ctrl.cx + t * t * b.x, y: u * u * a.y + 2 * u * t * ctrl.cy + t * t * b.y }
    }
    function paint(ts) {
      if (disposed || !ctx || !width || !height) return false
      var startPaint = performance.now()
      ts = ts == null ? startPaint : ts
      targets = []
      var morph = false
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'
      var shift = -yaw * width * 0.045 - panX * 0.014
      ctx.scale(ratio, ratio)
      drawLayer(bgFar, shift * 0.35)
      drawLayer(bgMid, shift * 1.15)
      // 轻量暗角只做一次渐变填充（低性能模式省略）。
      if (!lowPerf) {
        var vg = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.35, width / 2, height / 2, Math.max(width, height) * 0.72)
        vg.addColorStop(0, 'rgba(4,9,22,0)'); vg.addColorStop(1, 'rgba(2,5,14,.42)')
        ctx.fillStyle = vg; ctx.fillRect(0, 0, width, height)
      }
      var visible = group ? [group] : modelNow.list
      var q = searchQuery.trim().toLowerCase()
      var lod = lodLevel()
      var points = []
      var coords = new Map()
      var labels = []
      clusterScreen.clear()
      // 1) 星团 + 星体投影
      for (var vi = 0; vi < visible.length; vi++) {
        var g = visible[vi]
        var gl = groupLayout.get(g.key) || { pos: [0, 0, 0], size: 40 }
        var targetP = group ? { x: width / 2 + panX, y: height / 2 - 8 + panY, z: 0, f: zoom } : project(gl.pos[0], gl.pos[1], gl.pos[2])
        var p = { x: targetP.x, y: targetP.y, f: targetP.f, z: targetP.z }
        var mag = 1
        var size = group ? Math.min(sx, sy) * 1.48 * zoom : gl.size * p.f
        if (transition && group && g.key === transition.groupKey) {
          var tp = clamp((ts - transition.start) / transition.duration, 0, 1)
          var te = easeInOut(tp)
          p.x = lerp(transition.from.x, targetP.x, te); p.y = lerp(transition.from.y, targetP.y, te)
          mag = lerp(0.14, 1, te)
          size = size * mag
          if (tp < 1) morph = true
          else transition = null
        }
        var form = fx.groupFrom.get(g.key)
        if (form) {
          var fp = clamp((ts - form.at) / 1100, 0, 1), fe = easeInOut(fp)
          p.x = lerp(form.x, p.x, fe); p.y = lerp(form.y, p.y, fe)
          size = lerp(form.size, size, fe)
          if (fp >= 1) fx.groupFrom.delete(g.key); else morph = true
        }
        clusterScreen.set(g.key, { x: p.x, y: p.y, size: size, f: p.f })
        if (!group) {
          var cr = clamp(size * 0.77, 16, lowPerf ? 68 : 82)
          targets.push({ x: p.x, y: p.y, r: cr, g: g })
          var counted = lod.index >= 1
          labels.push({ x: p.x, y: p.y + size * 0.57 + 9, text: trimText(g.name, width < 500 ? 12 : 17) + (counted ? '  ' + g.items.length : ''), g: g, rank: 1000 + size * 10 + (groupHighlighted(g) ? 500 : 0) + (lod.index === 0 ? 0 : 100) })
        }
        var dimGroup = q && !g.items.some(function (s) { return s.hay.indexOf(q) >= 0 })
        if (p.x + size * 1.9 >= -20 && p.x - size * 1.9 <= width + 20 && p.y + size * 1.9 >= -20 && p.y - size * 1.9 <= height + 20) {
          ctx.globalAlpha = group ? 0.42 : (dimGroup ? 0.28 : 0.96)
          var spr = sprite(g)
          if (groupHighlighted(g)) {
            ctx.save()
            var aura = size * 2.25
            var ag = ctx.createRadialGradient(p.x, p.y, size * 0.55, p.x, p.y, aura)
            ag.addColorStop(0, 'rgba(143,236,255,0)'); ag.addColorStop(0.62, 'rgba(143,236,255,.16)'); ag.addColorStop(0.82, 'rgba(213,250,255,.26)'); ag.addColorStop(1, 'rgba(143,236,255,0)')
            ctx.fillStyle = ag; ctx.fillRect(p.x - aura, p.y - aura, aura * 2, aura * 2)
            ctx.restore()
          }
          ctx.drawImage(spr, p.x - size * 1.9, p.y - size * 1.9, size * 3.8, size * 3.8)
          ctx.globalAlpha = 1
        }
        var cap = group ? (lowPerf ? 220 : 900) : Math.max(2, Math.floor((lowPerf ? 170 : 560) / Math.max(1, visible.length)))
        var sampled = sampleItems(g, cap, q)
        for (var si = 0; si < sampled.length; si++) {
          var s = sampled[si], local = s.pos
          var pt
          if (group) {
            pt = project(local[0] * sx * mag, local[1] * sy * mag, local[2] * sy * mag)
            pt.x += p.x - (width / 2 + panX); pt.y += p.y - (height / 2 - 8 + panY)
          } else {
            pt = project(gl.pos[0] + local[0] * gl.size * 0.74, gl.pos[1] + local[1] * gl.size * 0.57, gl.pos[2] + local[2] * gl.size)
          }
          var dot = { x: pt.x, y: pt.y, z: pt.z, f: pt.f, s: s }
          coords.set(s, dot); points.push(dot)
        }
      }
      // 2) 航线（只画两端都已绘制/采样的边；不绘制推测性影响）
      var allEdges = modelNow.edges.concat(showInferred ? modelNow.inferredEdges : [])
      var drawableEdges = []
      for (var edi = 0; edi < allEdges.length; edi++) {
        var ed = allEdges[edi]
        if (!coords.has(ed.a) || !coords.has(ed.b)) continue
        var priority = (fx.edgeAt.has(ed.id) ? 1000 : 0) + (ed.risk ? 300 : 0) + ((highlightIds.has(ed.a.e.id) && highlightIds.has(ed.b.e.id)) ? 200 : 0) + ((selected === ed.a || selected === ed.b) ? 120 : 0)
        drawableEdges.push({ ed: ed, priority: priority })
      }
      drawableEdges.sort(function (a, b) { return b.priority - a.priority })
      var edgeCap = lowPerf ? 650 : 1900
      var edgeSlice = drawableEdges.slice(0, edgeCap)
      for (var eix = 0; eix < edgeSlice.length; eix++) {
        var edge = edgeSlice[eix].ed, a = coords.get(edge.a), b = coords.get(edge.b)
        var ctrl = edgeScreenPath(a, b)
        var hot = selected && (edge.a === selected || edge.b === selected)
        ctx.save()
        ctx.lineWidth = edge.inferred ? 1.05 : 1.2
        if (edge.inferred) {
          ctx.setLineDash([5, 5]); ctx.strokeStyle = edge.risk ? '#ffb184' : '#c3b2ff'
          ctx.globalAlpha = hot ? 0.78 : 0.44
        } else {
          ctx.setLineDash([]); ctx.strokeStyle = edge.risk ? '#ff9c7a' : '#a7dbff'
          ctx.globalAlpha = selected && !hot ? 0.18 : 0.7
        }
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(ctrl.cx, ctrl.cy, b.x, b.y); ctx.stroke()
        ctx.setLineDash([])
        var ea = fx.edgeAt.get(edge.id)
        if (ea != null && !effectiveReduceMotion()) {
          var et = (ts - ea) / 950
          if (et < 1) {
            morph = true
            var flow = bezier(a, b, ctrl, clamp(et, 0, 1))
            ctx.globalAlpha = (1 - et) * 0.95; ctx.fillStyle = edge.risk ? '#ffd0ac' : '#e9fbff'; ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 10
            ctx.beginPath(); ctx.arc(flow.x, flow.y, 2.5 + (1 - et) * 1.5, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0
          } else fx.edgeAt.delete(edge.id)
        }
        ctx.restore()
      }
      // 3) 星体
      points.sort(function (a, b) { return a.z - b.z })
      var labelBudget = group ? (lowPerf ? 16 : 38) : (lowPerf ? 10 : 24)
      var firstLoadAge = ts - firstLoadAt
      var firstLoadFade = !effectiveReduceMotion() && firstLoadAge < 700
      if (firstLoadFade) morph = true
      for (var pi = 0; pi < points.length; pi++) {
        var point = points[pi], star = point.s, gg = star.g, x = point.x, y = point.y, f = point.f
        starScreen.set(star.e.id, { x: x, y: y, z: point.z })
        if (x < -24 || x > width + 24 || y < -24 || y > height + 24) continue
        var strong = star === selected || star === hover || (q && star.hay.indexOf(q) >= 0)
        var highlighted = highlightIds.has(star.e.id) || highlightIds.has(star.e.nodeId || '') || (star.e.nodeIds || []).some(function (id) { return highlightIds.has(id) })
        var dim = q && star.hay.indexOf(q) < 0
        var dotR = clamp((group ? 4.15 : 1.95) * Math.sqrt(Math.max(0.05, f)) * (strong ? 1.34 : 1) * (star.core ? 1.35 : 1), 1.25, 9.5)
        var alpha = star.historical ? 0.36 : (dim ? 0.17 : 1)
        if (!group && star.historical) dotR *= 0.85
        // 更新：轻微亮度脉冲；新增：由小渐亮并展开柔和光环。
        var pulseAt = fx.pulseAt.get(star.e.id)
        var pulse = 0
        if (pulseAt != null && !effectiveReduceMotion()) {
          var pp = (ts - pulseAt) / 760
          if (pp < 1) { pulse = Math.sin(Math.PI * clamp(pp, 0, 1)); morph = true } else fx.pulseAt.delete(star.e.id)
        }
        var growAt = fx.growAt.get(star.e.id)
        var grow = 1
        if (growAt != null && !effectiveReduceMotion()) {
          var gp = clamp((ts - growAt) / 900, 0, 1)
          grow = easeOut(gp); morph = morph || gp < 1
          if (gp >= 1) fx.growAt.delete(star.e.id)
          if (gp < 1) {
            ctx.save(); ctx.globalAlpha = (1 - gp) * 0.55; ctx.strokeStyle = gg.color; ctx.lineWidth = 1.2
            ctx.beginPath(); ctx.arc(x, y, dotR + 4 + gp * 12, 0, Math.PI * 2); ctx.stroke(); ctx.restore()
          }
        }
        var fade = 1
        if (firstLoadFade && star.recent24 && !effectiveReduceMotion()) fade = clamp(firstLoadAge / 700, 0.15, 1)
        dotR *= (0.72 + 0.28 * grow) * (1 + 0.25 * pulse)
        var baseColor = star.risk ? '#ffb18e' : gg.color
        ctx.save()
        ctx.globalAlpha = alpha * fade
        if (star.historical) { ctx.fillStyle = '#7f93b2' } else { ctx.fillStyle = baseColor }
        if (!lowPerf && (star.core || strong || highlighted || star.recent)) { ctx.shadowColor = baseColor; ctx.shadowBlur = star.core ? 10 : 6 }
        ctx.beginPath(); ctx.arc(x, y, Math.max(0.8, dotR), 0, Math.PI * 2); ctx.fill()
        ctx.shadowBlur = 0
        if (!star.historical) {
          ctx.fillStyle = '#f4fbff'; ctx.globalAlpha = (0.7 + 0.25 * pulse) * fade
          ctx.beginPath(); ctx.arc(x, y, Math.max(0.45, dotR * 0.54), 0, Math.PI * 2); ctx.fill()
        }
        ctx.globalAlpha = 1
        if (star.core && !star.historical && !dim) {
          var flare = dotR * (3.6 + 0.5 * pulse)
          ctx.strokeStyle = baseColor; ctx.globalAlpha = 0.36; ctx.lineWidth = 0.8
          ctx.beginPath(); ctx.moveTo(x - flare, y); ctx.lineTo(x + flare, y); ctx.moveTo(x, y - flare); ctx.lineTo(x, y + flare); ctx.stroke()
        }
        if (star.recent && !star.historical && !dim) {
          ctx.strokeStyle = gg.color; ctx.globalAlpha = 0.58 * fade; ctx.lineWidth = 1
          ctx.beginPath(); ctx.arc(x, y, dotR + 3.2, 0, Math.PI * 2); ctx.stroke()
        }
        if (star.risk) {
          var riskAt = fx.riskAt.get(star.e.id)
          var rp = riskAt != null && !effectiveReduceMotion() ? clamp((ts - riskAt) / 1400, 0, 1) : 1
          if (rp < 1) { morph = true; if (rp >= 1) fx.riskAt.delete(star.e.id) } else fx.riskAt.delete(star.e.id)
          var dd = dotR + 5.5 + Math.sin(rp * Math.PI) * 2.2
          ctx.strokeStyle = '#ff9c7a'; ctx.globalAlpha = (0.62 + 0.22 * Math.sin(rp * Math.PI * 3)) * alpha; ctx.lineWidth = 1.15
          ctx.beginPath(); ctx.moveTo(x, y - dd); ctx.lineTo(x + dd, y); ctx.lineTo(x, y + dd); ctx.lineTo(x - dd, y); ctx.closePath(); ctx.stroke()
        }
        if (highlighted) {
          ctx.strokeStyle = '#9af0ff'; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.35
          ctx.beginPath(); ctx.arc(x, y, dotR + 4.8, 0, Math.PI * 2); ctx.stroke()
        }
        if (selected === star) {
          var sp = fx.selectedPulseAt ? clamp((ts - fx.selectedPulseAt) / 380, 0, 1) : 1
          if (sp < 1) { morph = true } else fx.selectedPulseAt = 0
          ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.95; ctx.lineWidth = 1.5
          ctx.beginPath(); ctx.arc(x, y, dotR + 6 + (1 - easeOut(sp)) * 9, 0, Math.PI * 2); ctx.stroke()
        }
        ctx.restore()
        if (group) {
          targets.push({ x: x, y: y, r: Math.max(16, dotR + 11), s: star })
          var lrank = (selected === star ? 1000 : 0) + (star === hover ? 900 : 0) + (highlighted ? 700 : 0) + (star.risk ? 320 : 0) + (star.core ? 220 : 0) + (star.recent ? 90 : 0) + star.degree * 12 + (strong ? 60 : 0) + (fx.growAt.has(star.e.id) ? 150 : 0)
          var wantLabel = strong || highlighted || star.risk || star === selected || (lod.index >= 1 && !star.historical) || lod.index >= 2
          if (wantLabel) labels.push({ x: x, y: y + dotR + 15, text: trimText(star.e.title, width < 500 ? 11 : (lod.index >= 2 ? 22 : 17)), s: star, rank: lrank })
        }
      }
      if (!group && lod.index >= 3) {
        var homeLabeled = 0
        for (var hl = points.length - 1; hl >= 0 && homeLabeled < (lowPerf ? 8 : 18); hl--) {
          var hs = points[hl].s
          if (!hs || hs.historical || !coords.has(hs)) continue
          labels.push({ x: points[hl].x, y: points[hl].y + 16, text: trimText(hs.e.title, 17), s: hs, rank: (selected === hs ? 900 : 0) + (hs.core ? 200 : 0) + hs.degree * 10 + 10 })
          homeLabeled += 1
        }
      }
      // 4) 已合并星体向保留对象收拢：依据跟随保留对象，不抹除历史。
      fx.mergeAt.forEach(function (m, id) {
        var merge = typeof m === 'number' ? null : m
        if (!merge) { fx.mergeAt.delete(id); return }
        var age = (ts - merge.at) / 850
        if (age >= 1 || effectiveReduceMotion()) { fx.mergeAt.delete(id); return }
        morph = true
        var targetDot = starScreen.get(merge.targetId)
        if (!targetDot) return
        // 起点取旧星体上一次真实屏幕位置（starScreen 在本次绘制中没有清除被合并项）；没有则不做动画。
        var oldFrom = starScreen.get(merge.fromId)
        if (!oldFrom) return
        var e2 = easeInOut(age)
        var gx = lerp(oldFrom.x, targetDot.x, e2), gy = lerp(oldFrom.y, targetDot.y, e2)
        ctx.save(); ctx.globalAlpha = (1 - age) * 0.75; ctx.fillStyle = '#b9c9e8'; ctx.strokeStyle = '#b9c9e8'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(gx, gy, 3.2 * (1 - age * 0.5), 0, Math.PI * 2); ctx.fill()
        ctx.globalAlpha = (1 - age) * 0.35; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(targetDot.x, targetDot.y); ctx.stroke()
        ctx.restore()
      })
      // 5) 前景装饰粒子（仅视差，不产生命中目标，不伪装知识星体）
      ctx.save(); ctx.globalAlpha = 0.72
      drawLayer(bgNear, (-yaw * width * 0.11 - panX * 0.08))
      ctx.restore()
      // 6) 标签：固定 12px 屏幕字号，水平面向用户，碰撞避让、视野裁剪。
      ctx.font = '500 12px "Microsoft YaHei", "PingFang SC", sans-serif'
      ctx.textBaseline = 'middle'; ctx.textAlign = 'center'
      labels.sort(function (a, b) { return (b.rank || 0) - (a.rank || 0) })
      var taken = []
      var shownLabel = 0
      var maxLabels = group ? (lowPerf ? 10 : 42) : (lowPerf ? 12 : 32)
      for (var li = 0; li < labels.length && shownLabel < maxLabels; li++) {
        var l = labels[li]
        var lw = ctx.measureText(l.text).width + 16, lh = 23
        var lx = clamp(l.x, lw / 2 + 4, width - lw / 2 - 4), ly = l.y
        if (l.x < -10 || l.x > width + 10 || ly < 30 || ly > height - lh / 2 - 6) continue
        if (lx - lw / 2 < 140 && ly > height - 66) continue
        if (taken.some(function (b) { return Math.abs(b.x - lx) < (b.w + lw) / 2 + 4 && Math.abs(b.y - ly) < lh + 4 })) continue
        var active = l.s ? (l.s === hover || l.s === selected) : (l.g === hover || l.g === group)
        var lalpha = l.s && l.s.historical ? 0.55 : 1
        ctx.globalAlpha = lalpha
        ctx.fillStyle = active ? '#28436c' : 'rgba(8,16,35,.86)'
        ctx.strokeStyle = active ? '#9bdcff' : 'rgba(140,181,251,.24)'
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(lx - lw / 2, ly - lh / 2, lw, lh, 7) : ctx.rect(lx - lw / 2, ly - lh / 2, lw, lh); ctx.fill(); ctx.stroke()
        ctx.fillStyle = active ? '#ffffff' : '#dce9ff'; ctx.fillText(l.text, lx, ly + 0.5)
        ctx.globalAlpha = 1
        taken.push({ x: lx, y: ly, w: lw, h: lh }); shownLabel += 1
        targets.push({ x: lx, y: ly, w: lw, h: lh, s: l.s, g: l.g })
      }
      // 清掉被合并/移除星体的旧屏幕位置，避免长期累积。
      Array.from(starScreen.keys()).forEach(function (id) { if (!modelNow.stars.has(id)) starScreen.delete(id) })
      stats.paintCount += 1; stats.lastPaintMs = performance.now() - startPaint
      if (!selected) fx.selectedPulseAt = 0
      if (stats.lastPaintMs > stats.maxPaintMs) stats.maxPaintMs = stats.lastPaintMs
      stats.lastRendered = points.length
      stats.lastTotal = modelNow.stars.size
      rootEl.dataset.rendered = String(points.length)
      rootEl.dataset.total = String(modelNow.stars.size)
      return morph || fx.edgeAt.size > 0 || fx.riskAt.size > 0 || fx.groupFrom.size > 0 || fx.mergeAt.size > 0 || fx.growAt.size > 0 || fx.pulseAt.size > 0 || fx.selectedPulseAt > 0
    }

    function hasTimedFx() {
      return transition != null || fx.growAt.size > 0 || fx.pulseAt.size > 0 || fx.edgeAt.size > 0 || fx.riskAt.size > 0 || fx.groupFrom.size > 0 || fx.mergeAt.size > 0 || fx.selectedPulseAt > 0 || (!effectiveReduceMotion() && performance.now() - firstLoadAt < 700)
    }
    function schedule() {
      if (disposed || hidden || frame || !ctx) return
      frame = requestAnimationFrame(loop)
    }
    function loop(ts) {
      frame = 0
      if (disposed || hidden) return
      if (playing) advancePlayback(performance.now())
      var more = paint(ts)
      if ((more || playing) && !disposed && !hidden) schedule()
    }
    function resize() {
      if (!canvas || disposed) return
      var newW = canvas.clientWidth, newH = canvas.clientHeight
      if (!newW || !newH) return
      width = newW; height = newH
      ratio = Math.min(lowPerf ? 1 : 2, global.devicePixelRatio || 1)
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio)
      layout(); renderBackdrop(); chrome(); schedule()
    }

    // ---------- 生命周期 ----------
    refreshTimeline()
    chrome()
    bindEvents()
    var observer = new ResizeObserver(function () { resize() })
    observer.observe(canvas)
    resize()

    function dispose() {
      if (disposed) return
      disposed = true; playing = false; transition = null
      if (frame) { cancelAnimationFrame(frame); frame = 0 }
      if (listTimer) { clearTimeout(listTimer); listTimer = 0 }
      listeners.forEach(function (l) { try { l.el.removeEventListener(l.type, l.fn, l.opt) } catch (e) {} })
      listeners = []
      try { observer.disconnect() } catch (e) {}
      if (canvas) { try { canvas.width = 0; canvas.height = 0 } catch (e) {} }
      if (bgFar) { bgFar.width = 0; bgFar.height = 0 }
      if (bgMid) { bgMid.width = 0; bgMid.height = 0 }
      if (bgNear) { bgNear.width = 0; bgNear.height = 0 }
      sprites.clear(); targets = []; starScreen.clear(); clusterScreen.clear(); modelCache.clear()
      rootEl.innerHTML = ''
      canvas = null; ctx = null; tip = null; panel = null; search = null; stage = null
    }

    return {
      kind: 'main',
      update: update,
      back: back,
      focus: focus,
      setTimeline: setTimeline,
      highlight: highlight,
      dispose: dispose,
      getStats: function () {
        return {
          kind: 'main', spaceId: data.spaceId || '', stars: modelNow.stars.size, groups: modelNow.list.length,
          confirmedEdges: modelNow.edges.length, inferredEdges: modelNow.inferredEdges.length,
          rendered: stats.lastRendered, total: stats.lastTotal || modelNow.stars.size, paintCount: stats.paintCount,
          lastPaintMs: Math.round(stats.lastPaintMs * 100) / 100, maxPaintMs: Math.round(stats.maxPaintMs * 100) / 100,
          playing: playing, frameActive: Boolean(frame), disposed: disposed, asOf: new Date(replay ? viewAsOf : nowMs).toISOString(),
          replay: replay, lowPerf: lowPerf, reduceMotion: effectiveReduceMotion(), lod: lodLevel().key,
          effects: { transition: Boolean(transition), grow: fx.growAt.size, pulse: fx.pulseAt.size, edge: fx.edgeAt.size, risk: fx.riskAt.size, group: fx.groupFrom.size, merge: fx.mergeAt.size, selectedPulse: fx.selectedPulseAt }
        }
      }
    }
  }

  global.ZhiweiGalaxy = {
    version: '3.1.0',
    model: model,
    mount: mount,
    summarize: summarizeEvents
  }
})(typeof window !== 'undefined' ? window : this)
