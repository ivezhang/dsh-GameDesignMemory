/* 知微 3.0 工作台 — 无构建、无框架。所有内容只来自当前 spaceId 的 v3.workbench.state。 */
(function () {
  'use strict'
  var API = '/design-memory/api'
  var LS_PREFS = 'zhiwei.wb.v1.'
  var LS_RECENTS = 'zhiwei.wb.recents'
  var LS_VIEWS = 'zhiwei.wb.views.'

  var PAGES = {
    brain: { label: '项目大脑', group: '工作空间', num: '01' },
    map: { label: '知识地图', group: '工作空间', num: '02' },
    lib: { label: '记忆库', group: '工作空间', num: '03' },
    work: { label: '工作进度', group: '工作空间', num: '04' },
    triage: { label: '分诊台', group: '管理中心', num: '05' },
    learn: { label: '学习中心', group: '管理中心', num: '06' },
    recent: { label: '最近访问', group: '我的' },
    fav: { label: '我的收藏', group: '我的' },
    settings: { label: '设置', group: '我的' },
    detail: { label: '详情展开', group: '当前阅读' }
  }
  var TYPE_LABEL = { rule: '规则', decision: '设计决策', metric: '数值口径', process: '流程', convention: '约定', retro: '复盘', reference: '参考', proposal: '方案', assumption: '假设', question: '问题', context: '背景', habit: '习惯', task: '任务', config: '配置' }
  var STATUS_LABEL = { active: '已生效', inbox: '收件箱', pending: '候选', review: '待审核', draft: '草稿', archived: '已归档', deprecated: '已废弃', rejected: '已拒绝', accepted: '已接受', suggested: 'AI 建议', confirmed: '已确认', inferred: 'AI 推断', merged: '已合并', open: '进行中', waiting: '待继续', paused: '已暂停', verify: '待验证', done: '已完成', abandoned: '已放弃', queued: '排队中', running: '学习进行中', paused_budget: '预算暂停', failed: '学习失败', completed: '已完成', ready: '已分析', missing: '来源缺失', error: '失败' }
  var KIND_LABEL = { project: '项目空间', plugin_dev: '插件开发', private: '私人空间', global: '通用空间', temp: '临时空间' }
  var PROTECT_LABEL = { normal: '普通', confirmed: '已确认', protected: '固有约定' }
  var REL_LABEL = { references: '参考', refines: '细化', depends_on: '依赖', derived_from: '来源', conflicts_with: '冲突', supersedes: '替代', affects: '影响', part_of: '属于', related_to: '相关', extends: '扩展', implements: '实现', uses: '使用', produces: '产出', requires: '需要' }
  var SOURCE_LABEL = { manual: '手动', ai: 'AI 整理', file: '文件学习', conversation: '对话', import: '导入', legacy: '经典数据', passive: '被动学习' }
  var MAP_MODES = [
    { id: 'browse', label: '浏览', hint: '项目全景与结构大纲', subs: [['panorama', '项目全景'], ['outline', '结构大纲']] },
    { id: 'explore', label: '探索', hint: '3D 星系与二维关系网络', subs: [['galaxy', '3D 星系'], ['network', '二维关系网络']] },
    { id: 'analyze', label: '分析', hint: '影响分析、知识覆盖、历史演化与发现', subs: [['impact', '影响分析'], ['coverage', '知识覆盖'], ['history', '历史演化']] }
  ]
  var MAP_TABS = MAP_MODES.reduce(function (all, m) { return all.concat(m.subs) }, [])
  var MAP_MODE_OF = {}
  MAP_MODES.forEach(function (m) { m.subs.forEach(function (s) { MAP_MODE_OF[s[0]] = m.id }) })
  var MAP_TAB_HINT = {
    galaxy: '按星团探索当前空间的现行记忆，只有已确认关系会形成航线',
    panorama: '项目由哪些知识对象构成？各挂了多少现行记忆？缺什么？',
    outline: '完整的知识对象层级与未归属记忆清单',
    network: '谁和谁有已确认关系？AI 建议关系默认不显示',
    impact: '改这条知识会波及什么？只沿已确认关系计算',
    coverage: '哪些主题有知识、哪些没有？',
    history: '这些知识是怎么变的？'
  }
  var LEARN_TABS = [['overview', '学习概览'], ['sources', '学习来源'], ['tasks', '学习任务'], ['records', '学习记录'], ['maintenance', '知识维护'], ['recalls', '召回分析']]
  var LEARN_MODE_META = [
    ['quick', '快速学习', '项目文档、目录结构与主要配置定义；不扫描 Lua / C# 代码。'],
    ['standard', '标准学习 · 默认', '核心系统代码、配置与设计说明；适合首次绑定项目时使用。'],
    ['deep', '深度学习', '在完整授权范围内学习全部支持资料并保留增量历史；范围更大、耗时更长。']
  ]
  var ICONS = {
    brain: '<path d="M9.5 4.5a3 3 0 0 0-3 3 2.6 2.6 0 0 0-1.6 4.6A2.8 2.8 0 0 0 7 17.3a2.7 2.7 0 0 0 5.2.5V5.8a2 2 0 0 0-2.7-1.3Z"/><path d="M14.5 4.5a3 3 0 0 1 3 3 2.6 2.6 0 0 1 1.6 4.6 2.8 2.8 0 0 1-2.1 5.2 2.7 2.7 0 0 1-5.2.5V5.8a2 2 0 0 1 2.7-1.3Z"/><path d="M8 9.5h2M14 9.5h2M8.5 14h1.8M13.7 14h1.8"/>',
    map: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M7 6h10M6.2 7.8l4.3 8.4M17.8 7.8l-4.3 8.4"/>',
    library: '<path d="M5 4.5h4v15H5zM10.5 4.5h4v15h-4zM16 5l3-.7 2.5 14.3-3 .6z"/>',
    work: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16M8 14h3M8 17h6"/>',
    triage: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h8M16 18h4"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="14" cy="18" r="2"/>',
    learn: '<path d="M3.5 6.5 12 3l8.5 3.5L12 10z"/><path d="M6.5 8.2v5.3c0 2 2.5 3.5 5.5 3.5s5.5-1.5 5.5-3.5V8.2M20.5 6.5v6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    star: '<path d="m12 3.5 2.7 5.5 6 .9-4.4 4.3 1.1 6.1L12 17.4l-5.4 2.9 1.1-6.1L3.3 9.9l6-.9z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
    more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
    locate: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    arrow: '<path d="m9 6 6 6-6 6"/>',
    back: '<path d="m14 6-6 6 6 6"/>',
    check: '<path d="m5 12 4.5 4.5L19 7"/>',
    spark: '<path d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.7-3M4 5v4h4M4 13a8 8 0 0 0 14.7 3M20 19v-4h-4"/>',
    folder: '<path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    file: '<path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 15.5h6"/>',
    pin: '<path d="m9 3 6 0-1 6 3 3v2H7v-2l3-3zM12 14v7"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    undo: '<path d="M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12h-2"/>'
  }

  function icon(name, size) {
    var body = ICONS[name] || ICONS.file
    return '<svg class="ico" width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>'
  }
  function brandLogoSvg() {
    // 与 DSH 侧栏「知微」缩略图同一套节点三角标：三个节点 = 记忆、对象、认知互连。
    return '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.2" cy="6.6" r="2.4"/><circle cx="17.8" cy="8.2" r="2.4"/><circle cx="12" cy="17.6" r="2.4"/><path d="M8.4 7.1l7 .8"/><path d="M7.2 8.8l3.4 6.6"/><path d="M16.6 10.2l-3.2 5.2"/></svg>'
  }
  function esc(value) {
    return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] })
  }
  function trimText(value, max) { var s = String(value || '').replace(/\s+/g, ' ').trim(); return s.length > max ? s.slice(0, max - 1) + '…' : s }
  function fmt(value) {
    if (!value) return '—'
    var d = new Date(value)
    if (isNaN(d.getTime())) return String(value)
    var p = function (n) { return String(n).padStart(2, '0') }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  }
  function fmtDay(value) {
    if (!value) return '—'
    var d = new Date(value)
    if (isNaN(d.getTime())) return String(value)
    var p = function (n) { return String(n).padStart(2, '0') }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
  }
  function ago(value) {
    var d = new Date(value || 0).getTime()
    if (!d) return '—'
    var diff = Date.now() - d
    if (diff < 60000) return '刚刚'
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前'
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前'
    if (diff < 86400000 * 30) return Math.floor(diff / 86400000) + ' 天前'
    return fmtDay(value)
  }
  function uid(prefix) { return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }
  function num(value) { return Number(value) || 0 }
  function uniq(values) { return Array.from(new Set(values.filter(function (x) { return x !== undefined && x !== null && x !== '' }))) }
  function pct(value) { return Math.round(Math.max(0, Math.min(1, num(value))) * 100) }
  function label(map, value) { return map[value] || value || '—' }
  function sameSet(a, b) { if (a.length !== b.length) return false; var s = new Set(b); return a.every(function (x) { return s.has(x) }) }
  function relLabel(type) { return REL_LABEL[type] || String(type || '关联').replace(/_/g, ' ') }
  function statusTag(status) {
    var cls = status === 'active' || status === 'confirmed' || status === 'accepted' || status === 'done' || status === 'completed' ? 'ok' : status === 'inbox' || status === 'pending' || status === 'suggested' || status === 'paused' || status === 'verify' ? 'warn' : status === 'deprecated' || status === 'rejected' || status === 'missing' || status === 'failed' ? 'danger' : 'muted'
    return '<span class="tag ' + cls + '">' + esc(label(STATUS_LABEL, status)) + '</span>'
  }
  function typeTag(type) { return '<span class="tag">' + esc(label(TYPE_LABEL, type)) + '</span>' }
  function sourceLabel(entry) {
    var src = entry && entry.source
    if (!src) return '未知来源'
    if (typeof src === 'string') return src
    if (src.kind === 'manual' && src.label && ['工作台', '手动', '手动整理'].indexOf(src.label) < 0) return src.label
    return SOURCE_LABEL[src.kind] || src.label || src.kind || '未知来源'
  }

  var S = {}
  var PALETTE = { open: false, items: [], active: 0, query: '' }
  var SETTINGS_CACHE = null
  var NET_CACHE = { key: '', layout: null }

  function defaultPrefs() {
    return {
      page: 'brain', sub: '', libQuery: '', libSort: 'updated', libView: 'list', libShowFilters: false, libBatch: false,
      filters: { status: 'active', type: '', domain: '', collection: '', protection: '', source: '', tag: '', minConfidence: 0 },
      workView: 'list', workQuery: '', workFilter: 'open',
      map: { showSuggested: false, zoom: 1, panX: 0, panY: 0, hops: 1, focusId: '', trail: [], search: '', outlineOpen: '', askQuery: '', ask: null, highlightIds: [], discovery: null, discoveryRange: '30', lastByMode: { browse: 'panorama', explore: 'galaxy', analyze: 'impact' } },
      triage: { conflicts: true, today: true, proposals: false, candidates: false, relations: false, inbox: false },
      detail: null, detailHist: [], detailOpen: false, detailPinned: false, detailW: 340,
      navCollapsed: false, focus: false, mgmtCollapsed: false,
      pageDetail: {}, scrollByPage: {}, history: [], hi: -1,
      favorites: [], recentPages: [], savedViews: [],
      workDetailTab: 'context', learnMode: 'standard'
    }
  }
  function savePrefs() {
    if (!S.data) return
    try {
      var out = {}
      var keys = ['page', 'sub', 'libQuery', 'libSort', 'libView', 'libShowFilters', 'libBatch', 'filters', 'workView', 'workQuery', 'workFilter', 'map', 'triage', 'detail', 'detailHist', 'detailOpen', 'detailPinned', 'detailW', 'navCollapsed', 'focus', 'mgmtCollapsed', 'pageDetail', 'scrollByPage', 'history', 'hi', 'favorites', 'recentPages', 'savedViews', 'workDetailTab', 'learnMode']
      keys.forEach(function (k) { out[k] = S[k] })
      out.libBatch = false
      localStorage.setItem(LS_PREFS + S.data.spaceId, JSON.stringify(out))
    } catch (e) { /* 本地存储不可用时仍可工作，只是不恢复现场 */ }
  }
  function loadPrefs(spaceId) {
    var p = defaultPrefs()
    try {
      var raw = localStorage.getItem(LS_PREFS + spaceId)
      if (raw) {
        var saved = JSON.parse(raw)
        Object.keys(p).forEach(function (k) { if (saved[k] !== undefined) p[k] = saved[k] })
        p.filters = Object.assign(defaultPrefs().filters, saved.filters || {})
        p.map = Object.assign(defaultPrefs().map, saved.map || {})
        p.triage = Object.assign(defaultPrefs().triage, saved.triage || {})
        p.libBatch = false
        if (!PAGES[p.page]) p.page = 'brain'
      }
    } catch (e) { /* 损坏的本地状态回退默认 */ }
    return p
  }
  function recentSpaces() {
    try { return JSON.parse(localStorage.getItem(LS_RECENTS) || '[]') } catch (e) { return [] }
  }
  function rememberSpace(id) {
    var list = recentSpaces().filter(function (x) { return x !== id })
    list.unshift(id)
    try { localStorage.setItem(LS_RECENTS, JSON.stringify(list.slice(0, 8))) } catch (e) {}
  }
  function toast(text, tone) {
    var host = document.getElementById('toastHost')
    var el = document.createElement('div')
    el.className = 'toast' + (tone === 'error' ? ' danger' : '')
    el.textContent = text
    host.appendChild(el)
    setTimeout(function () { try { el.remove() } catch (e) {} }, tone === 'error' ? 5200 : 2600)
  }
  async function api(action, payload) {
    var body = Object.assign({}, payload || {}, { action: action })
    var res = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    var data = null
    try { data = await res.json() } catch (e) {}
    if (!res.ok || !data || data.ok === false) {
      var msg = data && data.error ? (data.error.message || data.error.code) : ('请求失败 ' + res.status)
      throw new Error(msg)
    }
    return data
  }
  function D() { return S.data || { state: { entries: [], nodes: [], relations: [], collections: [], proposals: [], recalls: [], projects: [] }, spaces: [], models: [], workStates: [], documents: [], jobs: [], recallSignals: [] } }
  function st() { return D().state || {} }
  function entries() { return st().entries || [] }
  function nodes() { return st().nodes || [] }
  function relations() { return st().relations || [] }
  function collections() { return st().collections || [] }
  function models() { return D().models || [] }
  function works() { return D().workStates || [] }
  function documents() { return D().documents || [] }
  function jobs() { return D().jobs || [] }
  function signals() { return D().recallSignals || [] }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null }
  function entryById(id) { return byId(entries(), id) }
  function nodeById(id) { return byId(nodes(), id) }
  function collectionById(id) { return byId(collections(), id) }
  function workById(id) { return byId(works(), id) }
  function docById(id) { return byId(documents(), id) }
  function jobById(id) { return byId(jobs(), id) }
  function modelById(id) { return byId(models(), id) }
  function proposalById(id) { return byId(st().proposals || [], id) }
  function relationById(id) { return byId(relations(), id) }
  function spaceById(id) { var list = D().spaces || []; for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null }
  function currentSpace() { return D().space || { id: '', name: '未命名空间', kind: 'project', roots: [] } }
  function spaceIcon(space) {
    var p = space && space.id === D().spaceId ? (D().profile || {}) : {}
    if (p.icon) return p.icon
    if (space && space.kind === 'private') return '私'
    if (space && space.kind === 'temp') return '临'
    if (space && space.kind === 'global') return '通'
    return String(space && space.name || '空').slice(0, 1).toUpperCase()
  }
  function spaceAutoText(space) {
    var p = space && space.id === D().spaceId ? (D().profile || {}) : {}
    if (space && space.kind === 'temp') return '当前会话不记录长期记忆'
    if (p.autoLearn === false) return '自动学习已暂停'
    var running = space && space.id === D().spaceId && jobs().some(function (j) { return j.status === 'running' })
    return running ? '自动学习中…' : '自动学习已开启'
  }
  function entryTitle(id) { var e = entryById(id); return e ? e.title : (nodeById(id) ? nodeById(id).title : id) }
  function anyTitle(type, id) {
    if (!id) return '未知对象'
    if (type === 'entry' || type === 'memory') return entryTitle(id)
    if (type === 'node') return (nodeById(id) || {}).title || id
    return id
  }
  function normalizeId(id) { return String(id || '').trim() }

  // ---------------------------------------------------------------- shell
  function renderTopbar() {
    var meta = PAGES[S.page] || PAGES.brain
    var subLabel = ''
    if (S.page === 'learn') subLabel = (LEARN_TABS.find(function (x) { return x[0] === S.sub }) || ['', ''])[1]
    // 知识地图只保留两级：知微 / 知识地图。当前视图由页签表达，不再重复。
    var crumbs = S.page === 'map'
      ? '<span class="crumbBrand">知微</span><span class="sep">/</span><b>' + esc(meta.label) + '</b>'
      : '<span class="crumbBrand">知微</span><span class="sep">/</span><span>' + esc(meta.group) + '</span><span class="sep">/</span><b>' + esc(meta.label) + '</b>'
    if (subLabel) crumbs += '<span class="sep">/</span><span>' + esc(subLabel) + '</span>'
    if (S.page === 'detail' && S.detail) crumbs += '<span class="sep">/</span><span>' + esc(detailTitle(S.detail)) + '</span>'
    document.getElementById('crumbs').innerHTML = crumbs
    var sp = currentSpace()
    var chip = document.getElementById('spaceChip')
    chip.className = 'statusChip ' + (sp.kind || 'project')
    chip.innerHTML = '<i></i><span>' + esc(sp.name) + ' · ' + esc(KIND_LABEL[sp.kind] || sp.kind) + '</span><span class="chipCaret" aria-hidden="true">▾</span>'
    chip.title = '切换项目空间 · ' + spaceAutoText(sp)
    chip.setAttribute('aria-haspopup', 'dialog')
    var popNow = document.getElementById('spacePop')
    chip.setAttribute('aria-expanded', String(Boolean(popNow && !popNow.hidden)))
    document.getElementById('backBtn').disabled = S.hi <= 0
    document.getElementById('forwardBtn').disabled = S.hi < 0 || S.hi >= S.history.length - 1
    var focusBtn = document.getElementById('focusBtn')
    if (focusBtn) {
      focusBtn.textContent = S.focus ? '⤡' : '⤢'
      focusBtn.title = S.focus ? '退出专注模式（Esc）' : '进入专注模式'
      focusBtn.classList.toggle('active', Boolean(S.focus))
    }
    var focusExit = document.getElementById('focusExit')
    if (focusExit) focusExit.hidden = !S.focus
    var favBtn = document.getElementById('favPageBtn')
    if (favBtn) {
      var fav = isPageFavorite(S.page, S.sub)
      favBtn.innerHTML = icon('star', 15)
      favBtn.classList.toggle('active', fav)
      favBtn.title = fav ? '取消收藏当前页面' : '收藏当前页面'
    }
  }
  function navItem(key, sub) {
    var meta = PAGES[key]
    return '<button class="navItem' + (S.page === key ? ' active' : '') + '" data-act="nav" data-page="' + key + '" title="' + esc(meta.label) + '">' +
      '<span class="navNum">' + esc(meta.num || '') + '</span><span class="navIcon">' + icon(navIconName(key), 17) + '</span><span class="navLabel">' + esc(meta.label) + '</span>' + (sub || '') + '</button>'
  }
  function navIconName(key) { return key === 'lib' ? 'library' : key }
  function renderNav() {
    var sp = currentSpace()
    var tm = triageModel()
    var important = tm.conflicts.length + tm.today.length
    var pendingProposals = tm.proposals.length
    var html = ''
    html += '<div class="brand"><span class="brandMark">' + brandLogoSvg() + '</span><span class="brandText"><b>知微</b><small>项目第二大脑</small></span></div>'
    html += '<button class="spaceCard ' + esc(sp.kind || 'project') + '" id="spaceCard" data-act="toggle-space-pop" title="切换项目空间" aria-haspopup="true" aria-expanded="false">' +
      '<span class="spaceIcon">' + esc(spaceIcon(sp)) + '</span><span class="spaceMeta"><b>' + esc(sp.name) + '</b><small>' + esc(KIND_LABEL[sp.kind] || sp.kind) + ' · ' + esc(spaceAutoText(sp)) + '</small></span><span class="spaceChevron">▾</span></button>'
    // 搜索入口只保留顶部 Ctrl K；侧栏不再放重复入口。
    html += '<div class="navGroup"><div class="navGroupTitle"><span>工作空间</span></div>'
    html += navItem('brain') + navItem('map') + navItem('lib') + navItem('work') + '</div>'
    html += '<div class="navGroup management' + (S.mgmtCollapsed ? ' collapsed' : '') + '"><div class="navGroupTitle"><button data-act="toggle-mgmt" title="展开或折叠管理中心" style="display:flex;align-items:center;gap:5px;font:inherit;letter-spacing:inherit;color:inherit"><span>' + (S.mgmtCollapsed ? '▸' : '▾') + '</span><span>管理中心</span>' + (important > 0 ? '<span class="navBadge" title="重要冲突与今日建议">' + important + '</span>' : '') + '</button>' + (S.mgmtCollapsed && pendingProposals ? '<span class="navBadge soft" title="修改提案待确认">' + pendingProposals + '</span>' : '') + '</div>'
    html += navItem('triage', important > 0 ? '<span class="navBadge" title="需要立即判断">' + important + '</span>' : '')
    html += navItem('learn') + '</div>'
    html += '<div class="navSpacer"></div><div class="navBottom">'
    html += '<button class="navFooterItem' + (S.page === 'recent' ? ' active' : '') + '" data-act="nav" data-page="recent" title="最近访问">' + icon('clock', 15) + '<span class="navFooterText navLabel">最近访问</span>' + (S.recentPages.length ? '<span class="navBadge soft" style="margin-left:auto">' + Math.min(99, S.recentPages.length) + '</span>' : '') + '</button>'
    html += '<button class="navFooterItem' + (S.page === 'fav' ? ' active' : '') + '" data-act="nav" data-page="fav" title="我的收藏">' + icon('star', 15) + '<span class="navFooterText navLabel">我的收藏</span>' + (S.favorites.length ? '<span class="navBadge soft" style="margin-left:auto">' + S.favorites.length + '</span>' : '') + '</button>'
    html += '<button class="navFooterItem' + (S.page === 'settings' ? ' active' : '') + '" data-act="nav" data-page="settings" title="设置">' + icon('settings', 15) + '<span class="navFooterText navLabel">设置</span></button>'
    html += '</div>'
    document.getElementById('nav').innerHTML = html
    var openPop = document.getElementById('spacePop')
    if (openPop && !openPop.hidden) { var openCard = document.getElementById('spaceCard'); if (openCard) { openCard.classList.add('open'); openCard.setAttribute('aria-expanded', 'true') } }
  }
  function renderShell() {
    var app = document.getElementById('app')
    app.classList.remove('loading')
    app.classList.toggle('navCollapsed', Boolean(S.navCollapsed))
    app.classList.toggle('focus', Boolean(S.focus))
    app.style.setProperty('--detailW', Math.max(280, Math.min(620, Number(S.detailW) || 340)) + 'px')
    renderTopbar()
    renderNav()
    renderCenter()
    renderDetail()
    renderSpacePop()
  }
  function updateChrome() {
    document.getElementById('app').classList.toggle('navCollapsed', Boolean(S.navCollapsed))
    document.getElementById('app').classList.toggle('focus', Boolean(S.focus))
    document.getElementById('app').style.setProperty('--detailW', Math.max(280, Math.min(620, Number(S.detailW) || 340)) + 'px')
    renderTopbar()
    renderNav()
    renderDetail()
  }

  // ---------------------------------------------------------------- space switcher
  function spaceOption(space, isCurrent) {
    var sub = KIND_LABEL[space.kind] || space.kind
    if (space.kind === 'temp') sub += ' · 不记录长期记忆'
    else if (space.kind === 'private') sub += ' · 仅自己可见'
    else if (space.roots && space.roots.length) sub += ' · ' + space.roots.length + ' 个来源'
    return '<button class="spaceOpt' + (isCurrent ? ' active' : '') + '" data-act="switch-space" data-id="' + esc(space.id) + '"' + (isCurrent ? ' aria-current="true"' : '') + '>' +
      '<span class="spaceIcon">' + esc(spaceIconFor(space)) + '</span><span class="spaceMeta"><b>' + esc(space.name) + '</b><small>' + esc(sub) + '</small></span>' + (isCurrent ? '<span class="spaceNow">' + icon('check', 12) + '当前</span>' : '') + '</button>'
  }
  function spaceIconFor(space) {
    if (space.id === D().spaceId) return spaceIcon(space)
    if (space.kind === 'private') return '私'
    if (space.kind === 'temp') return '临'
    if (space.kind === 'global') return '通'
    return String(space.name || '空').slice(0, 1).toUpperCase()
  }
  function positionSpacePop() {
    var pop = document.getElementById('spacePop')
    if (!pop || pop.hidden) return
    var appEl = document.getElementById('app')
    var preferred = S._spaceTrigger ? document.getElementById(S._spaceTrigger) : null
    var card = document.getElementById('spaceCard')
    var chip = document.getElementById('spaceChip')
    var anchor = preferred && preferred.offsetParent !== null ? preferred : null
    if (!anchor) anchor = appEl.classList.contains('focus') || !card || card.offsetParent === null ? chip : card
    if (!anchor) return
    var rect = anchor.getBoundingClientRect()
    var vw = window.innerWidth || 1024, vh = window.innerHeight || 768
    var width = Math.min(304, vw - 16)
    var isChip = anchor.id === 'spaceChip'
    var left = isChip ? rect.right - width : rect.left
    left = Math.max(8, Math.min(left, vw - width - 8))
    var top = Math.max(58, Math.min(rect.bottom + 6, vh - 180))
    pop.style.position = 'fixed'
    pop.style.width = width + 'px'
    pop.style.left = Math.round(left) + 'px'
    pop.style.top = Math.round(top) + 'px'
    pop.style.maxHeight = Math.max(260, Math.min(560, vh - top - 12)) + 'px'
  }
  function renderSpacePop() {
    var pop = document.getElementById('spacePop')
    if (!pop || pop.hidden) return
    var spaces = D().spaces || []
    var currentId = D().spaceId
    // 最近使用不再重复展示当前空间；只有存在“其他最近空间”时才出现该分组，避免弹层又长又重复。
    var recent = recentSpaces().map(function (id) { return spaceById(id) }).filter(function (s) { return s && s.id !== currentId && (s.kind === 'project' || s.kind === 'plugin_dev') }).slice(0, 3)
    var recentIds = {}
    recent.forEach(function (s) { recentIds[s.id] = true })
    var projects = spaces.filter(function (s) { return s.kind === 'project' || s.kind === 'plugin_dev' })
    var privates = spaces.filter(function (s) { return s.kind === 'private' || s.kind === 'global' })
    var temps = spaces.filter(function (s) { return s.kind === 'temp' })
    var projectList = projects.filter(function (s) { return !recentIds[s.id] || s.id === currentId })
    var html = '<div class="spacePopHead"><div><b>切换项目空间</b><span>每个空间拥有独立的知识库、搜索与学习任务</span></div><button class="iconBtn spacePopClose" data-act="close-space-pop" title="关闭（Esc）" aria-label="关闭空间切换器">' + icon('close', 15) + '</button></div><div class="spacePopBody">'
    if (recent.length) {
      html += '<div class="popTitle"><span>最近使用</span><span class="popCount">' + recent.length + '</span></div>' + recent.map(function (s) { return spaceOption(s, false) }).join('')
    }
    html += '<div class="popTitle"><span>全部项目</span><span class="popCount">' + projectList.length + '</span></div>' + (projectList.length ? projectList.map(function (s) { return spaceOption(s, s.id === currentId) }).join('') : '<div class="faint small" style="padding:6px 8px">还没有项目空间</div>')
    if (privates.length) html += '<div class="popTitle"><span>私人空间</span></div>' + privates.map(function (s) { return spaceOption(s, s.id === currentId) }).join('')
    if (temps.length) html += '<div class="popTitle"><span>临时空间</span></div>' + temps.map(function (s) { return spaceOption(s, s.id === currentId) }).join('')
    html += '</div><div class="spaceFoot"><button class="btn primary" data-act="new-space">' + icon('plus', 14) + ' 新建项目</button><button class="btn" data-act="manage-spaces">' + icon('settings', 14) + ' 管理项目</button></div>'
    pop.innerHTML = html
    positionSpacePop()
  }
  function toggleSpacePop(force, opts) {
    opts = opts || {}
    var pop = document.getElementById('spacePop')
    if (!pop) return
    var next = force === undefined ? pop.hidden : Boolean(force)
    if (next) {
      var active = document.activeElement
      S._spaceTrigger = opts.trigger || (active && (active.id === 'spaceChip' || active.id === 'spaceCard') ? active.id : '')
      if (!S._spaceTrigger) S._spaceTrigger = document.getElementById('app').classList.contains('focus') ? 'spaceChip' : 'spaceCard'
    }
    pop.hidden = !next
    var card = document.getElementById('spaceCard')
    if (card) { card.classList.toggle('open', next); card.setAttribute('aria-expanded', String(next)) }
    var chip = document.getElementById('spaceChip')
    if (chip) chip.setAttribute('aria-expanded', String(next))
    if (next) { renderSpacePop(); pop.scrollTop = 0 }
    else if (opts.restoreFocus) {
      var target = document.getElementById(S._spaceTrigger || 'spaceCard')
      if (target && target.focus && target.offsetParent !== null) target.focus()
    }
  }
  async function switchSpace(id) {
    if (!id || (D() && id === D().spaceId)) { toggleSpacePop(false); return }
    try {
      document.getElementById('app').classList.add('loading')
      await api('v3.space.select', { spaceId: id })
      toggleSpacePop(false)
      await loadSpace(id, { closeOverlays: true, clearHistory: true })
      toast('已切换到 ' + currentSpace().name)
    } catch (e) {
      document.getElementById('app').classList.remove('loading')
      toast('切换空间失败：' + e.message, 'error')
    }
  }

  // ---------------------------------------------------------------- navigation history
  function defaultSub(page) { return page === 'map' ? 'panorama' : page === 'learn' ? 'overview' : '' }
  function validSub(page, sub) {
    if (page === 'map') return MAP_TABS.some(function (x) { return x[0] === sub }) ? sub : 'panorama'
    if (page === 'learn') return LEARN_TABS.some(function (x) { return x[0] === sub }) ? sub : 'overview'
    return ''
  }
  function rememberScroll() {
    if (!S.data || !S.page) return
    var c = document.getElementById('center')
    if (c) S.scrollByPage[S.page] = c.scrollTop
  }
  function restoreScroll() {
    var c = document.getElementById('center')
    if (!c) return
    var y = S.page === 'detail' ? 0 : (Number(S.scrollByPage[S.page]) || 0)
    c.scrollTop = y
  }
  function pushHistory() {
    var last = S.history[S.hi]
    if (last && last.page === S.page && last.sub === S.sub) return
    S.history = S.history.slice(0, S.hi + 1)
    S.history.push({ page: S.page, sub: S.sub })
    if (S.history.length > 60) S.history.shift()
    S.hi = S.history.length - 1
  }
  function savePageSelection() {
    if (S.page && S.page !== 'detail') {
      if (S.detailOpen && S.detail) S.pageDetail[S.page] = { type: S.detail.type, id: S.detail.id, extra: S.detail.extra || null }
      else delete S.pageDetail[S.page]
    }
  }
  function navigate(page, opts) {
    opts = opts || {}
    if (!PAGES[page]) return
    rememberScroll()
    savePageSelection()
    var oldPage = S.page
    var sub = opts.sub !== undefined ? validSub(page, opts.sub) : (page === oldPage ? S.sub : defaultSub(page))
    if (page === 'map' && !sub) sub = 'panorama'
    if (page === 'learn' && !sub) sub = 'overview'
    S.page = page
    S.sub = sub
    if (page === 'map') S.map.trail = S.map.trail || []
    if (!opts.noPush) pushHistory()
    S.recentPages = [{ page: page, sub: sub, at: new Date().toISOString() }].concat((S.recentPages || []).filter(function (r) { return !(r.page === page && r.sub === sub) })).slice(0, 12)
    if (opts.detail !== undefined) {
      if (opts.detail) openDetail(opts.detail.type, opts.detail.id, { silent: true, noHistory: true })
      else closeDetail(true)
    } else if (!S.detailPinned) {
      var saved = S.pageDetail[page]
      if (page !== 'detail' && saved && (byId(entries(), saved.id) || byId(nodes(), saved.id) || (saved.extra && saved.extra.kind))) {
        S.detail = { type: saved.type, id: saved.id, extra: saved.extra || null }
        S.detailOpen = true
      } else if (!S.detailPinned) {
        S.detailOpen = false
      }
    }
    if (page !== 'detail') {
      S.detailHist = []
    }
    closeOverlays()
    savePrefs()
    renderShell()
    requestAnimationFrame(restoreScroll)
    if (page === 'settings') setTimeout(refreshLegacySettings, 30)
  }
  function goHistory(delta) {
    var next = S.hi + delta
    if (next < 0 || next >= S.history.length) return
    rememberScroll()
    savePageSelection()
    S.hi = next
    S.page = S.history[next].page
    S.sub = validSub(S.page, S.history[next].sub) || defaultSub(S.page)
    if (S.page !== 'detail') S.detailHist = []
    if (!S.detailPinned) {
      var saved = S.pageDetail[S.page]
      S.detail = saved ? { type: saved.type, id: saved.id, extra: saved.extra || null } : null
      S.detailOpen = Boolean(saved) && S.page !== 'detail'
    }
    savePrefs()
    renderShell()
    requestAnimationFrame(restoreScroll)
  }

  function pageHead(desc, actions) {
    return '<div class="pageHead"><div><p>' + desc + '</p></div><div class="pageActions">' + (actions || '') + '</div></div>'
  }
  function renderCenter() {
    if (galaxyView) { galaxyView.dispose(); galaxyView = null }
    var center = document.getElementById('center')
    var html = ''
    var sp = currentSpace()
    if (sp.kind === 'temp') html += '<div class="notice warn mb12"><b>临时空间</b>：' + esc(spaceAutoText(sp)) + '。这里的知识、搜索和统计只属于本次临时会话，不会混入项目空间。</div>'
    if (sp.kind === 'private') html += '<div class="notice" style="border-color:color-mix(in srgb,#c75a8f 32%,var(--border));background:color-mix(in srgb,#c75a8f 6%,var(--panel));margin-bottom:12px"><b>私人空间</b>：仅属于你个人，和项目空间的知识、搜索、学习任务完全隔离。</div>'
    try {
      if (S.page === 'brain') html += renderBrain()
      else if (S.page === 'map') html += renderMap()
      else if (S.page === 'lib') html += renderLibrary()
      else if (S.page === 'work') html += renderWork()
      else if (S.page === 'triage') html += renderTriage()
      else if (S.page === 'learn') html += renderLearn()
      else if (S.page === 'recent') html += renderRecent()
      else if (S.page === 'fav') html += renderFav()
      else if (S.page === 'settings') html += renderSettings()
      else if (S.page === 'detail') html += renderExpandedDetail()
      else html += renderBrain()
    } catch (err) {
      html += '<div class="notice warn"><b>页面渲染出错</b>：' + esc(err && err.message) + '</div>'
      if (window.console) console.error(err)
    }
    center.innerHTML = html
    const galaxyRoot = center.querySelector('#zhiweiGalaxy')
    if (galaxyRoot) {
      galaxyView = mountGalaxy(galaxyRoot)
      if (galaxyView && typeof galaxyView.highlight === 'function' && (S.map.highlightIds || []).length) galaxyView.highlight(S.map.highlightIds, 'ask')
    } else if (S.page === 'map' && (S.map.highlightIds || []).length) {
      applyMapHighlights()
    }
  }
  function rerenderCenterKeepFocus() {
    var active = document.activeElement
    var id = active && active.id ? active.id : ''
    var start = null
    var end = null
    try { if (id && typeof active.selectionStart === 'number') { start = active.selectionStart; end = active.selectionEnd } } catch (e) {}
    renderTopbar()
    renderNav()
    renderCenter()
    if (id) {
      var el = document.getElementById(id)
      if (el) {
        el.focus({ preventScroll: true })
        try { if (start !== null) el.setSelectionRange(start, end) } catch (e) {}
      }
    }
  }

  // ---------------------------------------------------------------- 01 项目大脑
  var BRAIN_MODULES = [
    { id: 'q01', title: '项目概况', modelId: 'pm_q01', icon: 'brain' },
    { id: 'q02', title: '核心玩法', modelId: 'pm_q02', icon: 'spark' },
    { id: 'q03', title: '系统设计', modelId: 'pm_q03', icon: 'map' },
    { id: 'q05', title: '数值成长', modelId: 'pm_q05', icon: 'work' },
    { id: 'q06', title: '经济体系', modelId: 'pm_q06', icon: 'library' },
    { id: 'q07', title: '商业化设计', modelId: 'pm_q07', icon: 'star' },
    { id: 'q08', title: '运营活动', modelId: 'pm_q08', icon: 'clock' },
    { id: 'q10', title: '技术架构', modelId: 'pm_q10', icon: 'settings' },
    { id: 'q09', title: '设计规范', modelId: 'pm_q09', icon: 'check' },
    { id: 'q11', title: '历史经验', modelId: 'pm_q11', icon: 'retro' }
  ]
  function profile() { return D().profile || {} }
  function customModules() {
    var list = profile().modules
    return Array.isArray(list) ? list.filter(function (m) { return m && m.id && m.title }) : []
  }
  function brainModules() {
    var prof = profile()
    var order = Array.isArray(prof.moduleOrder) ? prof.moduleOrder : []
    var pinned = Array.isArray(prof.pinnedModules) ? prof.pinnedModules : []
    var defaults = BRAIN_MODULES.map(function (m) { var model = modelById(m.modelId); return Object.assign({}, m, { model: model, answer: model ? model.answer : '', updatedAt: model ? model.updatedAt : '', evidenceCount: model ? (model.evidenceCount || (model.evidenceIds || []).length) : 0, gaps: model ? (model.gaps || []) : ['尚未生成'], conflicts: model ? (model.conflicts || []) : [], coverage: model ? model.coverage : 0, custom: false }) })
    var custom = customModules().map(function (m) { return { id: m.id, title: m.title, custom: true, answer: m.answer || '', updatedAt: m.updatedAt || prof.updatedAt || '', evidenceCount: 0, gaps: [], conflicts: [], coverage: m.answer ? 0.5 : 0, pinned: Boolean(m.pinned) } })
    var all = defaults.concat(custom)
    all.forEach(function (m) { m.pinned = pinned.indexOf(m.id) >= 0 || Boolean(m.pinned && m.custom) })
    all.sort(function (a, b) {
      var ia = order.indexOf(a.id), ib = order.indexOf(b.id)
      if (ia < 0) ia = 1000 + defaults.concat(custom).indexOf(a)
      if (ib < 0) ib = 1000 + defaults.concat(custom).indexOf(b)
      return ia - ib
    })
    return all
  }
  function moduleSummary(m, max) {
    var text = String(m.answer || '').split('\n').map(function (line) { return line.replace(/^#{1,6}\s*/, '').replace(/^[-*]\s*/, '').trim() }).filter(function (line) { return line && !/^未知（/.test(line) }).join(' ')
    if (!text) return '暂未从当前空间资料中形成结论。'
    return trimText(text, max || 110)
  }
  function workStage(w) {
    if (w.stage) return w.stage
    if (w.currentTasks && w.currentTasks.length) return trimText(String(w.currentTasks[0]), 44)
    return label(STATUS_LABEL, w.status)
  }
  function workArrayText(value) {
    if (!value) return ''
    if (Array.isArray(value)) return value.map(function (v) { return typeof v === 'string' ? v : (v && (v.text || v.title || v.summary)) || '' }).filter(Boolean).join('；')
    return String(value)
  }
  function moduleDetailId(m) { return m.custom ? m.id : m.modelId }
  function renderBrain() {
    var sp = currentSpace()
    var project = (st().projects || []).find(function (p) { return p.id === D().spaceId }) || { name: sp.name, description: sp.description || '' }
    var prof = profile()
    var allEntries = entries()
    var latest = allEntries.reduce(function (max, e) { var t = e.updatedAt || ''; return t > max ? t : max }, '')
    var overviewUpdated = prof.updatedAt || latest
    var positioning = prof.positioning || project.description || '还没有填写项目定位。点击「编辑概览」写下这个项目是什么、为谁而做。'
    var intro = prof.intro || ''
    var stage = prof.stage || '持续迭代中'
    var activeWorks = works().filter(function (w) { return w.status !== 'done' && w.status !== 'abandoned' }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }).slice(0, 3)
    var activeEntries = allEntries.filter(function (e) { return e.status === 'active' })
    var valuable = activeEntries.filter(function (e) { return ['decision', 'rule', 'metric', 'process', 'convention', 'retro'].indexOf(e.type) >= 0 }).sort(function (a, b) { return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) }).slice(0, 6)
    var recentSuperseded = allEntries.filter(function (e) { return (e.status === 'deprecated' || e.status === 'archived') && (e.supersededBy || e.supersedes) }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }).slice(0, 2)
    var tm = triageModel()
    var invalid = activeEntries.filter(function (e) { return e.needsRevalidation || e.sourceStatus === 'missing' || e.sourceStatus === 'needsRevalidation' })
    var attention = []
    if (tm.conflicts.length) attention.push({ tone: 'danger', title: '重要知识冲突', desc: tm.conflicts.length + ' 组冲突需要确认哪条是现行口径', act: 'nav', page: 'triage' })
    if (tm.today.length) attention.push({ tone: 'warn', title: '今日建议待判断', desc: tm.today.length + ' 条被动学习建议只差你一句确认', act: 'nav', page: 'triage' })
    if (tm.proposals.length) attention.push({ tone: 'warn', title: '修改提案待确认', desc: tm.proposals.length + ' 条提案会更新已生效知识，尚未改动原文', act: 'nav', page: 'triage' })
    if (invalid.length) attention.push({ tone: 'danger', title: '关键依据失效', desc: invalid.length + ' 条现行记忆的来源需要重新验证', act: 'open-entry', id: invalid[0].id })
    if (!attention.length) attention.push({ tone: 'ok', title: '当前没有需要立即处理的高优先级事项', desc: '收件箱和 AI 建议会留在分诊台里，不会打扰你的首页。', act: 'nav', page: 'triage' })
    var html = ''
    html += '<div class="pageHead"><div><p>这个项目是什么、正在做什么、AI 已经理解到什么程度。所有内容只属于 <b>' + esc(sp.name) + '</b>。</p></div><div class="pageActions">' +
      '<button class="btn ghost" data-act="manage-modules">' + icon('settings', 14) + ' 管理认知模块</button>' +
      '<button class="btn" data-act="edit-overview">' + icon('pin', 14) + ' 编辑概览</button>' +
      '<button class="btn primary" data-act="refresh-brain">' + icon('refresh', 14) + ' 刷新项目认知</button></div></div>'
    html += '<div class="stack">'
    html += '<section class="card overviewCard"><div class="between" style="align-items:flex-start"><div><div class="row"><span class="tag accent">' + (sp.kind === 'project' ? '项目空间' : esc(KIND_LABEL[sp.kind] || sp.kind)) + '</span>' + (prof.overviewPinned ? '<span class="tag ok">' + icon('pin', 11) + ' 已固定</span>' : '') + '</div><h2 class="overviewTitle">' + esc(project.name || sp.name) + '</h2><div class="overviewIntro">' + esc(positioning) + '</div></div></div>' +
      (intro ? '<div class="overviewIntro" style="margin-top:8px;font-size:12px">' + esc(intro) + '</div>' : '') +
      '<div class="overviewMeta"><span><b>当前阶段</b> ' + esc(stage) + '</span><span><b>最近更新</b> ' + esc(fmt(overviewUpdated)) + '</span>' + (prof.owner ? '<span><b>负责人</b> ' + esc(prof.owner) + '</span>' : '') + (prof.version ? '<span><b>版本</b> ' + esc(prof.version) + '</span>' : '') + '</div></section>'

    html += '<section><div class="sectionTitle"><span>继续工作</span><small>最近 ' + activeWorks.length + ' 项进行中的工作 · 跨会话延续</small></div>'
    if (activeWorks.length) {
      html += '<div class="workCards">' + activeWorks.map(function (w) {
        var last = workArrayText((w.lastCompleted || []).slice(-1)[0]) || '尚无完成记录'
        var next = workArrayText((w.nextSteps || [])[0]) || ((w.currentTasks || [])[0]) || '打开上下文确认下一步'
        var refs = (w.relatedFiles || []).length + (w.linkedMemoryIds || []).length
        return '<div class="workCard" data-act="open-work" data-id="' + esc(w.id) + '"><div class="between"><h4>' + esc(w.title) + '</h4>' + statusTag(w.status) + '</div>' +
          '<div class="row" style="margin:3px 0 5px"><span class="tag accent">' + esc(workStage(w)) + '</span>' + (refs ? '<span class="tag">' + refs + ' 项关联资料</span>' : '') + '</div>' +
          '<p><b>上次完成</b> ' + esc(trimText(last, 70)) + '</p><p><b>建议下一步</b> ' + esc(trimText(next, 70)) + '</p>' +
          '<div class="between" style="margin-top:8px"><span class="faint small">' + esc(ago(w.updatedAt)) + '</span><span class="row"><span class="btn sm primary">继续工作 ' + icon('arrow', 12) + '</span></span></div></div>'
      }).join('') + '</div>'
    } else {
      html += '<div class="empty"><div style="margin-bottom:8px">还没有记录中的工作。下次会话可以用「工作进度 → 新建工作」或让助手调用 <code>v3.work.save</code> 记录断点。</div><button class="btn sm" data-act="new-work">' + icon('plus', 12) + ' 新建工作</button></div>'
    }
    html += '</section>'

    html += '<section><div class="sectionTitle"><span>项目认知</span><small>' + brainModules().length + ' 个长期问题 · 每条结论都带依据与缺口</small></div><div class="grid3">' + brainModules().map(function (m) {
      var anomaly = (m.conflicts || []).length
      var gaps = (m.gaps || []).filter(function (g) { return !/尚未/.test(String(g)) }).length
      var badge = anomaly ? '<span class="tag danger">' + anomaly + ' 个冲突</span>' : gaps ? '<span class="tag warn">' + gaps + ' 处缺口</span>' : m.evidenceCount ? '<span class="tag ok">有依据</span>' : '<span class="tag muted">待学习</span>'
      return '<div class="moduleCard' + (m.pinned ? ' pinned' : '') + '" data-act="open-model" data-id="' + esc(moduleDetailId(m)) + '" data-custom="' + (m.custom ? '1' : '0') + '"><h4>' + esc(m.title) + (m.pinned ? ' <span class="tag accent">重点</span>' : '') + '</h4><p>' + esc(moduleSummary(m)) + '</p><div class="moduleFoot"><span>' + (m.updatedAt ? fmtDay(m.updatedAt) : '尚未生成') + '</span><span>' + (m.evidenceCount || 0) + ' 条依据</span><span style="margin-left:auto">' + badge + '</span></div></div>'
    }).join('') + '</div></section>'

    html += '<div class="grid2"><section><div class="sectionTitle"><span>最近变化</span><small>只列真正改变项目认知的更新</small></div><div class="card"><div class="list">'
    if (valuable.length || recentSuperseded.length) {
      html += recentSuperseded.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">历史方案被替代/更新 · ' + esc(fmt(e.updatedAt)) + '</div></div>' + statusTag(e.status) + '</div>' }).join('')
      html += valuable.map(function (e) {
        var isNew = !e.updatedAt || !e.createdAt || Math.abs(new Date(e.updatedAt).getTime() - new Date(e.createdAt).getTime()) < 120000
        return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + typeTag(e.type) + ' ' + (isNew ? '新增知识' : '规则/结论更新') + ' · ' + esc(fmt(e.updatedAt)) + '</div></div><span class="rowActions"><button class="btn sm ghost" data-act="open-entry" data-id="' + esc(e.id) + '">查看</button></span></div>'
      }).join('')
    } else html += '<div class="empty">当前空间还没有可展示的知识变化。</div>'
    html += '</div></div></section>'

    var cognitiveChanges = (D().mentalChanges || []).slice(0, 4)
    if (cognitiveChanges.length) {
      html += '<section><div class="sectionTitle"><span>认知变化</span><small>项目大脑只更新真正变化的章节，可追溯依据</small></div><div class="card"><div class="list">' +
        cognitiveChanges.map(function (c) { return '<div class="listRow"><div class="rowMain"><button class="linkBtn" type="button" data-act="model-change" data-id="' + esc(c.id) + '">' + esc(c.summary || (c.modelTitle + ' 已更新')) + '</button><div class="rowSub">' + esc(c.modelTitle || c.modelId) + ' · v' + num(c.beforeVersion) + ' → v' + num(c.afterVersion) + ' · 依据 ' + ((c.evidenceIds || []).length) + ' 条 · ' + esc(fmt(c.at || c.createdAt || '')) + '</div></div><button class="btn sm ghost" data-act="model-change" data-id="' + esc(c.id) + '">查看本次变化</button></div>' }).join('') +
        '</div></div></section>'
    }

    html += '<section><div class="sectionTitle"><span>需要关注</span><small>只展示高价值、需要你决定的事</small></div><div class="card"><div class="list">' + attention.map(function (a) {
      return '<div class="listRow"><div class="rowMain" data-act="' + a.act + '" data-page="' + esc(a.page || '') + '" data-id="' + esc(a.id || '') + '"><div class="rowTitle">' + (a.tone === 'ok' ? '<span class="tag ok">' + icon('check', 11) + ' 正常</span> ' : a.tone === 'danger' ? '<span class="tag danger">重要</span> ' : '<span class="tag warn">待处理</span> ') + esc(a.title) + '</div><div class="rowSub">' + esc(a.desc) + '</div></div><button class="btn sm" data-act="' + a.act + '" data-page="' + esc(a.page || '') + '" data-id="' + esc(a.id || '') + '">' + (a.act === 'nav' ? '去处理' : '查看') + '</button></div>'
    }).join('') + '</div></div></section></div></div>'
    return html
  }

  // ---------------------------------------------------------------- 02 知识地图
  function savedViews() {
    if (Array.isArray(S.savedViews) && S.savedViews.length) return S.savedViews
    try { S.savedViews = JSON.parse(localStorage.getItem(LS_VIEWS + D().spaceId) || '[]') } catch (e) { S.savedViews = [] }
    return S.savedViews || []
  }
  function persistViews() { try { localStorage.setItem(LS_VIEWS + D().spaceId, JSON.stringify(S.savedViews || [])) } catch (e) {} }
  function mapObject(id) {
    var e = entryById(id)
    if (e) return { id: e.id, kind: 'entry', type: e.type, title: e.title, status: e.status, obj: e }
    var n = nodeById(id)
    if (n) return { id: n.id, kind: 'node', type: n.nodeType, title: n.title, status: n.status, obj: n }
    var m = modelById(id)
    if (m) return { id: m.id, kind: 'model', type: 'model', title: m.question, status: m.status, obj: m }
    var w = workById(id)
    if (w) return { id: w.id, kind: 'work', type: 'work', title: w.title, status: w.status, obj: w }
    var c = collectionById(id)
    if (c) return { id: c.id, kind: 'collection', type: 'collection', title: c.name, status: c.status || 'confirmed', obj: c }
    return null
  }
  function mapTitle(id) { var o = mapObject(id); return o ? o.title : id }
  function trailPush(id) {
    S.map.trail = S.map.trail || []
    if (!id) return
    if (S.map.trail[S.map.trail.length - 1] !== id) S.map.trail.push(id)
    if (S.map.trail.length > 8) S.map.trail.shift()
  }
  function setMapFocus(id, opts) {
    opts = opts || {}
    S.map.focusId = id || ''
    if (id) {
      trailPush(id)
      if (opts.openDetail !== false) openDetail(nodeById(id) ? 'node' : (entryById(id) ? 'entry' : (modelById(id) ? 'model' : (collectionById(id) ? 'collection' : 'entry'))), id, { noHistory: !opts.pushDetail })
    }
    savePrefs()
    renderTopbar(); renderNav(); renderCenter(); renderDetail()
  }
  // ---- 知识星系：由 galaxy.js 独立组件承载；这里只做工作台数据与回调适配，分组从不写回知识库。
  var galaxyView = null
  function galaxyTimelineEvents() {
    var t = D().timeline || D().timelineEvents || []
    if (Array.isArray(t)) return t
    return Array.isArray(t.events) ? t.events : []
  }
  function galaxyData() {
    return {
      spaceId: D().spaceId, entries: entries(), nodes: nodes(), collections: collections(), relations: relations(),
      timelineEvents: galaxyTimelineEvents(), timeline: D().timeline || null, now: new Date().toISOString(),
      mapFocusId: S.map.focusId || '', prefs: S.map.galaxy || {}
    }
  }
  function mountGalaxy(root) {
    if (!window.ZhiweiGalaxy || typeof window.ZhiweiGalaxy.mount !== 'function') {
      root.innerHTML = '<div class="empty">3D 知识星系组件未加载。请刷新页面，或检查插件静态资源是否完整。</div>'
      return null
    }
    return window.ZhiweiGalaxy.mount(root, {
      data: galaxyData(),
      onOpenDetail: function (id) {
        if (!id) return
        if (nodeById(id)) openDetail('node', id, { noHistory: true })
        else if (entryById(id)) openDetail('entry', id, { noHistory: true })
      },
      onLocate2D: function (id) { if (id) locateInMap(id) },
      onAsk: function (q) { return runMapAsk(q) },
      onSavePrefs: function (prefs) {
        S.map.galaxy = prefs || {}
        if (Object.prototype.hasOwnProperty.call(prefs || {}, 'selectedId')) S.map.focusId = prefs.selectedId || ''
        savePrefs()
      }
    })
  }
  // ---- 知识星系结束


  function mapEffectiveFocus() {
    if (S.map.focusId && mapObject(S.map.focusId)) return S.map.focusId
    var ns = nodes()
    var root = ns.find(function (n) { return n.nodeType === 'project' }) || ns[0]
    if (root) return root.id
    var active = entries().filter(function (e) { return e.status === 'active' })
    return active.length ? active[0].id : ''
  }
  function mapModeOf(sub) { return MAP_MODE_OF[sub] || 'browse' }
  function mapAskBar() {
    var ask = S.map.ask
    var html = '<section class="mapAsk" aria-label="知识地图统一输入">' +
      '<div class="mapAskRow"><span class="mapAskGlyph" aria-hidden="true">✧</span><input id="mapAsk" class="mapAskInput" type="search" autocomplete="off" placeholder="搜索知识，或直接询问这个项目……" value="' + esc(S.map.askQuery || '') + '" aria-label="搜索知识或直接询问项目"><button class="btn primary" type="button" data-act="map-ask">提问 / 定位</button></div>' +
      '<div class="mapAskHints"><span>试试：</span>' + ['修改它会影响什么？', '当初为什么这么设计？', '哪些结论已经过期？', '最近一个月发生了哪些变化？'].map(function (q) { return '<button type="button" class="mapAskHint" data-act="map-ask-suggest" data-q="' + esc(q) + '">' + esc(q) + '</button>' }).join('') + '</div>'
    if (ask) {
      var kindLabel = ask.kind === 'analysis' ? '项目分析' : '知识定位'
      html += '<div class="mapAskResult"><div class="mapAskResultHead"><span class="tag ' + (ask.kind === 'analysis' ? 'accent' : 'ok') + '">' + kindLabel + '</span><b>' + esc(trimText(ask.summary || ask.answer || ask.query || '', 180)) + '</b><span class="grow"></span><button class="btn sm ghost" data-act="map-ask-close" title="关闭输入结果">' + icon('close', 12) + '</button></div>'
      if (ask.kind === 'analysis' && (ask.confirmed || ask.inferred || []).length) {
        html += '<div class="mapAskResultMeta"><span>已确认 / 事实 ' + (ask.confirmed || []).length + '</span><span>AI 推断 ' + (ask.inferred || []).length + '</span><span>依据 ' + (ask.evidence || []).length + '</span></div>'
      }
      html += '<div class="mapAskResultFoot"><button class="btn sm" data-act="map-ask-open">查看完整分析</button>'
      if (ask.mapFocus && ask.mapFocus.id) html += '<button class="btn sm ghost" data-act="map-ask-focus" data-id="' + esc(ask.mapFocus.id) + '" data-sub="' + esc(ask.mapFocus.sub || '') + '">' + icon('locate', 12) + ' 聚焦地图</button>'
      ;(ask.followups || []).slice(0, 3).forEach(function (q) { html += '<button class="btn sm ghost" data-act="map-ask-suggest" data-q="' + esc(q) + '">' + esc(q) + '</button>' })
      html += '</div></div>'
    }
    return html + '</section>'
  }
  function renderMap() {
    var sub = validSub('map', S.sub)
    var fm = mapEffectiveFocus()
    var focusExplicit = Boolean(S.map.focusId && mapObject(S.map.focusId))
    var views = savedViews()
    var mode = mapModeOf(sub)
    var modeDef = MAP_MODES.find(function (m) { return m.id === mode }) || MAP_MODES[0]
    var html = ''
    if (sub !== 'galaxy') html += '<div class="pageHead mapHead"><div><p>看项目由哪些知识对象组成、各挂了多少现行记忆；要查对象之间的真实关联，去「关系网络」。</p></div><div class="pageActions">' +
      (focusExplicit ? '<button class="btn ghost" data-act="map-up">' + icon('back', 14) + ' 返回上一级</button>' : '') +
      '<button class="btn ghost" data-act="org-build" title="按当前证据重新构建项目结构，不覆盖手工调整">' + icon('spark', 14) + ' 构建结构</button>' +
      ((D().organization && D().organization.canUndo) ? '<button class="btn ghost" data-act="org-undo">' + icon('back', 14) + ' 撤销整理</button>' : '') +
      '<button class="btn" data-act="save-view">' + icon('pin', 14) + ' 保存当前视图</button></div></div>'
    html += mapAskBar()
    html += '<div class="mapModes" role="tablist" aria-label="知识地图模式">' + MAP_MODES.map(function (m) {
      return '<button class="mapMode' + (mode === m.id ? ' active' : '') + '" role="tab" aria-selected="' + (mode === m.id) + '" data-act="' + (m.id === 'explore' ? 'map-tab' : 'map-mode') + '" data-mode="' + m.id + '"' + (mode !== m.id ? ' data-sub="' + esc(m.subs[0][0]) + '"' : '') + ' title="' + esc(m.hint) + '"><b>' + esc(m.label) + '</b><small>' + esc(m.hint) + '</small></button>'
    }).join('') + '</div>'
    html += '<div class="tabs mapTabs mapSubTabs" role="tablist" aria-label="' + esc(modeDef.label) + '视图">' + modeDef.subs.map(function (t) {
      return '<button class="tab' + (sub === t[0] ? ' active' : '') + '" role="tab" aria-selected="' + (sub === t[0]) + '" data-act="map-tab" data-sub="' + t[0] + '" title="' + esc(MAP_TAB_HINT[t[0]] || '') + '">' + t[1] + '</button>'
    }).join('') + '</div>'
    if (sub === 'galaxy') return html + '<section id="zhiweiGalaxy" class="zg" aria-label="知识星系"></section>'
    var savedSelect = views.length ? '<select class="input" id="mapSaved" title="已保存视图" aria-label="已保存视图"><option value="">已保存视图（' + views.length + '）</option>' + views.map(function (v, i) { return '<option value="' + i + '">' + esc(v.name) + ' · ' + esc((MAP_TABS.find(function (t) { return t[0] === v.sub }) || ['', v.sub])[1]) + '</option>' }).join('') + '</select>' : ''
    if (sub === 'panorama') {
      // 窄屏读图条：当前关注 + 图例 + 读法默认在主区上方（宽屏隐藏，由右栏承担）。
      html += mapNarrowBar(fm)
      if (focusExplicit || views.length) {
        html += '<div class="toolbar mapToolbar"><div class="grow"></div>' + (focusExplicit ? '<span class="focusChip"><span class="faint">当前焦点</span><b title="' + esc(mapTitle(fm)) + '">' + esc(mapTitle(fm)) + '</b><button type="button" class="chipX" data-act="map-clear-focus" title="清除焦点" aria-label="清除焦点">' + icon('close', 11) + '</button></span>' : '') + savedSelect + '</div>'
      }
      html += mapPanorama(fm)
    } else {
      html += '<div class="toolbar mapToolbar"><input class="input" id="mapSearch" placeholder="定位对象、记忆或历史对象…  Enter" value="' + esc(S.map.search || '') + '" style="width:230px" aria-label="定位对象、记忆或历史对象"><button class="btn sm" data-act="map-locate">' + icon('locate', 13) + ' 定位</button><div class="grow"></div>' + savedSelect + '</div>'
      if (sub === 'outline') html += mapOutline(fm)
      else if (sub === 'network') html += mapNetwork(fm)
      else if (sub === 'impact') html += mapImpact(fm)
      else if (sub === 'coverage') html += mapCoverage(fm)
      else if (sub === 'history') html += mapHistory()
    }
    if (mode === 'analyze') html += mapDiscoveryHtml(fm)
    return html
  }
  function mapSidePanel(fm, extra) {
    var obj = fm ? mapObject(fm) : null
    var rels = relations().filter(function (r) { return (r.sourceId === fm || r.targetId === fm) && r.status === 'confirmed' })
    return '<aside class="mapSide"><div class="card"><div class="sectionTitle"><span>当前关注</span>' + (obj ? '<button class="btn sm ghost" data-act="map-clear-focus" title="清除关注">清除</button>' : '') + '</div>' +
      (obj ? '<b style="font-size:13px">' + esc(obj.title) + '</b><div class="row mt8"><span class="tag">' + esc(obj.kind === 'node' ? nodeTypeLabel(obj.type) : label(TYPE_LABEL, obj.type)) + '</span>' + statusTag(obj.status) + '</div><div class="rowSub mt8">' + esc(obj.kind === 'node' ? '知识对象' : obj.kind === 'entry' ? '记忆' : obj.kind) + ' · ' + rels.length + ' 条已确认关系</div><div class="row mt8"><button class="btn sm" data-act="map-open-detail" data-id="' + esc(obj.id) + '">打开详情</button>' + (obj.kind === 'node' ? '<button class="btn sm ghost" data-act="map-link-open" data-id="' + esc(obj.id) + '">关联记忆</button>' : '') + (entryById(obj.id) ? '<button class="btn sm ghost" data-act="locate-map-entry" data-id="' + esc(obj.id) + '">' + icon('map', 12) + ' 定位</button>' : '') + '</div>' : '<div class="muted small">尚未选择对象。点击图中的节点，或在结构大纲里选择。</div>') + '</div>' +
      (extra || '') +
      '<div class="card"><div class="sectionTitle"><span>图例</span></div><div class="legend"><div><span class="legendLine solid"></span>已确认关系</div><div><span class="legendLine dash"></span>AI 建议（默认关闭）</div><div><span class="legendLine dot"></span>结构归属（不是知识关系）</div><div><span class="legendDot" style="background:var(--accent)"></span>项目 / 系统对象</div><div><span class="legendDot" style="background:var(--ok)"></span>已生效记忆</div></div><div class="notice mt12 small">连线只表达已有依据。没有确认关系时留白，不为“看起来完整”而编造关联。</div></div></aside>'
  }
  function mapSearchSide() { return '' }
  function mapActiveEntries() { return entries().filter(function (e) { return e.status === 'active' }) }
  function structureNodes() { return nodes().filter(function (n) { return !n.mergedIntoId && n.status !== 'archived' && n.status !== 'merged' }) }
  function orgSummaryHtml() {
    var o = D().organization || {}
    var list = Array.isArray(o.nodes) ? o.nodes : structureNodes()
    var inferred = list.filter(function (n) { return n.structureState === 'inferred' || n.status === 'inferred' }).length
    var cov = o.coverage || {}
    var total = num(cov.total)
    var classified = num(cov.classified)
    var ratio = cov.ratio
    if (ratio === undefined) ratio = total ? classified / total : 0
    var unclassified = Array.isArray(o.unclassified) ? o.unclassified.length : 0
    var tempGroups = Array.isArray(o.temporaryGroups) ? o.temporaryGroups : []
    var html = '<section class="card orgBanner"><div class="between" style="align-items:flex-start;flex-wrap:wrap;gap:8px"><div><div class="row"><b>项目知识结构</b><span class="tag ' + (inferred ? 'warn' : 'ok') + '">' + (inferred ? inferred + ' 个 AI 推断节点' : '结构已确认') + '</span><span class="tag">' + classified + ' / ' + total + ' 条归类依据</span>' + (unclassified ? '<span class="tag">' + unclassified + ' 条未归类</span>' : '') + '</div><div class="rowSub" style="margin-top:5px">自动构建只按现行记忆、集合、标签、领域与学习文档归纳；临时分组不写库，AI 推断不当作正式业务依赖。</div></div><div class="rowActions">' +
      (inferred ? '<button class="btn sm primary" type="button" data-act="org-accept-all">批量接受 ' + inferred + ' 条结构建议</button>' : '') +
      '<button class="btn sm" type="button" data-act="org-build">重新构建</button>' +
      ((o.canUndo || (o.lastRun && o.lastRun.undoAvailable)) ? '<button class="btn sm ghost" type="button" data-act="org-undo">撤销最近一次整理</button>' : '') + '</div></div>' +
      '<div class="orgCoverage"><div class="between small"><span>明确归属覆盖率</span><b>' + pct(ratio) + '%</b></div><div class="bar"><i style="width:' + pct(ratio) + '%"></i></div></div>'
    if (tempGroups.length) html += '<div class="orgTemp"><span class="faint small">临时分组（只用于浏览）</span>' + tempGroups.slice(0, 12).map(function (g) { return '<span class="tag">' + esc(g.name || g.title || g.key) + ' · ' + ((g.entryIds || g.items || g.count || 0).length || g.count || 0) + '</span>' }).join('') + '</div>'
    html += '</section>'
    return html
  }
  function mapNodeMemories(n, active) {
    var pool = active || mapActiveEntries()
    if (!n) return []
    return pool.filter(function (e) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0 })
  }
  function mapTypeClass(type) { return type === 'project' ? 'project' : (type === 'workflow' ? 'workflow' : (type === 'system' || type === 'subsystem' ? 'system' : 'other')) }
  function panoramaStats() {
    var ns = structureNodes()
    var root = ns.find(function (n) { return n.nodeType === 'project' }) || null
    var typeOrder = { system: 0, subsystem: 1, workflow: 2, concept: 3, method: 4, principle: 5, preference: 6 }
    var children = ns.filter(function (n) { return !root || n.id !== root.id }).slice().sort(function (a, b) {
      var oa = typeOrder[a.nodeType] === undefined ? 9 : typeOrder[a.nodeType], ob = typeOrder[b.nodeType] === undefined ? 9 : typeOrder[b.nodeType]
      return oa - ob || String(a.title || '').localeCompare(String(b.title || ''))
    })
    var active = mapActiveEntries()
    var linkedIds = {}
    ns.forEach(function (n) { (n.relatedMemoryIds || []).forEach(function (id) { linkedIds[id] = true }) })
    active.forEach(function (e) { if ((e.nodeIds || []).some(function (id) { return Boolean(nodeById(id)) })) linkedIds[e.id] = true })
    var linkedCount = active.filter(function (e) { return Boolean(linkedIds[e.id]) }).length
    var pending = children.filter(function (n) { return mapNodeMemories(n, active).length === 0 })
    var counts = {}
    children.forEach(function (n) { counts[n.nodeType || 'other'] = (counts[n.nodeType || 'other'] || 0) + 1 })
    var nodeSet = {}; ns.forEach(function (n) { nodeSet[n.id] = true })
    var objectRelations = relations().filter(function (r) { return r.status === 'confirmed' && nodeSet[r.sourceId] && nodeSet[r.targetId] }).length
    return { ns: ns, root: root, children: children, active: active, linkedCount: linkedCount, unlinked: active.length - linkedCount, pending: pending, counts: counts, objectRelations: objectRelations }
  }
  function panoramaVerdict(p) {
    if (!p.ns.length) return '还没有知识对象。先在经典界面创建对象，或到记忆库里整理现行记忆。'
    var parts = []
    var noStructural = ['system', 'concept', 'principle'].every(function (t) { return !p.counts[t] })
    if (noStructural && p.children.length) parts.push('还没有系统 / 概念 / 原则类对象')
    if (p.pending.length) parts.push(p.pending.length + ' 个对象还没有挂接记忆')
    if (p.unlinked > 0) parts.push(p.unlinked + ' 条现行记忆尚未挂到对象上')
    if (p.children.length > 1 && p.objectRelations === 0) parts.push('对象之间还没有已确认关系')
    if (!parts.length) {
      var rate = p.active.length ? Math.round(p.linkedCount / p.active.length * 100) : 0
      return '结构已成形：' + p.children.length + ' 个知识对象、' + p.objectRelations + ' 条对象间确认关系，记忆挂接率 ' + rate + '%。'
    }
    return '结构偏薄：' + parts.join('；') + '。'
  }
  function panoramaGuideHtml() {
    return '<div class="mapGuideSteps"><div><b>①</b>先看结论条：对象多少、挂了多少、缺什么。</div><div><b>②</b>再看按类型分组的对象；标着「待关联记忆」的就是待办。</div><div><b>③</b>想知道谁影响谁，去「关系网络」或「影响分析」。</div></div><div class="mapGuideNote">对象分组只表示属于这个项目及它的类型，不代表业务关系；AI 建议关系默认不显示、不参与推断。</div>'
  }
  function panoramaLegendHtml() {
    return '<div class="panoLegend">' +
      '<div><span class="legendSwatch workflow"></span><span>橙色：工作流程</span></div>' +
      '<div><span class="legendSwatch system"></span><span>蓝色：系统 / 子系统</span></div>' +
      '<div><span class="legendSwatch"></span><span>灰色：概念 / 方法 / 原则 / 偏好等其他类型</span></div>' +
      '<div><span class="legendSwatch root"></span><span>浅紫卡片：当前空间的项目根</span></div>' +
      '<div><span class="tag warn">待关联记忆</span><span>该对象名下还没有现行记忆，点「去关联」处理</span></div>' +
      '<div><span class="tag ok">已挂接</span><span>对象名下现行记忆的数量</span></div>' +
      '</div><div class="legendNote">本页不画关系线：结构归属与已确认关系只在「关系网络」「影响分析」里出现；AI 建议关系默认关闭。</div>'
  }
  function mapNarrowBar(fm) {
    var obj = fm ? mapObject(fm) : null
    var focus = obj ? '<div class="mapBarFocus"><span class="faint">当前关注</span><b title="' + esc(obj.title) + '">' + esc(obj.title) + '</b><button type="button" class="btn sm ghost" data-act="map-open-detail" data-id="' + esc(obj.id) + '">打开</button></div>' : '<div class="mapBarFocus"><span class="faint">未选中对象</span></div>'
    return '<div class="mapNarrowBar" aria-label="读图工具条"><div class="mapBarRow">' + focus +
      '<div class="mapBarTools"><details class="mapBarPop"><summary>图例</summary><div class="mapBarPopBody">' + panoramaLegendHtml() + '</div></details><details class="mapBarPop"><summary>怎么看这张图</summary><div class="mapBarPopBody">' + panoramaGuideHtml() + '</div></details></div>' +
      '</div></div>'
  }
  function mapFocusCard(fm) {
    var obj = fm ? mapObject(fm) : null
    var inner = ''
    if (obj) {
      var rels = relations().filter(function (r) { return (r.sourceId === obj.id || r.targetId === obj.id) && r.status === 'confirmed' })
      var linked = obj.kind === 'node' ? mapNodeMemories(obj.obj, mapActiveEntries()).length : 0
      var focusTypeLabel = obj.kind === 'node' ? nodeTypeLabel(obj.type) : (obj.kind === 'entry' ? label(TYPE_LABEL, obj.type) : obj.type)
      inner = '<b class="focusTitle" title="' + esc(obj.title) + '">' + esc(obj.title) + '</b><div class="row mt8"><span class="tag">' + esc(focusTypeLabel) + '</span>' + statusTag(obj.status || 'active') + '</div>' +
        '<div class="rowSub mt8">' + esc(obj.kind === 'node' ? '知识对象 · ' + nodeTypeLabel(obj.type) + ' · 已挂接 ' + linked + ' 条现行记忆' : obj.kind === 'entry' ? '记忆 · ' + rels.length + ' 条已确认关系' : obj.kind) + '</div>' +
        '<div class="row mt8"><button type="button" class="btn sm" data-act="map-open-detail" data-id="' + esc(obj.id) + '">打开详情</button>' +
        (obj.kind === 'node' ? '<button type="button" class="btn sm ghost" data-act="map-link-open" data-id="' + esc(obj.id) + '">关联记忆</button>' : '') +
        (S.map.focusId ? '<button type="button" class="btn sm ghost" data-act="map-clear-focus" title="清除关注">清除</button>' : '') + '</div>'
    } else {
      inner = '<div class="muted small">尚未选择对象。点击下方对象卡片查看详情与关联记忆。</div>'
    }
    return '<div class="card mapFocusCard"><div class="sectionTitle"><span>当前关注</span></div>' + inner + '</div>'
  }
  function mapTrailCard() {
    var trail = (S.map.trail || []).filter(function (id) { return Boolean(mapObject(id)) })
    if (trail.length < 2) return ''
    return '<div class="card"><div class="sectionTitle"><span>浏览轨迹</span><small>' + trail.length + ' 个</small></div><div class="trailList">' + trail.slice(-6).map(function (id) {
      return '<button type="button" class="trailChip' + (id === (S.map.focusId || '') ? ' active' : '') + '" data-act="map-focus" data-id="' + esc(id) + '" title="' + esc(mapTitle(id)) + '">' + esc(mapTitle(id)) + '</button>'
    }).join('') + '</div></div>'
  }
  function panoramaSummary(p) {
    var stats = [
      ['知识对象', String(p.ns.length), ''],
      ['现行记忆', String(p.active.length), ''],
      ['已挂接记忆', p.linkedCount + ' / ' + p.active.length, ''],
      ['对象间确认关系', String(p.objectRelations), ''],
      ['待关联对象', String(p.pending.length), p.pending.length ? ' warn' : ' ok']
    ]
    var html = '<div class="card ovSummary"><div class="ovStats">' + stats.map(function (s) { return '<span class="ovStat' + s[2] + '"><b>' + esc(s[1]) + '</b>' + esc(s[0]) + '</span>' }).join('') + '</div>'
    var warnTone = p.pending.length > 0 || p.unlinked > 0 || p.ns.length <= 1
    html += '<div class="ovVerdict' + (warnTone ? ' warn' : ' ok') + '"><span class="ovVerdictDot"></span><span>' + esc(panoramaVerdict(p)) + '</span></div>'
    var actions = ''
    if (p.pending.length) actions += '<button type="button" class="btn primary" data-act="map-link-open" data-id="' + esc(p.pending[0].id) + '" title="' + esc('先处理：' + p.pending[0].title) + '">处理待关联记忆（' + p.pending.length + '）</button>'
    if (p.unlinked > 0) actions += '<button type="button" class="btn' + (p.pending.length ? ' ghost' : '') + '" data-act="nav" data-page="map" data-sub="outline">查看未归属记忆（' + p.unlinked + '）</button>'
    if (actions) html += '<div class="ovActions">' + actions + '</div>'
    html += '</div>'
    return html
  }
  function panoramaStartHtml(p) {
    var title = p.root ? '项目根下还没有知识对象' : '还没有知识对象'
    return '<div class="ovStart"><div class="ovStartTitle">' + title + '</div><p class="ovStartText">项目结构从知识对象开始：先建立对象，再把相关记忆挂上去。挂接只表示归属，不会创建关系或确认 AI 建议。</p><ol class="ovSteps"><li><b>建立对象</b><span>在经典界面新建系统、流程、概念等知识对象。</span></li><li><b>挂上记忆</b><span>回到这里，点对象的「关联记忆」，勾选属于它的现行记忆。</span></li><li><b>确认关系</b><span>需要表达依赖 / 影响时，再到「关系网络」或分诊台确认。</span></li></ol><div class="row"><button type="button" class="btn" data-act="open-legacy">打开经典界面新建对象</button><button type="button" class="btn ghost" data-act="nav" data-page="lib">去记忆库</button></div></div>'
  }
  function mapPanorama(fm) {
    var p = panoramaStats()
    var html = orgSummaryHtml() + panoramaSummary(p)
    html += '<div class="mapGrid overviewGrid"><div class="ovMain">'
    if (p.root) {
      var rootLinked = mapNodeMemories(p.root, p.active).length
      html += '<button type="button" class="ovRoot' + (fm === p.root.id ? ' active' : '') + '" data-act="map-focus" data-id="' + esc(p.root.id) + '" title="' + esc(p.root.title) + '"><span class="ovRootIcon" aria-hidden="true">项</span><span class="ovRootBody"><span class="ovRootTitle">' + esc(p.root.title) + '</span><span class="ovRootMeta">项目根 · ' + p.children.length + ' 个知识对象 · ' + p.active.length + ' 条现行记忆' + (rootLinked ? ' · 已挂接 ' + rootLinked + ' 条' : '') + '</span></span></button>'
    }
    if (!p.children.length) {
      html += panoramaStartHtml(p)
    } else {
      var typeOrder = ['system', 'subsystem', 'workflow', 'concept', 'method', 'principle', 'preference']
      Object.keys(p.counts).forEach(function (t) { if (typeOrder.indexOf(t) < 0) typeOrder.push(t) })
      var shown = 0
      typeOrder.forEach(function (t) {
        var items = p.children.filter(function (n) { return (n.nodeType || 'other') === t })
        if (!items.length || shown >= 60) return
        items = items.slice(0, 60 - shown); shown += items.length
        html += '<section class="ovGroup" data-type="' + esc(t) + '"><div class="ovGroupHead"><span class="ovTypeBar ' + mapTypeClass(t) + '"></span><h4>' + esc(nodeTypeLabel(t)) + '</h4><span class="ovGroupCount">' + p.counts[t] + '</span></div><div class="ovCards">' + items.map(function (n) {
          var linked = mapNodeMemories(n, p.active).length
          return '<div class="ovCard' + (fm === n.id ? ' active' : '') + (linked ? '' : ' pending') + '"><button type="button" class="ovCardMain" data-act="map-focus" data-id="' + esc(n.id) + '" title="' + esc(n.title) + '"><span class="ovTypeBar ' + mapTypeClass(n.nodeType) + '"></span><span class="ovCardBody"><span class="ovTitle">' + esc(n.title) + '</span><span class="ovMeta">' + esc(nodeTypeLabel(n.nodeType)) + ' · ' + (linked ? '已挂接 ' + linked + ' 条现行记忆' : '待关联记忆') + '</span></span></button><div class="ovCardFoot"><button type="button" class="btn sm' + (linked ? ' ghost' : '') + '" data-act="map-link-open" data-id="' + esc(n.id) + '" title="' + esc('为「' + n.title + '」关联现行记忆') + '">' + (linked ? '关联记忆' : '去关联') + '</button></div></div>'
        }).join('') + '</div></section>'
      })
      if (p.children.length > 60) html += '<div class="faint small">当前仅显示前 60 个对象，完整列表见「结构大纲」。</div>'
      var gaps = ['system', 'concept', 'principle'].filter(function (t) { return !p.counts[t] })
      if (gaps.length) html += '<div class="ovGap"><div class="ovGapMain"><div class="ovGapTitle">尚未建立<span class="ovGapTypes">' + gaps.map(function (t) { return esc(nodeTypeLabel(t) + ' 0') }).join(' · ') + '</span></div><div class="ovGapNote">项目结构目前主要靠现有对象支撑。等有稳定的模块、概念或原则再建对象，不必为了凑齐类型硬造。</div></div></div>'
    }
    html += '</div>'
    html += '<aside class="mapSide">' + mapFocusCard(fm) + '<div class="card"><div class="sectionTitle"><span>全景读法</span></div>' + panoramaGuideHtml() + '</div><div class="card"><div class="sectionTitle"><span>图例</span></div>' + panoramaLegendHtml() + '</div>' + mapTrailCard() + '</aside>'
    html += '</div>'
    return html
  }
  function nodeTypeLabel(type) { return { project: '项目根', system: '系统', subsystem: '子系统', workflow: '工作流程', concept: '概念', method: '方法', principle: '原则', preference: '偏好' }[type] || type || '对象' }
  function confirmedEdges(includeSuggested) {
    var ids = new Set(nodes().map(function (n) { return n.id }).concat(entries().filter(function (e) { return e.status === 'active' }).map(function (e) { return e.id })))
    return relations().filter(function (r) { return ids.has(r.sourceId) && ids.has(r.targetId) && (r.status === 'confirmed' || (includeSuggested && r.status === 'suggested')) })
  }
  function hashNum(str) { var h = 2166136261; for (var i = 0; i < String(str).length; i++) { h ^= String(str).charCodeAt(i); h = Math.imul(h, 16777619) } return (h >>> 0) / 4294967295 }
  function networkLayout(includeSuggested) {
    var key = D().spaceId + '|' + entries().length + '|' + nodes().length + '|' + relations().filter(function (r) { return r.status === 'confirmed' || r.status === 'suggested' }).length + '|' + (includeSuggested ? '1' : '0')
    if (NET_CACHE.key === key && NET_CACHE.layout) return NET_CACHE.layout
    var active = entries().filter(function (e) { return e.status === 'active' })
    var items = nodes().map(function (n) { return { id: n.id, title: n.title, type: n.nodeType, kind: 'node' } }).concat(active.map(function (e) { return { id: e.id, title: e.title, type: e.type, kind: 'entry' } }))
    var index = {}
    items.forEach(function (it, i) { index[it.id] = i; it.i = i; it.x = 0; it.y = 0; it.vx = 0; it.vy = 0; it.deg = 0 })
    var edges = confirmedEdges(includeSuggested).filter(function (r) { return index[r.sourceId] !== undefined && index[r.targetId] !== undefined })
    edges.forEach(function (r) { items[index[r.sourceId]].deg++; items[index[r.targetId]].deg++ })
    // 确定性初始位置：知识对象集中在上方/右侧，记忆按类型落入环形聚类，再运行少量斥力/弹簧迭代。
    var typeAnchors = {}
    var types = uniq(active.map(function (e) { return e.type }))
    types.forEach(function (t, i) {
      var ang = -Math.PI / 2 + (i / Math.max(1, types.length)) * Math.PI * 2
      typeAnchors[t] = { x: 460 + Math.cos(ang) * (t === 'rule' || t === 'decision' ? 150 : 235), y: 310 + Math.sin(ang) * (t === 'rule' || t === 'decision' ? 125 : 195) }
    })
    var nodeAnchor = { x: 760, y: 105 }
    items.forEach(function (it) {
      var a = it.kind === 'node' ? nodeAnchor : (typeAnchors[it.type] || { x: 460, y: 310 })
      var jx = (hashNum(it.id + 'x') - .5) * (it.kind === 'node' ? 190 : 105)
      var jy = (hashNum(it.id + 'y') - .5) * (it.kind === 'node' ? 120 : 82)
      it.ax = a.x + jx; it.ay = a.y + jy; it.x = it.ax; it.y = it.ay
    })
    var linkList = edges.slice().sort(function (a, b) { return (items[index[b.sourceId]].deg + items[index[b.targetId]].deg) - (items[index[a.sourceId]].deg + items[index[a.targetId]].deg) }).slice(0, 120)
    for (var iter = 0; iter < 70; iter++) {
      for (var i = 0; i < items.length; i++) {
        var a = items[i]
        for (var j = i + 1; j < items.length; j++) {
          var b = items[j], dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy
          if (d2 < 1) { dx = (hashNum(a.id + b.id) - .5) * 2; dy = 1; d2 = 2 }
          if (d2 < 5200) {
            var f = 26 / d2
            var fx = dx * f, fy = dy * f
            a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy
          }
        }
      }
      linkList.forEach(function (r) {
        var a = items[index[r.sourceId]], b = items[index[r.targetId]], dx = b.x - a.x, dy = b.y - a.y, dist = Math.sqrt(dx * dx + dy * dy) || 1
        var want = r.relationType === 'conflicts_with' ? 120 : 92
        var f = (dist - want) * 0.006 / dist
        if (r.status !== 'suggested' || includeSuggested) { a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f }
      })
      items.forEach(function (it) {
        it.vx += (it.ax - it.x) * 0.012; it.vy += (it.ay - it.y) * 0.012
        it.vx *= 0.78; it.vy *= 0.78
        it.x = Math.max(24, Math.min(896, it.x + it.vx)); it.y = Math.max(24, Math.min(596, it.y + it.vy))
      })
    }
    NET_CACHE = { key: key, layout: { items: items, edges: edges } }
    return NET_CACHE.layout
  }
  function mapNetwork(fm) {
    var includeSuggested = Boolean(S.map.showSuggested)
    var net = networkLayout(includeSuggested)
    var items = net.items, edges = net.edges
    var by = {}; items.forEach(function (it) { by[it.id] = it })
    var neighborSet = {}
    if (fm) {
      neighborSet[fm] = true
      edges.filter(function (r) { return r.status === 'confirmed' }).forEach(function (r) { if (r.sourceId === fm) neighborSet[r.targetId] = true; if (r.targetId === fm) neighborSet[r.sourceId] = true })
    }
    var z = Number(S.map.zoom) || 1
    var px = Number(S.map.panX) || 0, py = Number(S.map.panY) || 0
    var svg = '<svg id="mapSvg" viewBox="0 0 920 620" role="img" aria-label="已确认知识关系网络">'
    svg += '<g id="mapViewport" transform="translate(' + px + ' ' + py + ') scale(' + z + ')">'
    edges.forEach(function (r) {
      var a = by[r.sourceId], b = by[r.targetId]
      var isSug = r.status === 'suggested'
      if (isSug && !includeSuggested) return
      var activeEdge = fm && (r.sourceId === fm || r.targetId === fm)
      if (fm && !activeEdge) return
      var color = r.relationType === 'conflicts_with' ? 'var(--danger)' : isSug ? 'var(--warn)' : 'var(--muted)'
      svg += '<line x1="' + a.x.toFixed(1) + '" y1="' + a.y.toFixed(1) + '" x2="' + b.x.toFixed(1) + '" y2="' + b.y.toFixed(1) + '" stroke="' + color + '" stroke-width="' + (activeEdge ? 1.8 : 1) + '" stroke-opacity="' + (activeEdge ? .85 : (isSug ? .18 : .3)) + '"' + (isSug ? ' stroke-dasharray="4 4"' : '') + ' pointer-events="none"/>'
    })
    items.forEach(function (it) {
      var isFocus = it.id === fm, isNeighbor = Boolean(neighborSet[it.id])
      var dim = fm && !isFocus && !isNeighbor
      var r = it.kind === 'node' ? (it.type === 'project' ? 10 : 7.5) : (it.deg >= 2 ? 5.4 : 4.2)
      var fill = it.kind === 'node' ? (it.type === 'project' ? 'var(--accent)' : 'var(--accent2)') : (it.type === 'decision' || it.type === 'rule' ? 'var(--ok)' : 'color-mix(in srgb,var(--ok) 55%,var(--muted))')
      var showLabel = isFocus || isNeighbor || (it.kind === 'node' && (it.type === 'project' || it.deg > 0 || it.id === fm)) || (!fm && it.kind === 'entry' && it.deg >= 1)
      svg += '<g class="mapNode" data-act="map-focus" data-id="' + esc(it.id) + '" opacity="' + (dim ? .22 : 1) + '"><circle cx="' + it.x.toFixed(1) + '" cy="' + it.y.toFixed(1) + '" r="' + (isFocus ? r + 4 : r) + '" fill="' + fill + '" stroke="' + (isFocus ? 'var(--text)' : 'var(--panel)') + '" stroke-width="' + (isFocus ? 2 : 1) + '"/>'
      if (showLabel) svg += '<text x="' + (it.x + r + 4).toFixed(1) + '" y="' + (it.y + 3).toFixed(1) + '" font-size="' + (isFocus ? 11.5 : 10) + '" font-weight="' + (isFocus ? 700 : 500) + '" fill="var(--text)" pointer-events="none">' + esc(trimText(it.title, it.kind === 'node' ? 16 : 15)) + '</text>'
      svg += '<title>' + esc(it.title) + ' · ' + esc(it.kind === 'node' ? nodeTypeLabel(it.type) : label(TYPE_LABEL, it.type)) + ' · ' + it.deg + ' 条关系</title></g>'
    })
    svg += '</g></svg>'
    var neighbors = fm ? edges.filter(function (r) { return r.status === 'confirmed' && (r.sourceId === fm || r.targetId === fm) }) : []
    var extra = '<div class="card"><div class="sectionTitle"><span>关系显示</span></div><label class="row small" style="cursor:pointer"><input type="checkbox" class="check" id="mapSuggestedToggle"' + (includeSuggested ? ' checked' : '') + '><span>包含 AI 建议关系（' + relations().filter(function (r) { return r.status === 'suggested' }).length + '）</span></label><div class="notice small mt8">建议关系只作线索，默认不显示、不参与「影响分析」。</div></div>' +
      '<div class="card"><div class="sectionTitle"><span>已确认邻居</span><small>' + neighbors.length + '</small></div>' + (neighbors.length ? neighbors.slice(0, 8).map(function (r) { var other = r.sourceId === fm ? r.targetId : r.sourceId; return '<div class="listRow"><div class="rowMain" data-act="map-focus" data-id="' + esc(other) + '"><div class="rowTitle">' + esc(trimText(mapTitle(other), 26)) + '</div><div class="rowSub">' + esc(relLabel(r.relationType)) + ' · ' + esc(r.description || '') + '</div></div></div>' }).join('') : '<div class="muted small">当前关注对象没有已确认关系。可以切到「项目全景」或「结构大纲」查看归属。</div>') + '</div>'
    var overlay = '<div class="mapZoom"><button class="btn sm" data-act="map-zoom" data-dir="in" title="放大">＋</button><button class="btn sm" data-act="map-zoom" data-dir="out" title="缩小">－</button><button class="btn sm" data-act="map-zoom" data-dir="reset" title="重置缩放">1:1</button><span class="small faint">' + Math.round(z * 100) + '% · 拖动平移 · 滚轮缩放</span></div>'
    return '<div class="mapGrid"><div><div class="mapCanvas networkCanvas">' + svg + overlay + '</div><div class="row mt8 small faint"><span>已绘制 ' + items.filter(function (i) { return i.kind === 'node' }).length + ' 个知识对象、' + items.filter(function (i) { return i.kind === 'entry' }).length + ' 条现行记忆与 ' + (fm ? '当前关注相关' : '') + ' ' + (fm ? edges.filter(function (r) { return r.status === 'confirmed' && (r.sourceId === fm || r.targetId === fm) }).length : edges.filter(function (r) { return r.status === 'confirmed' }).length) + ' 条已确认关系' + (fm ? '（焦点模式：其余连线已淡出）' : '') + '</span></div></div>' + mapSidePanel(fm, extra) + '</div>'
  }
  function mapOutline(fm) {
    var ns = structureNodes()
    var root = ns.find(function (n) { return n.nodeType === 'project' })
    var groups = {}
    ns.forEach(function (n) { if (root && n.id === root.id) return; var t = n.parentNodeId || n.nodeType || 'other'; if (!groups[t]) groups[t] = []; groups[t].push(n) })
    var linkedEntries = entries().filter(function (e) { return e.status === 'active' && (ns.some(function (n) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 }) || (e.nodeIds || []).some(function (id) { return nodeById(id) })) })
    var unassigned = entries().filter(function (e) { return e.status === 'active' && linkedEntries.indexOf(e) < 0 })
    var html = orgSummaryHtml() + '<div class="outlineWrap">'
    var o = D().organization || {}
    if (Array.isArray(o.temporaryGroups) && o.temporaryGroups.length) {
      html += '<section class="card"><div class="sectionTitle"><span>临时分组</span><small>来自集合、标签或领域；不写入知识对象</small></div><div class="row">' + o.temporaryGroups.map(function (g) { return '<span class="tag accent" title="' + esc(g.reason || g.source || '') + '">' + esc(g.name || g.title || g.key) + ' · ' + num((g.entryIds || []).length || g.count) + '</span>' }).join('') + '</div></section>'
    }
    if (Array.isArray(o.unclassified) && o.unclassified.length) {
      html += '<section class="card"><div class="sectionTitle"><span>无法可靠归类</span><small>' + o.unclassified.length + ' 条 · 保留在未归类区域，不硬凑结构</small></div><div class="row">' + o.unclassified.slice(0, 18).map(function (u) { var eid = typeof u === 'string' ? u : (u.id || u.entryId); return '<button class="trailChip" type="button" data-act="open-entry" data-id="' + esc(eid || '') + '">' + esc(typeof u === 'string' ? entryTitle(u) : (u.title || entryTitle(eid))) + '</button>' }).join('') + '</div></section>'
    }
    html += '<section class="card"><div class="sectionTitle"><span>知识对象树</span><small>' + ns.length + ' 个对象</small></div>'
    if (root) html += '<div class="treeRoot" data-act="map-focus" data-id="' + esc(root.id) + '"><span class="treeBullet">' + icon('folder', 14) + '</span><b>' + esc(root.title) + '</b><span class="tag accent">项目根</span></div>'
    Object.keys(groups).forEach(function (key) {
      var list = groups[key]
      var groupTitle = nodeById(key) ? nodeById(key).title : nodeTypeLabel(key)
      html += '<div class="treeBranch"><div class="treeBranchTitle"><span>' + esc(groupTitle) + '</span><span class="faint small">' + list.length + '</span></div>' + list.map(function (n) {
        var mem = entries().filter(function (e) { return e.status === 'active' && ((n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0) })
        return '<div class="treeNode' + (fm === n.id ? ' active' : '') + '" data-act="map-focus" data-id="' + esc(n.id) + '"><div class="between"><b>' + esc(n.title) + '</b>' + (fm === n.id ? '<span class="tag accent">当前</span>' : '') + '</div><div class="rowSub">' + esc(nodeTypeLabel(n.nodeType)) + ' · ' + mem.length + ' 条关联记忆' + (mem.length ? '：' + esc(mem.slice(0, 2).map(function (e) { return e.title }).join(' / ')) : '') + '</div></div>'
      }).join('') + '</div>'
    })
    if (!ns.length) html += '<div class="empty">当前空间还没有知识对象。</div>'
    html += '</section>'
    html += '<section class="card"><div class="sectionTitle"><span>集合与记忆区</span><small>' + collections().length + ' 个集合</small></div>' + (collections().length ? collections().map(function (c) {
      return '<div class="treeNode' + (fm === c.id ? ' active' : '') + '" data-act="map-focus" data-id="' + esc(c.id) + '"><div class="between"><b>' + esc(c.name) + '</b><span class="tag">' + (c.memberIds || []).length + '</span></div><div class="rowSub">' + esc(trimText(c.description || '未填写集合说明', 70)) + '</div></div>'
    }).join('') : '<div class="empty">还没有集合。可在记忆库的「更多 → 管理集合」中创建。</div>') + '</section>'
    html += '<section class="card"><div class="sectionTitle"><span>未归属到对象的现行记忆</span><small>' + unassigned.length + ' 条</small></div>' + (unassigned.length ? unassigned.slice(0, 14).map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(label(TYPE_LABEL, e.type)) + ' · ' + esc(fmtDay(e.updatedAt)) + '</div></div></div>' }).join('') + (unassigned.length > 14 ? '<div class="faint small mt8">另有 ' + (unassigned.length - 14) + ' 条，完整列表见记忆库。</div>' : '') : '<div class="empty">所有现行记忆都已关联到知识对象。</div>') + '</section></div>'
    return html
  }
  function mapImpact(fm) {
    var includeSuggested = Boolean(S.map.showSuggested)
    var rels = relations().filter(function (r) { return (r.status === 'confirmed' || (includeSuggested && r.status === 'suggested')) && (r.sourceId === fm || r.targetId === fm) })
    var upstream = rels.filter(function (r) { return r.targetId === fm })
    var downstream = rels.filter(function (r) { return r.sourceId === fm })
    var conflicts = rels.filter(function (r) { return r.relationType === 'conflicts_with' })
    // 二跳下游可达范围（只走已确认关系）
    var seen = {}; seen[fm] = true; var frontier = [fm]; var reach = []
    for (var hop = 0; hop < 2; hop++) {
      var next = []
      relations().filter(function (r) { return r.status === 'confirmed' && frontier.indexOf(r.sourceId) >= 0 && !seen[r.targetId] }).forEach(function (r) { seen[r.targetId] = true; next.push(r.targetId); reach.push(r.targetId) })
      frontier = next
    }
    function col(list, reverse) {
      if (!list.length) return '<div class="empty small">没有已确认关系</div>'
      return list.map(function (r) { var other = reverse ? r.sourceId : r.targetId; return '<div class="listRow"><div class="rowMain" data-act="map-focus" data-id="' + esc(other) + '"><div class="rowTitle">' + esc(trimText(mapTitle(other), 30)) + '</div><div class="rowSub">' + esc(relLabel(r.relationType)) + (r.status === 'suggested' ? ' · AI 建议' : ' · 已确认') + '</div></div></div>' }).join('')
    }
    var html = '<div class="card mb12"><div class="between"><div><b style="font-size:14px">' + esc(mapTitle(fm)) + '</b><div class="rowSub">影响范围只沿已确认关系计算；' + (includeSuggested ? '当前额外展示 AI 建议。' : 'AI 建议关系默认不参与，避免把猜测当结论。') + '</div></div><label class="row small" style="cursor:pointer"><input type="checkbox" class="check" id="mapSuggestedToggle"' + (includeSuggested ? ' checked' : '') + '><span>包含 AI 建议</span></label></div>' +
      '<div class="statGrid mt12"><div class="stat"><b>' + upstream.length + '</b><span>直接影响它的上游</span></div><div class="stat"><b>' + downstream.length + '</b><span>它直接影响的下游</span></div><div class="stat"><b>' + reach.length + '</b><span>两跳内可达</span></div><div class="stat"><b>' + conflicts.length + '</b><span>冲突关系</span></div></div></div>'
    html += '<div class="impactCols"><div class="impactBox"><h4>上游 · 影响它的依据 / 来源</h4>' + col(upstream, true) + '</div><div class="impactBox"><h4>当前对象</h4><div class="card" style="border:0;padding:8px 4px"><b>' + esc(mapTitle(fm)) + '</b><div class="rowSub mt8">' + (entryById(fm) ? esc(label(TYPE_LABEL, entryById(fm).type)) + ' · ' + esc(label(STATUS_LABEL, entryById(fm).status)) : nodeById(fm) ? esc(nodeTypeLabel(nodeById(fm).nodeType)) : '对象') + '</div><div class="row mt8"><button class="btn sm" data-act="map-open-detail" data-id="' + esc(fm) + '">打开详情</button></div></div></div><div class="impactBox"><h4>下游 · 会被它改变的对象</h4>' + col(downstream, false) + '</div></div>'
    if (reach.length) html += '<div class="card mt12"><div class="sectionTitle"><span>两跳内可影响到的对象</span><small>' + reach.length + '</small></div><div class="row">' + reach.slice(0, 18).map(function (id) { return '<button class="trailChip" data-act="map-focus" data-id="' + esc(id) + '">' + esc(trimText(mapTitle(id), 26)) + '</button>' }).join('') + '</div></div>'
    return html
  }
  function mapCoverage() {
    var active = entries().filter(function (e) { return e.status === 'active' })
    var ns = nodes()
    var domainCount = {}
    active.forEach(function (e) { (e.domains || []).forEach(function (d) { domainCount[d] = (domainCount[d] || 0) + 1 }) })
    var domainList = Object.keys(domainCount).sort(function (a, b) { return domainCount[b] - domainCount[a] }).slice(0, 12)
    var maxD = domainList.length ? domainCount[domainList[0]] : 1
    var nodeCov = ns.map(function (n) { var count = active.filter(function (e) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0 }).length; return { node: n, count: count } }).sort(function (a, b) { return a.count - b.count })
    var orphan = active.filter(function (e) { return !relations().some(function (r) { return r.sourceId === e.id || r.targetId === e.id }) && !ns.some(function (n) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 }) })
    var noEvidence = active.filter(function (e) { return !(e.evidence || []).length })
    var pm = models().filter(function (m) { return m.scope === 'project' })
    var covered = pm.filter(function (m) { return (m.evidenceCount || 0) > 0 }).length
    var html = '<div class="statGrid mb12"><div class="stat"><b>' + active.length + '</b><span>现行有效记忆</span></div><div class="stat"><b>' + ns.length + '</b><span>知识对象</span></div><div class="stat"><b>' + nodeCov.filter(function (x) { return x.count > 0 }).length + ' / ' + ns.length + '</b><span>有记忆支撑的对象</span></div><div class="stat"><b>' + covered + ' / ' + (pm.length || 14) + '</b><span>项目认知问题已有依据</span></div><div class="stat"><b>' + orphan.length + '</b><span>孤立/未关联记忆</span></div><div class="stat"><b>' + noEvidence.length + '</b><span>缺少证据条目</span></div></div>'
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>领域覆盖</span><small>已标注领域的现行记忆</small></div>' + (domainList.length ? domainList.map(function (d) { return '<div class="mb8"><div class="between small"><span>' + esc(d) + '</span><span class="faint">' + domainCount[d] + '</span></div><div class="bar"><i style="width:' + Math.max(4, Math.round(domainCount[d] / maxD * 100)) + '%"></i></div></div>' }).join('') : '<div class="empty">当前空间的记忆还没有领域标注。可在记忆编辑中补充领域，召回与覆盖分析会随之改善。</div>') + '</section><section class="card"><div class="sectionTitle"><span>对象覆盖</span><small>从缺口最大的对象开始</small></div>' + (nodeCov.length ? nodeCov.slice(0, 14).map(function (x) { return '<div class="listRow"><div class="rowMain" data-act="map-focus" data-id="' + esc(x.node.id) + '"><div class="rowTitle">' + esc(x.node.title) + '</div><div class="rowSub">' + esc(nodeTypeLabel(x.node.nodeType)) + '</div></div><span class="tag ' + (x.count ? 'ok' : 'warn') + '">' + x.count + ' 条记忆</span></div>' }).join('') : '<div class="empty">还没有知识对象。</div>') + '</section></div>'
    if (orphan.length) html += '<section class="card mt12"><div class="sectionTitle"><span>孤立 / 尚未归属的记忆</span><small>' + orphan.length + ' 条 · 建议在结构大纲或记忆库补关联</small></div><div class="row">' + orphan.slice(0, 16).map(function (e) { return '<button class="trailChip" data-act="open-entry" data-id="' + esc(e.id) + '">' + esc(trimText(e.title, 28)) + '</button>' }).join('') + '</div>' + (orphan.length > 16 ? '<div class="faint small mt8">另有 ' + (orphan.length - 16) + ' 条。这里的“孤立”指既没有确认关系、也没有被知识对象引用。</div>' : '') + '</section>'
    return html
  }
  function mapHistory() {
    var tl = D().timeline
    var events = tl && Array.isArray(tl.events) ? tl.events.slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')) }) : []
    if (events.length) {
      var kindName = { entry_added: '新增知识', entry_updated: '更新规则', entry_replaced: '口径替代', entry_retired: '旧知识失效', entry_deleted: '删除记忆', relation_added: '建立关系', relation_confirmed: '确认关系', relation_rejected: '拒绝关系', conflict_detected: '发现冲突', system_added: '形成系统模块', system_updated: '更新系统结构', cognition_updated: '认知更新', work_created: '开始工作', work_updated: '推进工作', work_completed: '完成工作', work_update: '工作进度', files_changed: '文件变化', learning_completed: '完成学习', structure_built: '自动构建结构', structure_accepted: '确认结构' }
      var html = '<div class="card"><div class="sectionTitle"><span>知识演化时间线</span><small>来自真实事件与版本时间戳 · ' + events.length + ' 条</small></div>'
      if (tl.weeklyDigest || tl.digest) html += '<div class="notice small mb12"><b>本周知识变化</b>　' + esc(tl.weeklyDigest || tl.digest) + '</div>'
      html += '<div class="timeline">'
      events.slice(0, 160).forEach(function (ev) {
        var clickable = ev.refId && (entryById(ev.refId) || nodeById(ev.refId))
        var act = ev.refType === 'node' && nodeById(ev.refId) ? 'open-node' : (entryById(ev.refId) ? 'open-entry' : '')
        html += '<div class="timelineItem"><div class="timelineDot ' + (/(added|replaced|confirmed|formed|accepted|created)/.test(ev.kind) ? 'active' : /(retired|rejected|deleted|superseded)/.test(ev.kind) ? 'old' : '') + '"></div><div class="timelineDate">' + esc(fmtDay(ev.at)) + '<small>' + esc(ago(ev.at)) + '</small></div><div class="timelineBody"><div class="row">' + (clickable && act ? '<button class="linkBtn" data-act="' + act + '" data-id="' + esc(ev.refId) + '">' + esc(ev.title || '知识变化') + '</button>' : '<b>' + esc(ev.title || '知识变化') + '</b>') + '<span class="tag">' + esc(kindName[ev.kind] || ev.kind || '变化') + '</span>' + (ev.system ? '<span class="tag accent">' + esc(ev.system) + '</span>' : '') + '</div><div class="rowSub">' + esc(trimText(ev.summary || '', 160)) + '</div></div></div>'
      })
      html += '</div>' + (events.length > 160 ? '<div class="faint small mt8">共 ' + events.length + ' 条真实事件，当前显示最近 160 条；3D 星系时间轴可回放完整历史。</div>' : '') + '</div>'
      return html
    }
    var all = entries().slice().sort(function (a, b) { return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) }).slice(0, 70)
    var html = '<div class="card"><div class="sectionTitle"><span>知识演化时间线</span><small>按最近变更倒序 · 显示 ' + all.length + ' 条</small></div><div class="timeline">'
    if (!all.length) html += '<div class="empty">当前空间还没有历史变化。</div>'
    all.forEach(function (e) {
      var replaced = e.supersededBy ? entryTitle(e.supersededBy) : ''
      var replaces = e.supersedes ? entryTitle(e.supersedes) : ''
      html += '<div class="timelineItem"><div class="timelineDot ' + (e.status === 'active' ? 'active' : e.status === 'deprecated' ? 'old' : '') + '"></div><div class="timelineDate">' + esc(fmtDay(e.updatedAt || e.createdAt)) + '<small>' + esc(ago(e.updatedAt || e.createdAt)) + '</small></div><div class="timelineBody"><div class="row"><b class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '" style="cursor:pointer">' + esc(e.title) + '</b>' + typeTag(e.type) + statusTag(e.status) + '</div><div class="rowSub">' + (replaces ? '替代了「' + esc(trimText(replaces, 30)) + '」 · ' : '') + (replaced ? '已被「' + esc(trimText(replaced, 30)) + '」替代 · ' : '') + '有效起始 ' + esc(fmtDay(e.validFrom || e.createdAt)) + (e.validTo ? ' · 失效 ' + esc(fmtDay(e.validTo)) : '') + '</div></div></div>'
    })
    html += '</div></div>'
    return html
  }
  function discoveryTargets() {
    var ns = nodes().filter(function (n) { return !n.mergedIntoId && n.status !== 'archived' }).map(function (n) { return { id: n.id, title: n.title, kind: '知识对象' } })
    var es = entries().filter(function (e) { return e.status === 'active' }).slice(0, 200).map(function (e) { return { id: e.id, title: e.title, kind: '现行记忆' } })
    return ns.concat(es)
  }
  function discoveryRangeSince() {
    var r = S.map.discoveryRange || '30'
    if (r === 'all') return ''
    var days = Number(r) || 30
    return new Date(Date.now() - days * 86400000).toISOString()
  }
  function discoveryFlatItems(type, data) {
    if (!data) return []
    if (type === 'orphans') {
      return [].concat(
        (data.unclassified || []).map(function (x) { return Object.assign({ group: '未归类' }, typeof x === 'string' ? { title: x } : x) }),
        (data.noEvidence || []).map(function (x) { return Object.assign({ group: '缺少依据' }, typeof x === 'string' ? { title: x } : x) }),
        (data.disconnected || []).map(function (x) { return Object.assign({ group: '无法关联' }, typeof x === 'string' ? { title: x } : x) }),
        (data.items || []).map(function (x) { return Object.assign({ group: x.category || x.type || '孤立知识' }, typeof x === 'string' ? { title: x } : x) })
      )
    }
    if (type === 'hotspots') return (data.hotspots || data.items || []).map(function (x) { return Object.assign({ group: x.system || '' }, x) })
    return (data.items || []).map(function (x) { return Object.assign({ group: x.type || x.severity || '' }, typeof x === 'string' ? { title: x } : x) })
  }
  function discoveryItemRow(x) {
    var rid = x.refId || x.id || ''
    var clickable = rid && (nodeById(rid) || entryById(rid))
    var title = x.title || x.system || x.name || x.label || (rid ? mapTitle(rid) : '未命名')
    var meta = [x.group, x.reason || x.summary || x.description || ''].filter(Boolean).join(' · ')
    var nums = (x.count !== undefined) ? ('事件 ' + num(x.count) + (x.added ? ' / 新增 ' + num(x.added) : '') + (x.updated ? ' / 更新 ' + num(x.updated) : '') + (x.relations ? ' / 关系 ' + num(x.relations) : '')) : ''
    return '<div class="listRow"><div class="rowMain">' + (clickable ? '<button class="linkBtn" type="button" data-act="map-focus" data-id="' + esc(rid) + '">' + esc(title) + '</button>' : '<div class="rowTitle small">' + esc(title) + '</div>') + '<div class="rowSub">' + esc(trimText(meta, 170)) + (nums ? ' · ' + esc(nums) : '') + '</div></div>' + (x.severity ? '<span class="tag ' + (x.severity === 'high' ? 'danger' : x.severity === 'medium' ? 'warn' : '') + '">' + esc(x.severity) + '</span>' : '') + '</div>'
  }
  function discoveryResultHtml() {
    var d = S.map.discovery
    if (!d || !d.data) return ''
    var data = d.data
    var type = d.type
    var html = '<div class="discoveryResult">'
    if (type === 'path') {
      var cp = data.confirmedPath || data.confirmed || null
      var ip = data.inferredPath || data.inferred || null
      var renderPath = function (p, label, tone) {
        if (!p) return '<div class="empty small">' + label + '：没有找到路径。</div>'
        var steps = p.steps || p.nodes || []
        var edges = p.edges || []
        return '<div class="pathCard"><div class="row"><span class="tag ' + tone + '">' + label + '</span><span class="faint small">' + Math.max(0, steps.length - 1) + ' 步</span></div><div class="pathSteps">' + steps.map(function (s, i) {
          var id = s.id || s
          var title = s.title || s.label || mapTitle(id)
          return (i ? '<span class="pathArrow">— ' + esc(relLabel((edges[i - 1] && (edges[i - 1].type || edges[i - 1].relationType)) || '')) + ' →</span>' : '') + (nodeById(id) || entryById(id) ? '<button class="trailChip" data-act="map-focus" data-id="' + esc(id) + '">' + esc(title) + '</button>' : '<span class="trailChip">' + esc(title) + '</span>')
        }).join('') + '</div></div>'
      }
      html += renderPath(cp, '已确认关联路径', 'ok') + renderPath(ip, 'AI 推断路径（含未确认关系）', 'warn')
    } else {
      var items = discoveryFlatItems(type, data)
      if (items.length) html += '<div class="list">' + items.slice(0, 60).map(discoveryItemRow).join('') + '</div>'
      else html += '<div class="empty small">当前范围内没有发现此类知识缺口。</div>'
    }
    html += '</div>'
    return html
  }
  function mapDiscoveryHtml(fm) {
    var targets = discoveryTargets()
    var from = S.map.discoveryFrom || fm || (targets[0] && targets[0].id) || ''
    var to = S.map.discoveryTo || (targets.find(function (x) { return x.id !== from && nodeById(x.id) }) || {}).id || ''
    var d = S.map.discovery
    var html = '<section class="card discoveryCard"><div class="sectionTitle"><span>知识发现</span><small>只沿真实数据，AI 推断单独列出</small></div>'
    html += '<div class="discoveryTools"><div class="discoveryPath"><label class="small muted">从</label><select class="input" id="discoveryFrom">' + targets.slice(0, 160).map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === from ? ' selected' : '') + '>' + esc(trimText(t.title, 32)) + ' · ' + t.kind + '</option>' }).join('') + '</select><label class="small muted">到</label><select class="input" id="discoveryTo">' + targets.slice(0, 160).map(function (t) { return '<option value="' + esc(t.id) + '"' + (t.id === to ? ' selected' : '') + '>' + esc(trimText(t.title, 32)) + ' · ' + t.kind + '</option>' }).join('') + '</select><button class="btn sm primary" type="button" data-act="discovery-run" data-type="path">查找联系</button></div>'
    html += '<div class="row discoveryActions"><button class="btn sm" type="button" data-act="discovery-run" data-type="orphans">查找孤立知识</button><button class="btn sm" type="button" data-act="discovery-run" data-type="blindspots">查找知识盲区</button><button class="btn sm" type="button" data-act="discovery-run" data-type="hotspots">变化热点</button>' + selectHtml('discoveryRange', [['7', '最近 7 天'], ['30', '最近 30 天'], ['90', '最近 90 天'], ['all', '全部历史']], S.map.discoveryRange || '30').replace('<select ', '<select id="discoveryRange" ') + '</div></div>'
    if (d) html += '<div class="between mt12"><b class="small">' + esc({ path: '两个对象之间的联系', orphans: '孤立知识', blindspots: '知识盲区', hotspots: '知识变化热点', overview: '发现概览' }[d.type] || '发现结果') + '</b><span class="faint small">范围：' + esc(S.map.discoveryRange || '30') + (S.map.discoveryRange === 'all' ? ' 全部历史' : ' 天') + '</span></div>' + discoveryResultHtml()
    html += '</section>'
    return html
  }
  async function runMapDiscovery(type, from, to) {
    if (type === 'path') {
      from = from || (document.getElementById('discoveryFrom') || {}).value || S.map.discoveryFrom || S.map.focusId || ''
      to = to || (document.getElementById('discoveryTo') || {}).value || S.map.discoveryTo || ''
      if (!from || !to) { toast('请选择两个对象再查找联系', 'error'); return }
      if (from === to) { toast('请选择两个不同的对象', 'error'); return }
      S.map.discoveryFrom = from; S.map.discoveryTo = to
    }
    try {
      var payload = { spaceId: D().spaceId, type: type }
      if (type === 'path') { payload.fromId = from; payload.toId = to }
      if (type === 'hotspots') payload.since = discoveryRangeSince()
      var r = await api('v3.map.discover', payload)
      S.map.discovery = { type: type, data: r.result || {}, at: new Date().toISOString() }
      var ids = []
      var data = r.result || {}
      if (type === 'path') {
        var cp = data.confirmedPath || null
        if (cp && cp.steps) cp.steps.forEach(function (s) { if (s && s.id) ids.push(s.id) })
      } else {
        discoveryFlatItems(type, data).forEach(function (x) { if (x.refId || x.id) ids.push(x.refId || x.id); (x.entryIds || []).forEach(function (eid) { ids.push(eid) }) })
      }
      S.map.highlightIds = uniq(ids)
      savePrefs(); renderCenter(); renderDetail()
      toast('已更新知识发现结果')
    } catch (err) { toast('知识发现失败：' + err.message, 'error') }
  }
  function mapAnalysisDetail() {
    var a = S.map.ask
    if (!a) return '<div class="empty">还没有分析结果。在知识地图顶部输入框里搜索知识，或直接问这个项目。</div>'
    var html = '<div class="detailTop"><span class="tag accent">' + (a.kind === 'analysis' ? '项目分析' : '知识定位') + '</span>' + (a.intent ? '<span class="tag">' + esc({ design: '设计', rationale: '原因', impact: '影响', config_dependencies: '配置依赖', outdated: '过期', rejected: '已否决', recent_changes: '近期变化', similar_issues: '类似问题', consistency: '一致性', general: '综合', search: '搜索' }[a.intent] || a.intent) + '</span>' : '') + '</div>'
    html += '<h2>' + esc(a.query || '项目分析') + '</h2>'
    html += '<div class="briefBox"><div class="factLabel">简短结论</div><div>' + esc(a.summary || a.answer || '没有找到足够依据。') + '</div></div>'
    ;(a.sections || []).forEach(function (sec) {
      html += '<h3>' + esc(sec.title || '分析') + ' <span class="tag ' + (sec.basis === 'inferred' ? 'warn' : 'ok') + '">' + (sec.basis === 'inferred' ? 'AI 推断' : '已确认') + '</span></h3>'
      if (sec.text) html += '<div class="bodyText">' + esc(sec.text) + '</div>'
      if ((sec.items || []).length) html += '<div class="list">' + sec.items.map(function (it) {
        return '<div class="listRow"><div class="rowMain">' + (it.id && (nodeById(it.id) || entryById(it.id)) ? '<button class="linkBtn" data-act="map-focus" data-id="' + esc(it.id) + '">' + esc(it.title || mapTitle(it.id)) + '</button>' : '<div class="rowTitle small">' + esc(it.title || it.text || '') + '</div>') + '<div class="rowSub">' + esc(it.text || it.brief || '') + '</div></div></div>'
      }).join('') + '</div>'
    })
    if ((a.evidence || []).length) {
      html += '<h3>可追溯依据 <span class="faint">' + a.evidence.length + '</span></h3><div class="list">' + a.evidence.slice(0, 16).map(function (ev) {
        var target = ev.type === 'entry' && entryById(ev.id) ? 'entry' : (nodeById(ev.id) ? 'node' : '')
        return '<div class="listRow"><div class="rowMain">' + (target ? '<button class="linkBtn" data-act="open-' + target + '" data-id="' + esc(ev.id) + '">' + esc(ev.title || ev.id) + '</button>' : '<div class="rowTitle small">' + esc(ev.title || ev.type || '依据') + '</div>') + '<div class="rowSub">' + esc(trimText(ev.text || '', 140)) + '</div></div><span class="faint small">' + esc(ev.at ? fmtDay(ev.at) : '') + '</span></div>'
      }).join('') + '</div>'
    }
    if ((a.followups || []).length) html += '<h3>继续追问</h3><div class="row">' + a.followups.map(function (q) { return '<button class="trailChip" data-act="map-ask-suggest" data-q="' + esc(q) + '">' + esc(q) + '</button>' }).join('') + '</div>'
    html += '<div class="detailActions"><button class="btn sm primary" data-act="map-ask' + '" data-q="' + esc(a.query || '') + '">重新分析</button>' + (a.mapFocus && a.mapFocus.id ? '<button class="btn sm" data-act="map-ask-focus" data-id="' + esc(a.mapFocus.id) + '" data-sub="' + esc(a.mapFocus.sub || '') + '">地图聚焦</button>' : '') + '<button class="btn sm ghost" data-act="map-ask-close">收起结果</button></div>'
    return html
  }
  function focusMapResult(id, sub, openSide) {
    if (!id || !mapObject(id)) { toast('这条结果没有对应的地图对象', 'error'); return }
    S.map.focusId = id
    trailPush(id)
    if (sub && validSub('map', sub)) S.sub = sub
    savePrefs()
    renderTopbar(); renderNav(); renderCenter(); renderDetail()
    if (S.sub === 'galaxy' && galaxyView && galaxyView.focus) galaxyView.focus(id)
    if (openSide !== false) openDetail(nodeById(id) ? 'node' : 'entry', id, { silent: false })
  }
  async function runMapAsk(query, opts) {
    opts = opts || {}
    var q = String(query !== undefined ? query : ((document.getElementById('mapAsk') || {}).value || '')).trim()
    if (!q) { toast('输入要搜索的知识或要询问的问题'); return }
    S.map.askQuery = q
    S.map.search = q
    try {
      if (S.page !== 'map') { S.page = 'map'; if (!S.sub) S.sub = 'panorama' }
      var r = await api('v3.map.ask', { spaceId: D().spaceId, query: q, targetId: opts.targetId || '' })
      var a = r.result || {}
      S.map.ask = a
      var ids = uniq((a.highlightIds || []).concat(a.highlightNodeIds || []))
      S.map.highlightIds = ids
      if (a.mapFocus && a.mapFocus.id && mapObject(a.mapFocus.id)) {
        S.map.focusId = a.mapFocus.id
        trailPush(a.mapFocus.id)
      }
      savePrefs()
      renderTopbar(); renderNav(); renderCenter(); renderDetail()
      if (S.sub === 'galaxy' && galaxyView && galaxyView.highlight) galaxyView.highlight(ids, 'ask')
      if (ids.length && S.sub !== 'galaxy') applyMapHighlights()
      openDetail('analysis', 'map-ask')
      toast(a.kind === 'analysis' ? '已生成分析并标注依据；点击条目可聚焦地图' : (a.summary || '已定位相关对象'))
    } catch (err) { toast('知识地图查询失败：' + err.message, 'error') }
  }
  function applyMapHighlights() {
    var ids = S.map.highlightIds || []
    var set = {}; ids.forEach(function (x) { set[x] = true })
    var center = document.getElementById('center')
    if (!center) return
    Array.prototype.forEach.call(center.querySelectorAll('[data-id]'), function (el) {
      el.classList.toggle('askHit', Boolean(set[el.getAttribute('data-id')]))
    })
  }
  function systemActionsHtml(targetId, kind) {
    if (!targetId) return ''
    var items = [
      ['explain', '解释这个系统'], ['current_design', '查看现行设计'], ['related_configs', '查看关联配置'], ['related_code', '查看相关代码'],
      ['history_decisions', '查看历史决策'], ['rejected_schemes', '查看已否决方案'], ['impact', '分析修改影响'], ['conflicts', '检查知识冲突'],
      ['proposal', '生成系统策划案'], ['handoff', '生成交接摘要'], ['new_session', '基于此系统开始新会话']
    ]
    return '<details class="sysMenu"><summary class="btn sm ghost" title="系统级快捷操作">' + icon('more', 13) + ' 更多操作</summary><div class="sysMenuPop">' +
      items.map(function (x) { return '<button type="button" data-act="system-action" data-target="' + esc(targetId) + '" data-sysact="' + x[0] + '">' + x[1] + '</button>' }).join('') +
      '<button type="button" data-act="relearn-system" data-target="' + esc(targetId) + '">重新学习该系统</button>' +
      '</div></details>'
  }
  async function runSystemAction(targetId, action) {
    if (!targetId || !action) return
    try {
      var r = await api('v3.system.action', { spaceId: D().spaceId, targetId: targetId, systemAction: action })
      var note = action === 'new_session'
        ? '已整理为可直接使用的上下文摘要。当前宿主未提供自动创建会话接口，复制后粘贴到新会话即可继续；知微不会伪造自动跳转。'
        : (action === 'proposal' ? '仅基于当前空间已有依据生成骨架，未验证或缺失内容已明确标出。' : '结果只读取当前空间；已确认事实与 AI 推断分开标注。')
      Array.prototype.forEach.call(document.querySelectorAll('details.sysMenu[open]'), function (d) { d.open = false })
      openTextModal(r.title || '系统快捷操作', r.markdown || '', note)
    } catch (err) { toast('系统快捷操作失败：' + err.message, 'error') }
  }
  function openModelChangeModal(id) {
    var list = (D().mentalChanges || [])
    var c = list.find(function (x) { return x.id === id })
    if (!c) { toast('这条认知变化记录不存在'); return }
    var lines = ['# ' + (c.modelTitle || c.modelId), '', c.summary || '', '', '时间：' + fmt(c.at || c.createdAt || '')]
    if (c.addedSections && c.addedSections.length) lines.push('', '## 新增章节', c.addedSections.map(function (s) { return '- ' + s }).join('\n'))
    if (c.updatedSections && c.updatedSections.length) lines.push('', '## 更新章节', c.updatedSections.map(function (s) { return '- ' + s }).join('\n'))
    if (c.removedSections && c.removedSections.length) lines.push('', '## 移除章节', c.removedSections.map(function (s) { return '- ' + s }).join('\n'))
    if (c.conflicts && c.conflicts.length) lines.push('', '## 待验证冲突', c.conflicts.map(function (x) { return '- ' + (x.description || x.relationId || JSON.stringify(x)) }).join('\n'))
    if (c.evidenceIds && c.evidenceIds.length) lines.push('', '## 依据条目', c.evidenceIds.map(function (eid) { return '- ' + entryTitle(eid) + '（' + eid + '）' }).join('\n'))
    openTextModal('认知变化 · ' + (c.modelTitle || ''), lines.join('\n'), '只展示本次真实变化的章节与依据；空章节不表示整页被重新生成。')
  }
  function structureChildren(id) {
    var out = []
    var seen = {}
    var queue = [id]
    while (queue.length) {
      var cur = queue.shift()
      nodes().filter(function (n) { return n.parentNodeId === cur && !seen[n.id] }).forEach(function (n) { seen[n.id] = true; out.push(n); queue.push(n.id) })
    }
    return out
  }
  function openOrgNodeModal(id, kind) {
    var n = nodeById(id)
    if (!n) { toast('知识对象不存在'); return }
    if (kind === 'move') {
      var blocked = {}; blocked[id] = true; structureChildren(id).forEach(function (x) { blocked[x.id] = true })
      var options = [['', '无上级（顶层）']].concat(nodes().filter(function (x) { return !blocked[x.id] && !x.mergedIntoId && x.status !== 'archived' }).map(function (x) { return [x.id, x.title] }))
      openModal(modalTitle('调整系统归属', n.title) + '<form data-form="org-move"><input type="hidden" name="nodeId" value="' + esc(id) + '"><div class="field"><label>移动到</label>' + selectHtml('parentNodeId', options, n.parentNodeId || '') + '<div class="rowSub mt8">移动后会标记为手工调整，后续自动构建不会反复改变它的上级。</div></div>' + modalActions('取消', '保存归属') + '</form>', 'org')
      return
    }
    if (kind === 'merge') {
      var targets = nodes().filter(function (x) { return x.id !== id && !x.mergedIntoId && x.status !== 'archived' && structureChildren(id).every(function (c) { return c.id !== x.id }) })
      if (!targets.length) { toast('没有可合并的其他对象'); return }
      openModal(modalTitle('合并重复系统', n.title) + '<form data-form="org-merge"><input type="hidden" name="nodeId" value="' + esc(id) + '"><div class="field"><label>合并到</label>' + selectHtml('targetNodeId', targets.map(function (x) { return [x.id, x.title + ' · ' + nodeTypeLabel(x.nodeType)] }), targets[0].id) + '<div class="rowDivider"></div><div class="rowSub">当前对象的成员、子节点和关系会转入保留对象；当前对象保留为已合并历史，不删除依据。</div></div>' + modalActions('取消', '确认合并') + '</form>', 'org')
      return
    }
    if (kind === 'split') {
      var members = entries().filter(function (e) { return e.status === 'active' && ((n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0) })
      openModal(modalTitle('拆分错误分类', n.title) + '<form data-form="org-split"><input type="hidden" name="nodeId" value="' + esc(id) + '"><div class="field"><label>新节点名称</label><input class="input" name="title" required maxlength="120" placeholder="例如：示例系统 · 升星规则"></div><div class="field"><label>从当前节点拆出的现行记忆（可多选）</label><div class="memberPicker">' + (members.length ? members.map(function (e) { return '<label class="memberOpt"><input type="checkbox" class="check" name="entryIds" value="' + esc(e.id) + '"><span><b>' + esc(e.title) + '</b><small>' + esc(trimText(e.brief || '', 48)) + '</small></span></label>' }).join('') : '<div class="muted small">当前对象没有可拆出的现行记忆，仍可创建空的新分类节点。</div>') + '</div></div>' + modalActions('取消', '创建拆分节点') + '</form>', 'org')
      return
    }
    openModal(modalTitle('修改系统名称', n.title) + '<form data-form="org-rename"><input type="hidden" name="nodeId" value="' + esc(id) + '"><div class="field"><label>名称</label><input class="input" name="title" value="' + esc(n.title) + '" required maxlength="120"><div class="rowSub mt8">改名后会标记为手工命名，后续自动构建不会覆盖。</div></div>' + modalActions('取消', '保存名称') + '</form>', 'org')
  }
  function locateMapSearch() {
    var q = String(S.map.search || '').trim().toLowerCase()
    if (!q) { toast('输入要定位的对象名称'); return }
    var pool = nodes().map(function (x) { return { id: x.id, title: x.title, kind: 0 } }).concat(entries().map(function (x) { return { id: x.id, title: x.title, kind: 1 } })).concat(models().map(function (x) { return { id: x.id, title: x.question, kind: 2 } })).concat(works().map(function (x) { return { id: x.id, title: x.title, kind: 3 } })).concat(collections().map(function (x) { return { id: x.id, title: x.name, kind: 4 } }))
    var hit = pool.find(function (x) { return String(x.id).toLowerCase() === q }) || pool.find(function (x) { return String(x.title).toLowerCase() === q }) || pool.filter(function (x) { return String(x.title).toLowerCase().indexOf(q) >= 0 }).sort(function (a, b) { return a.kind - b.kind })[0]
    if (!hit) { toast('当前空间中没有找到「' + S.map.search + '」', 'error'); return }
    S.map.focusId = hit.id
    trailPush(hit.id)
    if (hit.kind > 1) toast('已定位到「' + hit.title + '」，可在结构大纲或详情中查看', 'ok')
    else toast('已聚焦「' + trimText(hit.title, 26) + '」')
    if (S.sub === 'history' || S.sub === 'coverage') S.sub = 'network'
    savePrefs(); renderTopbar(); renderNav(); renderCenter(); if (hit.kind < 2) openDetail(hit.kind === 0 ? 'node' : 'entry', hit.id, { noHistory: true })
  }
  function mapUp() {
    var fm = S.map.focusId
    if (!fm) { navigate('brain'); return }
    var n = nodeById(fm)
    if (n && n.parentNodeId && nodeById(n.parentNodeId)) { setMapFocus(n.parentNodeId); return }
    S.map.focusId = ''
    savePrefs(); renderTopbar(); renderNav(); renderCenter(); renderDetail()
  }

  // ---------------------------------------------------------------- 03 记忆库
  function libStatusMatch(entry, wanted) {
    var s = entry.status || ''
    if (!wanted || wanted === 'all' || wanted === '__all') return true
    if (wanted === '__intake') return s === 'inbox' || s === 'pending' || s === 'review'
    if (wanted === '__history') return s === 'archived' || s === 'deprecated'
    return s === wanted
  }
  function filteredEntries() {
    var f = S.filters || {}
    var q = String(S.libQuery || '').trim().toLowerCase()
    var terms = q.split(/\s+/).filter(Boolean)
    var list = entries().filter(function (e) {
      if (!libStatusMatch(e, f.status)) return false
      if (f.type && e.type !== f.type) return false
      if (f.domain && (e.domains || []).indexOf(f.domain) < 0) return false
      if (f.protection && e.protectionLevel !== f.protection) return false
      if (f.tag && (e.tags || []).indexOf(f.tag) < 0) return false
      if (f.source) { var kind = e.source && e.source.kind; if (f.source === 'file' && !(kind === 'file' || e.sourceDocumentId)) return false; if (f.source !== 'file' && kind !== f.source) return false }
      if (f.collection) { var c = collectionById(f.collection); if (!c || (c.memberIds || []).indexOf(e.id) < 0) return false }
      if (num(f.minConfidence) > 0 && num(e.confidence) < num(f.minConfidence) / 100) return false
      if (terms.length) {
        var hay = [e.title, e.brief, e.content, e.deep, (e.tags || []).join(' '), (e.domains || []).join(' '), sourceLabel(e), e.id].join(' ').toLowerCase()
        if (!terms.every(function (t) { return hay.indexOf(t) >= 0 })) return false
      }
      return true
    })
    var dir = S.libSort === 'title' ? 1 : -1
    list.sort(function (a, b) {
      if (S.libSort === 'title') return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN')
      if (S.libSort === 'created') return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      if (S.libSort === 'confidence') return (num(a.confidence) - num(b.confidence)) * -1 || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      if (S.libSort === 'usage') return (num(a.usageCount) - num(b.usageCount)) * -1 || String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
      return String(a.updatedAt || a.createdAt || '').localeCompare(String(b.updatedAt || b.createdAt || '')) * -1
    })
    return list
  }
  function libFilterActiveCount() {
    var f = S.filters || {}
    var n = 0
    if (f.status !== 'active') n++
    ;['type', 'domain', 'protection', 'collection', 'source', 'tag'].forEach(function (k) { if (f[k]) n++ })
    if (num(f.minConfidence) > 0) n++
    return n
  }
  function libCounts() {
    var all = entries()
    var c = { active: 0, draft: 0, '__intake': 0, '__history': 0, '__all': all.length }
    all.forEach(function (e) { if (e.status === 'active') c.active++; if (e.status === 'draft') c.draft++; if (libStatusMatch(e, '__intake')) c.__intake++; if (libStatusMatch(e, '__history')) c.__history++ })
    return c
  }
  function renderLibrary() {
    var f = S.filters
    var list = filteredEntries()
    var counts = libCounts()
    var types = uniq(entries().map(function (e) { return e.type })).sort()
    var domains = uniq([].concat.apply([], entries().map(function (e) { return e.domains || [] }))).sort()
    var tags = uniq([].concat.apply([], entries().map(function (e) { return e.tags || [] }))).sort(function (a, b) { return String(a).localeCompare(String(b), 'zh-CN') })
    var sources = uniq(entries().map(function (e) { return e.source && e.source.kind }).filter(Boolean))
    if (entries().some(function (e) { return e.sourceDocumentId || (e.source && e.source.kind === 'file') })) sources.push('file')
    sources = uniq(sources)
    var html = '<div class="pageHead"><div><p>我们已经知道什么。默认只看当前已生效的正式知识；历史、草稿、候选和已废弃内容收在筛选与二级入口里。<b>' + list.length + '</b> / ' + entries().length + ' 条当前显示。</p></div><div class="pageActions">' +
      '<button class="btn' + (S.libBatch ? ' active' : '') + '" data-act="lib-batch-toggle">' + icon('check', 14) + ' 批量操作</button>' +
      '<button class="btn primary" data-act="new-entry">' + icon('plus', 14) + ' 新建记忆</button>' +
      '<button class="btn" data-act="lib-more">' + icon('more', 14) + ' 更多</button></div></div>'
    html += '<div class="quickTabs">' + [['active', '现行知识', counts.active], ['draft', '草稿', counts.draft], ['__intake', '候选与收件箱', counts.__intake], ['__history', '历史归档', counts.__history], ['__all', '全部', counts.__all]].map(function (t) { return '<button class="quickTab' + (f.status === t[0] ? ' active' : '') + '" data-act="lib-quick" data-status="' + t[0] + '">' + t[1] + '<span class="count">' + t[2] + '</span></button>' }).join('') + '</div>'
    html += '<div class="toolbar">'
    html += '<input class="input search" id="libSearch" placeholder="搜索标题、结论、正文、标签或来源…" value="' + esc(S.libQuery || '') + '" autocomplete="off">'
    html += '<button class="btn' + (S.libShowFilters || libFilterActiveCount() ? ' active' : '') + '" data-act="lib-filters-toggle">' + icon('filter', 14) + ' 筛选' + (libFilterActiveCount() ? ' <span class="tag accent">' + libFilterActiveCount() + '</span>' : '') + '</button>'
    html += '<select class="input" id="libSort" title="排序方式">' + [['updated', '按更新时间'], ['created', '按创建时间'], ['confidence', '按可信度'], ['usage', '按使用次数'], ['title', '按标题']].map(function (o) { return '<option value="' + o[0] + '"' + (S.libSort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>' }).join('') + '</select>'
    html += '<div class="grow"></div><div class="seg" role="group" aria-label="显示方式">' + [['list', '列表'], ['card', '卡片'], ['table', '表格']].map(function (v) { return '<button type="button" class="' + (S.libView === v[0] ? 'active' : '') + '" data-act="lib-view" data-view="' + v[0] + '">' + v[1] + '</button>' }).join('') + '</div></div>'
    if (S.libShowFilters) {
      html += '<div class="card filterPanel mb12"><div class="filterGrid">'
      html += '<div class="field"><label>记忆状态</label><select class="input" id="libStatus">' + [['active', '已生效'], ['draft', '草稿'], ['inbox', '收件箱'], ['pending', '候选'], ['review', '待审核'], ['archived', '已归档'], ['deprecated', '已废弃'], ['__intake', '候选与收件箱'], ['__history', '历史归档'], ['__all', '全部状态']].map(function (o) { return '<option value="' + o[0] + '"' + (f.status === o[0] ? ' selected' : '') + '>' + o[1] + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>知识类型</label><select class="input" id="libType"><option value="">全部类型</option>' + types.map(function (t) { return '<option value="' + esc(t) + '"' + (f.type === t ? ' selected' : '') + '>' + esc(label(TYPE_LABEL, t)) + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>领域 / 系统</label><select class="input" id="libDomain"><option value="">全部领域</option>' + domains.map(function (d) { return '<option value="' + esc(d) + '"' + (f.domain === d ? ' selected' : '') + '>' + esc(d) + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>所属集合</label><select class="input" id="libCollection"><option value="">全部集合</option>' + collections().map(function (c) { return '<option value="' + esc(c.id) + '"' + (f.collection === c.id ? ' selected' : '') + '>' + esc(c.name) + ' (' + (c.memberIds || []).length + ')</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>保护级别</label><select class="input" id="libProtection"><option value="">全部</option>' + ['normal', 'confirmed', 'protected'].map(function (p) { return '<option value="' + p + '"' + (f.protection === p ? ' selected' : '') + '>' + PROTECT_LABEL[p] + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>来源</label><select class="input" id="libSource"><option value="">全部来源</option>' + sources.map(function (s) { return '<option value="' + esc(s) + '"' + (f.source === s ? ' selected' : '') + '>' + esc(SOURCE_LABEL[s] || s) + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>标签</label><select class="input" id="libTag"><option value="">全部标签</option>' + tags.map(function (t) { return '<option value="' + esc(t) + '"' + (f.tag === t ? ' selected' : '') + '>' + esc(t) + '</option>' }).join('') + '</select></div>'
      html += '<div class="field"><label>最低可信度：' + num(f.minConfidence) + '%</label><input class="input" id="libMinConf" type="range" min="0" max="100" step="5" value="' + num(f.minConfidence) + '" style="padding:0"></div>'
      html += '</div><div class="row"><button class="btn sm ghost" data-act="lib-reset-filters">清除全部筛选</button><span class="faint small">筛选会保存在当前空间，下次进入继续生效。</span></div></div>'
    }
    if (S.libBatch) {
      var sel = S.checked || []
      html += '<div class="batchBar"><b>已选 ' + sel.length + ' 条</b><span class="muted">' + (sel.length ? '可批量改变状态、收藏或删除；删除不可撤销，需再次确认。' : '勾选记忆后可批量操作。') + '</span><div class="grow"></div>' +
        '<button class="btn sm" data-act="lib-select-all">全选当前 ' + list.length + ' 条</button>' +
        '<button class="btn sm" data-act="lib-bulk" data-op="status" data-value="active"' + (sel.length ? '' : ' disabled') + '>确认生效</button>' +
        '<button class="btn sm" data-act="lib-bulk" data-op="status" data-value="archived"' + (sel.length ? '' : ' disabled') + '>归档</button>' +
        '<button class="btn sm" data-act="lib-bulk" data-op="favorite" data-value="true"' + (sel.length ? '' : ' disabled') + '>' + icon('star', 12) + ' 收藏</button>' +
        '<button class="btn sm danger" data-act="lib-bulk" data-op="delete"' + (sel.length ? '' : ' disabled') + '>删除</button>' +
        '<button class="btn sm ghost" data-act="lib-batch-toggle">退出批量</button></div>'
    }
    if (!list.length) {
      html += '<div class="empty" style="padding:48px 16px"><div style="font-size:14px;color:var(--text);margin-bottom:6px">当前条件下没有记忆</div><div>' + (S.libQuery || libFilterActiveCount() ? '试试清除筛选，或切到「全部」状态查看草稿、候选与历史知识。' : '点击「新建记忆」写入第一条知识，或到学习中心让 AI 从项目资料中提取。') + '</div><div class="mt12"><button class="btn sm" data-act="lib-reset-filters">清除筛选</button> <button class="btn sm primary" data-act="new-entry">新建记忆</button></div></div>'
    } else if (S.libView === 'table') {
      html += '<div class="tableWrap"><table class="memTable"><thead><tr>' + (S.libBatch ? '<th style="width:28px"></th>' : '') + '<th>标题</th><th>类型</th><th>状态</th><th>保护</th><th>领域 / 标签</th><th>来源</th><th>更新时间</th><th>可信度</th></tr></thead><tbody>' + list.map(function (e) {
        var domainTag = (e.domains || []).slice(0, 2).map(function (d) { return '<span class="tag">' + esc(d) + '</span>' }).join(' ') || ((e.tags || []).slice(0, 2).map(function (t) { return '<span class="tag">' + esc(t) + '</span>' }).join(' ') || '<span class="faint">—</span>')
        return '<tr>' + (S.libBatch ? '<td><input type="checkbox" class="check" data-lib-check="' + esc(e.id) + '"' + ((S.checked || []).indexOf(e.id) >= 0 ? ' checked' : '') + '></td>' : '') + '<td><div class="rowTitle" style="cursor:pointer" data-act="open-entry" data-id="' + esc(e.id) + '">' + esc(e.title) + '</div><div class="rowSub">' + esc(trimText(e.brief || e.content || '', 76)) + '</div></td><td>' + typeTag(e.type) + '</td><td>' + statusTag(e.status) + '</td><td>' + esc(PROTECT_LABEL[e.protectionLevel] || e.protectionLevel || '普通') + '</td><td>' + domainTag + '</td><td>' + esc(trimText(sourceLabel(e), 16)) + '</td><td style="white-space:nowrap">' + esc(fmtDay(e.updatedAt)) + '</td><td>' + pct(e.confidence) + '%</td></tr>'
      }).join('') + '</tbody></table></div>'
    } else if (S.libView === 'card') {
      html += '<div class="memGrid">' + list.map(function (e) {
        return '<div class="memCard" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="between"><div class="row">' + (S.libBatch ? '<input type="checkbox" class="check" data-lib-check="' + esc(e.id) + '"' + ((S.checked || []).indexOf(e.id) >= 0 ? ' checked' : '') + '>' : '') + typeTag(e.type) + (e.protectionLevel === 'protected' ? '<span class="tag danger">固有约定</span>' : '') + '</div><button class="btn sm ghost" data-act="entry-fav" data-id="' + esc(e.id) + '" title="收藏">' + icon('star', 13) + '</button></div><h4>' + esc(e.title) + '</h4><p>' + esc(e.brief || e.content || '') + '</p><div class="row" style="margin-top:auto">' + (e.domains || []).slice(0, 3).map(function (d) { return '<span class="tag">' + esc(d) + '</span>' }).join('') + '<span class="faint small" style="margin-left:auto">' + esc(ago(e.updatedAt)) + ' · ' + pct(e.confidence) + '%</span></div></div>'
      }).join('') + '</div>'
    } else {
      html += '<div class="libList card" style="padding:4px 12px">' + list.map(function (e) {
        var tags = (e.domains || []).slice(0, 2).map(function (d) { return '<span class="tag accent">' + esc(d) + '</span>' }).join('') + (e.tags || []).slice(0, 3).map(function (t) { return '<span class="tag">' + esc(t) + '</span>' }).join('')
        var relCount = relations().filter(function (r) { return r.sourceId === e.id || r.targetId === e.id }).length
        return '<div class="listRow libRow">' + (S.libBatch ? '<input type="checkbox" class="check" data-lib-check="' + esc(e.id) + '"' + ((S.checked || []).indexOf(e.id) >= 0 ? ' checked' : '') + ' style="margin-top:4px">' : '') +
          '<div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle libTitle">' + esc(e.title) + (e.protectionLevel === 'protected' ? ' <span class="tag danger">固有约定</span>' : e.protectionLevel === 'confirmed' ? ' <span class="tag ok">已确认</span>' : '') + '</div><div class="rowSub libBrief">' + esc(e.brief || e.content || '') + '</div><div class="row libMeta">' + typeTag(e.type) + statusTag(e.status) + tags + (e.sourceDocumentPath ? '<span class="tag">' + icon('file', 10) + ' ' + esc(trimText(String(e.sourceDocumentPath).split(/[\\/]/).pop(), 20)) + '</span>' : '') + '</div></div>' +
          '<div class="libSide"><div class="faint small">' + esc(fmtDay(e.updatedAt)) + '</div><div class="row" style="justify-content:flex-end;margin-top:4px">' + (relCount ? '<span class="tag muted" title="关系数量">' + relCount + ' 关联</span>' : '') + '<span class="tag muted">' + pct(e.confidence) + '%</span><button class="btn sm ghost" data-act="entry-fav" data-id="' + esc(e.id) + '" title="收藏 / 取消收藏">' + icon('star', 13) + '</button><button class="btn sm ghost" data-act="locate-map-entry" data-id="' + esc(e.id) + '" title="在知识地图定位">' + icon('map', 13) + '</button></div></div></div>'
      }).join('') + '</div>'
    }
    return html
  }

  // ---------------------------------------------------------------- 04 工作进度
  function filteredWorks() {
    var q = String(S.workQuery || '').trim().toLowerCase()
    return works().filter(function (w) {
      if (S.workFilter && S.workFilter !== 'all' && w.status !== S.workFilter) return false
      if (q) { var hay = [w.title, w.system, w.goal, w.stage, workArrayText(w.currentTasks), workArrayText(w.lastCompleted), workArrayText(w.nextSteps), workArrayText(w.confirmedConclusions), (w.relatedFiles || []).join(' ')].join(' ').toLowerCase(); if (hay.indexOf(q) < 0) return false }
      return true
    }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) })
  }
  function renderWork() {
    var all = works()
    var counts = { open: 0, waiting: 0, verify: 0, paused: 0, done: 0, abandoned: 0, all: all.length }
    all.forEach(function (w) { if (counts[w.status] !== undefined) counts[w.status]++ })
    var list = filteredWorks()
    var tabs = [['open', '进行中'], ['waiting', '待继续'], ['verify', '待验证'], ['paused', '已暂停'], ['done', '已完成'], ['abandoned', '已放弃'], ['all', '全部记录']]
    var html = '<div class="pageHead"><div><p>我们现在做到哪里。跨会话的任务上下文由对话和工作结果持续写入；你只需要看断点、继续工作，或在结束时转为长期知识。</p></div><div class="pageActions">' +
      '<button class="btn primary" data-act="new-work">' + icon('plus', 14) + ' 新建工作</button></div></div>'
    html += '<div class="quickTabs">' + tabs.map(function (t) { return '<button class="quickTab' + (S.workFilter === t[0] ? ' active' : '') + '" data-act="work-filter" data-filter="' + t[0] + '">' + t[1] + '<span class="count">' + counts[t[0]] + '</span></button>' }).join('') + '</div>'
    html += '<div class="toolbar"><input class="input search" id="workSearch" placeholder="搜索工作名称、目标、系统、文件或决策…" value="' + esc(S.workQuery || '') + '"><div class="grow"></div><div class="seg">' + [['list', '列表'], ['board', '轻量看板']].map(function (v) { return '<button type="button" class="' + (S.workView === v[0] ? 'active' : '') + '" data-act="work-view" data-view="' + v[0] + '">' + v[1] + '</button>' }).join('') + '</div></div>'
    if (!list.length) {
      html += '<div class="empty" style="padding:44px 16px"><div style="font-size:14px;color:var(--text);margin-bottom:6px">' + (all.length ? '这个状态下暂无工作记录' : '还没有工作记录') + '</div><div>工作进度不是项目管理系统：它只保留“任务目标、已完成、下一步、关键决策与文件”，用来让下一次会话快速接上。</div><div class="mt12"><button class="btn sm primary" data-act="new-work">新建工作</button>' + (S.workFilter !== 'all' ? ' <button class="btn sm" data-act="work-filter" data-filter="all">查看全部记录</button>' : '') + '</div></div>'
    } else if (S.workView === 'board') {
      html += '<div class="board">' + [['open', '进行中'], ['waiting', '待继续'], ['verify', '待验证'], ['paused', '已暂停'], ['done', '已完成'], ['abandoned', '已放弃']].map(function (col) {
        var items = list.filter(function (w) { return w.status === col[0] })
        return '<div class="boardCol"><div class="boardHead"><b>' + col[1] + '</b><span class="count">' + items.length + '</span></div>' + (items.length ? items.map(function (w) {
          return '<div class="boardCard" data-act="open-work" data-id="' + esc(w.id) + '"><b>' + esc(w.title) + '</b><div class="rowSub">' + esc(w.system || '未指定系统') + ' · ' + esc(trimText(workStage(w), 22)) + '</div><div class="rowSub mt8">' + esc(trimText(workArrayText((w.nextSteps || [])[0]) || workArrayText((w.currentTasks || [])[0]) || '暂无下一步', 60)) + '</div><div class="faint small mt8">' + esc(ago(w.updatedAt)) + '</div></div>'
        }).join('') : '<div class="empty small">暂无</div>') + '</div>'
      }).join('') + '</div>'
    } else {
      html += '<div class="stack">' + list.map(function (w) {
        var done = workArrayText((w.lastCompleted || []).slice(-2)[0]) || '尚无完成记录'
        var pending = (w.currentTasks || []).slice(0, 3).map(String).join('；') || '暂无未完成事项'
        var decisions = workArrayText((w.confirmedConclusions || [])[0]) || '尚无关键决策'
        var files = (w.relatedFiles || []).slice(0, 4).map(function (f) { return '<span class="tag">' + icon('file', 10) + ' ' + esc(String(f).split(/[\\/]/).pop()) + '</span>' }).join('')
        var linked = w.linkedMemoryIds || []
        return '<section class="card workRow"><div class="between" style="align-items:flex-start"><div><div class="row"><h3 style="margin:0;font-size:14.5px">' + esc(w.title) + '</h3>' + statusTag(w.status) + (w.system ? '<span class="tag accent">' + esc(w.system) + '</span>' : '') + '</div><div class="rowSub" style="margin-top:5px">目标：' + esc(trimText(w.goal || '—', 150)) + '</div><div class="row mt8"><span class="tag">阶段 · ' + esc(workStage(w)) + '</span><span class="faint small">最后更新 ' + esc(fmt(w.updatedAt)) + '</span></div></div><div class="rowActions">' +
          ((w.status !== 'done' && w.status !== 'abandoned') ? '<button class="btn sm primary" data-act="continue-work" data-id="' + esc(w.id) + '">继续工作 ' + icon('arrow', 12) + '</button>' : '') +
          '<button class="btn sm" data-act="open-work" data-id="' + esc(w.id) + '">查看上下文</button></div></div>' +
          '<div class="workFacts mt12"><div><span class="factLabel">已完成</span><div>' + esc(trimText(done, 140)) + '</div></div><div><span class="factLabel">未完成</span><div>' + esc(trimText(pending, 140)) + '</div></div><div><span class="factLabel">关键决策</span><div>' + esc(trimText(decisions, 140)) + '</div></div></div>' +
          '<div class="between mt12"><div class="row">' + files + (linked.length ? '<button class="btn sm ghost" data-act="work-linked" data-id="' + esc(w.id) + '">' + icon('library', 12) + ' 关联记忆 ' + linked.length + '</button>' : '') + ((w.sessionIds || []).length ? '<span class="faint small">' + (w.sessionIds || []).length + ' 个会话</span>' : (w.sessionId ? '<span class="faint small">会话 ' + esc(String(w.sessionId).slice(0, 16)) + '</span>' : '')) + '</div><div class="row">' +
          '<button class="btn sm ghost" data-act="work-handover" data-id="' + esc(w.id) + '">' + icon('copy', 12) + ' 生成交接摘要</button>' +
          (w.status !== 'done' ? '<button class="btn sm ghost" data-act="work-status" data-id="' + esc(w.id) + '" data-status="done">' + icon('check', 12) + ' 标记完成</button>' : '<button class="btn sm ghost" data-act="work-status" data-id="' + esc(w.id) + '" data-status="open">重新打开</button>') +
          (w.status === 'open' ? '<button class="btn sm ghost" data-act="work-status" data-id="' + esc(w.id) + '" data-status="waiting">标记待继续</button><button class="btn sm ghost" data-act="work-status" data-id="' + esc(w.id) + '" data-status="paused">暂停工作</button>' : '') +
          (w.status !== 'done' && w.status !== 'abandoned' ? '<button class="btn sm ghost" data-act="work-status" data-id="' + esc(w.id) + '" data-status="abandoned">放弃</button>' : '') +
          '<button class="btn sm ghost" data-act="work-to-knowledge" data-id="' + esc(w.id) + '">转为长期知识</button></div></div></section>'
      }).join('') + '</div>'
    }
    return html
  }

  // ---------------------------------------------------------------- 05 分诊台
  function isSnoozed(e) { var until = e && e.intake && e.intake.snoozeUntil; return Boolean(until && new Date(until).getTime() > Date.now()) }
  function triageModel() {
    var es = entries()
    var pendingEntries = es.filter(function (e) { return e.status === 'pending' })
    var proposals = (st().proposals || []).filter(function (p) { return !p.status || p.status === 'pending' || p.status === 'suggested' })
    var today = pendingEntries.filter(function (e) { return e.intake && e.intake.suggestedAction === 'keep' && !isSnoozed(e) })
    var candidates = pendingEntries.filter(function (e) { return today.indexOf(e) < 0 && !isSnoozed(e) }).concat(es.filter(function (e) { return e.status === 'review' && !isSnoozed(e) }))
    var inbox = es.filter(function (e) { return e.status === 'inbox' && !isSnoozed(e) })
    var conflicts = relations().filter(function (r) { return r.relationType === 'conflicts_with' && r.status !== 'rejected' })
    var relationSuggestions = relations().filter(function (r) { return r.status === 'suggested' && r.relationType !== 'conflicts_with' })
    return { conflicts: conflicts, today: today, proposals: proposals, candidates: candidates, inbox: inbox, relations: relationSuggestions }
  }
  function triageFold(key, title, count, tone, body) {
    var open = Boolean(S.triage && S.triage[key])
    return '<section class="sectionFold"><div class="sectionFoldHead" data-act="triage-toggle" data-key="' + key + '"><span class="caret">' + (open ? '▾' : '▸') + '</span><b>' + title + '</b><span class="count">' + count + '</span>' + (tone === 'danger' && count ? '<span class="tag danger">优先处理</span>' : tone === 'warn' && count ? '<span class="tag warn">' + (key === 'today' ? '只统计会立即生效的建议' : '查看') + '</span>' : '') + '<span class="faint small" style="margin-left:auto">' + (open ? '收起' : '展开') + '</span></div>' + (open ? '<div class="sectionFoldBody">' + body + '</div>' : '') + '</section>'
  }
  function triageActions(kind, id, extra) {
    return '<div class="rowActions">' + (extra || '') + '<button class="btn sm primary" data-act="triage-accept" data-kind="' + kind + '" data-id="' + esc(id) + '">' + (kind === 'relation' ? '建立关系' : '接受') + '</button><button class="btn sm" data-act="triage-reject" data-kind="' + kind + '" data-id="' + esc(id) + '">拒绝</button><button class="btn sm ghost" data-act="triage-later" data-kind="' + kind + '" data-id="' + esc(id) + '">稍后</button><button class="btn sm ghost" data-act="triage-detail" data-kind="' + kind + '" data-id="' + esc(id) + '">展开详情</button></div>'
  }
  function triageEntryCard(e, kind) {
    var why = (e.intake && (e.intake.suggestionReason || e.intake.basis)) || 'AI 认为这条信息可能值得长期保留，但还没有进入现行知识。'
    var quote = (e.evidence && e.evidence[0] && (e.evidence[0].content || e.evidence[0].quote)) || (e.intake && e.intake.evidenceQuote) || e.brief || e.content || ''
    return '<div class="triageCard"><div class="between" style="align-items:flex-start"><div><b>' + esc(e.title) + '</b><div class="rowSub">' + esc(e.brief || e.content || '') + '</div></div>' + statusTag(e.status) + '</div>' +
      '<dl class="kv mt12"><dt>发生了什么</dt><dd>来自「' + esc(sourceLabel(e)) + '」的一条' + esc(label(TYPE_LABEL, e.type)) + '，当前在' + esc(label(STATUS_LABEL, e.status)) + '。</dd>' +
      '<dt>为何需要你</dt><dd>' + esc(trimText(why, 170)) + '</dd><dt>AI 建议</dt><dd>' + (e.intake && e.intake.suggestedAction === 'keep' ? '确认后转为已生效知识' : kind === 'inbox' ? '先判断是否有长期价值；无价值就丢弃，不必逐条读' : '核对后决定保留、归档或稍后再看') + '</dd>' +
      '<dt>接受影响</dt><dd>成为当前空间可被召回、可被知识地图引用的现行知识；不会影响其他项目空间。</dd><dt>依据</dt><dd>' + esc(trimText(quote, 170)) + ' <span class="faint">（' + esc(e.updatedAt ? fmtDay(e.updatedAt) : '—') + '）</span></dd></dl>' +
      '<div class="between mt12"><span class="faint small">可信度 ' + pct(e.confidence) + '%</span>' + triageActions('entry', e.id) + '</div></div>'
  }
  function triageBriefHtml() {
    var t = D().triage
    if (!t) return ''
    var itemAct = function (x) {
      var id = (x.ids && x.ids[0]) || ''
      if (x.kind === 'conflict') return 'data-act="triage-detail" data-kind="relation" data-id="' + esc(id) + '"'
      if (x.kind === 'protected_change') return 'data-act="triage-detail" data-kind="proposal" data-id="' + esc(id) + '"'
      if (x.kind === 'classification') return 'data-act="open-node" data-id="' + esc(id) + '"'
      if (x.kind === 'classification_batch') return 'data-act="org-accept-all"'
      return 'data-act="open-entry" data-id="' + esc(id) + '"'
    }
    var row = function (x, tone) { return '<div class="listRow"><div class="rowMain"><button type="button" class="linkBtn" ' + itemAct(x) + '>' + esc(x.title) + '</button><div class="rowSub">' + esc(trimText(x.summary || '', 160)) + (x.count > 1 ? ' · 同主题 ' + x.count + ' 项' : '') + '</div></div><span class="tag ' + tone + '">' + esc({ conflict: '关键冲突', protected_change: '受保护约定', new_decision: '新决策', classification: '归类歧义', unclassified: '未归类', classification_batch: '后台归类', duplicate: '重复', evidence: '证据补充', index: '索引维护' }[x.kind] || x.kind) + '</span></div>' }
    var html = '<section class="triageBrief card"><div class="triageBriefHead"><div><b>今天真正需要你处理的事</b><span class="faint small">按影响当前工作排序；同一主题已合并，普通事项每天最多推荐 3 条</span></div><button class="btn sm ghost" type="button" data-act="relation-curate">整理关系建议</button></div>'
    if ((t.must || []).length) html += '<div class="triageTier must"><div class="triageTierTitle">必须处理 <span>' + t.must.length + '</span></div>' + t.must.map(function (x) { return row(x, 'danger') }).join('') + '</div>'
    else html += '<div class="notice okNotice small">' + icon('check', 12) + ' 当前没有关键冲突或受保护规则变更。</div>'
    if ((t.dailyRecommendations || []).length) html += '<div class="triageTier suggested"><div class="triageTierTitle">建议处理 · 今日最多 3 条 <span>' + t.dailyRecommendations.length + '</span></div>' + t.dailyRecommendations.map(function (x) { return row(x, 'warn') }).join('') + '</div>'
    if ((t.background || []).length) html += '<details class="triageBackground"><summary>后台处理 ' + t.background.length + ' 项：去重、普通归类、索引与证据补充不会催你</summary><div class="list">' + t.background.map(function (x) { return row(x, 'muted') }).join('') + '</div></details>'
    html += '</section>'
    return html
  }
  function renderTriage() {
    var tm = triageModel()
    var relReport = D().relationsReport || null
    var relPending = relReport && relReport.stats && relReport.stats.pending !== undefined ? num(relReport.stats.pending) : tm.relations.length
    var important = tm.conflicts.length + tm.today.length
    var html = '<div class="pageHead"><div><p>统一承载所有需要你判断的事。红点只统计<b>重要冲突与今日建议</b>；收件箱、AI 关系建议和全部候选不会压到导航上。当前需要立即判断 <b>' + important + '</b> 项。</p></div><div class="pageActions"><button class="btn" data-act="relation-curate">整理关系</button><button class="btn ghost" data-act="nav" data-page="settings">自动记忆设置</button></div></div>'
    html += triageBriefHtml()
    if (!important) html += '<div class="notice mb12" style="border-color:color-mix(in srgb,var(--ok) 30%,var(--border));background:color-mix(in srgb,var(--ok) 6%,var(--panel))">' + icon('check', 13) + ' <b>现在不需要立即处理任何事项。</b>下面仍有 ' + tm.proposals.length + ' 条修改提案、' + tm.candidates.length + ' 条候选、' + tm.inbox.length + ' 条收件箱与 ' + relPending + ' 条现行关系建议，它们默认折叠，不会催你。</div>'
    // 重要冲突
    var conflictBody = ''
    if (tm.conflicts.length) {
      conflictBody = tm.conflicts.map(function (r) {
        var other = r.sourceId === r.targetId ? '' : ' ↔ '
        return '<div class="triageCard"><div class="between" style="align-items:flex-start"><div><b>' + esc(mapTitle(r.sourceId)) + '</b> <span class="tag danger">与</span> <b>' + esc(mapTitle(r.targetId)) + '</b></div>' + (r.status === 'confirmed' ? '<span class="tag ok">已确认冲突</span>' : '<span class="tag danger">待裁决</span>') + '</div><dl class="kv mt12"><dt>发生了什么</dt><dd>两条知识对同一口径给出不同说法，关系类型为「冲突」。</dd><dt>为何需要你</dt><dd>召回可能同时命中互相矛盾的结论，继续用错口径会带来返工。</dd><dt>AI 建议</dt><dd>核对原始依据，确认哪条现行有效；另一条保留历史并标记被替代。</dd><dt>接受影响</dt><dd>确认此冲突关系后，它会在知识地图和需要关注里继续可见，直到你完成替代。</dd><dt>依据</dt><dd>' + esc(trimText(r.description || r.evidence || '关系元数据未提供更多说明', 170)) + '</dd></dl><div class="between mt12"><span class="faint small">置信度 ' + pct(r.confidence) + '%</span>' + triageActions('relation', r.id) + '</div></div>'
      }).join('')
    } else conflictBody = '<div class="empty">当前没有标记为重要冲突的知识。' + (tm.conflicts.length ? '' : '') + '只有当两条现行知识口径不一致并被确认/标注为冲突时，才会出现在这里。</div>'
    html += triageFold('conflicts', '重要冲突', tm.conflicts.length, 'danger', conflictBody)
    var todayBody = tm.today.length ? tm.today.map(function (e) { return triageEntryCard(e, 'today') }).join('') : '<div class="empty">今天没有需要立即确认的候选知识。被动学习会先留在收件箱或候选区，不占用首页和红点。</div>'
    html += triageFold('today', '今日建议', tm.today.length, 'warn', todayBody)
    // 修改提案：同主题合并
    var groups = {}
    tm.proposals.forEach(function (p) { var k = p.memoryId || p.title || p.id; if (!groups[k]) groups[k] = []; groups[k].push(p) })
    var propBody = ''
    if (tm.proposals.length) {
      propBody += Object.keys(groups).map(function (k) {
        var arr = groups[k]
        return '<div class="triageGroup"><div class="between"><div class="row"><b>同主题 ' + arr.length + ' 条</b><span class="faint small">目标记忆：' + esc(trimText(mapTitle(arr[0].memoryId || ''), 34)) + '</span></div>' + (arr.length > 1 ? '<div class="row"><button class="btn sm" data-act="proposal-group" data-decision="accept" data-ids="' + esc(arr.map(function (p) { return p.id }).join(',')) + '">同主题全部接受</button><button class="btn sm ghost" data-act="proposal-group" data-decision="reject" data-ids="' + esc(arr.map(function (p) { return p.id }).join(',')) + '">全部拒绝</button></div>' : '') + '</div>'
        + arr.map(function (p) {
          var newText = String(p.proposedContent || '')
          var oldText = String(p.oldContent || '')
          var isLong = newText.length > 130
          return '<div class="triageCard"><div class="between" style="align-items:flex-start"><div><b>' + esc(p.title || mapTitle(p.memoryId || '')) + '</b><div class="rowSub">' + esc(p.changeType || '修改') + ' · ' + esc(ago(p.createdAt || p.updatedAt)) + '</div></div><span class="tag warn">修改已生效知识</span></div>' +
            '<dl class="kv mt12"><dt>发生了什么</dt><dd>AI 建议修改一条已生效记忆，尚未改动原文。</dd><dt>为何需要你</dt><dd>' + esc(p.reason || '自动观察发现新证据，可能补充或更正已有结论。') + '</dd><dt>AI 建议</dt><dd>接受后把记忆内容替换为提案正文并生成新版本；拒绝则保留原文。</dd><dt>接受影响</dt><dd>更新一条现行知识，新增一个历史版本，并记录到使用/变更轨迹。</dd><dt>依据</dt><dd>' + esc((p.evidenceIds || []).length ? '引用证据 ' + (p.evidenceIds || []).length + ' 条' : '提案附带的原文证据') + '</dd></dl>' +
            '<div class="diffBox mt12"><div><span class="factLabel">原文</span><div class="small muted">' + esc(trimText(oldText || '（无旧内容）', 130)) + '</div></div><div><span class="factLabel">建议改为</span><div class="small">' + esc(trimText(newText || '（无新内容）', isLong ? 230 : 130)) + '</div></div></div>' +
            '<div class="between mt12"><span class="faint small">' + esc(p.id) + '</span><div class="rowActions"><button class="btn sm primary" data-act="proposal-decide" data-decision="accept" data-id="' + esc(p.id) + '">接受修改</button><button class="btn sm" data-act="proposal-decide" data-decision="reject" data-id="' + esc(p.id) + '">拒绝</button><button class="btn sm ghost" data-act="triage-detail" data-kind="proposal" data-id="' + esc(p.id) + '">展开详情</button></div></div></div>'
        }).join('') + '</div>'
      }).join('')
    } else propBody = '<div class="empty">没有待确认的修改提案。对已生效知识的自动更新只会生成提案，不会直接覆盖。</div>'
    html += triageFold('proposals', '修改提案', tm.proposals.length, '', propBody)
    html += triageFold('candidates', '候选知识', tm.candidates.length, '', tm.candidates.length ? tm.candidates.slice(0, 30).map(function (e) { return triageEntryCard(e, 'candidate') }).join('') + (tm.candidates.length > 30 ? '<div class="faint small mt8">另有 ' + (tm.candidates.length - 30) + ' 条候选，可稍后处理。</div>' : '') : '<div class="empty">没有待判断的候选知识。</div>')
    var relBody = relPending ? '' : '<div class="empty">没有待确认的关系建议。</div>'
    if (relPending && relReport && Array.isArray(relReport.groups) && relReport.groups.length) {
      relBody += '<div class="notice small mb8">按主题合并处理：共 ' + relPending + ' 条建议，归为 ' + relReport.groups.length + ' 组。拒绝某组后，没有新增证据时不会再次出现。' + (relReport.at ? ' 最近整理：' + esc(fmt(relReport.at)) : '') + '</div>'
      relBody += relReport.groups.map(function (g) {
        return '<div class="triageGroup relGroup"><div class="between" style="align-items:flex-start;flex-wrap:wrap;gap:8px"><div><div class="row"><b>' + esc(g.title) + '</b><span class="tag ' + (g.priority === 'high' ? 'danger' : g.priority === 'medium' ? 'warn' : '') + '">' + g.count + ' 条</span>' + (g.humanReview ? '<span class="tag danger">含关键变更</span>' : '') + '</div><div class="rowSub">' + esc(g.summary || '') + '</div><div class="rowSub faint">依据摘要：' + esc(g.evidenceSummary || '暂无额外证据') + '</div></div><div class="rowActions">' +
          (g.clearCount ? '<button class="btn sm" type="button" data-act="relation-group" data-decision="confirm" data-ids="' + esc((g.relationIdsClear || []).join(',')) + '">确认明确 ' + g.clearCount + ' 条</button>' : '') +
          '<button class="btn sm primary" type="button" data-act="relation-group" data-decision="confirm" data-ids="' + esc((g.relationIds || []).join(',')) + '">同组全部建立 ' + g.count + ' 条</button>' +
          '<button class="btn sm ghost" type="button" data-act="relation-group" data-decision="reject" data-ids="' + esc((g.relationIds || []).join(',')) + '">同组全部拒绝</button></div></div>' +
          '<details class="mt8"><summary class="small muted" style="cursor:pointer">查看本组 ' + g.count + ' 条关系与依据</summary><div class="list mt8">' + (g.relationIds || []).map(function (rid) { var r = relationById(rid); if (!r) return ''; return '<div class="listRow"><div class="rowMain" data-act="open-relation" data-id="' + esc(r.id) + '"><div class="rowTitle small">' + esc(mapTitle(r.sourceId)) + ' <span class="tag">' + esc(relLabel(r.relationType)) + '</span> ' + esc(mapTitle(r.targetId)) + '</div><div class="rowSub">' + esc(trimText(r.description || r.evidence || '相似度 ' + pct(r.confidence) + '%', 180)) + '</div></div><span class="faint small">' + (r.status === 'suggested' ? '待确认' : label(STATUS_LABEL, r.status)) + '</span></div>' }).join('') + '</div></details></div>'
      }).join('')
      var groupedCount = relReport.groups.reduce(function (n, g) { return n + ((g.relationIds || []).length) }, 0)
      var ungroupedCount = Math.max(0, relPending - groupedCount)
      if (ungroupedCount) relBody += '<div class="faint small mt8">另有 ' + ungroupedCount + ' 条关系尚未进入主题分组，可点击「整理关系」。</div>'
    } else if (relPending) {
      relBody += tm.relations.slice(0, 40).map(function (r) {
        return '<div class="triageCard"><div class="between" style="align-items:flex-start"><div><b>' + esc(mapTitle(r.sourceId)) + '</b> <span class="tag">' + esc(relLabel(r.relationType)) + '</span> <b>' + esc(mapTitle(r.targetId)) + '</b></div><span class="tag warn">AI 建议</span></div><dl class="kv mt12"><dt>发生了什么</dt><dd>AI 根据标签、领域或内容为两条知识建议了一条「' + esc(relLabel(r.relationType)) + '」关系。</dd><dt>为何需要你</dt><dd>建议关系尚无人工确认，默认不会展示在知识地图里，也不会用于召回扩展。</dd><dt>依据</dt><dd>' + esc(trimText(r.description || r.evidence || '相似度 ' + pct(r.confidence) + '%', 150)) + '</dd></dl><div class="between mt12"><span class="faint small">置信度 ' + pct(r.confidence) + '%</span>' + triageActions('relation', r.id) + '</div></div>'
      }).join('')
    }
    html += triageFold('relations', '关系建议', relPending, '', relBody)
    var inboxBody = tm.inbox.length ? '<div class="row mb8"><span class="muted small">收件箱只是暂存区：可以批量丢弃，不会影响现行知识，也不计入红点。</span><div class="grow"></div><button class="btn sm ghost" data-act="inbox-select-all">选择当前 ' + Math.min(50, tm.inbox.length) + ' 条</button><button class="btn sm danger" data-act="inbox-discard" data-ids="' + esc((S.inboxChecked && S.inboxChecked.length ? S.inboxChecked : []).join(',')) + '"' + ((S.inboxChecked || []).length ? '' : ' disabled') + '>丢弃已选 ' + ((S.inboxChecked || []).length || '') + '</button></div>' +
      tm.inbox.slice(0, 50).map(function (e) { return '<div class="listRow"><input type="checkbox" class="check" data-inbox-check="' + esc(e.id) + '"' + ((S.inboxChecked || []).indexOf(e.id) >= 0 ? ' checked' : '') + ' style="margin-top:5px"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.brief || e.content || '') + ' · <span class="faint">' + esc(sourceLabel(e)) + ' · ' + esc(ago(e.updatedAt)) + '</span></div></div><div class="rowActions"><button class="btn sm ghost" data-act="entry-status" data-id="' + esc(e.id) + '" data-status="active">直接生效</button><button class="btn sm ghost" data-act="entry-status" data-id="' + esc(e.id) + '" data-status="archived">归档</button><button class="btn sm ghost" data-act="triage-detail" data-kind="entry" data-id="' + esc(e.id) + '">详情</button></div></div>' }).join('') + (tm.inbox.length > 50 ? '<div class="faint small mt8">共 ' + tm.inbox.length + ' 条，当前显示前 50 条。</div>' : '') : '<div class="empty">收件箱已清空。</div>'
    html += triageFold('inbox', '收件箱', tm.inbox.length, '', inboxBody)
    return html
  }

  // ---------------------------------------------------------------- 06 学习中心
  function docRel(d) { return d.rel_path || d.relPath || d.path || '' }
  function docUpdated(d) { return d.last_learned_at || d.lastLearnedAt || d.updatedAt || '' }
  function docFacts(d) { return entries().filter(function (e) { return e.sourceDocumentId === d.id }).length }
  function effectiveSources() {
    var sp = currentSpace()
    var prof = profile()
    var disabled = prof.disabledSources || []
    var custom = Array.isArray(prof.sources) ? prof.sources.slice() : []
    var roots = (sp.roots || []).map(function (r, i) { return { key: 'root:' + r, path: r, label: String(r).split(/[\\/]/).filter(Boolean).slice(-1)[0] || '项目根目录', strategy: '本地解析（零模型调用）', excludes: '', isRoot: true, enabled: true } })
    custom.forEach(function (s) { s.key = s.key || ('src:' + (s.id || s.path)); s.enabled = s.enabled !== false && disabled.indexOf(s.key) < 0 })
    roots.forEach(function (s) { s.enabled = disabled.indexOf(s.key) < 0 })
    var seen = {}; roots.forEach(function (s) { seen[s.path.toLowerCase()] = true })
    return roots.concat(custom.filter(function (s) { return !seen[String(s.path || '').toLowerCase()] })).map(function (s) { s.enabled = s.enabled !== false && disabled.indexOf(s.key) < 0; return s })
  }
  function jobProgress(j) { var total = num(j.total); return total ? Math.min(100, Math.round(num(j.processed) / total * 100)) : (j.status === 'completed' ? 100 : 0) }
  function sourceLastLearned(s) {
    var lists = documents().filter(function (d) { return String(d.path || '').toLowerCase().indexOf(String(s.path || '').toLowerCase()) === 0 || String(docRel(d)).toLowerCase().indexOf(String(s.path || '').toLowerCase()) === 0 })
    var t = lists.reduce(function (m, d) { var v = docUpdated(d); return v > m ? v : m }, '')
    if (!t) { var js = jobs().filter(function (j) { return j.root === s.path && j.finished_at }); t = js.reduce(function (m, j) { var v = j.updatedAt || j.updated_at || ''; return v > m ? v : m }, '') }
    return t
  }
  function learnModeLabel(key) { var m = LEARN_MODE_META.find(function (x) { return x[0] === key }); return m ? m[1] : '标准学习' }
  function phaseTrackHtml(j) {
    var phases = Array.isArray(j && j.phases) ? j.phases : []
    if (!phases.length) return ''
    return '<div class="phaseTrack" aria-label="七阶段学习进度">' + phases.map(function (p) { return '<span class="phasePill ' + esc(p.status || 'pending') + '" title="' + esc((p.note || p.detail || '') + (p.startedAt ? ' · 开始 ' + fmt(p.startedAt) : '') + (p.finishedAt ? ' · 完成 ' + fmt(p.finishedAt) : '')) + '">' + (p.status === 'done' ? '✓ ' : p.status === 'running' ? '◌ ' : p.status === 'failed' ? '! ' : p.status === 'skipped' ? '– ' : '○ ') + esc(p.title || p.key) + '</span>' }).join('') + '</div>'
  }
  function learnWizardHtml() {
    var mode = S.learnMode || 'standard'
    var roots = (currentSpace().roots || []).slice()
    var src = effectiveSources().find(function (s) { return s.isRoot && s.path })
    var preferredRoot = roots[0] || (src && src.path) || ''
    var defaultRoot = preferredRoot
    var html = '<section class="card learnWizard"><div class="between" style="align-items:flex-start;flex-wrap:wrap;gap:8px"><div><div class="row"><b>首次学习向导</b><span class="tag accent">先预览，再学习</span></div><div class="rowSub" style="margin-top:4px">选择学习深度，知微先扫描并展示范围、文件数、类型、预计分析量与模型消耗；确认后才建立任务。本地解析默认 0 次外部模型调用。</div></div></div>'
    html += '<div class="learnModes">' + LEARN_MODE_META.map(function (m) { return '<button type="button" class="learnMode' + (mode === m[0] ? ' active' : '') + '" data-act="learn-wizard-mode" data-mode="' + m[0] + '"><b>' + esc(m[1]) + (m[0] === mode ? ' <span class="tag ok">当前</span>' : '') + '</b><p>' + esc(m[2]) + '</p></button>' }).join('') + '</div>'
    html += '<div class="field"><label>本次学习范围（绝对路径）</label><input class="input" id="learnWizardRoot" value="' + esc(defaultRoot) + '" placeholder="例如：D:\\\\Projects\\\\Demo\\\\docs 或项目根目录"></div>'
    if (!defaultRoot) html += '<div class="notice small mb12">当前空间还没有绑定项目根目录。可以直接填写本次目录，或到「设置 → 空间设置」长期绑定；未填写不会扫描任何文件。</div>'
    html += '<div class="row"><button type="button" class="btn primary" data-act="learn-wizard-preview">扫描并预览范围</button><span class="faint small">排除：版本库、Unity 生成目录、依赖、二进制资源、敏感凭据文件。不会把未授权资料发送给外部模型。</span></div></section>'
    return html
  }
  function renderLearn() {
    var sub = validSub('learn', S.sub)
    var tm = triageModel()
    var info = { sources: '管理 AI 可以读取的项目目录、文档与配置表。先预览、再学习；不会把整个工程未经确认塞给模型。' }
    var html = '<div class="pageHead"><div><p>AI 正在学习什么、学到了哪里、结果是否可靠。所有统计仅属于当前空间 <b>' + esc(currentSpace().name) + '</b>；知识条数与 Token 消耗集中在这里，不占用项目大脑。</p></div><div class="pageActions">' +
      '<button class="btn" data-act="learn-detect">' + icon('refresh', 14) + ' 检测增量变化</button>' +
      '<button class="btn" data-act="learn-refresh">' + icon('refresh', 14) + ' 刷新</button>' +
      '<button class="btn primary" data-act="learn-add-source">' + icon('plus', 14) + ' 添加学习来源</button></div></div>'
    html += '<div class="tabs">' + LEARN_TABS.map(function (t) { return '<button class="tab' + (sub === t[0] ? ' active' : '') + '" data-act="learn-tab" data-sub="' + t[0] + '">' + t[1] + '</button>' }).join('') + '</div>'
    if (sub === 'overview') html += learnOverview()
    else if (sub === 'sources') html += learnSources()
    else if (sub === 'tasks') html += learnTasks()
    else if (sub === 'records') html += learnRecords()
    else if (sub === 'maintenance') html += learnMaintenance()
    else if (sub === 'recalls') html += learnRecalls()
    return html
  }
  function learnOverview() {
    var js = jobs(), ds = documents()
    var running = js.filter(function (j) { return j.status === 'running' }), queued = js.filter(function (j) { return j.status === 'pending' || j.status === 'queued' })
    var failed = js.filter(function (j) { return j.status === 'failed' }), paused = js.filter(function (j) { return j.status === 'paused' || j.status === 'paused_budget' })
    var last = js.reduce(function (m, j) { var v = j.updatedAt || j.updated_at || ''; return v > m ? v : m }, '')
    var ready = ds.filter(function (d) { return d.status === 'ready' }).length
    var pendingFiles = js.filter(function (j) { return ['pending', 'running', 'paused', 'paused_budget'].indexOf(j.status) >= 0 }).reduce(function (s, j) { return s + Math.max(0, num(j.total) - num(j.processed)) }, 0)
    var totalCalls = js.reduce(function (s, j) { return s + num(j.modelCalls || j.model_calls) }, 0)
    var totalTokens = js.reduce(function (s, j) { return s + num(j.tokensUsed || j.tokens_used) }, 0)
    var active = entries().filter(function (e) { return e.status === 'active' }).sort(function (a, b) { return String(b.createdAt || '').localeCompare(String(a.createdAt || '')) })
    var updated = entries().filter(function (e) { return e.updatedAt && e.createdAt && Math.abs(new Date(e.updatedAt).getTime() - new Date(e.createdAt).getTime()) > 120000 }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) })
    var stateText = running.length ? '正在学习 ' + running.length + ' 个任务' : paused.length ? '有 ' + paused.length + ' 个任务在断点暂停' : queued.length ? '排队 ' + queued.length + ' 个任务' : '空闲 · 自动学习' + (profile().autoLearn === false ? '已暂停' : '已开启')
    var html = (!ds.length && !js.length) ? learnWizardHtml() : ''
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>当前学习状态</span><span class="tag ' + (running.length ? 'accent' : paused.length ? 'warn' : 'ok') + '">' + (running.length ? '学习中' : paused.length ? '已暂停' : '空闲') + '</span></div><div style="font-size:16px;font-weight:650;margin-bottom:5px">' + esc(stateText) + '</div><div class="rowSub">最近学习时间：' + esc(last ? fmt(last) : '尚未开始学习') + '。当前空间的自动学习由项目来源与策略控制，切换到其他空间不会混用任务。</div><div class="row mt12"><button class="btn sm primary" data-act="learn-tab" data-sub="sources">管理学习来源</button><button class="btn sm" data-act="learn-tab" data-sub="tasks">查看任务（' + js.length + '）</button></div></section>' +
      '<section class="card"><div class="sectionTitle"><span>本次范围</span><small>只统计当前空间</small></div><div class="statGrid">' +
      '<div class="stat"><b>' + ready + '</b><span>已分析文件</span></div><div class="stat"><b>' + pendingFiles + '</b><span>待学习文件（队列/断点）</span></div><div class="stat"><b>' + (failed.length + ds.filter(function (d) { return d.status === 'error' || d.status === 'missing' }).length) + '</b><span>学习失败 / 来源失效</span></div>' +
      '<div class="stat"><b>' + totalCalls + '</b><span>模型调用量</span></div><div class="stat"><b>' + totalTokens.toLocaleString() + '</b><span>Token 消耗（估算）</span></div><div class="stat"><b>' + ds.length + '</b><span>文档索引总数</span></div>' +
      '</div><div class="notice small mt12">本地解析 Markdown / CSV / JSON / 代码与配置表计 0 次模型调用；只有启用可选摘要模型才产生调用与 Token。这里的数字只用于成本判断。</div></section></div>'
    html += '<div class="grid2 mt12"><section class="card"><div class="sectionTitle"><span>最近新增知识</span><small>' + active.length + ' 条现行</small></div><div class="list">' + (active.slice(0, 6).map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(sourceLabel(e)) + ' · ' + esc(fmtDay(e.createdAt)) + '</div></div>' + typeTag(e.type) + '</div>' }).join('') || '<div class="empty">还没有现行知识。</div>') + '</div></section>' +
      '<section class="card"><div class="sectionTitle"><span>最近更新知识</span><small>' + updated.length + ' 条有修订</small></div><div class="list">' + (updated.slice(0, 6).map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(fmt(e.updatedAt)) + '</div></div>' + statusTag(e.status) + '</div>' }).join('') || '<div class="empty">没有修订记录。</div>') + '</div></section></div>'
    return html
  }
  function learnSources() {
    var list = effectiveSources()
    var html = '<div class="notice mb12">每个来源都会显示学习范围、启用状态与排除规则。首次学习先运行预览（只扫描、不写库），确认文件数和工作量后才开始。</div>'
    html += '<div class="stack">' + list.map(function (s) {
      var docs = documents().filter(function (d) { return String(d.path || '').toLowerCase().indexOf(String(s.path || '').toLowerCase()) === 0 || String(docRel(d)).toLowerCase().indexOf(String(s.path || '').toLowerCase()) === 0 })
      var last = sourceLastLearned(s)
      return '<section class="card"><div class="between" style="align-items:flex-start"><div class="row" style="align-items:flex-start"><span style="color:var(--accent);margin-top:2px">' + icon(s.isRoot ? 'folder' : 'file', 18) + '</span><div><div class="row"><b>' + esc(s.label || '学习来源') + '</b>' + (s.isRoot ? '<span class="tag accent">项目根目录</span>' : '<span class="tag">附加来源</span>') + '<span class="tag ' + (s.enabled ? 'ok' : 'muted') + '">' + (s.enabled ? '已启用' : '已停用') + '</span></div><div class="rowSub" style="word-break:break-all">' + esc(s.path || '') + '</div></div></div><div class="rowActions"><button class="btn sm primary" data-act="learn-source-run" data-path="' + esc(s.path || '') + '"' + (s.enabled ? '' : ' disabled') + '>预览并学习</button>' + (s.isRoot ? '' : '<button class="btn sm ghost" data-act="source-edit" data-key="' + esc(s.key) + '">编辑</button>') + '<button class="btn sm ghost" data-act="source-toggle" data-key="' + esc(s.key) + '">' + (s.enabled ? '停用' : '启用') + '</button></div></div>' +
        '<div class="sourceFacts mt12"><div><span class="factLabel">学习范围</span><div>项目目录内的允许文件（可配置排除）</div></div><div><span class="factLabel">学习策略</span><div>' + esc(s.strategy || '本地解析（零模型调用）') + '</div></div><div><span class="factLabel">排除规则</span><div>' + esc(s.excludes || '默认忽略敏感文件、构建产物与缓存') + '</div></div><div><span class="factLabel">最后学习</span><div>' + esc(last ? fmt(last) : '尚未学习') + '</div></div><div><span class="factLabel">已索引文档</span><div>' + docs.length + ' 个</div></div><div><span class="factLabel">失败 / 缺失</span><div>' + docs.filter(function (d) { return d.status !== 'ready' }).length + ' 个</div></div></div></section>'
    }).join('') + '</div>'
    if (!list.length) html += '<div class="empty" style="margin-top:12px">还没有学习来源。点击右上角「添加学习来源」，给当前空间指定一个项目目录、策划文档或配置表目录。项目根目录也可以在「设置」里长期配置。</div>'
    return html
  }
  function jobCard(j) {
    var canRun = j.status === 'pending' || j.status === 'paused' || j.status === 'paused_budget'
    var actions = ''
    if (canRun) actions += '<button class="btn sm primary" data-act="job-run" data-id="' + esc(j.id) + '">' + (j.status === 'pending' ? '开始' : '继续') + '</button>'
    if (j.status === 'running') actions += '<button class="btn sm" data-act="job-pause" data-id="' + esc(j.id) + '">暂停</button>'
    if (['pending', 'running', 'paused', 'paused_budget'].indexOf(j.status) >= 0) actions += '<button class="btn sm ghost" data-act="job-cancel" data-id="' + esc(j.id) + '">取消</button>'
    if (j.status === 'failed' || j.status === 'cancelled') actions += '<button class="btn sm" data-act="job-retry" data-id="' + esc(j.id) + '">重试</button>'
    actions += '<button class="btn sm ghost" data-act="open-job" data-id="' + esc(j.id) + '">详情</button>'
    var jMode = (j.payload && j.payload.options && j.payload.options.mode) || j.mode || 'standard'
    return '<section class="card"><div class="between" style="align-items:flex-start"><div><div class="row"><b>' + esc(String(j.root || '').split(/[\\/]/).filter(Boolean).slice(-1)[0] || '学习任务') + '</b>' + statusTag(j.status) + '<span class="tag">' + esc(learnModeLabel(jMode)) + '</span></div><div class="rowSub" style="word-break:break-all">' + esc(j.root || '') + ' · 创建 ' + esc(fmt(j.createdAt || j.created_at)) + '</div></div><div class="rowActions">' + actions + '</div></div>' +
      '<div class="mt12"><div class="between small"><span>已处理 ' + num(j.processed) + ' / ' + num(j.total) + ' · 新增/变更 ' + num(j.changed) + ' · 失败 ' + num(j.failed) + '</span><span class="faint">' + jobProgress(j) + '%</span></div><div class="bar"><i style="width:' + jobProgress(j) + '%"></i></div></div>' +
      '<div class="row mt8 small muted"><span>模型调用 ' + num(j.modelCalls || j.model_calls) + '</span><span>Token ' + num(j.tokensUsed || j.tokens_used).toLocaleString() + '</span>' + (j.error ? '<span class="tag danger">' + esc(j.error) + '</span>' : '') + '</div>' + phaseTrackHtml(j) + '</section>'
  }
  function learnTasks() {
    var js = jobs().slice().sort(function (a, b) { return String(b.createdAt || b.created_at || '').localeCompare(String(a.createdAt || a.created_at || '')) })
    var counts = { running: 0, pending: 0, paused: 0, done: 0, failed: 0 }
    js.forEach(function (j) { if (j.status === 'running') counts.running++; else if (j.status === 'pending' || j.status === 'queued') counts.pending++; else if (j.status === 'paused' || j.status === 'paused_budget') counts.paused++; else if (j.status === 'completed') counts.done++; else if (j.status === 'failed') counts.failed++ })
    var html = '<div class="toolbar"><div class="row small"><span class="tag accent">进行中 ' + counts.running + '</span><span class="tag">等待队列 ' + counts.pending + '</span><span class="tag warn">暂停 ' + counts.paused + '</span><span class="tag ok">已完成 ' + counts.done + '</span><span class="tag danger">失败 ' + counts.failed + '</span></div><div class="grow"></div><button class="btn sm" data-act="learn-refresh">' + icon('refresh', 12) + ' 刷新任务</button></div>'
    html += js.length ? '<div class="stack">' + js.map(jobCard).join('') + '</div>' : '<div class="empty" style="padding:38px 16px"><div style="font-size:14px;color:var(--text);margin-bottom:6px">还没有学习任务</div><div>从「学习来源」选择一个目录先预览；确认文件数后再创建任务。任务支持暂停、继续、取消、重试与断点续跑。</div><div class="mt12"><button class="btn sm primary" data-act="learn-add-source">添加学习来源</button></div></div>'
    return html
  }
  function learnRecords() {
    var q = String(S.docQuery || '').trim().toLowerCase()
    var dateRange = S.docDate || 'all'
    var sourceFilter = S.docSource || 'all'
    var now = Date.now()
    var ds = documents().filter(function (d) {
      var rel = docRel(d)
      if (q && (String(rel) + ' ' + (d.system || '') + ' ' + (d.summary || '')).toLowerCase().indexOf(q) < 0) return false
      if (dateRange !== 'all') { var t = new Date(docUpdated(d)).getTime(); var span = dateRange === 'today' ? 86400000 : dateRange === '7d' ? 86400000 * 7 : 86400000 * 30; if (!t || now - t > span) return false }
      if (sourceFilter !== 'all') { var src = effectiveSources().find(function (s) { return s.key === sourceFilter }); if (!src || String(d.path || '').toLowerCase().indexOf(String(src.path || '').toLowerCase()) !== 0) return false }
      return true
    }).sort(function (a, b) { return String(docUpdated(b)).localeCompare(String(docUpdated(a))) })
    var facts = entries().filter(function (e) { return e.sourceDocumentId }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }).slice(0, 10)
    var html = '<div class="toolbar"><input class="input search" id="docQuery" placeholder="搜索文件路径、系统或摘要…" value="' + esc(S.docQuery || '') + '"><select class="input" id="docDate">' + [['all', '全部日期'], ['today', '今天'], ['7d', '最近 7 天'], ['30d', '最近 30 天']].map(function (o) { return '<option value="' + o[0] + '"' + (dateRange === o[0] ? ' selected' : '') + '>' + o[1] + '</option>' }).join('') + '</select><select class="input" id="docSource"><option value="all">全部来源</option>' + effectiveSources().map(function (s) { return '<option value="' + esc(s.key) + '"' + (sourceFilter === s.key ? ' selected' : '') + '>' + esc(s.label || s.path) + '</option>' }).join('') + '</select><div class="grow"></div><span class="faint small">' + ds.length + ' / ' + documents().length + ' 个文件</span></div>'
    html += '<div class="tableWrap"><table class="memTable"><thead><tr><th>文件 / 来源</th><th>类型</th><th>状态</th><th>所属系统</th><th>提取知识</th><th>最后学习</th><th>摘要</th></tr></thead><tbody>' + ds.slice(0, 100).map(function (d) {
      return '<tr><td><div class="rowTitle" style="cursor:pointer" data-act="open-doc" data-id="' + esc(d.id) + '">' + icon('file', 12) + ' ' + esc(docRel(d)) + '</div><div class="rowSub" style="word-break:break-all">' + esc(d.path || '') + '</div></td><td>' + esc(d.ext || '') + '</td><td>' + statusTag(d.status || 'ready') + '</td><td>' + esc(d.system || '—') + '</td><td>' + docFacts(d) + ' 条</td><td style="white-space:nowrap">' + esc(docUpdated(d) ? fmt(docUpdated(d)) : '—') + '</td><td>' + esc(trimText(d.summary || '—', 46)) + '</td></tr>'
    }).join('') + '</tbody></table></div>'
    if (!ds.length) html += '<div class="empty mt12">没有符合条件的学习记录。已分析的文件会出现在这里；每一条记录都能回答“AI 学了什么、改了什么、依据是什么”。</div>'
    html += '<section class="card mt12"><div class="sectionTitle"><span>最近从文件提取的知识</span><small>' + facts.length + ' 条</small></div><div class="list">' + (facts.length ? facts.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.sourceDocumentPath || sourceLabel(e)) + ' · ' + esc(e.epistemic || '知识') + ' · ' + esc(fmtDay(e.updatedAt)) + '</div></div>' + statusTag(e.status) + '</div>' }).join('') : '<div class="empty">还没有从文件提取的知识。完成一次文件学习后，这里会展示提取结果与原文依据。</div>') + '</div></section>'
    return html
  }
  function maintenanceModel() {
    var active = entries().filter(function (e) { return e.status === 'active' })
    var byTitle = {}
    active.forEach(function (e) { var k = String(e.title || '').toLowerCase().replace(/[\s·：:，,。.\-_/\\]+/g, ''); if (!k) return; if (!byTitle[k]) byTitle[k] = []; byTitle[k].push(e) })
    var dupGroups = Object.keys(byTitle).map(function (k) { return byTitle[k] }).filter(function (g) { return g.length > 1 }).map(function (g) { return g.slice().sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }) })
    var invalid = active.filter(function (e) { return e.needsRevalidation || e.sourceStatus === 'missing' || e.sourceStatus === 'needsRevalidation' })
    var orphan = active.filter(function (e) { return !relations().some(function (r) { return r.sourceId === e.id || r.targetId === e.id }) && !nodes().some(function (n) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 }) })
    var cols = collections()
    var unassigned = active.filter(function (e) { return !cols.some(function (c) { return (c.memberIds || []).indexOf(e.id) >= 0 }) })
    var conflicts = relations().filter(function (r) { return r.relationType === 'conflicts_with' && r.status !== 'rejected' })
    var tagCount = {}
    active.forEach(function (e) { (e.tags || []).forEach(function (t) { var s = String(t); tagCount[s] = (tagCount[s] || 0) + 1 }) })
    var tags = Object.keys(tagCount).sort(function (a, b) { return tagCount[b] - tagCount[a] }).slice(0, 18).map(function (t) { return { tag: t, count: tagCount[t] } })
    var tagFixes = []
    active.forEach(function (e) { var old = e.tags || []; var next = uniq(old.map(function (t) { return String(t).trim().replace(/^#+/, '') })); if (!sameSet(old, next)) tagFixes.push({ id: e.id, title: e.title, old: old, next: next }) })
    var classPlan = []
    cols.forEach(function (c) {
      var tokens = String(c.name || '').split(/[·、，,\s/]+/).map(function (x) { return x.trim().toLowerCase() }).filter(function (x) { return x.length >= 2 })
      if (!tokens.length) return
      var ids = active.filter(function (e) { if ((c.memberIds || []).indexOf(e.id) >= 0) return false; var hay = [e.title, e.brief, (e.tags || []).join(' '), (e.domains || []).join(' ')].join(' ').toLowerCase(); return tokens.some(function (t) { return hay.indexOf(t) >= 0 }) }).map(function (e) { return e.id })
      if (ids.length) classPlan.push({ collectionId: c.id, collectionName: c.name, ids: ids, titles: ids.slice(0, 8).map(entryTitle) })
    })
    return { active: active, dupGroups: dupGroups, invalid: invalid, orphan: orphan, unassigned: unassigned, conflicts: conflicts, tags: tags, tagFixes: tagFixes, classPlan: classPlan }
  }
  function learnMaintenance() {
    var m = maintenanceModel()
    var undo = S.maintenanceUndo
    var html = '<div class="toolbar"><div class="row small"><span class="tag">现行记忆 ' + m.active.length + '</span><span class="tag ' + (m.dupGroups.length ? 'warn' : 'muted') + '">重复主题 ' + m.dupGroups.length + '</span><span class="tag ' + (m.invalid.length ? 'danger' : 'muted') + '">失效依据 ' + m.invalid.length + '</span><span class="tag">孤立知识 ' + m.orphan.length + '</span><span class="tag">未归属集合 ' + m.unassigned.length + '</span><span class="tag ' + (m.conflicts.length ? 'danger' : 'muted') + '">冲突 ' + m.conflicts.length + '</span></div><div class="grow"></div>' +
      (undo ? '<button class="btn sm" data-act="maintenance-undo">' + icon('undo', 12) + ' 撤销上次整理（' + esc(undo.label) + '）</button>' : '') +
      '<button class="btn sm" data-act="maintenance-preview" data-op="all">全库整理预览</button></div>'
    html += '<div class="notice mb12">所有批量修改都先预览、再执行，并保留一次可撤销快照。不会自动合并或删除知识；重复只归档较旧项，标签只做去空格/去 # 这类确定性归一化，自动归类只按集合名与条目标签/领域/标题的字面匹配提出建议。</div>'
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>重复知识</span><small>' + m.dupGroups.length + ' 组同标题</small></div>' + (m.dupGroups.length ? m.dupGroups.map(function (g) { return '<div class="maintItem"><b>' + esc(g[0].title) + '</b><div class="rowSub">保留最近更新的一条；可归档其余 ' + (g.length - 1) + ' 条</div><div class="row mt8">' + g.map(function (e, i) { return '<button class="tag ' + (i === 0 ? 'ok' : 'muted') + '" data-act="open-entry" data-id="' + esc(e.id) + '">' + (i === 0 ? '保留 ' : '归档候选 ') + esc(fmtDay(e.updatedAt)) + '</button>' }).join('') + '</div></div>' }).join('') + '<button class="btn sm mt8" data-act="maintenance-preview" data-op="duplicates"' + (m.dupGroups.length ? '' : ' disabled') + '>预览归档重复项</button>' : '<div class="empty">没有发现同标题的现行记忆。</div>') + '</section>' +
      '<section class="card"><div class="sectionTitle"><span>失效依据与冲突</span><small>需要人工核对</small></div>' + (m.invalid.length ? m.invalid.slice(0, 6).map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">来源文件缺失或条目待重新验证</div></div><span class="tag danger">依据失效</span></div>' }).join('') : '<div class="rowSub">没有来源失效的现行知识。</div>') + (m.conflicts.length ? '<div class="mt12">' + m.conflicts.slice(0, 6).map(function (r) { return '<div class="listRow"><div class="rowMain" data-act="open-relation" data-id="' + esc(r.id) + '"><div class="rowTitle">' + esc(trimText(mapTitle(r.sourceId), 22)) + ' ↔ ' + esc(trimText(mapTitle(r.targetId), 22)) + '</div><div class="rowSub">冲突关系 · ' + esc(r.status) + '</div></div><span class="tag danger">冲突</span></div>' }).join('') + '</div>' : '') + '</section></div>'
    html += '<div class="grid2 mt12"><section class="card"><div class="sectionTitle"><span>标签整理</span><small>' + m.tagFixes.length + ' 条可归一化</small></div><div class="row mb12">' + (m.tags.length ? m.tags.map(function (t) { return '<span class="tag">' + esc(t.tag) + ' · ' + t.count + '</span>' }).join('') : '<span class="faint small">还没有标签。</span>') + '</div>' + (m.tagFixes.length ? m.tagFixes.slice(0, 6).map(function (f) { return '<div class="rowSub">' + esc(f.title) + '：' + esc(f.old.join(' / ')) + ' → ' + esc(f.next.join(' / ')) + '</div>' }).join('') + '<button class="btn sm mt8" data-act="maintenance-preview" data-op="tags">预览标签整理</button>' : '<div class="rowSub">标签格式已经统一，无需整理。</div>') + '</section>' +
      '<section class="card"><div class="sectionTitle"><span>自动归类建议</span><small>' + m.classPlan.reduce(function (s, p) { return s + p.ids.length }, 0) + ' 条未归集合的记忆可归类</small></div>' + (m.classPlan.length ? m.classPlan.map(function (p) { return '<div class="maintItem"><div class="between"><b>' + esc(p.collectionName) + '</b><span class="tag accent">' + p.ids.length + ' 条</span></div><div class="rowSub">按集合名关键词与标题/标签/领域匹配：' + esc(p.titles.join('、')) + (p.ids.length > p.titles.length ? ' 等' : '') + '</div></div>' }).join('') + '<button class="btn sm mt8" data-act="maintenance-preview" data-op="classify">预览自动归类</button>' : '<div class="empty">没有按字面规则可确定的归类建议。需要语义归类时请在经典界面使用整理中心（会消耗模型），或手动编辑集合。</div>') + '</section></div>'
    html += '<section class="card mt12"><div class="sectionTitle"><span>孤立知识与无归属记忆</span><small>只读列表 · 不自动合并或删除</small></div><div class="row">' + (m.orphan.slice(0, 12).map(function (e) { return '<button class="trailChip" data-act="open-entry" data-id="' + esc(e.id) + '">' + esc(trimText(e.title, 26)) + '</button>' }).join('') || '<span class="muted small">没有孤立知识。</span>') + '</div><div class="faint small mt8">“孤立”指没有确认关系且未被知识对象引用；无归属集合的记忆 ' + m.unassigned.length + ' 条，建议在知识地图或记忆详情中补关联。</div></section>'
    return html
  }
  function learnRecalls() {
    var sig = signals() || []
    var legacy = (st().recalls || []).slice().sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')) }).slice(0, 30)
    var sigLabels = { exposure: '被召回', useful: '有帮助', unrelated: '无关', wrong: '错误', outdated: '过期' }
    var html = '<div class="card mb12"><div class="sectionTitle"><span>在当前空间试一次召回</span><small>不跨空间，不绕过隔离</small></div><div class="row"><input class="input" id="recallQuery" placeholder="例如：示例港 升星规则 / 冷却改成几秒？" value="' + esc(S.recallQuery || '') + '" style="flex:1;max-width:520px"><button class="btn primary" data-act="recall-search">' + icon('search', 13) + ' 运行召回</button><span class="faint small">会记录一次曝光，供下方反馈分析。</span></div>'
    if (S.recallResult) {
      var rr = S.recallResult
      html += '<div class="mt12">' + (rr.empty ? '<div class="empty">当前空间没有足够依据，返回空结果。宁可回答“不知道”，也不拿不相关的内容凑数。</div>' : rr.items.map(function (it) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(it.id) + '"><div class="rowTitle">' + esc(it.title) + '</div><div class="rowSub">' + esc(it.brief || it.snippet || '') + '</div><div class="row mt8">' + (it.reasons || it.reason || []).slice(0, 4).map(function (r) { return '<span class="tag accent">' + esc(typeof r === 'string' ? r : (r.label || r.type || JSON.stringify(r))) + '</span>' }).join('') + '<span class="faint small">' + esc(it.type || '') + ' · 分数 ' + esc(it.score !== undefined ? Number(it.score).toFixed(2) : '—') + '</span></div></div>' + feedbackButtons(it.id, S.recallQuery) + '</div>' }).join('')) + '</div>'
    }
    html += '</div>'
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>召回命中与反馈</span><small>' + sig.length + ' 条信号</small></div>' + (sig.length ? '<div class="list">' + sig.slice(0, 40).map(function (s) {
      var eid = s.entry_id || s.entryId || '', kind = s.signal || '', when = s.created_at || s.createdAt || ''
      return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(eid) + '"><div class="rowTitle">' + esc(entryTitle(eid) === eid ? '（已删除的知识）' : entryTitle(eid)) + '</div><div class="rowSub"><span class="tag ' + (kind === 'useful' ? 'ok' : kind === 'exposure' ? 'muted' : 'warn') + '">' + esc(sigLabels[kind] || kind) + '</span> ' + esc(s.query || s.task || '未记录任务') + ' · ' + esc(fmt(when)) + '</div></div>' + (kind !== 'exposure' ? '' : feedbackButtons(eid, s.query || s.task || '')) + '</div>'
    }).join('') + '</div>' : '<div class="empty">还没有 v3 召回信号。在上方输入任务试一次，使用后回来标记是否真正有用。</div>') + '</section>'
    html += '<section class="card"><div class="sectionTitle"><span>历史调用记录</span><small>经典数据 · 最近 ' + legacy.length + ' 次</small></div>' + (legacy.length ? '<div class="list">' + legacy.map(function (r) {
      var ids = r.ids || []
      return '<div class="listRow"><div class="rowMain"><div class="rowTitle">' + esc(r.task || '未命名任务') + '</div><div class="rowSub">' + esc(fmt(r.at)) + ' · ' + esc(r.outcome || 'served') + ' · 命中 ' + ids.length + ' 条' + (r.note ? ' · ' + esc(r.note) : '') + '</div><div class="row mt8">' + ids.slice(0, 4).map(function (id) { var e = entryById(id); return '<button class="tag ' + (e ? '' : 'muted') + '" data-act="open-entry" data-id="' + esc(id) + '">' + esc(trimText(e ? e.title : '已归档/不存在 ' + id, 26)) + '</button>' }).join('') + (ids.length > 4 ? '<span class="faint small">等 ' + ids.length + ' 条</span>' : '') + '</div></div></div>'
    }).join('') + '</div>' : '<div class="empty">没有历史召回记录。</div>') + '</section></div>'
    return html
  }
  function feedbackButtons(entryId, query) {
    return '<div class="fbButtons">' + [['useful', '有帮助'], ['unrelated', '不相关'], ['outdated', '已过期'], ['wrong', '记错了'], ['missing', '缺少关键内容']].map(function (x) { return '<button class="btn sm ghost" data-act="recall-feedback" data-id="' + esc(entryId) + '" data-signal="' + x[0] + '" data-query="' + esc(query || '') + '" title="标记召回结果：' + x[1] + '">' + x[1] + '</button>' }).join('') + '</div>'
  }

  // ---------------------------------------------------------------- unified detail panel
  function detailTitle(d) {
    if (!d) return '详情'
    var id = d.id
    if (d.type === 'entry') { var e = entryById(id); return e ? e.title : (d.extra && d.extra.title) || '记忆详情' }
    if (d.type === 'node') { var n = nodeById(id); return n ? n.title : '知识对象' }
    if (d.type === 'relation') { var r = relationById(id); return r ? trimText(mapTitle(r.sourceId) + ' → ' + mapTitle(r.targetId), 40) : '关系详情' }
    if (d.type === 'work') { var w = workById(id); return w ? w.title : '工作详情' }
    if (d.type === 'doc') { var doc = docById(id); return doc ? (String(docRel(doc)).split(/[\\/]/).pop() || '文件依据') : '文件依据' }
    if (d.type === 'job') { var j = jobById(id); return j ? trimText(String(j.root || '学习任务').split(/[\\/]/).filter(Boolean).slice(-1)[0] || '学习任务', 30) : '学习任务' }
    if (d.type === 'model') { var m = modelById(id); return m ? m.question : '项目认知' }
    if (d.type === 'custom') { var c = customModules().find(function (x) { return x.id === id }); return c ? c.title : '自定义认知模块' }
    if (d.type === 'proposal') { var p = proposalById(id); return p ? (p.title || '修改提案') : '修改提案' }
    if (d.type === 'collection') { var col = collectionById(id); return col ? col.name : '集合' }
    if (d.type === 'analysis') return '知识地图分析'
    return '详情'
  }
  function detailHead() {
    var d = S.detail
    var canLocate = d && (d.type === 'entry' || d.type === 'node')
    var html = '<div class="detailHead">'
    html += '<button class="btn sm ghost" data-act="detail-back" title="返回上一条详情"' + ((S.detailHist || []).length ? '' : ' disabled') + '>' + icon('back', 14) + '</button>'
    html += '<span class="grow"></span>'
    html += '<button class="btn sm ghost' + (S.detailPinned ? ' active' : '') + '" data-act="detail-pin" title="固定后，切换主页面时详情保持打开">' + icon('pin', 14) + '</button>'
    html += '<button class="btn sm ghost" data-act="detail-copy" title="复制详情内容">' + icon('copy', 14) + '</button>'
    html += '<button class="btn sm ghost" data-act="detail-expand" title="在主区域展开">' + icon('expand', 14) + '</button>'
    if (canLocate) html += '<button class="btn sm ghost" data-act="locate-map-detail" title="在知识地图定位">' + icon('map', 14) + '</button>'
    html += '<button class="btn sm detailCloseBtn" data-act="detail-close" title="关闭详情（点击面板外空白处也可关闭）">' + icon('close', 14) + '<span>关闭</span></button></div>'
    return html
  }
  function renderDetail() {
    var el = document.getElementById('detail')
    if (!el) return
    if (!S.detailOpen || !S.detail || S.page === 'detail') { el.classList.add('closed'); el.innerHTML = ''; return }
    el.classList.remove('closed')
    el.innerHTML = detailHead() + detailBody(S.detail, false)
  }
  function openDetail(type, id, opts) {
    opts = opts || {}
    if (!id) return
    var current = S.detail
    if (!(current && current.type === type && current.id === id)) {
      if (current && !opts.silent && !opts.noHistory) { S.detailHist = S.detailHist || []; S.detailHist.push(current); if (S.detailHist.length > 20) S.detailHist.shift() }
      S.detail = { type: type, id: id, extra: opts.extra || null }
    }
    S.detailOpen = true
    if (S.page !== 'detail') S.pageDetail[S.page] = { type: type, id: id, extra: opts.extra || null }
    if (!opts.silent) { savePrefs(); renderDetail() }
  }
  function closeDetail(silent) {
    S.detailOpen = false
    if (S.page && S.page !== 'detail') delete S.pageDetail[S.page]
    if (!silent) { savePrefs(); renderDetail() }
  }
  function locateInMap(id) {
    S.sub = 'network'
    S.map.focusId = id
    trailPush(id)
    S.map.zoom = 1; S.map.panX = 0; S.map.panY = 0
    navigate('map', { sub: 'network', detail: { type: nodeById(id) ? 'node' : 'entry', id: id } })
    toast('已在知识地图定位并聚焦')
  }
  function copyText(text) {
    var fallback = function () {
      try {
        var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); return true
      } catch (e) { return false }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true }).catch(fallback)
    return Promise.resolve(fallback())
  }
  async function doCopy(text, okMsg) { var ok = await copyText(text); toast(ok ? (okMsg || '已复制') : '复制失败，请手动选择文本', ok ? 'ok' : 'error') }
  function detailBody(d, wide) {
    try {
      if (d.type === 'entry') return entryDetail(d.id, wide)
      if (d.type === 'node') return nodeDetail(d.id, wide)
      if (d.type === 'relation') return relationDetail(d.id, wide)
      if (d.type === 'work') return workDetail(d.id, wide)
      if (d.type === 'doc') return docDetail(d.id, wide)
      if (d.type === 'job') return jobDetail(d.id, wide)
      if (d.type === 'model') return modelDetail(d.id, wide)
      if (d.type === 'custom') return customDetail(d.id, wide)
      if (d.type === 'proposal') return proposalDetail(d.id, wide)
      if (d.type === 'collection') return collectionDetail(d.id, wide)
      if (d.type === 'analysis') return mapAnalysisDetail()
      return '<div class="empty">未知的详情类型：' + esc(d.type) + '</div>'
    } catch (err) {
      return '<div class="notice warn">详情渲染出错：' + esc(err && err.message) + '</div>'
    }
  }
  function evidenceList(list) {
    if (!Array.isArray(list) || !list.length) return '<div class="muted small">暂无独立证据条目。</div>'
    return '<div class="list">' + list.map(function (ev, i) {
      if (typeof ev === 'string') return '<div class="listRow"><div class="rowMain"><div class="rowSub">' + esc(ev) + '</div></div></div>'
      var quotes = (ev.contextQuotes || []).map(function (q) { return (q.role || '') + '：' + (q.quote || '') }).join('\n')
      return '<div class="listRow"><div class="rowMain"><div class="rowTitle small">' + esc(ev.evidenceType || ev.type || '依据') + (ev.confidence !== undefined ? ' · 置信度 ' + pct(ev.confidence) + '%' : '') + '</div><div class="rowSub">' + esc(ev.content || ev.quote || ev.summary || '') + '</div>' + (quotes ? '<div class="rowSub faint" style="white-space:pre-wrap;margin-top:4px">' + esc(quotes) + '</div>' : '') + '</div><span class="faint small" style="white-space:nowrap">' + esc(ev.createdAt ? fmtDay(ev.createdAt) : '') + '</span></div>'
    }).join('') + '</div>'
  }
  function entryDetail(id, wide) {
    var e = entryById(id)
    if (!e) return '<div class="empty">这条记忆在当前空间中不存在，可能已被删除或属于其他项目。</div>'
    var nodeLinks = nodes().filter(function (n) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0 })
    var rels = relations().filter(function (r) { return (r.sourceId === e.id || r.targetId === e.id) && r.status !== 'rejected' }).sort(function (a, b) { return (a.status === 'confirmed' ? 0 : 1) - (b.status === 'confirmed' ? 0 : 1) })
    var recs = (st().recalls || []).filter(function (r) { return (r.ids || []).indexOf(e.id) >= 0 }).sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')) }).slice(0, 4)
    var doc = documents().find(function (x) { return x.id === e.sourceDocumentId || (e.sourceDocumentPath && (docRel(x) === e.sourceDocumentPath || x.path === e.sourceDocumentPath)) })
    var html = '<div class="detailTop">' + typeTag(e.type) + statusTag(e.status) + '<span class="tag ' + (e.protectionLevel === 'protected' ? 'danger' : e.protectionLevel === 'confirmed' ? 'ok' : '') + '">' + esc(PROTECT_LABEL[e.protectionLevel] || '普通') + '</span>' + (e.epistemic ? '<span class="tag">' + esc(e.epistemic) + '</span>' : '') + (e.favorite ? '<span class="tag accent">' + icon('star', 11) + ' 收藏</span>' : '') + (e.pinned ? '<span class="tag accent">' + icon('pin', 11) + ' 固定</span>' : '') + '</div>'
    html += '<h2>' + esc(e.title) + '</h2>'
    html += '<div class="row mb8">' + systemActionsHtml(e.id, 'entry') + '</div>'
    html += '<div class="briefBox"><div class="factLabel">一句话结论</div><div>' + esc(e.brief || e.content || '—') + '</div></div>'
    html += '<h3>详细正文</h3><div class="bodyText">' + esc(e.content || '（暂无正文）') + '</div>'
    html += '<h3>深层说明 / 设计原因</h3><div class="bodyText">' + esc(e.deep || '暂无深层说明。补充“什么时候用、为什么、有什么坑”，会让召回更有用。') + '</div>'
    if (e.rationale || e.reason) html += '<div class="notice mt8"><b>设计原因</b>：' + esc(e.rationale || e.reason) + '</div>'
    html += '<h3>证据来源</h3><div class="small muted mb8">' + esc(sourceLabel(e)) + (e.source && e.source.label ? ' · ' + esc(e.source.label) : '') + (e.updatedAt ? ' · 更新 ' + esc(fmt(e.updatedAt)) : '') + '</div>'
    html += evidenceList(e.evidence)
    if (doc || e.sourceDocumentPath || e.sourceDocumentId) html += '<div class="row mt8"><button class="btn sm" data-act="open-doc" data-id="' + esc(doc ? doc.id : (e.sourceDocumentId || '')) + '">' + icon('file', 12) + ' 查看原始依据</button>' + (doc ? '<span class="faint small">' + esc(docRel(doc)) + '</span>' : '<span class="faint small">' + esc(e.sourceDocumentPath || '来源文件') + '</span>') + '</div>'
    html += '<h3>关联对象</h3>' + (nodeLinks.length ? '<div class="row">' + nodeLinks.map(function (n) { return '<button class="trailChip" data-act="open-node" data-id="' + esc(n.id) + '">' + icon('folder', 12) + ' ' + esc(n.title) + '</button>' }).join('') + '</div>' : '<div class="muted small">尚未关联知识对象。可在地图中查看结构，或在对象详情里补充关联。</div>')
    var cols = collections().filter(function (c) { return (c.memberIds || []).indexOf(e.id) >= 0 })
    if (cols.length) html += '<div class="row mt8">' + cols.map(function (c) { return '<button class="tag accent" data-act="open-collection" data-id="' + esc(c.id) + '">' + icon('library', 11) + ' ' + esc(c.name) + '</button>' }).join('') + '</div>'
    html += '<h3>关联记忆 <span class="faint">' + rels.length + '</span></h3>'
    html += rels.length ? '<div class="list">' + rels.slice(0, 18).map(function (r) { var other = r.sourceId === e.id ? r.targetId : r.sourceId; return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(other) + '"><div class="rowTitle small">' + esc(trimText(mapTitle(other), 34)) + '</div><div class="rowSub">' + (r.sourceId === e.id ? '→ ' : '← ') + esc(relLabel(r.relationType)) + ' · ' + esc(r.status === 'confirmed' ? '已确认' : 'AI 建议') + (r.description ? ' · ' + esc(trimText(r.description, 44)) : '') + '</div></div><button class="btn sm ghost" data-act="open-relation" data-id="' + esc(r.id) + '" title="查看关系详情">' + icon('arrow', 12) + '</button></div>' }).join('') + '</div>' + (rels.length > 18 ? '<div class="faint small mt8">另有 ' + (rels.length - 18) + ' 条关系，可在知识地图查看。</div>' : '') : '<div class="muted small">还没有关联记忆。AI 建议关系可在分诊台确认后出现。</div>'
    var versions = (e.versions || []).slice().sort(function (a, b) { return num(b.version) - num(a.version) })
    html += '<h3>历史版本 <span class="faint">' + versions.length + '</span></h3>'
    html += versions.length ? '<div class="list">' + versions.slice(0, 6).map(function (v, i) { return '<div class="listRow"><div class="rowMain"><details' + (i === 0 ? '' : '') + '><summary class="rowTitle small" style="cursor:pointer">v' + esc(v.version || (versions.length - i)) + ' · ' + esc(v.changeReason || v.changeType || '版本') + ' <span class="faint">' + esc(fmtDay(v.createdAt)) + '</span></summary><div class="rowSub mt8">' + esc(v.brief || v.content || '') + '</div>' + (v.content && v.content !== v.brief ? '<div class="rowSub mt8 faint">' + esc(v.content) + '</div>' : '') + '</details></div></div>' }).join('') + '</div>' + (versions.length > 6 ? '<div class="faint small">共 ' + versions.length + ' 个版本，显示最近 6 个。</div>' : '') : '<div class="muted small">暂无版本记录。</div>'
    var history = (e.history || []).slice(0, 8)
    if (history.length) html += '<h3>变更轨迹</h3><div class="list">' + history.map(function (h) { return '<div class="listRow"><div class="rowMain"><div class="rowSub">' + esc(h.note || '') + '</div></div><span class="faint small">' + esc(fmtDay(h.at)) + '</span></div>' }).join('') + '</div>'
    html += '<h3>使用记录</h3><div class="row small muted mb8"><span>累计使用 ' + num(e.usageCount) + ' 次</span><span>最近使用 ' + esc(e.lastUsedAt ? fmt(e.lastUsedAt) : '尚未记录') + '</span></div>' + (recs.length ? '<div class="list">' + recs.map(function (r) { return '<div class="listRow"><div class="rowMain"><div class="rowSub">' + esc(trimText(r.task || '召回任务', 70)) + '</div></div><span class="faint small">' + esc(fmtDay(r.at)) + '</span></div>' }).join('') + '</div>' : '<div class="muted small">还没有历史召回记录引用这条知识。</div>')
    html += '<div class="detailActions">'
    if (e.status !== 'active') html += '<button class="btn sm primary" data-act="entry-status" data-id="' + esc(e.id) + '" data-status="active">' + icon('check', 13) + ' 确认生效</button>'
    html += '<button class="btn sm" data-act="entry-edit" data-id="' + esc(e.id) + '">编辑</button>'
    html += '<button class="btn sm" data-act="entry-fav" data-id="' + esc(e.id) + '">' + icon('star', 13) + (e.favorite ? ' 取消收藏' : ' 收藏') + '</button>'
    html += '<button class="btn sm" data-act="entry-pin" data-id="' + esc(e.id) + '">' + icon('pin', 13) + (e.pinned ? ' 取消固定' : ' 固定') + '</button>'
    html += '<button class="btn sm" data-act="locate-map-entry" data-id="' + esc(e.id) + '">' + icon('map', 13) + ' 定位知识地图</button>'
    if (e.status === 'active') html += '<button class="btn sm" data-act="entry-status" data-id="' + esc(e.id) + '" data-status="archived">归档</button>'
    else if (e.status === 'archived' || e.status === 'deprecated') html += '<button class="btn sm" data-act="entry-status" data-id="' + esc(e.id) + '" data-status="active">恢复为现行</button>'
    html += '<button class="btn sm ghost danger" data-act="entry-delete" data-id="' + esc(e.id) + '">删除</button></div>'
    return html
  }
  function nodeDetail(id, wide) {
    var n = nodeById(id)
    if (!n) return '<div class="empty">这个知识对象在当前空间中不存在。</div>'
    var mem = entries().filter(function (e) { return (n.relatedMemoryIds || []).indexOf(e.id) >= 0 || (e.nodeIds || []).indexOf(n.id) >= 0 })
    var rels = relations().filter(function (r) { return (r.sourceId === n.id || r.targetId === n.id) && r.status !== 'rejected' })
    var children = nodes().filter(function (x) { return x.parentNodeId === n.id })
    var html = '<div class="detailTop">' + typeTag(n.nodeType) + statusTag(n.status || 'active') + (n.structureState === 'inferred' ? '<span class="tag warn">AI 推断结构</span>' : n.structureState === 'confirmed' ? '<span class="tag ok">已确认结构</span>' : '') + (n.locked ? '<span class="tag ok">' + icon('lock', 11) + ' 已锁定</span>' : '') + '</div><h2>' + esc(n.title) + '</h2>'
    html += '<div class="row mb8">' + systemActionsHtml(n.id, 'node') + '</div>'
    if (n.description) html += '<div class="bodyText">' + esc(n.description) + '</div>'
    if (n.evidence && n.evidence.length) html += '<h3>归类依据 <span class="faint">' + n.evidence.length + '</span></h3><div class="list">' + n.evidence.slice(0, 10).map(function (ev) { return '<div class="listRow"><div class="rowMain"><div class="rowTitle small">' + esc(ev.kind || ev.type || '依据') + (ev.title ? ' · ' + esc(ev.title) : '') + '</div><div class="rowSub">' + esc(ev.reason || ev.quote || (ev.sourceIds || []).join('、') || '') + '</div></div></div>' }).join('') + '</div>'
    html += '<h3>对象信息</h3><dl class="kv"><dt>类型</dt><dd>' + esc(nodeTypeLabel(n.nodeType)) + '</dd><dt>状态</dt><dd>' + esc(label(STATUS_LABEL, n.status || 'active')) + '</dd><dt>所属空间</dt><dd>' + esc(currentSpace().name) + '</dd><dt>更新时间</dt><dd>' + esc(fmt(n.updatedAt)) + '</dd>' + (n.parentNodeId ? '<dt>上级对象</dt><dd><button class="trailChip" data-act="open-node" data-id="' + esc(n.parentNodeId) + '">' + esc(mapTitle(n.parentNodeId)) + '</button></dd>' : '') + '</dl>'
    if (n.attributes && Object.keys(n.attributes).length) html += '<h3>属性</h3><dl class="kv">' + Object.keys(n.attributes).map(function (k) { return '<dt>' + esc(k) + '</dt><dd>' + esc(n.attributes[k]) + '</dd>' }).join('') + '</dl>'
    if (children.length) html += '<h3>下级对象 <span class="faint">' + children.length + '</span></h3><div class="row">' + children.map(function (x) { return '<button class="trailChip" data-act="open-node" data-id="' + esc(x.id) + '">' + esc(x.title) + '</button>' }).join('') + '</div>'
    html += '<h3>关联记忆 <span class="faint">' + mem.length + '</span></h3>' + (mem.length ? '<div class="list">' + mem.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle small">' + esc(e.title) + '</div><div class="rowSub">' + esc(label(TYPE_LABEL, e.type)) + ' · ' + esc(label(STATUS_LABEL, e.status)) + ' · ' + esc(e.brief || '') + '</div></div></div>' }).join('') + '</div>' : '<div class="muted small">还没有现行记忆关联到这个对象。点击下方「关联记忆」挂接。</div>')
    html += '<h3>对象关系 <span class="faint">' + rels.length + '</span></h3>' + (rels.length ? '<div class="list">' + rels.map(function (r) { var other = r.sourceId === n.id ? r.targetId : r.sourceId; return '<div class="listRow"><div class="rowMain" data-act="open-relation" data-id="' + esc(r.id) + '"><div class="rowTitle small">' + esc(relLabel(r.relationType)) + ' · ' + esc(mapTitle(other)) + '</div><div class="rowSub">' + esc(r.status === 'confirmed' ? '已确认' : 'AI 建议') + (r.description ? ' · ' + esc(r.description) : '') + '</div></div></div>' }).join('') + '</div>' : '<div class="muted small">没有对象级关系。可在知识地图里查看结构归属和受影响对象。</div>')
    html += '<div class="detailActions"><button class="btn sm primary" data-act="map-focus" data-id="' + esc(n.id) + '">' + icon('map', 13) + ' 在知识地图聚焦</button><button class="btn sm" data-act="map-link-open" data-id="' + esc(n.id) + '">关联记忆</button><button class="btn sm" data-act="map-tab-here" data-id="' + esc(n.id) + '">查看影响分析</button>' +
      (n.structureState === 'inferred' ? '<button class="btn sm" data-act="org-accept" data-id="' + esc(n.id) + '">接受结构建议</button>' : '') +
      '<button class="btn sm ghost" data-act="org-edit" data-orgact="rename" data-id="' + esc(n.id) + '">改名</button><button class="btn sm ghost" data-act="org-edit" data-orgact="move" data-id="' + esc(n.id) + '">调整归属</button><button class="btn sm ghost" data-act="org-edit" data-orgact="merge" data-id="' + esc(n.id) + '">合并</button><button class="btn sm ghost" data-act="org-edit" data-orgact="split" data-id="' + esc(n.id) + '">拆分</button>' +
      ((n.origin === 'auto' || n.structureState) ? '<button class="btn sm ghost" data-act="org-lock" data-id="' + esc(n.id) + '">' + (n.locked ? '解除锁定' : '锁定结构') + '</button>' : '') + '</div>'
    return html
  }
  function relationDetail(id, wide) {
    var r = relationById(id)
    if (!r) return '<div class="empty">这条关系在当前空间中不存在。</div>'
    var html = '<div class="detailTop"><span class="tag ' + (r.relationType === 'conflicts_with' ? 'danger' : r.status === 'confirmed' ? 'ok' : 'warn') + '">' + esc(relLabel(r.relationType)) + '</span>' + statusTag(r.status) + (r.source === 'ai' || r.createdBy === 'ai' ? '<span class="tag">AI 建议</span>' : '') + '</div><h2>' + esc(relLabel(r.relationType)) + '关系</h2>'
    html += '<div class="relCard" data-act="open-' + (nodeById(r.sourceId) ? 'node' : 'entry') + '" data-id="' + esc(r.sourceId) + '"><div class="factLabel">起点</div><b>' + esc(mapTitle(r.sourceId)) + '</b><div class="faint small">' + esc(r.sourceType || '') + '</div></div><div style="text-align:center;color:var(--faint);padding:4px">↓ ' + esc(relLabel(r.relationType)) + ' ↓</div><div class="relCard" data-act="open-' + (nodeById(r.targetId) ? 'node' : 'entry') + '" data-id="' + esc(r.targetId) + '"><div class="factLabel">终点</div><b>' + esc(mapTitle(r.targetId)) + '</b><div class="faint small">' + esc(r.targetType || '') + '</div></div>'
    html += '<dl class="kv mt12"><dt>状态</dt><dd>' + esc(label(STATUS_LABEL, r.status)) + '</dd><dt>置信度</dt><dd>' + pct(r.confidence) + '%</dd><dt>依据</dt><dd>' + esc(r.description || r.evidence || '无附加说明') + '</dd><dt>创建时间</dt><dd>' + esc(fmt(r.createdAt)) + '</dd>' + (r.validTo ? '<dt>失效时间</dt><dd>' + esc(fmt(r.validTo)) + '</dd>' : '') + '</dl>'
    html += '<div class="notice mt12 small">' + (r.status === 'confirmed' ? '已确认关系会显示在关系网络中，并用于影响分析与召回的一跳扩展。' : 'AI 建议关系默认不显示、不参与召回扩展；确认后才会生效。') + '</div>'
    html += '<div class="detailActions">' + (r.status !== 'confirmed' ? '<button class="btn sm primary" data-act="relation-decide" data-id="' + esc(r.id) + '" data-decision="confirm">建立关系</button>' : '') + (r.status !== 'rejected' ? '<button class="btn sm" data-act="relation-decide" data-id="' + esc(r.id) + '" data-decision="reject">拒绝关系</button>' : '') + '<button class="btn sm" data-act="map-focus" data-id="' + esc(r.sourceId) + '">在知识地图查看</button></div>'
    return html
  }
  function workContextMarkdown(w) {
    var lines = []
    lines.push('# 工作交接：' + w.title)
    lines.push('')
    lines.push('- 所属系统：' + (w.system || '未指定'))
    lines.push('- 当前状态：' + label(STATUS_LABEL, w.status) + ' · ' + workStage(w))
    lines.push('- 目标：' + (w.goal || workArrayText(w.currentTasks) || '未填写'))
    lines.push('- 最后更新：' + fmt(w.updatedAt))
    lines.push('')
    lines.push('## 已完成')
    ;(w.lastCompleted || []).forEach(function (x) { lines.push('- ' + (typeof x === 'string' ? x : (x.text || x.summary || ''))) })
    lines.push('')
    lines.push('## 未完成 / 下一步')
    ;(w.currentTasks || []).forEach(function (x) { lines.push('- ' + (typeof x === 'string' ? x : (x.text || x.title || ''))) })
    ;(w.nextSteps || []).forEach(function (x) { lines.push('- 下一步：' + (typeof x === 'string' ? x : (x.text || x.title || ''))) })
    if ((w.openQuestions || []).length) { lines.push(''); lines.push('## 未决问题'); w.openQuestions.forEach(function (x) { lines.push('- ' + (typeof x === 'string' ? x : (x.text || ''))) }) }
    var dec = (w.keyDecisions || []).length ? w.keyDecisions : (w.confirmedConclusions || [])
    lines.push('')
    lines.push('## 关键决策 / 已确认结论')
    dec.forEach(function (x) { lines.push('- ' + (typeof x === 'string' ? x : (x.text || x.title || ''))) })
    if ((w.relatedFiles || []).length) { lines.push(''); lines.push('## 相关文件'); w.relatedFiles.forEach(function (f) { lines.push('- ' + f) }) }
    if ((w.linkedMemoryIds || []).length) { lines.push(''); lines.push('## 关联记忆'); w.linkedMemoryIds.forEach(function (id) { lines.push('- ' + entryTitle(id)) }) }
    if ((w.sessionIds || []).length || w.sessionId) { lines.push(''); lines.push('## 关联会话'); (w.sessionIds || [w.sessionId]).filter(Boolean).forEach(function (s) { lines.push('- ' + s) }) }
    lines.push('')
    lines.push('> 由知微工作进度生成。新会话可直接把这段上下文交给助手继续，不需要重新口述项目背景。')
    return lines.join('\n')
  }
  function workDetail(id, wide) {
    var w = workById(id)
    if (!w) return '<div class="empty">这条工作记录在当前空间中不存在。</div>'
    var html = '<div class="detailTop">' + statusTag(w.status) + (w.system ? '<span class="tag accent">' + esc(w.system) + '</span>' : '') + '<span class="tag">' + esc(workStage(w)) + '</span></div><h2>' + esc(w.title) + '</h2>'
    html += '<div class="briefBox"><div class="factLabel">目标</div><div>' + esc(w.goal || workArrayText(w.currentTasks) || '未填写工作目标') + '</div></div>'
    html += '<div class="row small muted"><span>最后更新 ' + esc(fmt(w.updatedAt)) + '</span><span>创建 ' + esc(fmt(w.createdAt)) + '</span></div>'
    html += '<h3>已完成事项</h3>' + ((w.lastCompleted || []).length ? '<ul class="plainList">' + w.lastCompleted.map(function (x) { return '<li>' + icon('check', 12) + ' ' + esc(typeof x === 'string' ? x : (x.text || x.summary || '')) + '</li>' }).join('') + '</ul>' : '<div class="muted small">尚无完成记录。</div>')
    html += '<h3>未完成事项</h3>' + ((w.currentTasks || []).length ? '<ul class="plainList">' + w.currentTasks.map(function (x) { return '<li>○ ' + esc(typeof x === 'string' ? x : (x.text || x.title || '')) + '</li>' }).join('') + '</ul>' : '<div class="muted small">没有未完成事项。</div>')
    html += '<h3>建议下一步</h3>' + ((w.nextSteps || []).length ? '<ul class="plainList">' + w.nextSteps.map(function (x) { return '<li>' + icon('arrow', 12) + ' ' + esc(typeof x === 'string' ? x : (x.text || x.title || '')) + '</li>' }).join('') + '</ul>' : '<div class="muted small">尚未记录下一步。</div>')
    if ((w.openQuestions || []).length) html += '<h3>未决问题 / 风险</h3><ul class="plainList">' + w.openQuestions.map(function (x) { return '<li>? ' + esc(typeof x === 'string' ? x : (x.text || '')) + '</li>' }).join('') + '</ul>'
    var dec = (w.keyDecisions || []).length ? w.keyDecisions : (w.confirmedConclusions || [])
    html += '<h3>关键决策</h3>' + (dec.length ? '<ul class="plainList">' + dec.map(function (x) { return '<li>◆ ' + esc(typeof x === 'string' ? x : (x.text || x.title || '')) + '</li>' }).join('') + '</ul>' : '<div class="muted small">尚未确认关键决策。</div>')
    html += '<h3>相关文件</h3>' + ((w.relatedFiles || []).length ? '<div class="row">' + w.relatedFiles.map(function (f) { return '<span class="tag">' + icon('file', 10) + ' ' + esc(f) + '</span>' }).join('') + '</div>' : '<div class="muted small">没有关联文件。</div>')
    html += '<h3>关联记忆</h3>' + ((w.linkedMemoryIds || []).length ? '<div class="list">' + w.linkedMemoryIds.map(function (mid) { var e = entryById(mid); return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(mid) + '"><div class="rowTitle small">' + esc(e ? e.title : '记忆不存在或已删除 ' + mid) + '</div></div></div>' }).join('') + '</div>' : '<div class="muted small">没有关联记忆。</div>')
    var sessions = uniq([].concat(w.sessionIds || [], w.sessionId ? [w.sessionId] : []))
    html += '<h3>关联会话</h3>' + (sessions.length ? '<div class="list">' + sessions.map(function (s) { return '<div class="listRow"><div class="rowMain"><div class="rowSub">' + esc(s) + '</div></div></div>' }).join('') + '</div>' : '<div class="muted small">未记录会话 ID。继续工作会生成可直接使用的上下文摘要，不依赖宿主会话恢复。</div>')
    html += '<div class="notice mt12 small">继续工作会把以上上下文压缩成可直接发给助手的摘要。DSH 宿主若支持恢复会话，可在宿主侧跳转；当前页面始终提供可复制的上下文与交接摘要，不把未验证的“自动恢复”当作已完成。</div>'
    html += '<div class="detailActions">' + ((w.status !== 'done' && w.status !== 'abandoned') ? '<button class="btn sm primary" data-act="continue-work" data-id="' + esc(w.id) + '">继续工作</button>' : '') + '<button class="btn sm" data-act="work-context" data-id="' + esc(w.id) + '">查看上下文</button><button class="btn sm" data-act="work-handover" data-id="' + esc(w.id) + '">生成交接摘要</button><button class="btn sm" data-act="work-edit" data-id="' + esc(w.id) + '">编辑</button>' + (w.status !== 'done' ? '<button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="done">标记完成</button>' : '<button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="open">重新打开</button>') + (w.status === 'open' ? '<button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="waiting">标记待继续</button><button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="paused">暂停工作</button>' : (w.status === 'paused' || w.status === 'waiting') ? '<button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="open">恢复进行</button>' : '') + (w.status !== 'done' && w.status !== 'abandoned' ? '<button class="btn sm" data-act="work-status" data-id="' + esc(w.id) + '" data-status="abandoned">放弃</button>' : '') + '<button class="btn sm" data-act="work-to-knowledge" data-id="' + esc(w.id) + '">转为长期知识</button></div>'
    return html
  }
  function docDetail(id, wide) {
    var d = docById(id)
    if (!d) return '<div class="empty">没有找到对应的来源文件。它可能尚未学习，或只存在于其他项目空间。</div>'
    var facts = entries().filter(function (e) { return e.sourceDocumentId === d.id })
    var html = '<div class="detailTop">' + statusTag(d.status || 'ready') + '<span class="tag">' + esc(d.ext || '文件') + '</span>' + (d.system ? '<span class="tag accent">' + esc(d.system) + '</span>' : '') + '</div><h2>' + esc(String(docRel(d)).split(/[\\/]/).pop()) + '</h2>'
    html += '<div class="rowSub" style="word-break:break-all">' + esc(d.path || '') + '</div>'
    html += '<dl class="kv mt12"><dt>来源状态</dt><dd>' + esc(label(STATUS_LABEL, d.status || 'ready')) + '</dd><dt>最近学习</dt><dd>' + esc(docUpdated(d) ? fmt(docUpdated(d)) : '—') + '</dd><dt>文件大小</dt><dd>' + (d.size ? (num(d.size) / 1024).toFixed(1) + ' KB' : '—') + '</dd><dt>内容指纹</dt><dd class="small" style="word-break:break-all">' + esc(d.source_version || d.content_hash || '—') + '</dd>' + (d.git_commit || d.gitCommit ? '<dt>Git 提交</dt><dd>' + esc(d.git_commit || d.gitCommit) + '</dd>' : '') + (d.parse_error || d.parseError ? '<dt>解析错误</dt><dd class="tag danger">' + esc(d.parse_error || d.parseError) + '</dd>' : '') + '</dl>'
    html += '<div class="notice mt12 small"><b>文件依据</b>：这条来源是 AI 学习时读取的本地文件。下面的知识都可以追溯到它；改文件后再次学习会标记来源失效或更新依据。</div>'
    html += '<h3>AI 从该文件提取的知识 <span class="faint">' + facts.length + '</span></h3>' + (facts.length ? '<div class="list">' + facts.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle small">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.brief || '') + ' · ' + esc(e.epistemic || '') + '</div></div>' + statusTag(e.status) + '</div>' }).join('') + '</div>' : '<div class="muted small">该文件已索引，但还没有提取出独立知识条目。</div>')
    html += '<div class="detailActions"><button class="btn sm primary" data-act="learn-source-run" data-path="' + esc(d.path || '') + '">重新学习该来源</button></div>'
    return html
  }
  function jobDetail(id, wide) {
    var j = jobById(id)
    if (!j) return '<div class="empty">这条学习任务不存在。</div>'
    var html = '<div class="detailTop">' + statusTag(j.status) + '<span class="tag">学习任务</span></div><h2>' + esc(String(j.root || '').split(/[\\/]/).filter(Boolean).slice(-1)[0] || '学习任务') + '</h2><div class="rowSub" style="word-break:break-all">' + esc(j.root || '') + '</div>'
    html += '<div class="mt12"><div class="between small"><span>处理进度 ' + num(j.processed) + ' / ' + num(j.total) + '</span><span class="faint">' + jobProgress(j) + '%</span></div><div class="bar"><i style="width:' + jobProgress(j) + '%"></i></div></div>'
    var jMode2 = (j.payload && j.payload.options && j.payload.options.mode) || j.mode || 'standard'
    html += '<dl class="kv mt12"><dt>任务编号</dt><dd class="small">' + esc(j.id) + '</dd><dt>学习模式</dt><dd>' + esc(learnModeLabel(jMode2)) + '</dd><dt>状态</dt><dd>' + esc(label(STATUS_LABEL, j.status)) + '</dd><dt>新增/变更</dt><dd>' + num(j.changed) + '</dd><dt>失败文件</dt><dd>' + num(j.failed) + '</dd><dt>模型调用</dt><dd>' + num(j.modelCalls || j.model_calls) + '</dd><dt>Token 估算</dt><dd>' + num(j.tokensUsed || j.tokens_used).toLocaleString() + '</dd><dt>创建时间</dt><dd>' + esc(fmt(j.createdAt || j.created_at)) + '</dd><dt>最后更新</dt><dd>' + esc(fmt(j.updatedAt || j.updated_at)) + '</dd>' + (j.error ? '<dt>失败原因</dt><dd class="tag danger">' + esc(j.error) + '</dd>' : '') + '</dl>' + phaseTrackHtml(j)
    html += '<div class="detailActions">' + (['pending', 'paused', 'paused_budget'].indexOf(j.status) >= 0 ? '<button class="btn sm primary" data-act="job-run" data-id="' + esc(j.id) + '">' + (j.status === 'pending' ? '开始学习' : '继续学习') + '</button>' : '') + (j.status === 'running' ? '<button class="btn sm" data-act="job-pause" data-id="' + esc(j.id) + '">暂停</button>' : '') + (['pending', 'running', 'paused', 'paused_budget'].indexOf(j.status) >= 0 ? '<button class="btn sm" data-act="job-cancel" data-id="' + esc(j.id) + '">取消</button>' : '') + (['failed', 'cancelled'].indexOf(j.status) >= 0 ? '<button class="btn sm" data-act="job-retry" data-id="' + esc(j.id) + '">重试</button>' : '') + '</div>'
    return html
  }
  function modelDetail(id, wide) {
    var m = modelById(id)
    if (!m) return '<div class="empty">这个认知问题尚未生成。点击项目大脑的「刷新项目认知」重新计算 14 个长期问题。</div>'
    var ev = (m.evidenceIds || []).map(function (eid) { return entryById(eid) }).filter(Boolean)
    var html = '<div class="detailTop"><span class="tag accent">项目认知</span>' + (m.locked ? '<span class="tag ok">' + icon('lock', 11) + ' 已锁定</span>' : '') + statusTag(m.status === 'open' ? 'open' : (m.status || 'active')) + '<span class="tag">v' + num(m.version || 1) + '</span></div><h2>' + esc(m.question) + '</h2>'
    if (m.targetId && nodeById(m.targetId)) html += '<div class="row mb8">' + systemActionsHtml(m.targetId, 'node') + '</div>'
    html += '<div class="row small muted"><span>更新 ' + esc(fmt(m.updatedAt)) + '</span><span>覆盖度 ' + pct(m.coverage) + '%</span><span>' + num(m.evidenceCount || ev.length) + ' 条依据</span></div><div class="bar mt8"><i style="width:' + pct(m.coverage) + '%"></i></div>'
    html += '<div class="bodyText mt12" style="white-space:pre-wrap">' + esc(m.answer || '未知（当前空间暂无足够依据）。先到学习中心让 AI 阅读项目资料，再刷新认知。') + '</div>'
    if ((m.gaps || []).length) html += '<h3>缺失信息</h3><ul class="plainList">' + m.gaps.map(function (g) { return '<li class="muted">○ ' + esc(g) + '</li>' }).join('') + '</ul>'
    if ((m.conflicts || []).length) html += '<h3>当前冲突</h3><div class="notice warn">' + m.conflicts.map(function (c) { return '<div>' + esc(c.description || c.relationId || '') + '</div>' }).join('') + '</div>'
    html += '<h3>依据来源 <span class="faint">' + ev.length + '</span></h3>' + (ev.length ? '<div class="list">' + ev.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle small">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.brief || '') + '</div></div>' + typeTag(e.type) + '</div>' }).join('') + '</div>' : '<div class="muted small">暂无可追溯的已生效依据。</div>')
    var changes = (D().mentalChanges || []).filter(function (c) { return c.modelId === m.id }).slice(0, 6)
    if (changes.length) html += '<h3>认知变化 <span class="faint">' + changes.length + '</span></h3><div class="list">' + changes.map(function (c) { return '<div class="listRow"><div class="rowMain"><button class="linkBtn" type="button" data-act="model-change" data-id="' + esc(c.id) + '">' + esc(c.summary || '认知已更新') + '</button><div class="rowSub">' + esc(fmt(c.at || c.createdAt || '')) + ' · v' + num(c.beforeVersion) + ' → v' + num(c.afterVersion) + '</div></div></div>' }).join('') + '</div>'
    var versions = ((D().modelVersions || {})[m.id] || [])
    if (versions.length) html += '<h3>历史版本 <span class="faint">' + versions.length + '</span></h3><div class="list">' + versions.slice(0, 6).map(function (v) { return '<div class="listRow"><div class="rowMain"><details><summary class="rowTitle small" style="cursor:pointer">v' + num(v.version) + ' · ' + esc(v.reason || '版本') + ' <span class="faint">' + esc(fmtDay(v.createdAt)) + '</span></summary><div class="rowSub mt8" style="white-space:pre-wrap">' + esc(trimText(v.answer || '', 500)) + '</div></details></div></div>' }).join('') + '</div>'
    html += '<div class="detailActions"><button class="btn sm primary" data-act="model-edit" data-id="' + esc(m.id) + '">编辑 / 校正</button><button class="btn sm" data-act="model-verify" data-id="' + esc(m.id) + '">验证为当前</button><button class="btn sm" data-act="model-lock" data-id="' + esc(m.id) + '">' + (m.locked ? '解锁' : '锁定') + '</button><button class="btn sm" data-act="model-export" data-id="' + esc(m.id) + '">复制 Markdown</button><button class="btn sm ghost" data-act="refresh-brain">重新生成</button></div>'
    return html
  }
  function customDetail(id, wide) {
    var c = customModules().find(function (x) { return x.id === id })
    if (!c) return '<div class="empty">这个自定义认知模块不存在。</div>'
    return '<div class="detailTop"><span class="tag accent">自定义模块</span>' + (c.pinned ? '<span class="tag ok">' + icon('pin', 11) + ' 重点</span>' : '') + '</div><h2>' + esc(c.title) + '</h2><div class="bodyText" style="white-space:pre-wrap">' + esc(c.answer || '还没有填写这个模块的内容。') + '</div><div class="row small muted mt12"><span>更新 ' + esc(fmtDay(c.updatedAt)) + '</span></div><div class="detailActions"><button class="btn sm primary" data-act="custom-edit" data-id="' + esc(c.id) + '">编辑内容</button><button class="btn sm" data-act="manage-modules">管理模块</button></div>'
  }
  function proposalDetail(id, wide) {
    var p = proposalById(id)
    if (!p) return '<div class="empty">这条提案不存在。</div>'
    return '<div class="detailTop"><span class="tag warn">修改提案</span>' + statusTag(p.status || 'pending') + '</div><h2>' + esc(p.title || mapTitle(p.memoryId || '')) + '</h2><div class="row small muted"><span>目标记忆：' + esc(mapTitle(p.memoryId || '')) + '</span><span>' + esc(fmt(p.createdAt || p.updatedAt)) + '</span></div><h3>为什么改</h3><div class="bodyText">' + esc(p.reason || '自动观察发现新证据，建议更新已有结论。') + '</div><h3>原文</h3><div class="diffBox"><div class="small muted" style="white-space:pre-wrap">' + esc(p.oldContent || '（无旧内容）') + '</div></div><h3>建议改为</h3><div class="diffBox"><div class="small" style="white-space:pre-wrap">' + esc(p.proposedContent || '（无新内容）') + '</div></div>' + ((p.evidenceIds || []).length ? '<h3>依据</h3><div class="row">' + p.evidenceIds.map(function (eid) { return '<button class="tag" data-act="open-entry" data-id="' + esc(eid) + '">' + esc(trimText(entryTitle(eid), 28)) + '</button>' }).join('') + '</div>' : '') + '<div class="detailActions">' + ((!p.status || p.status === 'pending') ? '<button class="btn sm primary" data-act="proposal-decide" data-decision="accept" data-id="' + esc(p.id) + '">接受修改</button><button class="btn sm" data-act="proposal-decide" data-decision="reject" data-id="' + esc(p.id) + '">拒绝</button>' : '') + '<button class="btn sm" data-act="open-entry" data-id="' + esc(p.memoryId) + '">查看目标记忆</button></div>'
  }
  function collectionDetail(id, wide) {
    var c = collectionById(id)
    if (!c) return '<div class="empty">这个集合不存在。</div>'
    var members = (c.memberIds || []).map(function (eid) { return entryById(eid) }).filter(Boolean)
    return '<div class="detailTop"><span class="tag accent">集合</span><span class="tag">' + members.length + ' 条记忆</span></div><h2>' + esc(c.name) + '</h2><div class="bodyText">' + esc(c.description || '还没有集合说明。') + '</div>' + ((c.tags || []).length ? '<div class="row mt8">' + c.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>' }).join('') + '</div>' : '') + '<h3>集合内记忆</h3>' + (members.length ? '<div class="list">' + members.slice(0, 30).map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle small">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.brief || '') + '</div></div>' + statusTag(e.status) + '</div>' }).join('') + '</div>' : '<div class="muted small">集合里还没有记忆。</div>') + '<div class="detailActions"><button class="btn sm" data-act="manage-collections">管理集合</button><button class="btn sm ghost" data-act="lib-open-collection" data-id="' + esc(c.id) + '">在记忆库中查看</button></div>'
  }
  function renderExpandedDetail() {
    if (!S.detail) return '<div class="empty">没有可展开的详情。</div><button class="btn" data-act="nav" data-page="brain">返回项目大脑</button>'
    return '<div class="expandedDetail card"><div class="between mb12"><div class="row"><button class="btn sm" data-act="detail-collapse">' + icon('back', 13) + ' 返回</button><span class="faint small">当前详情 · 已展开到主区域</span></div><div class="row"><button class="btn sm ghost" data-act="detail-copy">' + icon('copy', 13) + ' 复制</button><button class="btn sm ghost" data-act="detail-close">关闭</button></div></div>' + detailBody(S.detail, true) + '</div>'
  }

  // ---------------------------------------------------------------- recent / favorites / settings
  function renderRecent() {
    var pages = (S.recentPages || []).filter(function (r) { return PAGES[r.page] })
    var seen = {}
    var viewed = []
    ;[S.detail].concat((S.detailHist || []).slice().reverse(), Object.keys(S.pageDetail || {}).map(function (k) { return S.pageDetail[k] })).forEach(function (d) { if (!d) return; var k = d.type + ':' + d.id; if (!seen[k]) { seen[k] = true; viewed.push(d) } })
    var html = '<div class="pageHead"><div><p>你在这个项目空间里最近去过哪里、看过什么。切换空间时浏览现场按空间独立保存；刷新或重新进入后会恢复到上次的位置。</p></div><div class="pageActions"><button class="btn" data-act="clear-recent">清空最近访问</button></div></div>'
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>最近访问的页面</span><small>' + pages.length + ' 条</small></div>' + (pages.length ? '<div class="list">' + pages.map(function (r) { var meta = PAGES[r.page]; return '<div class="listRow"><div class="rowMain" data-act="nav" data-page="' + esc(r.page) + '" data-sub="' + esc(r.sub || '') + '"><div class="rowTitle">' + esc(meta.num ? meta.num + ' · ' : '') + esc(meta.label) + (r.sub ? ' / ' + esc(r.sub) : '') + '</div><div class="rowSub">' + esc(meta.group) + ' · ' + esc(ago(r.at)) + '</div></div><button class="btn sm ghost" data-act="nav" data-page="' + esc(r.page) + '" data-sub="' + esc(r.sub || '') + '">' + icon('arrow', 13) + '</button></div>' }).join('') + '</div>' : '<div class="empty">还没有页面访问记录。</div>') + '</section>'
    html += '<section class="card"><div class="sectionTitle"><span>刚才查看的对象</span><small>' + viewed.length + ' 个</small></div>' + (viewed.length ? '<div class="list">' + viewed.slice(0, 10).map(function (d) { return '<div class="listRow"><div class="rowMain" data-act="open-detail-record" data-type="' + esc(d.type) + '" data-id="' + esc(d.id) + '"><div class="rowTitle">' + esc(detailTitle(d)) + '</div><div class="rowSub">' + esc(detailKindLabel(d.type)) + '</div></div><button class="btn sm ghost" data-act="open-detail-record" data-type="' + esc(d.type) + '" data-id="' + esc(d.id) + '">' + icon('arrow', 13) + '</button></div>' }).join('') + '</div>' : '<div class="empty">打开一条记忆、对象或工作后，它们会出现在这里，方便接着看。</div>') + '</section></div>'
    return html
  }
  function detailKindLabel(type) { return { entry: '记忆', node: '知识对象', relation: '关系', work: '工作', doc: '文件依据', job: '学习任务', model: '项目认知', custom: '认知模块', proposal: '修改提案', collection: '集合' }[type] || type }
  function pageFavKey(page, sub) { return page + '|' + (sub || '') }
  function isPageFavorite(page, sub) { return (S.favorites || []).some(function (f) { return f.page === page && (f.sub || '') === (sub || '') }) }
  function renderFav() {
    var favEntries = entries().filter(function (e) { return e.favorite })
    var pages = (S.favorites || []).filter(function (f) { return PAGES[f.page] })
    var html = '<div class="pageHead"><div><p>收藏的知识与常用入口。记忆的收藏保存在当前空间的知识库里；页面收藏只影响你的本地工作台，不改变项目数据。</p></div></div>'
    html += '<div class="grid2"><section class="card"><div class="sectionTitle"><span>收藏的记忆</span><small>' + favEntries.length + ' 条</small></div>' + (favEntries.length ? '<div class="list">' + favEntries.map(function (e) { return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(e.id) + '"><div class="rowTitle">' + esc(e.title) + '</div><div class="rowSub">' + esc(e.brief || '') + ' · ' + esc(label(TYPE_LABEL, e.type)) + '</div></div>' + statusTag(e.status) + '</div>' }).join('') + '</div>' : '<div class="empty">还没有收藏记忆。在记忆库列表或详情里点星标即可收藏。</div>') + '</section>'
    html += '<section class="card"><div class="sectionTitle"><span>收藏的入口</span><small>' + pages.length + ' 个</small></div>' + (pages.length ? '<div class="list">' + pages.map(function (f) { var meta = PAGES[f.page]; var sub = f.sub || ''; return '<div class="listRow"><div class="rowMain" data-act="nav" data-page="' + esc(f.page) + '" data-sub="' + esc(sub) + '"><div class="rowTitle">' + esc(meta.label) + (sub ? ' / ' + esc(sub) : '') + '</div><div class="rowSub">' + esc(meta.group) + '</div></div><button class="btn sm ghost" data-act="fav-page" data-page="' + esc(f.page) + '" data-sub="' + esc(sub) + '" title="取消收藏">' + icon('star', 13) + '</button></div>' }).join('') + '</div>' : '<div class="empty">还没有收藏入口。顶部星标可以收藏当前页面或当前子视图。</div>') + '</section></div>'
    return html
  }
  function renderSettings() {
    var sp = currentSpace()
    var prof = profile()
    var legacy = SETTINGS_CACHE || {}
    var policy = legacy.autoPolicy || {}
    var html = '<div class="pageHead"><div><p>项目空间、目录来源、自动记忆与数据导出都在这里。空间管理不再占用一级导航；日常切换项目只用左侧空间卡或 Ctrl+K。</p></div></div>'
    html += '<div class="grid2"><div class="stack">'
    html += '<section class="card"><div class="sectionTitle"><span>当前空间</span><span class="tag ' + (sp.kind === 'private' ? 'warn' : sp.kind === 'temp' ? 'warn' : 'accent') + '">' + esc(KIND_LABEL[sp.kind] || sp.kind) + '</span></div>'
    html += '<form data-form="space-settings"><div class="field"><label>项目 / 空间名称</label><input class="input" name="name" value="' + esc(sp.name) + '" required maxlength="80"></div>'
    html += '<div class="fieldRow"><div class="field"><label>图标（1 个字符或 Emoji）</label><input class="input" name="icon" value="' + esc(prof.icon || '') + '" maxlength="4" placeholder="例如 S / 星"></div><div class="field"><label>标识颜色</label><select class="input" name="color">' + [['blue', '靛蓝'], ['green', '青绿'], ['violet', '紫'], ['pink', '玫红'], ['orange', '琥珀'], ['slate', '灰蓝']].map(function (c) { return '<option value="' + c[0] + '"' + ((sp.color || 'blue') === c[0] ? ' selected' : '') + '>' + c[1] + '</option>' }).join('') + '</select></div></div>'
    html += '<div class="field"><label>项目定位（也可在项目大脑直接编辑）</label><input class="input" name="positioning" value="' + esc(prof.positioning || '') + '" placeholder="一句话说明这个项目是什么"></div>'
    html += '<div class="field"><label>项目简介</label><textarea class="input" name="description" rows="3" placeholder="项目目标、范围与边界">' + esc(sp.description || '') + '</textarea></div>'
    html += '<div class="field"><label>项目根目录（每行一个绝对路径；只属于当前空间）</label><textarea class="input" name="roots" rows="3" placeholder="D:\\\\Projects\\\\MyGame">' + esc((sp.roots || []).join('\n')) + '</textarea></div>'
    html += '<div class="row"><button class="btn primary" type="submit">保存空间设置</button><button class="btn" type="button" data-act="edit-overview">编辑大脑概览</button></div></form></section>'

    html += '<section class="card"><div class="sectionTitle"><span>自动记忆与学习</span></div>'
    html += '<label class="row" style="cursor:pointer;margin-bottom:8px"><input type="checkbox" class="check" id="autoLearnToggle"' + (prof.autoLearn !== false ? ' checked' : '') + '><span><b>自动学习</b>：允许对已启用的学习来源按策略增量更新（不会未经确认把候选写入现行知识）。</span></label>'
    var autoOn = legacy.autoObserve !== false && (!legacy.autoObserve && SETTINGS_CACHE === null)
    html += '<div class="between" style="border-top:1px dashed var(--border);padding-top:10px"><div><b>自动观察（经典分诊台）</b><div class="rowSub">对话中的决策与纠正先进入收件箱；每日最多预筛 ' + esc(policy.maxPromotionsPerDay || 3) + ' 条候选。当前：' + (SETTINGS_CACHE ? (legacy.autoObserve ? '已开启' : '已暂停') : '读取中…') + '</div></div><button class="btn sm" data-act="toggle-auto-memory">' + (legacy.autoObserve ? '暂停自动记忆' : '恢复自动记忆') + '</button></div>'
    html += '<div class="notice small mt12">自动学习与自动观察都按当前空间隔离落库；收件箱和关系建议不计入导航红点。可在 Ctrl+K 中快速“' + (legacy.autoObserve ? '暂停' : '恢复') + '自动记忆”。</div></section>'

    html += '<section class="card"><div class="sectionTitle"><span>空间管理</span><small>' + (D().spaces || []).length + ' 个空间 · 彼此独立 SQLite</small></div>'
    html += '<div class="list">' + (D().spaces || []).map(function (s) { var cur = s.id === D().spaceId; return '<div class="listRow"><div class="rowMain" data-act="switch-space" data-id="' + esc(s.id) + '"><div class="rowTitle"><span class="spaceIcon" style="display:inline-flex;width:20px;height:20px;vertical-align:middle;margin-right:5px">' + esc(spaceIconFor(s)) + '</span>' + esc(s.name) + ' ' + (cur ? '<span class="tag ok">当前</span>' : '') + '</div><div class="rowSub">' + esc(KIND_LABEL[s.kind] || s.kind) + ' · ' + num(s.stats && s.stats.entries) + ' 条记忆 · ' + ((s.roots || []).length) + ' 个目录</div></div><button class="btn sm ghost" data-act="switch-space" data-id="' + esc(s.id) + '">' + (cur ? '编辑中' : '切换') + '</button></div>' }).join('') + '</div>'
    html += '<div class="row mt12"><button class="btn" data-act="new-space">' + icon('plus', 13) + ' 新建项目</button><button class="btn ghost" data-act="manage-spaces">打开空间切换器</button></div></section></div>'

    html += '<div class="stack"><section class="card"><div class="sectionTitle"><span>导入与导出</span></div><div class="small muted mb8">导出为当前空间的完整 JSON 快照（仅界面所需数据），用于备份或迁移到另一副本；不会把其他项目空间混进文件。</div><div class="row"><button class="btn sm" data-act="export-space">导出当前空间 JSON</button><button class="btn sm" data-act="lib-more">导入记忆…</button></div><div class="notice small mt12">经典 2.14 的全量 JSON 导入导出与整理中心仍在「打开经典界面」中保留；v3 经典桥会同步到当前 SQLite。</div></section>'
    html += '<section class="card"><div class="sectionTitle"><span>兼容与回退</span></div><div class="rowSub mb8">旧面板的入口、快捷键与工具调用保持兼容。经典界面的数据写入会经双写桥同步到当前 SQLite；重启优先读取 SQLite 投影。</div><div class="row"><button class="btn" data-act="open-legacy">打开经典界面</button><button class="btn ghost" data-act="open-workbench-window">在新窗口打开工作台</button></div></section>'
    html += '<section class="card"><div class="sectionTitle"><span>快捷键与本地现场</span></div><dl class="kv"><dt>Ctrl + K</dt><dd>全局搜索 / 命令面板（仅当前空间）</dd><dt>Alt + ← / →</dt><dd>后退 / 前进</dd><dt>Esc</dt><dd>依次关闭弹窗 / 搜索 / 空间切换器；专注时退出专注</dd><dt>?</dt><dd>不在输入框时打开快捷键提示</dd></dl><div class="row mt12"><button class="btn sm danger" data-act="reset-workspace">重置当前空间的浏览现场</button></div><div class="faint small mt8">只清除本机 localStorage 里的页面、筛选、面板宽度等 UI 状态，不删除任何知识。</div></section>'
    html += '<section class="card"><div class="sectionTitle"><span>版本</span></div><div class="row"><span class="tag accent">知微 3.0.0</span><span class="faint small">项目第二大脑 · SQLite + FTS5 · 新工作台</span></div><div class="rowSub mt8">项目空间 `' + esc(D().spaceId) + '` · 当前条目 ' + entries().length + ' · 文档 ' + documents().length + ' · 学习任务 ' + jobs().length + '</div></section></div></div>'
    return html
  }

  // ---------------------------------------------------------------- modals & forms
  var MODAL_KIND = ''
  var PENDING_SOURCE = null
  var PENDING_IMPORT = null
  function openModal(html, kind) {
    MODAL_KIND = kind || ''
    var wrap = document.getElementById('modalWrap')
    var modal = document.getElementById('modal')
    modal.className = 'modal' + (kind === 'linkMemory' ? ' linkModal' : '')
    modal.innerHTML = html
    wrap.hidden = false
    setTimeout(function () { var f = document.querySelector('#modal input:not([type=hidden]),#modal textarea,#modal select'); if (f) { try { f.focus() } catch (e) {} } }, 0)
  }
  function closeModal() {
    document.getElementById('modalWrap').hidden = true
    document.getElementById('modal').innerHTML = ''
    MODAL_KIND = ''
    PENDING_SOURCE = null
    S.linkPicker = null
  }
  function closeOverlays() {
    toggleSpacePop(false)
    closePalette(false)
    closeModal()
  }
  function modalTitle(title, sub) { return '<div class="between mb12"><div><h3 style="margin:0">' + esc(title) + '</h3>' + (sub ? '<div class="rowSub">' + esc(sub) + '</div>' : '') + '</div><button class="btn sm ghost" data-act="modal-close" title="关闭">' + icon('close', 14) + '</button></div>' }
  function modalActions(cancelText, okText, okAttr) { return '<div class="modalActions"><button type="button" class="btn ghost" data-act="modal-close">' + esc(cancelText || '取消') + '</button><button type="submit" class="btn primary"' + (okAttr || '') + '>' + esc(okText || '保存') + '</button></div>' }
  function formList(value) { return Array.isArray(value) ? value.join('\n') : String(value || '') }
  function parseList(value) { return uniq(String(value || '').split(/[\n,，、;；]+/).map(function (x) { return x.trim() })) }
  function selectHtml(name, options, value) { return '<select class="input" name="' + name + '">' + options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(value) === String(o[0]) ? ' selected' : '') + '>' + esc(o[1]) + '</option>' }).join('') + '</select>' }
  async function saveProfilePatch(patch) {
    var r = await api('v3.space.profile.save', { spaceId: D().spaceId, profile: patch })
    D().profile = r.profile || {}
    savePrefs()
    return D().profile
  }
  // ---- 关联记忆（知识对象 ↔ 现行记忆）----
  // 只维护归属：写入 node.relatedMemoryIds 与 entry.nodeIds，不创建任何对象关系，也不确认 AI 建议。
  function applyLinkFilter(q) {
    var list = document.getElementById('linkList')
    if (!list) return
    var terms = String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean)
    var shown = 0, total = 0
    Array.prototype.forEach.call(list.querySelectorAll('.linkCand'), function (row) {
      total++
      var hay = row.getAttribute('data-hay') || ''
      var ok = terms.every(function (t) { return hay.indexOf(t) >= 0 })
      row.hidden = !ok
      if (ok) shown++
    })
    var empty = document.getElementById('linkEmpty')
    if (empty) empty.hidden = shown > 0 || !total
    var count = document.getElementById('linkCount')
    if (count && total) {
      var n = nodeById(S.linkPicker && S.linkPicker.nodeId)
      var linked = n ? mapNodeMemories(n, mapActiveEntries()).length : 0
      count.textContent = terms.length ? ('匹配 ' + shown + ' / ' + total + ' 条现行记忆') : ('已挂接 ' + linked + ' / 共 ' + total + ' 条现行记忆')
    }
  }
  function renderLinkModal(nodeId) {
    var n = nodeById(nodeId)
    if (!n) { closeModal(); return }
    var q = S.linkPicker && S.linkPicker.nodeId === nodeId ? (S.linkPicker.query || '') : ''
    S.linkPicker = { nodeId: nodeId, query: q }
    var active = mapActiveEntries()
    var linkedSet = {}
    mapNodeMemories(n, active).forEach(function (e) { linkedSet[e.id] = true })
    var list = active.slice().sort(function (a, b) {
      var la = linkedSet[a.id] ? 0 : 1, lb = linkedSet[b.id] ? 0 : 1
      if (la !== lb) return la - lb
      return String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))
    })
    var rows = list.map(function (e) {
      var isLinked = Boolean(linkedSet[e.id])
      var hay = [e.title, label(TYPE_LABEL, e.type), (e.domains || []).join(' '), (e.tags || []).join(' '), e.brief || ''].join(' ').toLowerCase()
      return '<div class="linkCand' + (isLinked ? ' linked' : '') + '" data-hay="' + esc(hay) + '"><div class="linkCandMain"><div class="linkCandTitle">' + esc(e.title) + '</div><div class="linkCandMeta">' + esc(label(TYPE_LABEL, e.type)) + ' · ' + esc(fmtDay(e.updatedAt || e.createdAt)) + ((e.domains || []).length ? ' · ' + esc(e.domains.join(' / ')) : '') + (isLinked ? ' · <span class="linkLinkedMark">已关联</span>' : '') + '</div></div><button type="button" class="btn sm ' + (isLinked ? 'ghost' : 'primary') + '" data-act="map-link-toggle" data-id="' + esc(nodeId) + '" data-entry="' + esc(e.id) + '" data-link="' + (isLinked ? '0' : '1') + '" aria-label="' + esc((isLinked ? '取消关联：' : '关联：') + e.title) + '">' + (isLinked ? '取消关联' : '关联') + '</button></div>'
    }).join('')
    var html = modalTitle('关联记忆 · ' + n.title, '这里只维护「记忆属于哪个知识对象」，不会创建对象之间的确认关系，也不会确认 AI 建议。') +
      '<div class="linkTools"><input class="input" id="linkSearch" placeholder="搜索现行记忆标题、类型、领域、标签…" value="' + esc(q) + '" autocomplete="off" aria-label="搜索现行记忆"><span class="small muted" id="linkCount"></span></div>' +
      '<div class="linkList" id="linkList">' + (rows || '<div class="empty">当前空间还没有现行记忆。</div>') + '</div><div class="empty" id="linkEmpty" hidden>没有匹配的现行记忆，换个关键词试试。</div>' +
      '<div class="modalActions"><button type="button" class="btn" data-act="modal-close">完成</button></div>'
    openModal(html, 'linkMemory')
    var inp = document.getElementById('linkSearch')
    if (inp) { inp.focus(); try { inp.setSelectionRange(inp.value.length, inp.value.length) } catch (e) {} }
    applyLinkFilter(q)
  }
  function openOverviewModal() {
    var prof = profile()
    var project = (st().projects || []).find(function (p) { return p.id === D().spaceId }) || {}
    openModal(modalTitle('编辑项目概览', '这些内容只属于「' + currentSpace().name + '」。固定后会在首页置顶显示。') + '<form data-form="overview">' +
      '<div class="field"><label>项目定位（一句话说明这个项目是什么）</label><textarea class="input" name="positioning" rows="2" placeholder="例如：面向策略轻度玩家的星球防线与示例港收集游戏">' + esc(prof.positioning || project.description || '') + '</textarea></div>' +
      '<div class="field"><label>项目简介</label><textarea class="input" name="intro" rows="4" placeholder="目标玩家、核心体验、当前范围与边界">' + esc(prof.intro || '') + '</textarea></div>' +
      '<div class="fieldRow"><div class="field"><label>当前版本 / 阶段</label><input class="input" name="stage" value="' + esc(prof.stage || '') + '" placeholder="例如：v1.4 节日版本开发中"></div><div class="field"><label>负责人</label><input class="input" name="owner" value="' + esc(prof.owner || '') + '" placeholder="可选"></div></div>' +
      '<div class="field"><label>版本号（可选）</label><input class="input" name="version" value="' + esc(prof.version || '') + '" placeholder="业务版本，不是插件版本"></div>' +
      '<label class="row" style="cursor:pointer"><input type="checkbox" class="check" name="overviewPinned"' + (prof.overviewPinned ? ' checked' : '') + '><span>固定重要项目介绍（固定标记显示在概览卡上）</span></label>' +
      modalActions('取消', '保存概览') + '</form>', 'overview')
  }
  function renderModulesModal() {
    var list = brainModules()
    var html = modalTitle('项目认知模块', '10 个长期模块来自项目认知问题；可以调整顺序、固定重点，或添加自定义模块。') + '<div class="row mb12"><button class="btn sm" data-act="module-add">' + icon('plus', 12) + ' 添加自定义模块</button><button class="btn sm ghost" data-act="module-reset">恢复默认顺序</button><span class="faint small" style="margin-left:auto">修改立即保存在当前空间</span></div>'
    html += '<div class="moduleManageList">' + list.map(function (m, i) {
      return '<div class="moduleManageRow"><div class="row" style="min-width:0"><span class="faint small" style="width:18px">' + (i + 1) + '</span><span class="tag ' + (m.custom ? 'accent' : '') + '">' + (m.custom ? '自定义' : '长期问题') + '</span><b>' + esc(m.title) + '</b>' + (m.pinned ? '<span class="tag ok">重点</span>' : '') + '</div><div class="rowActions"><button class="btn sm ghost" data-act="module-move" data-id="' + esc(m.id) + '" data-dir="up"' + (i === 0 ? ' disabled' : '') + ' title="上移">↑</button><button class="btn sm ghost" data-act="module-move" data-id="' + esc(m.id) + '" data-dir="down"' + (i === list.length - 1 ? ' disabled' : '') + ' title="下移">↓</button><button class="btn sm' + (m.pinned ? ' active' : '') + '" data-act="module-pin" data-id="' + esc(m.id) + '">' + (m.pinned ? '取消重点' : '设为重点') + '</button>' + (m.custom ? '<button class="btn sm ghost" data-act="module-edit-custom" data-id="' + esc(m.id) + '">编辑</button><button class="btn sm ghost danger" data-act="module-remove" data-id="' + esc(m.id) + '">移除</button>' : '') + '</div></div>'
    }).join('') + '</div>' + '<div class="modalActions"><button type="button" class="btn" data-act="modal-close">完成</button></div>'
    openModal(html, 'modules')
  }
  function openCustomModal(id, fromModules) {
    var c = id ? customModules().find(function (x) { return x.id === id }) : null
    openModal(modalTitle(c ? '编辑自定义模块' : '添加自定义模块', '用长期问题组织这个项目特有的认知。') + '<form data-form="custom"><input type="hidden" name="id" value="' + esc(c ? c.id : '') + '"><input type="hidden" name="fromModules" value="' + (fromModules ? '1' : '0') + '">' +
      '<div class="field"><label>模块名称</label><input class="input" name="title" value="' + esc(c ? c.title : '') + '" required placeholder="例如：关卡节奏 / LiveOps 日历"></div>' +
      '<div class="field"><label>模块说明 / 当前认知（支持 Markdown 纯文本）</label><textarea class="input" name="answer" rows="8" placeholder="写下这个项目在这个主题上的稳定结论、约束和依据来源。">' + esc(c ? c.answer : '') + '</textarea></div>' +
      '<label class="row" style="cursor:pointer"><input type="checkbox" class="check" name="pinned"' + (c && c.pinned ? ' checked' : '') + '><span>设为重点模块</span></label>' +
      modalActions('取消', '保存模块') + '</form>', 'custom')
  }
  function openEntryModal(id) {
    var e = id ? entryById(id) : null
    var domains = uniq([].concat.apply([], entries().map(function (x) { return x.domains || [] }))).sort()
    var tags = uniq([].concat.apply([], entries().map(function (x) { return x.tags || [] }))).sort()
    var html = modalTitle(e ? '编辑记忆' : '新建记忆', e ? '保存会生成一个新版本，并保留变更轨迹。' : '手动写入当前空间。默认直接生效；草稿/候选可在状态里调整。')
    html += '<form data-form="entry"><input type="hidden" name="id" value="' + esc(e ? e.id : '') + '">'
    html += '<div class="field"><label>标题（说清结论，而不是主题词）</label><input class="input" name="title" value="' + esc(e ? e.title : '') + '" required maxlength="160" placeholder="例如：示例港 升星失败时保留保底进度"></div>'
    html += '<div class="fieldRow"><div class="field"><label>知识类型</label>' + selectHtml('type', Object.keys(TYPE_LABEL).filter(function (t) { return !['config'].includes(t) }).map(function (t) { return [t, TYPE_LABEL[t]] }), e ? e.type : 'rule') + '</div><div class="field"><label>状态</label>' + selectHtml('status', [['active', '已生效'], ['draft', '草稿'], ['pending', '候选'], ['review', '待审核'], ['inbox', '收件箱'], ['archived', '已归档'], ['deprecated', '已废弃']], e ? e.status : 'active') + '</div><div class="field"><label>保护级别</label>' + selectHtml('protectionLevel', [['normal', '普通'], ['confirmed', '已确认'], ['protected', '固有约定']], e ? e.protectionLevel : 'normal') + '</div></div>'
    html += '<div class="field"><label>一句话结论（≤60 字，召回时默认只看这一层）</label><textarea class="input" name="brief" rows="2" maxlength="160" placeholder="留空会自动从正文截取，但手写一句更利于召回">' + esc(e ? e.brief : '') + '</textarea></div>'
    html += '<div class="field"><label>详细正文</label><textarea class="input" name="content" rows="6" placeholder="结论、适用条件、例外与具体做法">' + esc(e ? e.content : '') + '</textarea></div>'
    html += '<div class="field"><label>深层说明 / 设计原因（什么时候用、为什么、有什么坑）</label><textarea class="input" name="deep" rows="4">' + esc(e ? e.deep : '') + '</textarea></div>'
    html += '<div class="fieldRow"><div class="field"><label>领域（逗号分隔）</label><input class="input" name="domains" list="domainList" value="' + esc((e ? e.domains || [] : []).join('，')) + '" placeholder="战斗系统，成长系统"><datalist id="domainList">' + domains.map(function (d) { return '<option value="' + esc(d) + '">' }) + '</datalist></div><div class="field"><label>标签（逗号分隔）</label><input class="input" name="tags" list="tagList" value="' + esc((e ? e.tags || [] : []).join('，')) + '" placeholder="示例港，概率"><datalist id="tagList">' + tags.map(function (t) { return '<option value="' + esc(t) + '">' }) + '</datalist></div></div>'
    html += '<div class="fieldRow"><div class="field"><label>可信度（0–100）</label><input class="input" name="confidence" type="number" min="0" max="100" value="' + pct(e ? e.confidence : 0.8) + '"></div><div class="field"><label>重要性（0–100）</label><input class="input" name="importance" type="number" min="0" max="100" value="' + pct(e ? e.importance : 0.5) + '"></div></div>'
    html += modalActions('取消', e ? '保存修改' : '创建记忆') + '</form>'
    openModal(html, 'entry')
  }
  function openWorkModal(id) {
    var w = id ? workById(id) : null
    var html = modalTitle(w ? '编辑工作' : '新建工作', '只填接续工作真正需要的字段。更多上下文可以在对话中由 v3.work.save 自动补充。')
    html += '<form data-form="work"><input type="hidden" name="id" value="' + esc(w ? w.id : '') + '">'
    html += '<div class="field"><label>工作名称</label><input class="input" name="title" value="' + esc(w ? w.title : '') + '" required placeholder="例如：示例港 升星窗验收与文案修正"></div>'
    html += '<div class="fieldRow"><div class="field"><label>所属系统</label><input class="input" name="system" value="' + esc(w ? w.system || '' : '') + '" placeholder="示例港 / 成长系统"></div><div class="field"><label>当前阶段</label><input class="input" name="stage" value="' + esc(w ? w.stage || '' : '') + '" placeholder="联调 / 待验收 / 准备提测"></div><div class="field"><label>状态</label>' + selectHtml('status', [['open', '进行中'], ['waiting', '待继续'], ['verify', '待验证'], ['paused', '已暂停'], ['done', '已完成'], ['abandoned', '已放弃']], w ? w.status : 'open') + '</div></div>'
    html += '<div class="field"><label>目标</label><textarea class="input" name="goal" rows="2" placeholder="这轮工作要达到什么结果">' + esc(w ? w.goal || '' : '') + '</textarea></div>'
    var rows = [['lastCompleted', '已完成事项（每行一条）', w ? w.lastCompleted : []], ['currentTasks', '未完成事项（每行一条）', w ? w.currentTasks : []], ['nextSteps', '建议下一步（每行一条）', w ? w.nextSteps : []], ['confirmedConclusions', '关键决策 / 已确认结论（每行一条）', w ? w.confirmedConclusions : []], ['openQuestions', '未决问题 / 风险（每行一条）', w ? w.openQuestions : []], ['relatedFiles', '相关文件（每行一个路径）', w ? w.relatedFiles : []]]
    rows.forEach(function (r) { html += '<div class="field"><label>' + r[1] + '</label><textarea class="input" name="' + r[0] + '" rows="3">' + esc(formList(r[2])) + '</textarea></div>' })
    html += '<div class="fieldRow"><div class="field"><label>关联记忆（标题或 ID，每行一条）</label><textarea class="input" name="linkedMemoryIds" rows="2">' + esc((w && w.linkedMemoryIds || []).map(function (mid) { var e = entryById(mid); return e ? e.title : mid }).join('\n')) + '</textarea></div><div class="field"><label>关联会话 ID（每行一条）</label><textarea class="input" name="sessionIds" rows="2">' + esc((w && w.sessionIds || (w && w.sessionId ? [w.sessionId] : [])).join('\n')) + '</textarea></div></div>'
    html += modalActions('取消', w ? '保存工作' : '创建工作') + '</form>'
    openModal(html, 'work')
  }
  function openSourceModal(key) {
    var src = key ? effectiveSources().find(function (s) { return s.key === key }) : null
    if (src && src.isRoot) { toast('项目根目录在「设置」里维护；这里可以直接预览并学习它'); return }
    openModal(modalTitle(src ? '编辑学习来源' : '添加学习来源', '先选择目录并预览；确认文件数与工作量后才真正写入索引。') + '<form data-form="source"><input type="hidden" name="key" value="' + esc(src ? src.key : '') + '">' +
      '<div class="field"><label>目录绝对路径</label><input class="input" name="path" value="' + esc(src ? src.path : '') + '" required placeholder="例如：D:\\\\Projects\\\\Demo\\\\DesignDocs"></div>' +
      '<div class="fieldRow"><div class="field"><label>来源名称</label><input class="input" name="label" value="' + esc(src ? src.label || '' : '') + '" placeholder="例如：策划文档 / 战斗配置表"></div><div class="field"><label>学习策略</label>' + selectHtml('strategy', [['本地解析（零模型调用）', '本地解析（零模型调用）'], ['本地解析 + 可选摘要模型（需模型与预算）', '本地解析 + 可选摘要模型']], src ? src.strategy : '本地解析（零模型调用）') + '</div></div>' +
      '<div class="field"><label>排除规则（逗号分隔的目录/文件关键词，仅记录为来源策略；底层默认仍会忽略敏感文件与构建产物）</label><input class="input" name="excludes" value="' + esc(src ? src.excludes || '' : '') + '" placeholder="Art，Library，Temp，*.bak"></div>' +
      '<div class="notice small">首次预览只会扫描并返回工作量，不写任何知识。默认忽略 .env、密钥、私有证书、构建缓存等敏感/噪声文件。</div>' +
      modalActions('取消', '预览学习范围') + '</form>', 'source')
  }
  function openModelModal(id) {
    var m = modelById(id)
    if (!m) { toast('这个认知问题尚未生成', 'error'); return }
    openModal(modalTitle('编辑 / 校正项目认知', '人工修改会生成新版本；锁定后「刷新项目认知」不会覆盖你的内容。') + '<form data-form="model"><input type="hidden" name="id" value="' + esc(m.id) + '"><div class="field"><label>长期问题</label><input class="input" name="question" value="' + esc(m.question) + '" maxlength="200"></div><div class="field"><label>当前认知（Markdown 纯文本）</label><textarea class="input" name="answer" rows="14" style="min-height:260px">' + esc(m.answer || '') + '</textarea></div><label class="row" style="cursor:pointer"><input type="checkbox" class="check" name="locked"' + (m.locked ? ' checked' : '') + '><span>锁定为人工版本（重新生成时保留）</span></label>' + modalActions('取消', '保存认知') + '</form>', 'model')
  }
  function renderCollectionsModal() {
    var cols = collections()
    var html = modalTitle('管理集合', '集合用来跨类型收纳知识。修改会立即写入当前空间，并同步到经典界面。')
    html += '<form data-form="collection-new" class="row mb12" style="align-items:flex-end"><div class="field" style="flex:1;margin-bottom:0"><label>新集合名称</label><input class="input" name="name" placeholder="例如：节日版本" required></div><div class="field" style="flex:1;margin-bottom:0"><label>说明（可选）</label><input class="input" name="description" placeholder="这个集合收纳什么"></div><button class="btn primary" type="submit">' + icon('plus', 13) + ' 新建</button></form>'
    html += '<div class="list">' + (cols.length ? cols.map(function (c) { return '<div class="listRow"><div class="rowMain" data-act="open-collection" data-id="' + esc(c.id) + '"><div class="rowTitle">' + icon('library', 13) + ' ' + esc(c.name) + ' <span class="tag">' + (c.memberIds || []).length + '</span></div><div class="rowSub">' + esc(trimText(c.description || '未填写说明', 80)) + '</div></div><div class="rowActions"><button class="btn sm" data-act="collection-edit" data-id="' + esc(c.id) + '">编辑 / 成员</button><button class="btn sm ghost danger" data-act="collection-delete" data-id="' + esc(c.id) + '">删除</button></div></div>' }).join('') : '<div class="empty">还没有集合。</div>') + '</div><div class="modalActions"><button type="button" class="btn" data-act="modal-close">完成</button></div>'
    openModal(html, 'collections')
  }
  function openCollectionEditModal(id) {
    var c = id ? collectionById(id) : null
    if (!c) { renderCollectionsModal(); return }
    var members = c.memberIds || []
    var active = entries().filter(function (e) { return e.status === 'active' || members.indexOf(e.id) >= 0 }).sort(function (a, b) { return String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN') })
    var html = modalTitle('编辑集合', c.name) + '<form data-form="collection-edit"><input type="hidden" name="id" value="' + esc(c.id) + '"><input type="hidden" name="fromCollections" value="1">'
    html += '<div class="field"><label>集合名称</label><input class="input" name="name" value="' + esc(c.name) + '" required></div><div class="field"><label>说明</label><textarea class="input" name="description" rows="2">' + esc(c.description || '') + '</textarea></div>'
    html += '<div class="field"><label>集合成员（' + active.length + ' 条现行/已有记忆）</label><div class="memberPicker">' + active.map(function (e) { return '<label class="memberOpt"><input type="checkbox" class="check" name="memberIds" value="' + esc(e.id) + '"' + (members.indexOf(e.id) >= 0 ? ' checked' : '') + '><span><b>' + esc(e.title) + '</b><small>' + esc(label(TYPE_LABEL, e.type)) + ' · ' + esc(trimText(e.brief || '', 46)) + '</small></span></label>' }).join('') + '</div></div>'
    html += modalActions('取消', '保存集合') + '</form>'
    openModal(html, 'collectionEdit')
  }
  function openCollectionsFrom() { renderCollectionsModal() }
  function openTextModal(title, text, note) {
    S.modalText = text
    openModal(modalTitle(title) + (note ? '<div class="notice small mb12">' + esc(note) + '</div>' : '') + '<textarea id="modalTextArea" rows="16" readonly style="min-height:300px;width:100%;border:1px solid var(--border2);border-radius:8px;background:var(--bg);padding:10px;font-size:12px;line-height:1.7">' + esc(text) + '</textarea><div class="modalActions"><button type="button" class="btn" data-act="modal-close">关闭</button><button type="button" class="btn primary" data-act="modal-copy">' + icon('copy', 13) + ' 复制全文</button></div>', 'text')
  }
  function openSpaceModal(isEdit) {
    var kinds = [['project', '项目空间'], ['private', '私人空间'], ['temp', '临时空间'], ['global', '通用空间']]
    openModal(modalTitle('新建项目空间', '新空间拥有独立的 SQLite 数据库、知识、学习任务与浏览现场。') + '<form data-form="space-new"><div class="field"><label>项目名称</label><input class="input" name="name" required maxlength="80" placeholder="例如：星渊征召"></div><div class="fieldRow"><div class="field"><label>空间类型</label>' + selectHtml('kind', kinds, 'project') + '</div><div class="field"><label>图标（1 个字符或 Emoji）</label><input class="input" name="icon" maxlength="4" placeholder="例如 X"></div><div class="field"><label>标识颜色</label>' + selectHtml('color', [['blue', '靛蓝'], ['green', '青绿'], ['violet', '紫'], ['pink', '玫红'], ['orange', '琥珀'], ['slate', '灰蓝']], 'blue') + '</div></div><div class="field"><label>项目定位（可选）</label><input class="input" name="description" placeholder="一句话说明这个项目是什么"></div><div class="field"><label>项目根目录（可选，每行一个绝对路径）</label><textarea class="input" name="roots" rows="2" placeholder="D:\\\\Projects\\\\MyGame"></textarea></div><div class="notice small">私人 / 临时空间默认使用各自的库，不会搜索项目空间；通用偏好只有你明确启用后才会参与。</div>' + modalActions('取消', '创建并进入') + '</form>', 'spaceNew')
  }
  function openLibraryMore() {
    var html = modalTitle('更多操作', '记忆库的批量、集合、导入导出与旧入口。') + '<div class="actionMenu">'
    html += '<button class="actionItem" data-act="manage-collections">' + icon('library', 16) + '<span><b>管理集合</b><small>新建、重命名、编辑集合成员</small></span></button>'
    html += '<button class="actionItem" data-act="lib-export">' + icon('copy', 16) + '<span><b>导出当前列表为 JSON</b><small>只导出当前筛选结果，共 ' + filteredEntries().length + ' 条</small></span></button>'
    html += '<button class="actionItem" data-act="lib-import">' + icon('file', 16) + '<span><b>导入记忆 JSON</b><small>导入到当前空间；重复 ID 会生成新记录，不覆盖已有知识</small></span></button>'
    html += '<button class="actionItem" data-act="lib-open-history">' + icon('clock', 16) + '<span><b>查看历史归档</b><small>已归档与已废弃内容</small></span></button>'
    html += '<button class="actionItem" data-act="lib-open-maintenance">' + icon('settings', 16) + '<span><b>知识维护</b><small>重复、失效依据、标签整理与自动归类</small></span></button>'
    html += '<button class="actionItem" data-act="open-legacy">' + icon('arrow', 16) + '<span><b>打开经典界面</b><small>保留 2.14 全部功能与社区模型整理</small></span></button>'
    html += '</div><div class="modalActions"><button class="btn" data-act="modal-close">关闭</button></div>'
    openModal(html, 'libMore')
  }
  function download(filename, text, mime) {
    var blob = new Blob([text], { type: (mime || 'application/json') + ';charset=utf-8' })
    var url = URL.createObjectURL(blob)
    var a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove()
    setTimeout(function () { URL.revokeObjectURL(url) }, 1500)
  }

  // ---------------------------------------------------------------- data loading & refresh
  function validDetail(d) {
    if (!d || !d.type || !d.id) return false
    if (d.type === 'analysis') return Boolean(S.map.ask)
    if (d.type === 'entry') return Boolean(entryById(d.id))
    if (d.type === 'node') return Boolean(nodeById(d.id))
    if (d.type === 'relation') return Boolean(relationById(d.id))
    if (d.type === 'work') return Boolean(workById(d.id))
    if (d.type === 'doc') return Boolean(docById(d.id))
    if (d.type === 'job') return Boolean(jobById(d.id))
    if (d.type === 'model') return Boolean(modelById(d.id))
    if (d.type === 'custom') return customModules().some(function (x) { return x.id === d.id })
    if (d.type === 'proposal') return Boolean(proposalById(d.id))
    if (d.type === 'collection') return Boolean(collectionById(d.id))
    return false
  }
  function validateUiState() {
    if (!PAGES[S.page]) S.page = 'brain'
    if (S.page === 'map' || S.page === 'learn') S.sub = validSub(S.page, S.sub) || defaultSub(S.page)
    else S.sub = ''
    if (S.detail && !validDetail(S.detail)) { S.detail = null; S.detailOpen = false }
    if (S.page === 'detail' && !S.detail) S.page = 'brain'
    S.detailHist = (S.detailHist || []).filter(validDetail).slice(-20)
    S.pageDetail = S.pageDetail || {}
    Object.keys(S.pageDetail).forEach(function (k) { if (!PAGES[k] || !validDetail(S.pageDetail[k])) delete S.pageDetail[k] })
    S.history = (S.history || []).filter(function (h) { return h && PAGES[h.page] && (h.page !== 'map' || MAP_TABS.some(function (t) { return t[0] === h.sub })) && (h.page !== 'learn' || LEARN_TABS.some(function (t) { return t[0] === h.sub })) })
    if (!S.history.length) { S.history = [{ page: S.page, sub: S.sub }]; S.hi = 0 }
    if (S.hi < 0 || S.hi >= S.history.length) S.hi = S.history.length - 1
    if (S.history[S.hi].page !== S.page) { S.history.push({ page: S.page, sub: S.sub }); S.hi = S.history.length - 1 }
    S.map = Object.assign(defaultPrefs().map, S.map || {})
    if (S.map.focusId && !mapObject(S.map.focusId)) S.map.focusId = ''
    S.map.trail = (S.map.trail || []).filter(function (id) { return Boolean(mapObject(id)) }).slice(-8)
    S.favorites = (S.favorites || []).filter(function (f) { return f && PAGES[f.page] })
    S.recentPages = (S.recentPages || []).filter(function (r) { return r && PAGES[r.page] })
    S.checked = []
    S.inboxChecked = []
  }
  async function refreshData(opts) {
    opts = opts || {}
    var sid = D().spaceId
    if (!sid) return
    var r = await api('v3.workbench.state', { spaceId: sid })
    if (r.spaceId !== sid) throw new Error('空间数据不一致：请求 ' + sid + '，返回 ' + r.spaceId)
    S.data = r
    if (S.detail && !validDetail(S.detail)) { S.detail = null; S.detailOpen = false; S.detailHist = [] }
    S.detailHist = (S.detailHist || []).filter(validDetail)
    if (S.page === 'detail' && !S.detail) S.page = 'brain'
    savePrefs()
    if (opts.render !== false) { renderShell(); requestAnimationFrame(restoreScroll) }
  }
  async function loadSpace(spaceId, opts) {
    opts = opts || {}
    var r = await api('v3.workbench.state', spaceId ? { spaceId: spaceId } : {})
    var sid = r.spaceId
    if (!r.models || !r.models.length) {
      if (r.space && r.space.kind !== 'temp') {
        try { await api('v3.brain.refresh', { spaceId: sid }); r = await api('v3.workbench.state', { spaceId: sid }) } catch (e) { /* 认知刷新失败不阻塞进入工作台 */ }
      }
    }
    var prefs = loadPrefs(sid)
    S.data = r
    var uiKeys = ['page', 'sub', 'libQuery', 'libSort', 'libView', 'libShowFilters', 'filters', 'workView', 'workQuery', 'workFilter', 'map', 'triage', 'detail', 'detailHist', 'detailOpen', 'detailPinned', 'detailW', 'navCollapsed', 'focus', 'mgmtCollapsed', 'pageDetail', 'scrollByPage', 'history', 'hi', 'favorites', 'recentPages', 'savedViews', 'workDetailTab', 'learnMode']
    uiKeys.forEach(function (k) { S[k] = prefs[k] })
    if (!S.learnMode) S.learnMode = 'standard'
    // 专注模式只属于当前这次浏览，不跨刷新/重启保留；否则用户会像“侧栏丢了”一样找不到入口。
    S.focus = false
    S.data = r
    S.checked = []; S.inboxChecked = []; S.maintenanceUndo = null; S.recallResult = null; S.recallQuery = ''; S.pendingImport = null; S.modalText = null
    S.docQuery = ''; S.docDate = 'all'; S.docSource = 'all'
    validateUiState()
    rememberSpace(sid)
    var h = S.hi
    if (opts.clearHistory || !S.history || !S.history.length) { S.history = [{ page: S.page, sub: S.sub }]; S.hi = 0 } else { S.hi = Math.max(0, Math.min(h, S.history.length - 1)); if (S.history[S.hi].page !== S.page) { S.history.push({ page: S.page, sub: S.sub }); S.hi = S.history.length - 1 } }
    savePrefs()
    renderShell()
    pollLearningJobs()
    if (S.page === 'settings') refreshLegacySettings()
  }
  async function refreshLegacySettings() {
    try { var r = await api('settings.get', {}); SETTINGS_CACHE = r.settings || {}; if (S.page === 'settings') renderCenter() } catch (e) { /* 读取经典设置失败不阻塞 */ }
  }
  async function toggleAutoMemory() {
    try {
      if (!SETTINGS_CACHE) { var r = await api('settings.get', {}); SETTINGS_CACHE = r.settings || {} }
      var next = !SETTINGS_CACHE.autoObserve
      await api('settings.auto-observe', { enabled: next })
      SETTINGS_CACHE.autoObserve = next
      refreshLegacySettings()
      renderCenter()
      toast(next ? '自动记忆已恢复' : '自动记忆已暂停；收件箱与现行知识不受影响')
    } catch (e) { toast('切换自动记忆失败：' + e.message, 'error') }
  }

  // ---------------------------------------------------------------- maintenance
  function openMaintenancePreview(op) {
    var m = maintenanceModel()
    var html = modalTitle('知识维护预览 · ' + ({ tags: '标签整理', duplicates: '归档重复项', classify: '自动归类', all: '全库整理' }[op] || op), '先看清会改什么；执行后可在知识维护页撤销一次。')
    html += '<div class="maintPreview">'
    if (op === 'tags' || op === 'all') {
      html += '<h4>标签整理</h4>' + (m.tagFixes.length ? m.tagFixes.map(function (f) { return '<div class="listRow"><div class="rowMain"><div class="rowTitle small">' + esc(f.title) + '</div><div class="rowSub">' + esc(f.old.join(' / ')) + ' → ' + esc(f.next.join(' / ')) + '</div></div></div>' }).join('') : '<div class="muted small">没有需要归一化的标签（只处理首尾空格与开头的 #）。</div>')
    }
    if (op === 'classify' || op === 'all') {
      html += '<h4>自动归类（只加入集合，不改变知识状态）</h4>' + (m.classPlan.length ? m.classPlan.map(function (p) { return '<div class="listRow"><div class="rowMain"><div class="rowTitle small">加入集合「' + esc(p.collectionName) + '」· ' + p.ids.length + ' 条</div><div class="rowSub">' + esc(p.titles.join('、')) + (p.ids.length > p.titles.length ? ' 等' : '') + '</div></div></div>' }).join('') : '<div class="muted small">没有按字面规则可确定的归类；不会调用模型猜测。</div>')
    }
    if (op === 'duplicates') {
      html += '<h4>归档重复项</h4>' + (m.dupGroups.length ? m.dupGroups.map(function (g) { return '<div class="listRow"><div class="rowMain"><div class="rowTitle small">' + esc(g[0].title) + '</div><div class="rowSub">保留 ' + esc(fmt(g[0].updatedAt)) + ' 的最新一条；归档 ' + (g.length - 1) + ' 条：' + esc(g.slice(1).map(function (e) { return fmtDay(e.updatedAt) }).join('、')) + '</div></div><span class="tag warn">归档 ' + (g.length - 1) + '</span></div>' }).join('') : '<div class="muted small">没有同标题的重复知识。</div>')
    }
    html += '</div><div class="notice small mt12">' + (op === 'duplicates' ? '这里只把较旧重复项改成“已归档”，不删除内容；撤销会恢复为现行。' : '只执行上面列出的确定性修改；不会合并或删除知识，不会调用模型。') + '</div>'
    html += '<div class="modalActions"><button type="button" class="btn ghost" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="maintenance-apply" data-op="' + esc(op) + '">确认执行</button></div>'
    openModal(html, 'maintPreview')
  }
  async function applyMaintenance(op) {
    var m = maintenanceModel()
    var undo = { label: { tags: '标签整理', duplicates: '归档重复项', classify: '自动归类', all: '全库整理' }[op] || '知识维护', entries: [], collections: [] }
    try {
      if (op === 'tags' || op === 'all') {
        for (var i = 0; i < m.tagFixes.length; i++) {
          var f = m.tagFixes[i]
          undo.entries.push({ id: f.id, tags: f.old, status: null })
          await api('v3.entry.save', { spaceId: D().spaceId, id: f.id, tags: f.next, note: '标签整理：去首尾空格与 #' })
        }
      }
      if (op === 'duplicates') {
        for (var g = 0; g < m.dupGroups.length; g++) {
          for (var k = 1; k < m.dupGroups[g].length; k++) {
            var e = m.dupGroups[g][k]
            undo.entries.push({ id: e.id, tags: null, status: e.status })
            await api('v3.entry.status', { spaceId: D().spaceId, id: e.id, status: 'archived', note: '重复知识归并：归档较旧重复项' })
          }
        }
      }
      if (op === 'classify' || op === 'all') {
        for (var c = 0; c < m.classPlan.length; c++) {
          var p = m.classPlan[c]
          undo.collections.push({ collectionId: p.collectionId, added: p.ids })
          await api('v3.collection.members', { spaceId: D().spaceId, collectionId: p.collectionId, add: p.ids })
        }
      }
      if (!undo.entries.length && !undo.collections.length) { closeModal(); toast('没有需要执行的变化'); return }
      S.maintenanceUndo = undo
      closeModal()
      await refreshData({ keepDetail: true })
      if (S.page === 'learn' && S.sub !== 'maintenance') { S.sub = 'maintenance'; navigate('learn', { sub: 'maintenance', noPush: true }) }
      toast('整理已执行，可点击「撤销上次整理」恢复')
    } catch (e) { toast('整理失败：' + e.message, 'error') }
  }
  async function undoMaintenance() {
    var u = S.maintenanceUndo
    if (!u) { toast('没有可撤销的整理'); return }
    try {
      for (var i = 0; i < (u.entries || []).length; i++) {
        var x = u.entries[i]
        var patch = { spaceId: D().spaceId, id: x.id, note: '撤销知识维护：' + u.label }
        if (x.tags) patch.tags = x.tags
        if (x.status) patch.status = x.status
        await api('v3.entry.save', patch)
      }
      for (var j = 0; j < (u.collections || []).length; j++) {
        var c = u.collections[j]
        await api('v3.collection.members', { spaceId: D().spaceId, collectionId: c.collectionId, remove: c.added })
      }
      S.maintenanceUndo = null
      await refreshData({ keepDetail: true })
      toast('已撤销「' + u.label + '」')
    } catch (e) { toast('撤销失败：' + e.message, 'error') }
  }

  // ---------------------------------------------------------------- Ctrl+K palette
  function paletteCommands() {
    var autoOn = SETTINGS_CACHE ? SETTINGS_CACHE.autoObserve !== false : true
    return [
      { id: 'cmd-new-entry', label: '新建记忆', sub: '写一条新知识到当前空间', keywords: '新建 创建 记忆', run: { type: 'cmd', name: 'new-entry' } },
      { id: 'cmd-switch-space', label: '切换项目空间', sub: '最近项目 / 全部项目 / 私人 / 临时', keywords: '切换 项目 空间 workspace', run: { type: 'cmd', name: 'switch-space' } },
      { id: 'cmd-continue-work', label: '继续最近工作', sub: '接上最近一项进行中的工作', keywords: '继续 最近 工作 恢复', run: { type: 'cmd', name: 'continue-work' } },
      { id: 'cmd-open-map', label: '打开知识地图', sub: '项目全景 / 关系网络 / 影响分析', keywords: '知识 地图 关系 网络 影响', run: { type: 'cmd', name: 'open-map' } },
      { id: 'cmd-learn-file', label: '学习指定文件', sub: '先预览来源目录，再开始学习', keywords: '学习 文件 目录 来源 添加', run: { type: 'cmd', name: 'learn-file' } },
      { id: 'cmd-triage', label: '查看待确认事项', sub: '重要冲突、今日建议、修改提案', keywords: '待确认 分诊 冲突 提案 收件箱', run: { type: 'cmd', name: 'triage' } },
      { id: 'cmd-auto-memory', label: autoOn ? '暂停自动记忆' : '恢复自动记忆', sub: '控制对话自动观察；不影响现行知识', keywords: '暂停 恢复 自动记忆 自动观察', run: { type: 'cmd', name: 'toggle-auto-memory' } },
      { id: 'cmd-handover', label: '生成工作交接', sub: '把最近工作压缩成可复制的交接摘要', keywords: '生成 工作 交接 摘要 handover', run: { type: 'cmd', name: 'handover' } },
      { id: 'cmd-settings', label: '打开设置', sub: '空间、目录、自动记忆、导入导出', keywords: '设置 配置 空间 管理', run: { type: 'cmd', name: 'settings' } }
    ]
  }
  function paletteBuild(q) {
    var query = String(q || '').trim().toLowerCase()
    var terms = query.split(/\s+/).filter(Boolean)
    var hit = function (text) { if (!terms.length) return true; var s = String(text || '').toLowerCase(); return terms.every(function (t) { return s.indexOf(t) >= 0 }) }
    var groups = []
    var pageItems = paletteCommands().map(function (c) { return { group: '页面与操作', label: c.label, sub: c.sub, run: c.run, hay: c.label + ' ' + c.keywords + ' ' + c.sub } })
    pageItems.push({ group: '页面与操作', label: '打开项目大脑', sub: '项目是什么、正在做什么', run: { type: 'page', page: 'brain' }, hay: '项目大脑 首页 概览 项目是什么' })
    ;[['map', '知识地图'], ['lib', '记忆库'], ['work', '工作进度'], ['triage', '分诊台'], ['learn', '学习中心'], ['recent', '最近访问'], ['fav', '我的收藏'], ['settings', '设置']].forEach(function (p) { pageItems.push({ group: '页面与操作', label: '打开' + p[1], sub: '页面', run: { type: 'page', page: p[0] }, hay: p[1] + ' 页面 打开 ' + p[0] }) })
    groups.push({ label: '页面与操作', items: pageItems.filter(function (x) { return hit(x.hay) }).slice(0, query ? 8 : 11) })
    if (!query) {
      var recent = (S.recentPages || []).slice(0, 4).map(function (r) { var m = PAGES[r.page]; return { label: m.label + (r.sub ? ' / ' + r.sub : ''), sub: '最近访问', run: { type: 'page', page: r.page, sub: r.sub || '' } } })
      if (recent.length) groups.push({ label: '最近访问', items: recent })
      return groups.filter(function (g) { return g.items.length })
    }
    var modelItems = models().map(function (m) { return { label: m.question, sub: (m.evidenceCount || 0) + ' 条依据 · ' + pct(m.coverage) + '% 覆盖', run: { type: 'model', id: m.id }, hay: [m.question, m.answer].join(' ') } }).concat(customModules().map(function (c) { return { label: c.title, sub: '自定义认知模块', run: { type: 'custom', id: c.id }, hay: [c.title, c.answer].join(' ') } }))
    groups.push({ label: '项目认知', items: modelItems.filter(function (x) { return hit(x.hay) }).slice(0, 5) })
    var nodeItems = nodes().map(function (n) { return { label: n.title, sub: nodeTypeLabel(n.nodeType) + ' · ' + (n.relatedMemoryIds || []).length + ' 条记忆', run: { type: 'node', id: n.id }, hay: [n.title, n.description, (n.tags || []).join(' ')].join(' ') } })
    groups.push({ label: '知识对象', items: nodeItems.filter(function (x) { return hit(x.hay) }).slice(0, 6) })
    var allEntries = entries().filter(function (e) { return e.status !== 'rejected' })
    var scored = function (e) { var title = String(e.title || '').toLowerCase(); return (e.status === 'active' ? 0 : 5) + (title.indexOf(query) === 0 ? -1 : title.indexOf(query) >= 0 ? 0 : 1) }
    var configEntries = allEntries.filter(function (e) { return e.epistemic === 'config-fact' || /配置|字段|config|\.xlsx|\.csv|\.json|\.yaml/i.test([e.title, e.brief, e.source && e.source.label, e.sourceDocumentPath].join(' ')) })
    var entryHay = function (e) { return [e.title, e.brief, e.content, e.deep, (e.tags || []).join(' '), (e.domains || []).join(' '), e.id, sourceLabel(e)].join(' ') }
    var configItems = configEntries.map(function (e) { return { label: e.title, sub: label(TYPE_LABEL, e.type) + ' · ' + e.status + ' · ' + (e.sourceDocumentPath || sourceLabel(e)), run: { type: 'entry', id: e.id }, hay: entryHay(e) } }).sort(function (a, b) { return 0 })
    groups.push({ label: '配置字段', items: configItems.filter(function (x) { return hit(x.hay) }).slice(0, 5) })
    var memItems = allEntries.filter(function (e) { return configEntries.indexOf(e) < 0 }).sort(function (a, b) { return scored(a) - scored(b) || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }).map(function (e) { return { label: e.title, sub: label(TYPE_LABEL, e.type) + ' · ' + label(STATUS_LABEL, e.status) + ' · ' + (e.brief || ''), run: { type: 'entry', id: e.id }, hay: entryHay(e) } })
    groups.push({ label: '记忆', items: memItems.filter(function (x) { return hit(x.hay) }).slice(0, 6) })
    var workItems = works().map(function (w) { return { label: w.title, sub: label(STATUS_LABEL, w.status) + ' · ' + (w.system || '') + ' · ' + workStage(w), run: { type: 'work', id: w.id }, hay: [w.title, w.goal, w.system, w.stage, workArrayText(w.currentTasks), workArrayText(w.lastCompleted), workArrayText(w.nextSteps), workArrayText(w.confirmedConclusions)].join(' ') } })
    groups.push({ label: '工作进度', items: workItems.filter(function (x) { return hit(x.hay) }).slice(0, 5) })
    var colItems = collections().map(function (c) { return { label: c.name, sub: (c.memberIds || []).length + ' 条记忆 · 集合', run: { type: 'collection', id: c.id }, hay: [c.name, c.description, (c.tags || []).join(' ')].join(' ') } })
    groups.push({ label: '集合', items: colItems.filter(function (x) { return hit(x.hay) }).slice(0, 4) })
    var urlSafe = function (s) { return String(s || '').split(/[\\/]/).pop() }
    var docItems = documents().map(function (d) { var rel = docRel(d); return { label: urlSafe(rel), sub: rel + ' · ' + (d.status || 'ready'), run: { type: 'doc', id: d.id }, hay: [rel, d.path, d.system, d.summary].join(' ') } })
    groups.push({ label: '文件索引', items: docItems.filter(function (x) { return hit(x.hay) }).slice(0, 5) })
    return groups.filter(function (g) { return g.items.length })
  }
  function renderPalette(q) {
    PALETTE.query = q
    var groups = paletteBuild(q)
    var flat = []
    groups.forEach(function (g) { g.items.forEach(function (it) { it.group = g.label; flat.push(it) }) })
    PALETTE.items = flat
    if (PALETTE.active >= flat.length) PALETTE.active = 0
    var html = ''
    if (!flat.length) html = '<div class="empty" style="margin:12px">当前空间中没有找到「' + esc(q) + '」。<br><span class="small faint">搜索只覆盖当前空间；切换项目后搜索结果会同步切换。</span></div>'
    var idx = 0
    groups.forEach(function (g) {
      html += '<div class="paletteGroup">' + esc(g.label) + '</div>'
      g.items.forEach(function (it) {
        var i = idx++
        html += '<button class="paletteItem' + (i === PALETTE.active ? ' selected' : '') + '" data-act="palette-run" data-index="' + i + '"><span class="navIcon">' + icon(it.run.type === 'cmd' ? 'spark' : it.run.type === 'page' ? 'arrow' : it.run.type === 'model' || it.run.type === 'custom' ? 'brain' : it.run.type === 'node' ? 'folder' : it.run.type === 'work' ? 'work' : it.run.type === 'doc' ? 'file' : it.run.type === 'collection' ? 'library' : 'library', 15) + '</span><span style="min-width:0"><b>' + esc(it.label) + '</b><small>' + esc(it.sub || '') + '</small></span></button>'
      })
    })
    document.getElementById('paletteResults').innerHTML = html
  }
  function openPalette() {
    var w = document.getElementById('paletteWrap')
    w.hidden = false
    PALETTE.open = true
    PALETTE.active = 0
    var trigger = document.getElementById('searchTrigger'); if (trigger) trigger.setAttribute('aria-expanded', 'true')
    var input = document.getElementById('paletteInput')
    input.value = ''
    renderPalette('')
    setTimeout(function () { try { input.focus() } catch (e) {} }, 0)
  }
  function closePalette(restoreFocus) {
    var w = document.getElementById('paletteWrap'); if (w) w.hidden = true
    var wasOpen = PALETTE.open
    PALETTE.open = false
    var trigger = document.getElementById('searchTrigger'); if (trigger) trigger.setAttribute('aria-expanded', 'false')
    if (restoreFocus && wasOpen && trigger && trigger.focus) { try { trigger.focus() } catch (e) {} }
  }
  function movePalette(delta) {
    if (!PALETTE.items.length) return
    PALETTE.active = (PALETTE.active + delta + PALETTE.items.length) % PALETTE.items.length
    var buttons = document.querySelectorAll('#paletteResults .paletteItem')
    for (var i = 0; i < buttons.length; i++) buttons[i].classList.toggle('selected', i === PALETTE.active)
    var sel = buttons[PALETTE.active]
    if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' })
  }
  async function runPaletteIndex(i) {
    var it = PALETTE.items[i]
    if (!it) return
    closePalette()
    var run = it.run
    if (run.type === 'page') { navigate(run.page, run.sub ? { sub: run.sub } : {}); return }
    if (run.type === 'entry') { openDetail('entry', run.id); return }
    if (run.type === 'node') { openDetail('node', run.id); return }
    if (run.type === 'model') { navigate('brain', { detail: { type: 'model', id: run.id } }); return }
    if (run.type === 'custom') { navigate('brain', { detail: { type: 'custom', id: run.id } }); return }
    if (run.type === 'work') { navigate('work', { detail: { type: 'work', id: run.id } }); return }
    if (run.type === 'collection') { openDetail('collection', run.id); return }
    if (run.type === 'doc') { openDetail('doc', run.id); return }
    if (run.type === 'cmd') {
      if (run.name === 'new-entry') openEntryModal()
      else if (run.name === 'switch-space') toggleSpacePop(true)
      else if (run.name === 'continue-work') { var ws = works().filter(function (w) { return w.status !== 'done' }).sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }); if (ws.length) continueWork(ws[0].id); else { navigate('work'); toast('还没有进行中的工作，可以在工作进度中新建'); } }
      else if (run.name === 'open-map') navigate('map', { sub: 'panorama' })
      else if (run.name === 'learn-file') { navigate('learn', { sub: 'sources' }); openSourceModal() }
      else if (run.name === 'triage') navigate('triage')
      else if (run.name === 'toggle-auto-memory') toggleAutoMemory()
      else if (run.name === 'handover') { var all = works().slice().sort(function (a, b) { return String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) }); if (all.length) openTextModal('工作交接摘要', workContextMarkdown(all[0]), '可直接复制给下一次会话的助手。'); else { navigate('work'); toast('还没有工作记录，先新建或让助手写入 v3.work.save'); } }
      else if (run.name === 'settings') navigate('settings')
    }
  }

  // ---------------------------------------------------------------- action helpers
  function detailPlainText(d) {
    if (!d) return ''
    if (d.type === 'entry') {
      var e = entryById(d.id)
      if (!e) return ''
      return [e.title, '', '一句话结论：' + (e.brief || ''), '', '详细正文：', e.content || '', '', '深层说明 / 设计原因：', e.deep || '（无）', '', '类型：' + label(TYPE_LABEL, e.type) + ' · 状态：' + label(STATUS_LABEL, e.status) + ' · 保护：' + label(PROTECT_LABEL, e.protectionLevel), '来源：' + sourceLabel(e), '更新时间：' + fmt(e.updatedAt)].join('\n')
    }
    if (d.type === 'work') { var w = workById(d.id); return w ? workContextMarkdown(w) : '' }
    if (d.type === 'model') { var m = modelById(d.id); return m ? '# ' + m.question + '\n\n' + (m.answer || '未知') + '\n\n覆盖度 ' + pct(m.coverage) + '% · 依据 ' + (m.evidenceCount || 0) + ' 条' : '' }
    if (d.type === 'node') { var n = nodeById(d.id); return n ? n.title + '\n' + nodeTypeLabel(n.nodeType) + '\n' + (n.description || '') : '' }
    if (d.type === 'relation') { var r = relationById(d.id); return r ? [mapTitle(r.sourceId), '  ' + relLabel(r.relationType) + '  ', mapTitle(r.targetId), r.description || '', '状态：' + label(STATUS_LABEL, r.status)].join('\n') : '' }
    if (d.type === 'doc') { var doc = docById(d.id); return doc ? docRel(doc) + '\n' + (doc.summary || '') + '\n状态：' + label(STATUS_LABEL, doc.status) : '' }
    if (d.type === 'job') { var j = jobById(d.id); return j ? '学习任务 ' + j.id + '\n目录：' + j.root + '\n状态：' + label(STATUS_LABEL, j.status) + '\n进度：' + num(j.processed) + '/' + num(j.total) : '' }
    if (d.type === 'proposal') { var p = proposalById(d.id); return p ? (p.title || '') + '\n原因：' + (p.reason || '') + '\n\n原文：\n' + (p.oldContent || '') + '\n\n建议改为：\n' + (p.proposedContent || '') : '' }
    if (d.type === 'collection') { var c = collectionById(d.id); return c ? c.name + '\n' + (c.description || '') + '\n成员 ' + (c.memberIds || []).length + ' 条' : '' }
    if (d.type === 'custom') { var cm = customModules().find(function (x) { return x.id === d.id }); return cm ? cm.title + '\n\n' + (cm.answer || '') : '' }
    return ''
  }
  function openConfirm(title, text, kind, id, okText, danger) {
    openModal(modalTitle(title) + '<div class="bodyText">' + esc(text) + '</div><div class="modalActions"><button type="button" class="btn ghost" data-act="modal-close">取消</button><button type="button" class="btn ' + (danger ? 'danger' : 'primary') + '" data-act="confirm-ok" data-kind="' + esc(kind) + '" data-id="' + esc(id || '') + '">' + esc(okText || '确认') + '</button></div>', 'confirm')
  }
  async function continueWork(id) {
    var w = workById(id)
    if (!w) { toast('工作记录不存在', 'error'); return }
    navigate('work', { detail: { type: 'work', id: id } })
    openTextModal('继续工作 · 上下文摘要', workContextMarkdown(w), '点击「复制全文」后直接发给下一次会话的助手即可继续。当前 DSH 宿主若支持会话恢复，可由宿主侧跳转；知微不伪造自动恢复。')
  }
  async function setWorkStatus(id, status) {
    var w = workById(id)
    if (!w) return
    try {
      var next = Object.assign({}, w, { status: status, updatedAt: new Date().toISOString() })
      await api('v3.work.save', { spaceId: D().spaceId, state: next, reason: '工作台：状态改为 ' + status })
      await refreshData({ keepDetail: true })
      toast('工作已' + label(STATUS_LABEL, status))
    } catch (e) { toast('更新工作失败：' + e.message, 'error') }
  }
  async function workToKnowledge(id) {
    try {
      var r = await api('v3.work.toKnowledge', { spaceId: D().spaceId, workId: id })
      await refreshData({ keepDetail: true })
      if ((r.created || []).length) toast('已生成 ' + r.created.length + ' 条候选知识，请到分诊台确认后生效')
      else toast('这条工作还没有可压缩的“已确认结论”或“已完成事项”。先记录阶段结论再转为长期知识。')
    } catch (e) { toast('转为长期知识失败：' + e.message, 'error') }
  }
  function openShortcutsModal() {
    openModal(modalTitle('快捷键与操作提示') + '<dl class="kv"><dt>Ctrl + K</dt><dd>打开全局搜索与命令面板；搜索只覆盖当前空间</dd><dt>↑ / ↓</dt><dd>在搜索结果中移动</dd><dt>Enter</dt><dd>打开选中的结果或执行命令</dd><dt>Esc</dt><dd>依次关闭弹窗 / 搜索 / 空间切换器；专注时退出专注</dd><dt>Alt + ←</dt><dd>后退到上一页面</dd><dt>Alt + →</dt><dd>前进到下一页面</dd><dt>?</dt><dd>不在输入框时打开本提示</dd></dl><div class="notice small mt12">顶部的后退 / 前进按钮与页面面包屑保持同步；每个项目空间分别记住页面、筛选、选中对象、滚动位置、图谱缩放和详情面板宽度。专注模式不会跨刷新保留，可用顶部专注按钮、地图页「退出专注」或 Esc 退出。</div><div class="modalActions"><button class="btn primary" data-act="modal-close">知道了</button></div>', 'shortcuts')
  }

  // ---------------------------------------------------------------- maintenance / source / import / form submissions
  function pollLearningJobs() {
    clearTimeout(S._jobPoll)
    var running = jobs().some(function (j) { return ['running', 'pending', 'queued'].indexOf(j.status) >= 0 })
    if (!running) return
    S._jobPoll = setTimeout(async function () {
      try { await refreshData({ keepDetail: true }); if (S.page === 'learn') renderCenter() } catch (e) {}
      pollLearningJobs()
    }, 2600)
  }
  async function previewSource(path, mode) {
    path = String(path || '').trim().replace(/^"|"$/g, '')
    if (!path) { toast('请填写要学习的目录绝对路径', 'error'); return }
    var chosenMode = mode || S.learnMode || 'standard'
    S.learnMode = chosenMode
    savePrefs()
    openModal(modalTitle('正在扫描学习范围…') + '<div class="empty">只扫描目录、统计文件与忽略项，不会写入任何知识。</div>', 'loading')
    try {
      var r = await api('v3.learn.preview', { spaceId: D().spaceId, root: path, options: { mode: chosenMode } })
      var p = r.preview || {}
      PENDING_SOURCE = { path: path, preview: p, mode: chosenMode }
      var byExt = Object.keys(p.byExt || {}).filter(function (k) { return k }).sort(function (a, b) { return p.byExt[b] - p.byExt[a] }).slice(0, 10)
      var est = p.estimatedAnalysis || {}
      var policy = p.modelPolicy || {}
      var scope = p.scanScope || {}
      var excluded = p.excludedContent || {}
      var html = modalTitle('学习范围预览', p.root || path) + '<div class="row mb12"><span class="tag accent">' + esc(p.modeLabel || learnModeLabel(chosenMode)) + '</span><span class="faint small">先确认范围与成本，确认前不写库</span></div>'
      html += '<div class="learnModes">' + LEARN_MODE_META.map(function (m) { return '<button type="button" class="learnMode' + (chosenMode === m[0] ? ' active' : '') + '" data-act="learn-preview-mode" data-mode="' + m[0] + '"><b>' + esc(m[1]) + '</b><p>' + esc(m[2]) + '</p></button>' }).join('') + '</div>'
      html += '<div class="statGrid"><div class="stat"><b>' + num(p.eligibleFiles) + '</b><span>可学习文件</span></div><div class="stat"><b>' + num(p.totalFiles) + '</b><span>扫描到的文件总数</span></div><div class="stat"><b>' + (num(p.totalBytes) / 1024 / 1024).toFixed(2) + ' MB</b><span>总体积</span></div><div class="stat"><b>' + num(est.chunks) + '</b><span>预计分析切片</span></div><div class="stat"><b>' + num(p.modelCalls || policy.estimatedExternalCalls || 0) + '</b><span>预计外部模型调用</span></div><div class="stat"><b>' + num((p.ignoredCount || 0)) + '</b><span>排除条目</span></div></div>'
      html += '<div class="row mt12">' + byExt.map(function (e) { return '<span class="tag">' + esc(e || '无扩展名') + ' · ' + p.byExt[e] + '</span>' }).join('') + '</div>'
      html += '<dl class="kv mt12"><dt>扫描范围</dt><dd>' + esc(scope.scopeNote || '当前指定目录') + '<div class="faint small" style="word-break:break-all">' + esc((scope.roots || [path]).join('；')) + '</div></dd><dt>文件类型</dt><dd>' + esc((scope.includeExts || []).join(' ') || '见上方类型统计') + '</dd><dt>排除内容</dt><dd>' + esc((scope.excludes || ['生成目录、依赖、二进制、敏感凭据']).join('；')) + (excluded.excludedByMode ? '；因当前模式额外跳过 ' + num(excluded.excludedByMode) + ' 个文件' : '') + '</dd><dt>预计模型消耗</dt><dd>' + esc(policy.note || '本地解析，0 次外部模型调用') + '</dd></dl>'
      if ((p.samples || []).length) html += '<div class="field mt12"><label>文件示例（最多 12 个）</label><div class="sampleFiles">' + p.samples.slice(0, 12).map(function (f) { return '<div><span class="tag">' + esc(f.ext || '') + '</span> ' + esc(f.relPath || '') + ' <span class="faint">' + Math.ceil(num(f.size) / 1024) + ' KB</span></div>' }).join('') + '</div></div>'
      if (p.truncated) html += '<div class="notice warn mt8">目录文件数超过扫描上限，已截断。建议缩小来源范围或改用时更快模式。</div>'
      html += '<div class="notice small mt12">' + esc(p.note || '未扫描完成前不会写库。') + ' 本次将处理 ' + num(p.eligibleFiles) + ' 个文件；耗时取决于文件大小和类型。' + (p.eligibleFiles ? ' 完成后新增/变更的知识可在「学习记录」查看。' : '') + '</div>'
      html += '<div class="modalActions"><button type="button" class="btn ghost" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="learn-start"' + (p.eligibleFiles ? '' : ' disabled') + '>' + (p.eligibleFiles ? '开始后台学习 ' + p.eligibleFiles + ' 个文件' : '没有可学习文件') + '</button></div>'
      openModal(html, 'preview')
    } catch (e) {
      openModal(modalTitle('无法预览这个来源') + '<div class="notice warn">' + esc(e.message) + '</div><div class="modalActions"><button class="btn" data-act="modal-close">关闭</button></div>', 'previewError')
    }
  }
  async function startLearning() {
    if (!PENDING_SOURCE) return
    var path = PENDING_SOURCE.path
    var mode = PENDING_SOURCE.mode || S.learnMode || 'standard'
    PENDING_SOURCE = null
    try {
      openModal(modalTitle('正在建立学习任务…') + '<div class="empty">正在当前空间创建独立任务并启动后台学习；你可以离开页面，稍后回来查看进度。</div>', 'loading')
      var started = await api('v3.learn.start', { spaceId: D().spaceId, root: path, options: { mode: mode } })
      var jobId = started.job.id
      await api('v3.learn.run', { spaceId: D().spaceId, jobId: jobId, background: true })
      await refreshData({ keepDetail: true })
      closeModal()
      S.sub = 'tasks'
      navigate('learn', { sub: 'tasks', noPush: true })
      pollLearningJobs()
      toast('已创建' + learnModeLabel(mode) + '任务并转入后台；可暂停、继续、取消或重试')
    } catch (e) {
      openModal(modalTitle('学习失败') + '<div class="notice warn">' + esc(e.message) + '</div><div class="modalActions"><button class="btn" data-act="modal-close">关闭</button></div>', 'previewError')
    }
  }
  async function detectLearningChanges() {
    var src = effectiveSources().find(function (s) { return s.enabled !== false && s.path })
    if (!src) { toast('还没有可检测的学习来源，请先绑定项目根目录或添加来源', 'error'); return }
    try {
      var r = await api('v3.learn.detect', { spaceId: D().spaceId, root: src.path, options: { mode: S.learnMode || 'standard' } })
      var rep = r.report || {}
      var t = rep.totals || {}
      var lines = ['# 学习增量检测', '', rep.summary || '未检测到文件变化。', '', '范围：' + (rep.root || src.path), '模式：' + learnModeLabel(rep.mode || S.learnMode || 'standard'), '新增 ' + num(t.added) + ' · 修改 ' + num(t.modified) + ' · 删除 ' + num(t.removed) + ' · 移动 ' + num(t.moved) + ' · 需重新验证 ' + num(t.revalidate), '']
      ;(rep.configChanges || []).slice(0, 8).forEach(function (c) {
        lines.push('## ' + c.relPath + '（' + (c.changeType || 'modified') + '）')
        if (c.addedFields && c.addedFields.length) lines.push('- 新增字段：' + c.addedFields.join('、'))
        if (c.removedFields && c.removedFields.length) lines.push('- 移除字段：' + c.removedFields.join('、'))
        if (c.changedCells && c.changedCells.length) lines.push('- 变化单元格：' + c.changedCells.slice(0, 8).map(function (x) { return (x.field || x.key || '') + '=' + (x.newValue !== undefined ? x.newValue : x.value) }).join('；'))
        if (c.affectedSystems && c.affectedSystems.length) lines.push('- 影响系统：' + c.affectedSystems.join('、'))
        lines.push('')
      })
      if ((rep.revalidateEntries || []).length) { lines.push('## 需要重新验证的已有认知'); rep.revalidateEntries.slice(0, 20).forEach(function (x) { lines.push('- ' + (x.title || x.id) + '（' + (x.reason || 'source-changed') + '）') }); lines.push('') }
      if (!num(t.added) + num(t.modified) + num(t.removed) + num(t.moved)) lines.push('说明：检测只读当前目录与索引，不修改已生效知识。')
      else lines.push('下一步：重新学习该来源以应用变化；在重新学习或人工确认前，旧知识仍保持原状态并标出待验证。')
      openTextModal('学习增量检测', lines.join('\n'), '仅基于真实文件与索引差异；未变化文件不重复分析。模型消耗默认 0。')
    } catch (e) { toast('检测增量变化失败：' + e.message, 'error') }
  }
  async function startSystemRelearn(targetId) {
    var target = nodeById(targetId) || entryById(targetId)
    if (!target) { toast('找不到要重新学习的系统或记忆', 'error'); return }
    var system = nodeById(targetId) ? target.title : ((target.domains || [])[0] || target.title)
    var src = effectiveSources().find(function (s) { return s.enabled !== false && s.isRoot && s.path }) || effectiveSources().find(function (s) { return s.enabled !== false && s.path })
    if (!src) { navigate('learn', { sub: 'sources' }); openSourceModal(); toast('先绑定项目根目录或添加学习来源，再重新学习该系统'); return }
    try {
      var started = await api('v3.learn.start', { spaceId: D().spaceId, root: src.path, options: { mode: S.learnMode || 'standard', system: system } })
      if (!num(started.job.total)) { toast('当前学习范围内没有匹配「' + system + '」的文件，未创建无效任务', 'error'); return }
      await api('v3.learn.run', { spaceId: D().spaceId, jobId: started.job.id, background: true })
      await refreshData({ keepDetail: true })
      navigate('learn', { sub: 'tasks' })
      pollLearningJobs()
      toast('已启动「' + trimText(system, 20) + '」定向重新学习（' + num(started.job.total) + ' 个匹配文件）')
    } catch (e) { toast('启动系统重新学习失败：' + e.message, 'error') }
  }
  async function jobAction(action, id) {
    try {
      if (action === 'run') await api('v3.learn.run', { spaceId: D().spaceId, jobId: id, background: true })
      else if (action === 'pause') await api('v3.learn.pause', { spaceId: D().spaceId, jobId: id })
      else if (action === 'cancel') await api('v3.learn.cancel', { spaceId: D().spaceId, jobId: id })
      else if (action === 'retry') { await api('v3.learn.retry', { spaceId: D().spaceId, jobId: id }); await api('v3.learn.run', { spaceId: D().spaceId, jobId: id, background: true }) }
      else if (action === 'resume') { await api('v3.learn.resume', { spaceId: D().spaceId, jobId: id }); await api('v3.learn.run', { spaceId: D().spaceId, jobId: id, background: true }) }
      await refreshData({ keepDetail: true }); if (S.page === 'learn') renderCenter()
      if (['run', 'retry', 'resume'].includes(action)) pollLearningJobs()
      toast(action === 'run' ? '学习任务已在后台启动' : action === 'pause' ? '已暂停，当前断点已保存' : action === 'cancel' ? '任务已取消' : action === 'retry' ? '已重试' : '已继续')
    } catch (e) { toast('学习任务操作失败：' + e.message, 'error') }
  }
  function openImportModal(fileName, list) {
    PENDING_IMPORT = list
    var statuses = {}
    list.forEach(function (e) { statuses[e.status || 'active'] = (statuses[e.status || 'active'] || 0) + 1 })
    var html = modalTitle('导入记忆到当前空间', '来源文件：' + fileName) + '<div class="notice mb12">将向 <b>' + esc(currentSpace().name) + '</b> 导入 <b>' + list.length + '</b> 条记忆。每条都作为新记录创建；如果原 ID 在当前空间已存在，会自动换新 ID，不覆盖已有知识。</div>'
    html += '<div class="row">' + Object.keys(statuses).map(function (s) { return '<span class="tag">' + esc(label(STATUS_LABEL, s)) + ' · ' + statuses[s] + '</span>' }).join('') + '</div>'
    html += '<div class="field mt12"><label>前 8 条预览</label><div class="sampleFiles">' + list.slice(0, 8).map(function (e) { return '<div>' + typeTag(e.type) + ' ' + esc(e.title || '（无标题，将跳过）') + '</div>' }).join('') + '</div></div>'
    html += '<div class="modalActions"><button type="button" class="btn ghost" data-act="modal-close">取消</button><button type="button" class="btn primary" data-act="import-confirm">确认导入 ' + list.length + ' 条</button></div>'
    openModal(html, 'import')
  }
  async function importConfirm() {
    var list = PENDING_IMPORT || []
    if (!list.length) { closeModal(); return }
    var done = 0, skipped = 0, failed = 0
    for (var i = 0; i < list.length; i++) {
      var e = list[i]
      if (!e || !String(e.title || '').trim()) { skipped++; continue }
      try {
        await api('v3.entry.save', { spaceId: D().spaceId, title: e.title, brief: e.brief || '', content: e.content || e.brief || '', deep: e.deep || '', type: e.type || 'rule', status: e.status || 'active', protectionLevel: e.protectionLevel || 'normal', domains: Array.isArray(e.domains) ? e.domains : [], tags: Array.isArray(e.tags) ? e.tags : [], confidence: e.confidence === undefined ? 0.75 : e.confidence, importance: e.importance === undefined ? 0.5 : e.importance, source: { kind: 'import', label: '工作台 JSON 导入' }, note: '从 JSON 导入' })
        done++
      } catch (err) { failed++ }
    }
    PENDING_IMPORT = null
    closeModal()
    await refreshData({ keepDetail: true })
    toast('导入完成：成功 ' + done + ' 条' + (skipped ? '，跳过无标题 ' + skipped + ' 条' : '') + (failed ? '，失败 ' + failed + ' 条' : ''), failed ? 'error' : 'ok')
  }

  // ---------------------------------------------------------------- click handlers
  async function handleClick(el, act, e) {
    var ds = el.dataset || {}
    var id = ds.id || ''
    if (act === 'nav') {
      if (!ds.page) return
      navigate(ds.page, ds.sub ? { sub: ds.sub } : {})
      return
    }
    if (act === 'toggle-space-pop') { toggleSpacePop(undefined, { trigger: 'spaceCard' }); return }
    if (act === 'close-space-pop') { toggleSpacePop(false, { restoreFocus: true }); return }
    if (act === 'close-palette') { closePalette(true); return }
    if (act === 'switch-space') { toggleSpacePop(false); await switchSpace(id); return }
    if (act === 'new-space') { toggleSpacePop(false); openSpaceModal(); return }
    if (act === 'manage-spaces') { toggleSpacePop(false); navigate('settings'); return }
    if (act === 'toggle-mgmt') { S.mgmtCollapsed = !S.mgmtCollapsed; savePrefs(); renderNav(); return }
    if (act === 'open-palette') { openPalette(); return }
    if (act === 'toggle-focus') { S.focus = !S.focus; savePrefs(); updateChrome(); renderCenter(); return }
    if (act === 'fav-page-current') {
      var fav = { page: S.page, sub: S.sub || '', title: PAGES[S.page] ? PAGES[S.page].label + (S.sub ? ' / ' + S.sub : '') : '' }
      if (isPageFavorite(fav.page, fav.sub)) S.favorites = (S.favorites || []).filter(function (f) { return !(f.page === fav.page && (f.sub || '') === fav.sub) })
      else S.favorites = (S.favorites || []).concat([fav])
      savePrefs(); updateChrome(); toast(isPageFavorite(fav.page, fav.sub) ? '已收藏当前入口' : '已取消收藏入口')
      return
    }
    if (act === 'fav-page') {
      var page = ds.page, sub = ds.sub || ''
      S.favorites = (S.favorites || []).filter(function (f) { return !(f.page === page && (f.sub || '') === sub) })
      savePrefs(); renderCenter(); updateChrome(); toast('已取消收藏入口')
      return
    }
    // brain / overview / modules
    if (act === 'edit-overview') { openOverviewModal(); return }
    if (act === 'manage-modules') { renderModulesModal(); return }
    if (act === 'refresh-brain') {
      try {
        toast('正在从当前空间的现行知识重新生成项目认知…')
        var rb = await api('v3.brain.refresh', { spaceId: D().spaceId })
        await refreshData({ keepDetail: true })
        toast('项目认知已更新：' + (rb.updated !== undefined ? rb.updated + ' 个问题有更新' : '生成完成'))
      } catch (err) { toast('刷新项目认知失败：' + err.message, 'error') }
      return
    }
    if (act === 'open-model') { openDetail(ds.custom === '1' ? 'custom' : 'model', id); return }
    if (act === 'open-entry') { closeModal(); openDetail('entry', id); return }
    if (act === 'open-node') { closeModal(); openDetail('node', id); return }
    if (act === 'open-relation') { closeModal(); openDetail('relation', id); return }
    if (act === 'open-work') { closeModal(); openDetail('work', id); return }
    if (act === 'open-doc') {
      var docId = id
      if (!docId) { var de = entryById(S.detail && S.detail.id); if (de) { var dd = documents().find(function (x) { return x.id === de.sourceDocumentId || (de.sourceDocumentPath && (docRel(x) === de.sourceDocumentPath || x.path === de.sourceDocumentPath)) }); if (dd) docId = dd.id } }
      closeModal(); openDetail('doc', docId || id); return
    }
    if (act === 'open-job') { closeModal(); openDetail('job', id); return }
    if (act === 'open-collection') { closeModal(); openDetail('collection', id); return }
    if (act === 'open-detail-record') { closeModal(); openDetail(ds.type, id); return }
    // work
    if (act === 'new-work') { openWorkModal(); return }
    if (act === 'work-filter') { S.workFilter = ds.filter; savePrefs(); renderCenter(); return }
    if (act === 'work-view') { S.workView = ds.view; savePrefs(); renderCenter(); return }
    if (act === 'continue-work') { await continueWork(id); return }
    if (act === 'work-status') { await setWorkStatus(id, ds.status); return }
    if (act === 'work-edit') { openWorkModal(id); return }
    if (act === 'work-context') { var wc = workById(id); if (wc) openTextModal('工作上下文 · ' + wc.title, workContextMarkdown(wc), '可直接复制给下一次会话的助手继续工作。'); return }
    if (act === 'work-handover') { var wh = workById(id); if (wh) openTextModal('工作交接摘要', workContextMarkdown(wh), '交接摘要包含目标、进度、关键决策、相关文件和关联记忆，可直接复制给下一次会话。'); return }
    if (act === 'work-to-knowledge') { await workToKnowledge(id); return }
    if (act === 'work-linked') {
      var wl = workById(id)
      if (!wl) return
      openModal(modalTitle('关联记忆', wl.title) + ((wl.linkedMemoryIds || []).length ? '<div class="list">' + wl.linkedMemoryIds.map(function (mid) { var le = entryById(mid); return '<div class="listRow"><div class="rowMain" data-act="open-entry" data-id="' + esc(mid) + '"><div class="rowTitle small">' + esc(le ? le.title : '记忆不存在 ' + mid) + '</div><div class="rowSub">' + esc(le ? le.brief || '' : '') + '</div></div></div>' }).join('') + '</div>' : '<div class="empty">没有关联记忆。</div>') + '<div class="modalActions"><button class="btn" data-act="modal-close">关闭</button></div>', 'workLinked')
      return
    }
    // library
    if (act === 'new-entry') { openEntryModal(); return }
    if (act === 'lib-more') { openLibraryMore(); return }
    if (act === 'lib-quick') { S.filters.status = ds.status; S.checked = []; savePrefs(); renderCenter(); return }
    if (act === 'lib-filters-toggle') { S.libShowFilters = !S.libShowFilters; savePrefs(); renderCenter(); return }
    if (act === 'lib-reset-filters') { S.filters = defaultPrefs().filters; S.libQuery = ''; S.checked = []; savePrefs(); renderCenter(); return }
    if (act === 'lib-batch-toggle') { S.libBatch = !S.libBatch; S.checked = []; savePrefs(); renderCenter(); return }
    if (act === 'lib-select-all') { S.checked = filteredEntries().map(function (x) { return x.id }); renderCenter(); return }
    if (act === 'lib-bulk') {
      var ids = S.checked || []
      if (!ids.length) return
      if (ds.op === 'delete') { openConfirm('删除 ' + ids.length + ' 条记忆？', '删除会从当前空间的 SQLite 中移除这些记忆，且不可撤销（关联关系也会失去目标）。如果只是不想再看到，建议用「归档」。', 'lib-bulk-delete', '', '确认删除', true); return }
      try {
        var br = await api('v3.entry.bulk', { spaceId: D().spaceId, ids: ids, op: ds.op, value: ds.op === 'favorite' ? true : ds.value })
        S.checked = []
        await refreshData({ keepDetail: true })
        toast('已更新 ' + br.affected + ' 条记忆')
      } catch (err) { toast('批量操作失败：' + err.message, 'error') }
      return
    }
    if (act === 'lib-view') { S.libView = ds.view; savePrefs(); renderCenter(); return }
    if (act === 'entry-fav') {
      var fe = entryById(id)
      if (!fe) return
      try { await api('v3.entry.flag', { spaceId: D().spaceId, id: id, favorite: !fe.favorite }); await refreshData({ keepDetail: true }); toast(fe.favorite ? '已取消收藏' : '已收藏记忆') } catch (err) { toast('收藏失败：' + err.message, 'error') }
      return
    }
    if (act === 'entry-pin') {
      var pe = entryById(id)
      if (!pe) return
      try { await api('v3.entry.flag', { spaceId: D().spaceId, id: id, pinned: !pe.pinned }); await refreshData({ keepDetail: true }); toast(pe.pinned ? '已取消固定' : '已固定记忆') } catch (err) { toast('固定失败：' + err.message, 'error') }
      return
    }
    if (act === 'entry-status') {
      try { await api('v3.entry.status', { spaceId: D().spaceId, id: id, status: ds.status }); await refreshData({ keepDetail: true }); toast('状态已改为「' + label(STATUS_LABEL, ds.status) + '」') } catch (err) { toast('修改状态失败：' + err.message, 'error') }
      return
    }
    if (act === 'entry-edit') { openEntryModal(id); return }
    if (act === 'entry-delete') { openConfirm('删除这条记忆？', '删除会从当前空间的 SQLite 中移除这条记忆且不可撤销。若只是不再使用，建议归档；历史归档会保留并可以从筛选中查看。', 'entry-delete', id, '确认删除', true); return }
    if (act === 'lib-open-collection') { closeModal(); S.filters.status = '__all'; S.filters.collection = id; S.filters.type = ''; S.filters.domain = ''; S.filters.protection = ''; S.filters.source = ''; S.filters.tag = ''; S.libShowFilters = true; S.checked = []; savePrefs(); navigate('lib'); return }
    if (act === 'lib-open-history') { closeModal(); S.filters = defaultPrefs().filters; S.filters.status = '__history'; S.checked = []; savePrefs(); navigate('lib'); return }
    if (act === 'lib-export') {
      var data = { kind: 'zhiwei-workbench-memory-export', version: '3.0.0', spaceId: D().spaceId, space: currentSpace().name, exportedAt: new Date().toISOString(), count: filteredEntries().length, entries: filteredEntries() }
      download('zhiwei-' + D().spaceId + '-memories-' + fmtDay(new Date().toISOString()) + '.json', JSON.stringify(data, null, 2))
      closeModal(); toast('已导出 ' + data.count + ' 条记忆'); return
    }
    if (act === 'lib-import') { closeModal(); var fi = document.getElementById('importFile'); fi.value = ''; fi.click(); return }
    if (act === 'lib-open-maintenance') { closeModal(); navigate('learn', { sub: 'maintenance' }); return }
    if (act === 'import-confirm') { await importConfirm(); return }
    // triage
    if (act === 'triage-toggle') { S.triage[ds.key] = !S.triage[ds.key]; savePrefs(); renderCenter(); return }
    if (act === 'triage-detail') { if (ds.kind === 'proposal') openDetail('proposal', id); else if (ds.kind === 'relation') openDetail('relation', id); else openDetail('entry', id); return }
    if (act === 'triage-accept' || act === 'triage-reject' || act === 'triage-later') {
      var accept = act === 'triage-accept', reject = act === 'triage-reject', later = act === 'triage-later'
      try {
        if (ds.kind === 'relation') {
          if (later) { toast('关系建议没有“稍后”队列，保留在折叠区，不占用红点'); return }
          await api('v3.relation.decide', { spaceId: D().spaceId, relationId: id, decision: accept ? 'confirm' : 'reject' })
        } else if (ds.kind === 'proposal') {
          if (later) { toast('修改提案不支持稍后，可以保持待确认或直接拒绝'); return }
          await api('v3.proposal.decide', { spaceId: D().spaceId, proposalId: id, decision: accept ? 'accept' : 'reject' })
        } else {
          if (later) await api('v3.entry.snooze', { spaceId: D().spaceId, id: id, days: 3 })
          else await api('v3.entry.status', { spaceId: D().spaceId, id: id, status: accept ? 'active' : 'archived', note: accept ? '分诊台：接受建议' : '分诊台：拒绝并归档' })
        }
        await refreshData({ keepDetail: true })
        toast(later ? '已稍后处理（3 天后重新出现）' : accept ? (ds.kind === 'relation' ? '已建立关系' : ds.kind === 'proposal' ? '已接受修改，记忆生成新版本' : '已生效，进入当前空间知识库') : (ds.kind === 'relation' ? '已拒绝该关系建议' : ds.kind === 'proposal' ? '已拒绝修改，原文保持不变' : '已归档，不进入现行知识'))
      } catch (err) { toast('处理失败：' + err.message, 'error') }
      return
    }
    if (act === 'proposal-decide') {
      try { await api('v3.proposal.decide', { spaceId: D().spaceId, proposalId: id, decision: ds.decision }); await refreshData({ keepDetail: true }); toast(ds.decision === 'accept' ? '已接受修改，目标记忆生成新版本' : '已拒绝修改，原文保持不变') } catch (err) { toast('处理提案失败：' + err.message, 'error') }
      return
    }
    if (act === 'proposal-group') {
      var pids = String(ds.ids || '').split(',').filter(Boolean)
      var okN = 0
      for (var pi = 0; pi < pids.length; pi++) { try { await api('v3.proposal.decide', { spaceId: D().spaceId, proposalId: pids[pi], decision: ds.decision }); okN++ } catch (err) {} }
      await refreshData({ keepDetail: true }); toast('同主题提案：' + (ds.decision === 'accept' ? '接受' : '拒绝') + ' ' + okN + ' 条'); return
    }
    if (act === 'inbox-select-all') { var inboxNow = triageModel().inbox.slice(0, 50).map(function (x) { return x.id }); S.inboxChecked = sameSet(S.inboxChecked || [], inboxNow) ? [] : inboxNow; renderCenter(); return }
    if (act === 'inbox-discard') {
      var iids = (S.inboxChecked || []).slice()
      if (!iids.length) { toast('先勾选要丢弃的收件箱条目'); return }
      openConfirm('丢弃 ' + iids.length + ' 条收件箱内容？', '这些内容会移出收件箱并归档，不会进入现行知识，也不会被召回。归档内容仍可在记忆库的历史归档中查看，不是物理删除。', 'inbox-archive', '', '确认丢弃')
      return
    }
    if (act === 'relation-decide') {
      try { await api('v3.relation.decide', { spaceId: D().spaceId, relationId: id, decision: ds.decision }); await refreshData({ keepDetail: true }); toast(ds.decision === 'confirm' ? '已建立关系' : '已拒绝关系') } catch (err) { toast('处理关系失败：' + err.message, 'error') }
      return
    }
    // learn
    if (act === 'learn-refresh') { await refreshData({ keepDetail: true }); toast('已刷新当前空间的学习数据'); return }
    if (act === 'learn-add-source') { openSourceModal(); return }
    if (act === 'learn-wizard-mode') { S.learnMode = ds.mode || 'standard'; savePrefs(); renderCenter(); return }
    if (act === 'learn-wizard-preview') { var wizEl = document.getElementById('learnWizardRoot'); await previewSource(wizEl ? wizEl.value : '', S.learnMode || 'standard'); return }
    if (act === 'learn-preview-mode') { S.learnMode = ds.mode || 'standard'; savePrefs(); if (PENDING_SOURCE && PENDING_SOURCE.path) { await previewSource(PENDING_SOURCE.path, S.learnMode) } return }
    if (act === 'learn-detect') { await detectLearningChanges(); return }
    if (act === 'learn-tab') { navigate('learn', { sub: ds.sub }); return }
    if (act === 'source-edit') { openSourceModal(ds.key); return }
    if (act === 'source-toggle') {
      try {
        var dlist = (profile().disabledSources || []).slice()
        var idx = dlist.indexOf(ds.key)
        if (idx >= 0) dlist.splice(idx, 1); else dlist.push(ds.key)
        await saveProfilePatch({ disabledSources: dlist })
        await refreshData({ keepDetail: true })
        toast(idx >= 0 ? '来源已启用' : '来源已停用（已有索引不会删除）')
      } catch (err) { toast('切换来源失败：' + err.message, 'error') }
      return
    }
    if (act === 'learn-source-run') { await previewSource(ds.path); return }
    if (act === 'learn-start') { await startLearning(); return }
    if (act === 'job-run') { await jobAction('run', id); return }
    if (act === 'job-pause') { await jobAction('pause', id); return }
    if (act === 'job-cancel') { await jobAction('cancel', id); return }
    if (act === 'job-retry') { await jobAction('retry', id); return }
    if (act === 'maintenance-preview') { openMaintenancePreview(ds.op); return }
    if (act === 'maintenance-apply') { await applyMaintenance(ds.op); return }
    if (act === 'maintenance-undo') { await undoMaintenance(); return }
    if (act === 'recall-search') {
      var rqEl = document.getElementById('recallQuery'); var rq = String(rqEl ? rqEl.value : S.recallQuery || '').trim()
      if (!rq) { toast('先输入要测试的召回任务'); return }
      S.recallQuery = rq
      try { var rr = await api('v3.recall.context', { spaceId: D().spaceId, task: rq, query: rq, record: true }); S.recallResult = rr.result; await refreshData({ keepDetail: true }); toast(rr.result.empty ? '没有足够依据，返回空结果' : '召回 ' + rr.result.items.length + ' 条') } catch (err) { toast('召回失败：' + err.message, 'error') }
      return
    }
    if (act === 'recall-feedback') {
      try { await api('v3.recall.feedback', { spaceId: D().spaceId, entryId: id, signal: ds.signal, query: ds.query || '' }); await refreshData({ keepDetail: true }); toast('已记录反馈：' + ({ useful: '有帮助', unrelated: '不相关', wrong: '记错了', outdated: '已过期', missing: '缺少关键内容' }[ds.signal] || ds.signal)) } catch (err) { toast('记录反馈失败：' + err.message, 'error') }
      return
    }
    // map
    if (act === 'map-mode') {
      var modeDef = MAP_MODES.find(function (m) { return m.id === ds.mode })
      if (!modeDef) return
      S.map.lastByMode = Object.assign({ browse: 'panorama', explore: 'galaxy', analyze: 'impact' }, S.map.lastByMode || {})
      var modeTarget = (S.map.lastByMode[ds.mode] && validSub('map', S.map.lastByMode[ds.mode])) ? S.map.lastByMode[ds.mode] : modeDef.subs[0][0]
      setTimeout(function () { navigate('map', { sub: modeTarget }) }, 0)
      return
    }
    if (act === 'map-tab') {
      S.map.lastByMode = Object.assign({ browse: 'panorama', explore: 'galaxy', analyze: 'impact' }, S.map.lastByMode || {})
      S.map.lastByMode[mapModeOf(ds.sub)] = ds.sub
      var tabSub = ds.sub
      navigate('map', tabSub === 'galaxy' && !S.detailPinned ? { sub: tabSub, detail: null } : { sub: tabSub }); return
    }
    if (act === 'map-ask') { await runMapAsk(ds.q !== undefined ? ds.q : undefined); return }
    if (act === 'map-ask-suggest') { S.map.askQuery = ds.q || ''; await runMapAsk(ds.q || ''); return }
    if (act === 'map-ask-open') { if (!S.map.ask) { toast('还没有分析结果'); return } openDetail('analysis', 'map-ask'); return }
    if (act === 'map-ask-close') {
      S.map.ask = null; S.map.highlightIds = []; savePrefs()
      if (S.detail && S.detail.type === 'analysis') closeDetail(true)
      renderCenter(); renderDetail(); return
    }
    if (act === 'map-ask-focus') { focusMapResult(id, ds.sub); return }
    if (act === 'org-build') {
      try { var ob = await api('v3.organization.build', { spaceId: D().spaceId }); await refreshData({ keepDetail: true }); toast('项目结构已按 ' + ((ob.overview && ob.overview.coverage && ob.overview.coverage.total) || 0) + ' 条现行记忆重建，覆盖率 ' + pct((ob.overview && ob.overview.coverage && ob.overview.coverage.ratio) || 0) + '%') } catch (err) { toast('构建结构失败：' + err.message, 'error') }
      return
    }
    if (act === 'org-accept-all') {
      try { await api('v3.organization.action', { spaceId: D().spaceId, orgAction: 'acceptAll' }); await refreshData({ keepDetail: true }); toast('已批量接受结构建议') } catch (err) { toast('接受结构建议失败：' + err.message, 'error') }
      return
    }
    if (act === 'org-undo') {
      try { var ou = await api('v3.organization.action', { spaceId: D().spaceId, orgAction: 'undoLast' }); await refreshData({ keepDetail: true }); toast(ou.ok === false ? '没有可撤销的自动整理' : '已撤销最近一次自动整理') } catch (err) { toast('撤销整理失败：' + err.message, 'error') }
      return
    }
    if (act === 'org-accept' || act === 'org-lock') {
      var nodeNow = nodeById(id)
      try {
        if (act === 'org-accept') await api('v3.organization.action', { spaceId: D().spaceId, orgAction: 'accept', nodeId: id })
        else await api('v3.organization.action', { spaceId: D().spaceId, orgAction: 'lock', nodeId: id, locked: !(nodeNow && nodeNow.locked) })
        await refreshData({ keepDetail: true }); toast(act === 'org-accept' ? '已确认该结构节点' : ((nodeNow && nodeNow.locked) ? '已解锁结构节点' : '已锁定；后续自动构建不会改动它'))
      } catch (err) { toast('更新结构失败：' + err.message, 'error') }
      return
    }
    if (act === 'org-edit') { openOrgNodeModal(id, ds.orgact || 'rename'); return }
    if (act === 'relation-curate') {
      try { var cr = await api('v3.organization.relation.curate', { spaceId: D().spaceId }); await refreshData({ keepDetail: true }); var cstats = cr.stats || {}; toast('关系整理完成：自动确认 ' + (cstats.autoConfirmed || 0) + ' 条，归并 ' + (cstats.deduped || 0) + ' 条，待人工 ' + ((cr.groups || []).length) + ' 组') } catch (err) { toast('整理关系失败：' + err.message, 'error') }
      return
    }
    if (act === 'relation-group') {
      var gids = String(ds.ids || '').split(',').filter(Boolean)
      try { await api('v3.organization.relation.group', { spaceId: D().spaceId, relationIds: gids, decision: ds.decision, note: '关系建议同主题批量处理' }); await refreshData({ keepDetail: true }); toast(ds.decision === 'confirm' ? '已批量建立 ' + gids.length + ' 条关系' : '已拒绝 ' + gids.length + ' 条关系；无新证据不会重复提示') } catch (err) { toast('批量处理关系失败：' + err.message, 'error') }
      return
    }
    if (act === 'model-change') { openModelChangeModal(id); return }
    if (act === 'system-action') { await runSystemAction(ds.target || id, ds.sysact); return }
    if (act === 'relearn-system') { await startSystemRelearn(ds.target || id); return }
    if (act === 'discovery-run') { await runMapDiscovery(ds.type || 'overview', ds.from || '', ds.to || ''); return }
    if (act === 'map-focus') {
      if (!id) return
      if (S.page !== 'map') { S.map.focusId = id; trailPush(id); savePrefs(); navigate('map', { sub: 'network', detail: nodeById(id) ? { type: 'node', id: id } : entryById(id) ? { type: 'entry', id: id } : null }); return }
      setMapFocus(id); return
    }
    if (act === 'map-open-detail') { openDetail(nodeById(id) ? 'node' : (entryById(id) ? 'entry' : 'collection'), id); return }
    if (act === 'map-link-open') { closeModal(); renderLinkModal(id); return }
    if (act === 'map-link-toggle') {
      var linkEntryId = ds.entry || ''
      var doLink = ds.link === '1'
      if (!id || !linkEntryId) return
      try {
        await api('v3.node.linkMemory', { spaceId: D().spaceId, nodeId: id, entryId: linkEntryId, link: doLink })
        await refreshData({ keepDetail: true })
        renderLinkModal(id)
        toast(doLink ? '已关联「' + trimText(entryTitle(linkEntryId), 24) + '」' : '已取消关联')
      } catch (err) { toast('更新关联失败：' + err.message, 'error') }
      return
    }
    if (act === 'map-locate') { var ms = document.getElementById('mapSearch'); if (ms) S.map.search = ms.value; locateMapSearch(); return }
    if (act === 'map-clear-focus') { S.map.focusId = ''; S.map.trail = []; savePrefs(); renderTopbar(); renderNav(); renderCenter(); renderDetail(); return }
    if (act === 'map-zoom') {
      if (ds.dir === 'reset') { S.map.zoom = 1; S.map.panX = 0; S.map.panY = 0 }
      else if (ds.dir === 'in') S.map.zoom = Math.min(2.6, (Number(S.map.zoom) || 1) + 0.15)
      else S.map.zoom = Math.max(0.5, (Number(S.map.zoom) || 1) - 0.15)
      savePrefs(); renderCenter(); return
    }
    if (act === 'map-tab-here') { S.map.focusId = id; trailPush(id); savePrefs(); navigate('map', { sub: 'impact', detail: nodeById(id) ? { type: 'node', id: id } : { type: 'entry', id: id } }); return }
    if (act === 'map-up') { mapUp(); return }
    if (act === 'save-view') {
      openModal(modalTitle('保存当前视图', '保存视图类型、焦点对象、缩放/平移和关系显示偏好，只属于当前空间。') + '<form data-form="save-view"><div class="field"><label>视图名称</label><input class="input" name="name" required placeholder="例如：示例港 关系网络"><div class="rowSub mt8">当前：' + esc((MAP_TABS.find(function (t) { return t[0] === S.sub }) || ['', S.sub])[1]) + (S.map.focusId ? ' · 聚焦 ' + esc(trimText(mapTitle(S.map.focusId), 24)) : ' · 未聚焦对象') + ' · 缩放 ' + Math.round((Number(S.map.zoom) || 1) * 100) + '%</div></div>' + modalActions('取消', '保存视图') + '</form>', 'saveView')
      return
    }
    // modules & profile
    if (act === 'module-add') { openCustomModal(null, true); return }
    if (act === 'module-edit-custom') { openCustomModal(id, true); return }
    if (act === 'module-reset') { try { await saveProfilePatch({ moduleOrder: [] }); renderModulesModal(); toast('已恢复默认模块顺序') } catch (err) { toast(err.message, 'error') } return }
    if (act === 'module-move') {
      var mods = brainModules().map(function (m) { return m.id })
      var mi = mods.indexOf(id), to = ds.dir === 'up' ? mi - 1 : mi + 1
      if (mi < 0 || to < 0 || to >= mods.length) return
      var tmp = mods[mi]; mods[mi] = mods[to]; mods[to] = tmp
      try { await saveProfilePatch({ moduleOrder: mods }); renderModulesModal() } catch (err) { toast(err.message, 'error') } return
    }
    if (act === 'module-pin') {
      var curPinned = brainModules().filter(function (m) { return m.pinned }).map(function (m) { return m.id })
      var isP = curPinned.indexOf(id) >= 0
      curPinned = isP ? curPinned.filter(function (x) { return x !== id }) : curPinned.concat([id])
      var customList = customModules().map(function (m) { return Object.assign({}, m, { pinned: curPinned.indexOf(m.id) >= 0 }) })
      try { await saveProfilePatch({ pinnedModules: curPinned, modules: customList }); renderModulesModal() } catch (err) { toast(err.message, 'error') } return
    }
    if (act === 'module-remove') {
      var remain = customModules().filter(function (m) { return m.id !== id })
      try { await saveProfilePatch({ modules: remain, moduleOrder: (profile().moduleOrder || []).filter(function (x) { return x !== id }), pinnedModules: (profile().pinnedModules || []).filter(function (x) { return x !== id }) }); renderModulesModal(); toast('已移除自定义模块') } catch (err) { toast(err.message, 'error') } return
    }
    if (act === 'model-edit') { openModelModal(id); return }
    if (act === 'model-verify') { try { await api('v3.brain.save', { spaceId: D().spaceId, modelId: id, patch: { verified: true, reason: '人工验证为当前' } }); await refreshData({ keepDetail: true }); toast('已标记为人工验证') } catch (err) { toast('验证失败：' + err.message, 'error') } return }
    if (act === 'model-lock') { var lm = modelById(id); try { await api('v3.brain.save', { spaceId: D().spaceId, modelId: id, patch: { locked: !(lm && lm.locked), reason: (lm && lm.locked) ? '解锁项目认知' : '锁定人工版本' } }); await refreshData({ keepDetail: true }); toast(lm && lm.locked ? '已解锁' : '已锁定；重新生成不会覆盖这个版本') } catch (err) { toast('锁定失败：' + err.message, 'error') } return }
    if (act === 'model-export') { try { var ex = await api('v3.brain.export', { spaceId: D().spaceId, modelId: id }); await doCopy(ex.markdown || '', '认知 Markdown 已复制') } catch (err) { toast('导出失败：' + err.message, 'error') } return }
    if (act === 'custom-edit') { openCustomModal(id, false); return }
    // detail
    if (act === 'detail-back') { if ((S.detailHist || []).length) { S.detail = S.detailHist.pop(); S.detailOpen = true; savePrefs(); renderDetail(); if (S.page === 'detail') renderCenter() } return }
    if (act === 'detail-pin') { S.detailPinned = !S.detailPinned; savePrefs(); renderDetail(); toast(S.detailPinned ? '详情已固定；切换主页面时保持打开' : '已取消固定详情'); return }
    if (act === 'detail-copy') { var txt = detailPlainText(S.detail); if (txt) await doCopy(txt, '详情已复制'); return }
    if (act === 'detail-expand') { if (S.detail) navigate('detail'); return }
    if (act === 'detail-collapse') { if (S.hi > 0) goHistory(-1); else navigate('brain'); return }
    if (act === 'detail-close') { closeDetail(); if (S.page === 'detail') navigate('brain'); return }
    if (act === 'locate-map-detail') { if (S.detail) locateInMap(S.detail.id); return }
    if (act === 'locate-map-entry') { locateInMap(id); return }
    // settings & misc
    if (act === 'toggle-auto-memory') { await toggleAutoMemory(); return }
    if (act === 'export-space') {
      var d = D()
      var snap = { kind: 'zhiwei-workbench-space-export', version: '3.1.0', exportedAt: new Date().toISOString(), spaceId: d.spaceId, space: d.space, profile: d.profile, state: d.state, models: d.models, workStates: d.workStates, documents: d.documents, jobs: d.jobs }
      download('zhiwei-space-' + d.spaceId + '-' + fmtDay(new Date().toISOString()) + '.json', JSON.stringify(snap, null, 2)); toast('已导出当前空间快照'); return
    }
    if (act === 'open-legacy') { closeModal(); try { window.parent.postMessage({ type: 'zhiwei-open-legacy' }, '*') } catch (err) {} toast('已请求打开经典界面；若你是独立窗口预览，请在 DSH 插件内使用该入口'); return }
    if (act === 'open-workbench-window') { window.open('/design-memory/workbench', '_blank', 'noopener'); return }
    if (act === 'reset-workspace') { openConfirm('重置当前空间的浏览现场？', '会清除这个空间的页面位置、筛选条件、选中对象、地图缩放、面板宽度和已保存视图等本地 UI 状态；知识、集合、学习任务与工作进度完全不受影响。', 'reset-workspace', '', '重置浏览现场'); return }
    if (act === 'clear-recent') { S.recentPages = []; savePrefs(); renderNav(); renderCenter(); toast('已清空页面访问记录'); return }
    if (act === 'modal-close') { closeModal(); return }
    if (act === 'modal-copy') { await doCopy(S.modalText || '', '已复制全文'); return }
    if (act === 'palette-run') { await runPaletteIndex(Number(ds.index)); return }
    if (act === 'confirm-ok') { await handleConfirm(ds.kind, id); return }
    if (act === 'retry-boot') { document.getElementById('app').classList.remove('loading'); await loadSpace(null, { clearHistory: true }); return }
    if (act === 'recall-simulate') { return }
  }
  async function handleConfirm(kind, id) {
    try {
      if (kind === 'entry-delete') {
        await api('v3.entry.delete', { spaceId: D().spaceId, id: id })
        if (S.detail && S.detail.type === 'entry' && S.detail.id === id) closeDetail(true)
        closeModal(); await refreshData({ keepDetail: true }); toast('记忆已删除')
      } else if (kind === 'lib-bulk-delete') {
        var ids = (S.checked || []).slice()
        if (ids.length) await api('v3.entry.bulk', { spaceId: D().spaceId, ids: ids, op: 'delete' })
        S.checked = []; closeModal(); await refreshData({ keepDetail: true }); toast('已删除 ' + ids.length + ' 条记忆')
      } else if (kind === 'inbox-archive') {
        var iids = (S.inboxChecked || []).slice()
        if (iids.length) await api('v3.entry.bulk', { spaceId: D().spaceId, ids: iids, op: 'status', value: 'archived' })
        S.inboxChecked = []; closeModal(); await refreshData({ keepDetail: true }); toast('已丢弃 ' + iids.length + ' 条收件箱内容（归档保留）')
      } else if (kind === 'collection-delete') {
        await api('v3.collection.delete', { spaceId: D().spaceId, collectionId: id })
        await refreshData({ keepDetail: true }); renderCollectionsModal(); toast('集合已删除，集合内记忆仍然保留')
      } else if (kind === 'reset-workspace') {
        var sid = D().spaceId
        try { localStorage.removeItem(LS_PREFS + sid); localStorage.removeItem(LS_VIEWS + sid) } catch (e) {}
        closeModal(); await loadSpace(sid, { clearHistory: true }); toast('浏览现场已重置')
      }
    } catch (err) { toast('操作失败：' + err.message, 'error'); closeModal() }
  }

  // ---------------------------------------------------------------- form submissions
  function resolveMemoryTokens(text) {
    var out = []
    parseList(text).forEach(function (token) {
      if (entryById(token)) { out.push(token); return }
      var hit = entries().find(function (e) { return String(e.title || '') === token }) || entries().find(function (e) { return String(e.title || '').toLowerCase().indexOf(token.toLowerCase()) >= 0 })
      if (hit) out.push(hit.id)
    })
    return uniq(out)
  }
  async function handleSubmit(form, name) {
    var fd = {}
    var formData = new FormData(form)
    formData.forEach(function (v, k) { if (k === 'memberIds' || k === 'entryIds') { if (!fd[k]) fd[k] = []; fd[k].push(v) } else fd[k] = v })
    if (name === 'overview') {
      await saveProfilePatch({ positioning: fd.positioning || '', intro: fd.intro || '', stage: fd.stage || '', owner: fd.owner || '', version: fd.version || '', overviewPinned: Boolean(fd.overviewPinned) })
      closeModal(); await refreshData({ keepDetail: true }); toast('项目概览已保存')
      return
    }
    if (name === 'entry') {
      var payload = { spaceId: D().spaceId, title: fd.title, brief: fd.brief || '', content: fd.content || '', deep: fd.deep || '', type: fd.type, status: fd.status, protectionLevel: fd.protectionLevel, domains: parseList(fd.domains), tags: parseList(fd.tags), confidence: Math.max(0, Math.min(100, Number(fd.confidence) || 0)) / 100, importance: Math.max(0, Math.min(100, Number(fd.importance) || 0)) / 100, note: fd.id ? '工作台编辑' : '工作台新建' }
      if (fd.id) payload.id = fd.id
      var saved = await api('v3.entry.save', payload)
      closeModal()
      await refreshData({ keepDetail: true })
      openDetail('entry', saved.entry.id)
      toast(fd.id ? '记忆已更新并生成新版本' : '记忆已创建')
      return
    }
    if (name === 'work') {
      var id = fd.id || ''
      var existing = id ? workById(id) : null
      var matched = null
      if (!existing) { matched = works().find(function (w) { return String(w.title || '').trim().toLowerCase() === String(fd.title || '').trim().toLowerCase() }) || null }
      var merge = !existing && Boolean(matched)
      var targetId = existing ? existing.id : (matched ? matched.id : uid('work'))
      var sessions = parseList(fd.sessionIds)
      var state = { id: targetId, title: fd.title, system: fd.system || '', goal: fd.goal || '', stage: fd.stage || '', status: fd.status || 'open', currentTasks: parseList(fd.currentTasks), lastCompleted: parseList(fd.lastCompleted), nextSteps: parseList(fd.nextSteps), confirmedConclusions: parseList(fd.confirmedConclusions), openQuestions: parseList(fd.openQuestions), relatedFiles: parseList(fd.relatedFiles), linkedMemoryIds: resolveMemoryTokens(fd.linkedMemoryIds), sessionIds: existing && !merge ? sessions : (merge ? uniq([].concat(existing.sessionIds || [], sessions)) : sessions), sessionId: (sessions && sessions[0]) || '', updatedAt: new Date().toISOString(), merge: merge }
      var ws = await api('v3.work.save', { spaceId: D().spaceId, state: state, reason: '工作台：编辑工作' })
      var wid = ws.state.id
      closeModal(); S.workFilter = 'all'; await refreshData({ keepDetail: true }); navigate('work', { detail: { type: 'work', id: wid } })
      toast(merge ? '已识别同主题工作，合并到已有记录并合并会话' : existing ? '工作已保存' : '工作已创建')
      return
    }
    if (name === 'source') {
      var custom = (profile().sources || []).slice()
      var path2 = String(fd.path || '').trim()
      if (!path2) throw new Error('请填写目录绝对路径')
      var found = fd.key ? custom.findIndex(function (s) { return s.key === fd.key }) : custom.findIndex(function (s) { return s.path === path2 })
      var src = { id: 'src_' + Math.abs(hashNum(path2 + fd.label) * 1e9 | 0).toString(36), key: '', path: path2, label: fd.label || String(path2).split(/[\\/]/).filter(Boolean).slice(-1)[0], strategy: fd.strategy || '本地解析（零模型调用）', excludes: fd.excludes || '', isRoot: false }
      src.key = 'src:' + src.id
      if (found >= 0) { src.id = custom[found].id || src.id; src.key = custom[found].key || ('src:' + src.id) } else custom.push(src)
      // 如果路径已经是项目根目录，不重复登记为附加来源
      var rootHit = effectiveSources().some(function (s) { return s.isRoot && String(s.path).toLowerCase() === path2.toLowerCase() })
      if (!rootHit) await saveProfilePatch({ sources: custom })
      closeModal(); await refreshData({ keepDetail: true })
      await previewSource(path2)
      return
    }
    if (name === 'model') {
      await api('v3.brain.save', { spaceId: D().spaceId, modelId: fd.id, patch: { question: fd.question, answer: fd.answer || '', locked: Boolean(fd.locked), reason: '工作台人工编辑' } })
      closeModal(); await refreshData({ keepDetail: true }); toast('认知已保存，生成新版本')
      return
    }
    if (name === 'custom') {
      var mods = customModules().slice()
      var now = new Date().toISOString()
      var cid = fd.id || uid('cm')
      var existingIdx = mods.findIndex(function (m) { return m.id === cid })
      var item = { id: cid, title: String(fd.title || '').trim().slice(0, 80), answer: fd.answer || '', pinned: Boolean(fd.pinned), updatedAt: now }
      if (existingIdx >= 0) mods[existingIdx] = Object.assign({}, mods[existingIdx], item); else mods.push(item)
      var patch = { modules: mods }
      if (item.pinned) { var pp = (profile().pinnedModules || []).slice(); if (pp.indexOf(cid) < 0) pp.push(cid); patch.pinnedModules = pp } else if ((profile().pinnedModules || []).indexOf(cid) >= 0) { patch.pinnedModules = (profile().pinnedModules || []).filter(function (x) { return x !== cid }) }
      await saveProfilePatch(patch)
      closeModal(); await refreshData({ keepDetail: true })
      if (fd.fromModules === '1') renderModulesModal(); else openDetail('custom', cid)
      toast('自定义认知模块已保存')
      return
    }
    if (name === 'save-view') {
      var vname = String(fd.name || '').trim().slice(0, 60)
      if (!vname) throw new Error('请填写视图名称')
      S.savedViews = (savedViews() || []).concat([{ id: uid('view'), name: vname, sub: S.sub, focusId: S.map.focusId || '', zoom: Number(S.map.zoom) || 1, panX: Number(S.map.panX) || 0, panY: Number(S.map.panY) || 0, showSuggested: Boolean(S.map.showSuggested), createdAt: new Date().toISOString() }])
      persistViews(); savePrefs(); closeModal(); renderCenter(); toast('已保存视图「' + vname + '」')
      return
    }
    if (name === 'collection-new') {
      await api('v3.collection.save', { spaceId: D().spaceId, name: fd.name, description: fd.description || '' })
      closeModal(); await refreshData({ keepDetail: true }); renderCollectionsModal(); toast('集合已创建')
      return
    }
    if (name === 'collection-edit') {
      await api('v3.collection.save', { spaceId: D().spaceId, id: fd.id, name: fd.name, description: fd.description || '', memberIds: fd.memberIds || [] })
      closeModal(); await refreshData({ keepDetail: true }); toast('集合与成员已保存')
      return
    }
    if (name === 'org-rename' || name === 'org-move' || name === 'org-merge' || name === 'org-split') {
      var orgAction = name === 'org-rename' ? 'rename' : name === 'org-move' ? 'move' : name === 'org-merge' ? 'merge' : 'split'
      var orgPayload = { spaceId: D().spaceId, orgAction: orgAction, nodeId: fd.nodeId }
      if (orgAction === 'rename') orgPayload.title = String(fd.title || '').trim()
      if (orgAction === 'move') orgPayload.parentNodeId = fd.parentNodeId || ''
      if (orgAction === 'merge') orgPayload.targetNodeId = fd.targetNodeId || ''
      if (orgAction === 'split') { orgPayload.title = String(fd.title || '').trim(); orgPayload.entryIds = Array.isArray(fd.entryIds) ? fd.entryIds : (fd.entryIds ? [fd.entryIds] : []) }
      await api('v3.organization.action', orgPayload)
      closeModal(); await refreshData({ keepDetail: true }); toast('结构已更新，并记录了可撤销的整理历史')
      return
    }
    if (name === 'space-new') {
      var roots = parseList(fd.roots)
      var created = await api('v3.space.create', { name: fd.name, kind: fd.kind || 'project', color: fd.color || 'blue', roots: roots, description: '' })
      var newId = created.space && created.space.id
      if (!newId) throw new Error('创建空间失败')
      if (fd.icon || fd.description) await api('v3.space.profile.save', { spaceId: newId, profile: { icon: fd.icon || '', positioning: fd.description || '' } })
      await api('v3.space.select', { spaceId: newId })
      closeModal(); await loadSpace(newId, { clearHistory: true }); toast('已创建并进入「' + fd.name + '」')
      return
    }
    if (name === 'space-settings') {
      await api('v3.space.update', { spaceId: D().spaceId, patch: { name: fd.name, color: fd.color, description: fd.description || '', roots: parseList(fd.roots) } })
      await saveProfilePatch({ icon: fd.icon || '', positioning: fd.positioning || '' })
      await refreshData({ keepDetail: true }); toast('空间设置已保存')
      return
    }
  }
  function handleChange(e) {
    var el = e.target
    if (!el) return
    var id = el.id || ''
    if (id === 'importFile') { readImportFile(el); return }
    if (el.dataset && el.dataset.libCheck !== undefined) {
      var eid = el.dataset.libCheck
      S.checked = S.checked || []
      if (el.checked) { if (S.checked.indexOf(eid) < 0) S.checked.push(eid) } else S.checked = S.checked.filter(function (x) { return x !== eid })
      var y = document.getElementById('center').scrollTop
      renderCenter(); requestAnimationFrame(function () { var c = document.getElementById('center'); if (c) c.scrollTop = y })
      return
    }
    if (el.dataset && el.dataset.inboxCheck !== undefined) {
      var iid = el.dataset.inboxCheck
      S.inboxChecked = S.inboxChecked || []
      if (el.checked) { if (S.inboxChecked.indexOf(iid) < 0) S.inboxChecked.push(iid) } else S.inboxChecked = S.inboxChecked.filter(function (x) { return x !== iid })
      var y2 = document.getElementById('center').scrollTop
      renderCenter(); requestAnimationFrame(function () { var c = document.getElementById('center'); if (c) c.scrollTop = y2 })
      return
    }
    if (id === 'mapSuggestedToggle') { S.map.showSuggested = Boolean(el.checked); savePrefs(); renderCenter(); return }
    if (id === 'discoveryRange') { S.map.discoveryRange = el.value || '30'; savePrefs(); if (S.map.discovery && S.map.discovery.type === 'hotspots') { void runMapDiscovery('hotspots') } return }
    if (id === 'autoLearnToggle') {
      saveProfilePatch({ autoLearn: Boolean(el.checked) }).then(function () { refreshData({ keepDetail: true }); toast(el.checked ? '已开启自动学习' : '已暂停自动学习') }).catch(function (err) { toast('保存失败：' + err.message, 'error') })
      return
    }
    var f = S.filters || {}
    if (id === 'libSort') { S.libSort = el.value; savePrefs(); renderCenter(); return }
    if (id === 'libStatus') { f.status = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libType') { f.type = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libDomain') { f.domain = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libCollection') { f.collection = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libProtection') { f.protection = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libSource') { f.source = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libTag') { f.tag = el.value; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'libMinConf') { f.minConfidence = Number(el.value) || 0; S.checked = []; savePrefs(); renderCenter(); return }
    if (id === 'docDate') { S.docDate = el.value; renderCenter(); return }
    if (id === 'docSource') { S.docSource = el.value; renderCenter(); return }
    if (id === 'mapSaved') {
      var idx = Number(el.value)
      if (el.value === '' || isNaN(idx)) return
      var v = savedViews()[idx]
      if (!v) return
      S.map.focusId = v.focusId && mapObject(v.focusId) ? v.focusId : ''
      if (S.map.focusId) trailPush(S.map.focusId)
      S.map.zoom = Number(v.zoom) || 1; S.map.panX = Number(v.panX) || 0; S.map.panY = Number(v.panY) || 0; S.map.showSuggested = Boolean(v.showSuggested)
      savePrefs()
      navigate('map', { sub: v.sub, detail: S.map.focusId ? { type: nodeById(S.map.focusId) ? 'node' : 'entry', id: S.map.focusId } : null })
      toast('已恢复视图「' + v.name + '」')
    }
  }
  function handleInput(e) {
    var el = e.target
    if (!el) return
    var id = el.id || ''
    if (id === 'paletteInput') { PALETTE.active = 0; renderPalette(el.value); return }
    if (id === 'linkSearch') { if (S.linkPicker) S.linkPicker.query = el.value; applyLinkFilter(el.value); return }
    if (id === 'libSearch') { S.libQuery = el.value; S.checked = []; savePrefs(); rerenderCenterKeepFocus(); return }
    if (id === 'workSearch') { S.workQuery = el.value; savePrefs(); rerenderCenterKeepFocus(); return }
    if (id === 'mapSearch') { S.map.search = el.value; return }
    if (id === 'docQuery') { S.docQuery = el.value; savePrefs(); rerenderCenterKeepFocus(); return }
    if (id === 'recallQuery') { S.recallQuery = el.value; return }
  }
  async function readImportFile(input) {
    var file = input.files && input.files[0]
    if (!file) return
    try {
      var text = await file.text()
      var parsed = JSON.parse(text)
      var list = Array.isArray(parsed) ? parsed : Array.isArray(parsed.entries) ? parsed.entries : (parsed.state && Array.isArray(parsed.state.entries) ? parsed.state.entries : (Array.isArray(parsed.entries) ? parsed.entries : []))
      list = list.filter(function (e) { return e && typeof e === 'object' && String(e.title || '').trim() })
      if (!list.length) { toast('文件里没有找到可导入的 entries', 'error'); return }
      openImportModal(file.name, list.slice(0, 500))
      if (list.length > 500) toast('文件较大，本次只导入前 500 条')
    } catch (err) { toast('读取导入文件失败：' + err.message, 'error') } finally { input.value = '' }
  }

  // ---------------------------------------------------------------- listeners
  function isTyping(e) {
    var t = e.target
    if (!t) return false
    var tag = String(t.tagName || '').toLowerCase()
    return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable
  }
  function bindStatic() {
    var center = document.getElementById('center')
    if (center) center.addEventListener('scroll', function () { if (S.data && S.page) S.scrollByPage[S.page] = center.scrollTop }, { passive: true })
    var navToggle = document.getElementById('navToggle')
    navToggle.addEventListener('click', function () { S.navCollapsed = !S.navCollapsed; savePrefs(); updateChrome(); renderCenter() })
    var focusBtn = document.getElementById('focusBtn')
    focusBtn.addEventListener('click', function () { S.focus = !S.focus; savePrefs(); updateChrome(); renderCenter() })
    document.getElementById('searchTrigger').addEventListener('click', function () { toggleSpacePop(false); openPalette() })
    document.getElementById('spaceChip').addEventListener('click', function (e) { e.stopPropagation(); toggleSpacePop(undefined, { trigger: 'spaceChip' }) })
    document.getElementById('backBtn').addEventListener('click', function () { goHistory(-1) })
    document.getElementById('forwardBtn').addEventListener('click', function () { goHistory(1) })
    var pi = document.getElementById('paletteInput')
    pi.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); movePalette(1) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); movePalette(-1) }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); runPaletteIndex(PALETTE.active) }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(true) }
    })
    document.getElementById('importFile').addEventListener('change', function (e) { readImportFile(e.target) })
    document.addEventListener('click', async function (e) {
      var t = e.target
      if (!t || !t.closest) return
      var pop = document.getElementById('spacePop')
      if (pop && !pop.hidden && !t.closest('#spacePop') && !t.closest('#spaceCard') && !t.closest('#spaceChip')) toggleSpacePop(false)
      var pw = document.getElementById('paletteWrap')
      if (pw && !pw.hidden && t === pw) { closePalette(true); return }
      var mw = document.getElementById('modalWrap')
      if (mw && !mw.hidden && t === mw) { closeModal(); return }
      var el = t.closest('[data-act]')
      var act = el && el.dataset ? el.dataset.act : ''
      // 未固定的详情面板：点击面板外任意空白/非详情入口区域即关闭，不必去找小 ×。
      if (S.data && S.page !== 'detail' && S.detailOpen && !S.detailPinned) {
        var insideDetail = t.closest('#detail') || t.closest('#detailResize')
        var inOverlay = t.closest('#modalWrap') || t.closest('#paletteWrap') || t.closest('#spacePop')
        var mapDragRecent = S._mapDraggedAt && (Date.now() - S._mapDraggedAt < 250) && t.closest('#mapSvg')
        var keepDetailActs = ['open-entry', 'open-node', 'open-relation', 'open-work', 'open-doc', 'open-job', 'open-model', 'open-collection', 'open-detail-record', 'map-focus', 'map-open-detail', 'map-tab-here', 'locate-map-entry', 'locate-map-detail', 'triage-detail', 'continue-work']
        if (!insideDetail && !inOverlay && !mapDragRecent && !t.closest('[data-z=detail],[data-z=network]') && keepDetailActs.indexOf(act) < 0) closeDetail()
      }
      if (!el || el.disabled) return
      try { await handleClick(el, el.dataset.act, e) } catch (err) { toast('操作失败：' + (err && err.message ? err.message : err), 'error'); if (window.console) console.error(err) }
    })
    document.addEventListener('submit', async function (e) {
      var form = e.target && e.target.closest ? e.target.closest('form[data-form]') : null
      if (!form) return
      e.preventDefault()
      var name = form.dataset.form
      var btn = form.querySelector('button[type=submit]')
      if (btn) btn.disabled = true
      try { await handleSubmit(form, name) } catch (err) { toast('保存失败：' + (err && err.message ? err.message : err), 'error'); if (window.console) console.error(err) } finally { if (btn) btn.disabled = false }
    })
    document.addEventListener('change', handleChange)
    document.addEventListener('input', handleInput)
    document.addEventListener('keydown', function (e) {
      var key = String(e.key || '')
      if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'k') { e.preventDefault(); toggleSpacePop(false); openPalette(); return }
      if (key === 'Escape') {
        var mw = document.getElementById('modalWrap')
        if (mw && !mw.hidden) { closeModal(); return }
        if (PALETTE.open) { closePalette(true); return }
        var pop = document.getElementById('spacePop'); if (pop && !pop.hidden) { toggleSpacePop(false, { restoreFocus: true }); return }
        if (galaxyView && S.detailOpen && !S.detailPinned) { closeDetail(); e.preventDefault(); return }
        if (galaxyView && galaxyView.back()) { e.preventDefault(); return }
        if (S.data && S.focus) { S.focus = false; savePrefs(); updateChrome(); renderCenter(); return }
        return
      }
      if (e.altKey && key === 'ArrowLeft') { e.preventDefault(); goHistory(-1); return }
      if (e.altKey && key === 'ArrowRight') { e.preventDefault(); goHistory(1); return }
      if (key === '?' && !isTyping(e)) { e.preventDefault(); openShortcutsModal() }
    })
    window.addEventListener('beforeunload', function () { savePrefs() })
    window.addEventListener('resize', function () { positionSpacePop() })
    var resizing = false
    var resizer = document.getElementById('detailResize')
    resizer.addEventListener('pointerdown', function (e) { resizing = true; try { resizer.setPointerCapture(e.pointerId) } catch (err) {} e.preventDefault() })
    document.addEventListener('pointermove', function (e) {
      if (!resizing) return
      var w = Math.max(280, Math.min(620, window.innerWidth - e.clientX))
      S.detailW = w
      document.getElementById('app').style.setProperty('--detailW', w + 'px')
    })
    document.addEventListener('pointerup', function () { if (resizing) { resizing = false; savePrefs() } })
    var drag = null
    document.addEventListener('pointerdown', function (e) {
      var t = e.target
      if (!t || !t.closest) return
      var svg = t.closest('#mapSvg')
      if (!svg || S.sub !== 'network') return
      if (t.closest('[data-act]')) return
      drag = { svg: svg, x: e.clientX, y: e.clientY, panX: Number(S.map.panX) || 0, panY: Number(S.map.panY) || 0, moved: false }
      e.preventDefault()
    })
    document.addEventListener('pointermove', function (e) {
      if (!drag) return
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) drag.moved = true
      var svg = drag.svg
      var rect = svg.getBoundingClientRect()
      var kx = 920 / Math.max(1, rect.width), ky = 620 / Math.max(1, rect.height)
      S.map.panX = Math.max(-1400, Math.min(1400, drag.panX + (e.clientX - drag.x) * kx))
      S.map.panY = Math.max(-1000, Math.min(1000, drag.panY + (e.clientY - drag.y) * ky))
      var vp = document.getElementById('mapViewport')
      if (vp) vp.setAttribute('transform', 'translate(' + S.map.panX + ' ' + S.map.panY + ') scale(' + (Number(S.map.zoom) || 1) + ')')
    })
    document.addEventListener('pointerup', function () { if (drag) { if (drag.moved) S._mapDraggedAt = Date.now(); drag = null; savePrefs() } })
    document.addEventListener('wheel', function (e) {
      var t = e.target
      if (!t || !t.closest) return
      var svg = t.closest('#mapSvg')
      if (!svg || S.sub !== 'network') return
      e.preventDefault()
      S.map.zoom = Math.max(0.5, Math.min(2.6, (Number(S.map.zoom) || 1) + (e.deltaY < 0 ? 0.12 : -0.12)))
      var vp = document.getElementById('mapViewport')
      if (vp) vp.setAttribute('transform', 'translate(' + (Number(S.map.panX) || 0) + ' ' + (Number(S.map.panY) || 0) + ') scale(' + S.map.zoom + ')')
      savePrefs()
    }, { passive: false })
  }

  async function boot() {
    bindStatic()
    try {
      await loadSpace(null, { initial: true })
    } catch (err) {
      var app = document.getElementById('app')
      app.classList.remove('loading')
      document.getElementById('center').innerHTML = '<div class="card" style="max-width:620px;margin:40px auto"><h2>工作台无法打开当前空间</h2><div class="notice warn mt12">' + esc(err && err.message ? err.message : String(err)) + '</div><div class="row mt12"><button class="btn primary" data-act="retry-boot">重试</button></div><div class="faint small mt8">如果这是旧版 DSH 或尚未启用 v3，请在设置中打开经典界面。本页面不会回退读取其他项目的数据。</div></div>'
      if (window.console) console.error(err)
    }
  }
  // 供自动化验收读取只读状态；不暴露写入 API。
  window.__ZHIWEI_WB__ = { state: function () { return S }, version: '3.0.0' }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
