// 知微 3.1：跨会话短期工作状态。只保留任务上下文，不把流水无限灌进长期知识。
// 同一任务在多会话推进时按 taskKey / 标题相似度自动合并；没有明确目标的普通问答不建任务。
import { createHash } from 'node:crypto'
import { tokenize, keywordCoverage } from './text.js'
import { filterProjectTurns } from './passive.js'

export const WORK_STATUSES = ['open', 'waiting', 'verify', 'done', 'paused', 'abandoned']
export const WORK_STATUS_LABEL = { open: '进行中', waiting: '待继续', verify: '待验证', done: '已完成', paused: '已暂停', abandoned: '已放弃' }
const STATUS_ALIAS = {
  open: 'open', active: 'open', in_progress: 'open', 'in-progress': 'open', doing: 'open', 进行中: 'open',
  waiting: 'waiting', pending: 'waiting', todo: 'waiting', 'to-do': 'waiting', 待继续: 'waiting',
  verify: 'verify', verifying: 'verify', validating: 'verify', 待验证: 'verify',
  done: 'done', completed: 'done', complete: 'done', finished: 'done', 已完成: 'done',
  paused: 'paused', pause: 'paused', 已暂停: 'paused',
  abandoned: 'abandoned', abandon: 'abandoned', cancelled: 'abandoned', canceled: 'abandoned', dropped: 'abandoned', 已放弃: 'abandoned'
}
const CLOSE_WINDOW_MS = 6 * 60 * 60 * 1000

function nowIso() {
  return new Date().toISOString()
}

function normalizeArray(value, max = 30) {
  if (!Array.isArray(value)) return []
  return value.slice(0, max).map((item) => typeof item === 'string' ? item.slice(0, 1000) : item).filter(Boolean)
}

function uniqNormalized(values, max = 30) {
  const out = []
  const seen = new Set()
  for (const item of normalizeArray(values, max * 2)) {
    const key = typeof item === 'string' ? item.replace(/\s+/g, ' ').trim() : JSON.stringify(item)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(typeof item === 'string' ? key : item)
    if (out.length >= max) break
  }
  return out
}

export function canonicalWorkStatus(value, fallback = 'open') {
  const raw = String(value == null ? '' : value).trim().toLowerCase()
  return STATUS_ALIAS[raw] || STATUS_ALIAS[String(value || '').trim()] || STATUS_ALIAS[fallback] || 'open'
}

function normalizeTitle(value) {
  return String(value || '').toLowerCase().replace(/[\s，。！？!?、；;：:（）()【】\[\]"'“”‘’·\-—_/\\]+/g, '')
}

function normalizeState(raw) {
  if (!raw) return null
  return { ...raw, status: canonicalWorkStatus(raw.status, 'open') }
}

function stableTaskKey(title) {
  const normalized = normalizeTitle(title)
  return 'task:' + createHash('sha1').update(normalized || 'current').digest('hex').slice(0, 12)
}

function meaningfulTerms(value) {
  return tokenize(value).filter((t) => t && t.length >= 2 && !/^[0-9]+$/.test(t) && !/^第[一二三四五六七八九十0-9]+/.test(t))
}

function titleSimilarity(a, b) {
  const na = normalizeTitle(a)
  const nb = normalizeTitle(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  if (Math.min(na.length, nb.length) >= 3 && (na.includes(nb) || nb.includes(na))) return 0.9
  const ta = new Set(meaningfulTerms(a))
  const tb = new Set(meaningfulTerms(b))
  if (!ta.size || !tb.size) return 0
  let common = 0
  for (const t of ta) if (tb.has(t)) common += 1
  const dice = (2 * common) / (ta.size + tb.size)
  return Math.max(dice, Math.min(0.8, keywordCoverage(a, b)))
}

function stateHaystack(state) {
  return [state.title, state.goal, state.system, state.stage, state.currentTasks, state.lastCompleted, state.confirmedConclusions, state.openQuestions, state.nextSteps, state.relatedFiles, state.keyDecisions].flat(5).filter(Boolean).join('\n')
}

export function findMatchingWorkState(store, spaceId, hint) {
  const db = store.spaceDb(spaceId)
  const h = typeof hint === 'string' ? { title: hint } : (hint || {})
  const wantedTitle = String(h.title || h.name || h.currentTask || h.query || '').trim()
  const wantedKey = String(h.taskKey || '').trim()
  const wantedSystem = String(h.system || '').trim()
  let best = null
  let bestScore = 0
  for (const raw of db.listWorkStates()) {
    const state = normalizeState(raw)
    if (!state || ['done', 'abandoned'].includes(state.status)) continue
    let score = 0
    if (wantedKey && wantedKey !== 'current' && state.taskKey && wantedKey === state.taskKey) score = 1
    if (wantedTitle) score = Math.max(score, titleSimilarity(wantedTitle, state.title))
    if (wantedSystem && state.system && normalizeTitle(wantedSystem) === normalizeTitle(state.system)) score = Math.max(score, 0.72)
    if (h.id && state.id === h.id) score = 1
    if (score > bestScore) { best = state; bestScore = score }
  }
  return best && bestScore >= 0.62 ? best : null
}

export function saveWorkState(store, spaceId, input = {}, { reason = '' } = {}) {
  const db = store.spaceDb(spaceId)
  const rawNow = input.updatedAt instanceof Date ? input.updatedAt.toISOString() : input.updatedAt
  const now = rawNow || nowIso()
  const requestedId = input.id ? String(input.id) : ''
  let existing = requestedId ? normalizeState(db.getWorkState(requestedId)) : null
  if (!existing && (input.autoMerge === true || input.merge === true || input.taskKey)) {
    const match = findMatchingWorkState(store, spaceId, {
      id: requestedId, taskKey: input.taskKey, title: input.title, system: input.system
    })
    if (match && (input.autoMerge === true || input.merge === true || (input.taskKey && match.taskKey === input.taskKey))) existing = match
  }
  const matched = existing && !requestedId ? existing : null
  const merge = Boolean(existing && (input.merge === true || input.mergeSessions === true || input.autoMerge === true || matched))
  const uniq = (values) => Array.from(new Set((values || []).map((v) => typeof v === 'string' ? v.trim() : v).filter(Boolean)))
  const pickArray = (key, max = 30) => merge ? uniqNormalized([...(existing[key] || []), ...normalizeArray(input[key], max)], max) : normalizeArray(input[key], max)
  const title = String(input.title || input.currentTask || (existing && existing.title) || input.taskKey || '当前工作').slice(0, 200)
  let id = existing ? existing.id : (requestedId || (input.autoMerge === true ? 'work_' + createHash('sha1').update(normalizeTitle(title) + (input.taskKey || '') + now + Math.random()).digest('hex').slice(0, 12) : 'work_current'))
  let taskKey = String(input.taskKey || '').trim()
  if (!taskKey) taskKey = existing && existing.taskKey && existing.taskKey !== 'current' ? existing.taskKey : stableTaskKey(title)
  const prevSessions = merge ? [...(existing.sessionIds || (existing.sessionId ? [existing.sessionId] : []))] : []
  const incomingSessions = Array.isArray(input.sessionIds) ? input.sessionIds : []
  const sessionIds = uniq(merge ? [...prevSessions, ...incomingSessions, ...(input.sessionId ? [input.sessionId] : [])] : [...incomingSessions, ...(input.sessionId ? [input.sessionId] : [])])
  const state = {
    id,
    taskKey,
    title,
    status: canonicalWorkStatus(input.status, existing ? existing.status : 'open'),
    currentTasks: pickArray('currentTasks'),
    lastCompleted: pickArray('lastCompleted'),
    confirmedConclusions: pickArray('confirmedConclusions'),
    openQuestions: pickArray('openQuestions'),
    nextSteps: pickArray('nextSteps'),
    relatedFiles: pickArray('relatedFiles', 40).map(String),
    sessionId: String(input.sessionId || (existing && existing.sessionId) || ''),
    sessionIds,
    system: String(input.system !== undefined ? input.system : (merge && existing ? existing.system || '' : '')).slice(0, 120),
    goal: String(input.goal !== undefined ? input.goal : (merge && existing ? existing.goal || '' : '')).slice(0, 500),
    stage: String(input.stage !== undefined ? input.stage : (merge && existing ? existing.stage || '' : '')).slice(0, 120),
    linkedMemoryIds: pickArray('linkedMemoryIds', 60).map(String),
    keyDecisions: pickArray('keyDecisions', 30),
    updatedAt: now,
    createdAt: existing ? existing.createdAt : (input.createdAt || now)
  }
  return db.saveWorkState(state, { reason })
}

export function getWorkState(store, spaceId, id = 'work_current') {
  return normalizeState(store.spaceDb(spaceId).getWorkState(id))
}

export function listWorkStates(store, spaceId) {
  return store.spaceDb(spaceId).listWorkStates().map(normalizeState).filter(Boolean)
}

function stripContinuationWords(value) {
  return String(value || '')
    .replace(/^(?:继续|接着|恢复|还是继续|继续做|继续推进|继续昨天|继续上次|继续刚才|接着做|接着推进)+/g, '')
    .replace(/(?:继续|接着|恢复|昨天|上次|刚才|那个|这个|的|工作|一下|吧|呢|啊)/g, '')
    .replace(/[，。！？!?、；;：:\s]/g, '')
    .trim()
}

function isGenericContinuation(value) {
  const t = String(value || '').trim()
  if (!t) return true
  if (!/(?:继续|接着|恢复)/.test(t)) return false
  return stripContinuationWords(t).length === 0
}

function timeOf(state) {
  const t = Date.parse(state && state.updatedAt || '')
  return Number.isFinite(t) ? t : 0
}

export function resumeWork(store, spaceId, query = '') {
  const states = listWorkStates(store, spaceId).filter((s) => !['done', 'abandoned'].includes(s.status))
  if (!states.length) return { status: 'none', candidates: [] }
  const q = String(query || '').trim()
  const residual = stripContinuationWords(q)
  const generic = !residual && isGenericContinuation(q)
  const toCandidate = (state, score) => ({ id: state.id, title: state.title, updatedAt: state.updatedAt, score, state })
  if (generic) {
    const sorted = states.slice().sort((a, b) => timeOf(b) - timeOf(a))
    if (sorted.length === 1) return { status: 'found', candidates: [toCandidate(sorted[0], 1)] }
    const gap = timeOf(sorted[0]) - timeOf(sorted[1])
    if (gap >= CLOSE_WINDOW_MS) return { status: 'found', candidates: [toCandidate(sorted[0], 1)] }
    return { status: 'ambiguous', candidates: sorted.slice(0, 3).map((s) => toCandidate(s, 1)) }
  }
  if (!residual) return { status: 'none', candidates: [] }
  const wanted = normalizeTitle(residual)
  const scored = states.map((state) => {
    const hay = stateHaystack(state)
    const hayNorm = normalizeTitle(hay)
    const coverage = keywordCoverage(residual, hay)
    const terms = meaningfulTerms(residual)
    const tokenHits = terms.filter((term) => hay.toLowerCase().includes(term)).length
    let score = coverage * 10 + tokenHits * 0.4
    const titleNorm = normalizeTitle(state.title)
    if (wanted && titleNorm) {
      if (titleNorm.includes(wanted) || (wanted.includes(titleNorm) && titleNorm.length >= 2)) score += 12 + Math.min(6, wanted.length)
      else if (wanted.includes(titleNorm) || titleNorm.split(/[和与及]/).some((part) => part.length >= 2 && wanted.includes(part))) score += 2
    }
    const systemNorm = normalizeTitle(state.system)
    if (systemNorm && (systemNorm.includes(wanted) || wanted.includes(systemNorm))) score += 7
    if (hayNorm.includes(wanted) && wanted.length >= 2) score += 2
    score += Math.min(1, tokenHits * 0.25)
    if (['open', 'verify', 'waiting'].includes(state.status)) score += 0.2
    return { state, score }
  }).filter((x) => x.score >= 4).sort((a, b) => b.score - a.score || timeOf(b.state) - timeOf(a.state))
  if (!scored.length) return { status: 'none', candidates: [] }
  const best = scored[0]
  const close = scored.filter((x) => x.score >= best.score * 0.8)
  if (close.length > 1) return { status: 'ambiguous', candidates: close.slice(0, 3).map((x) => toCandidate(x.state, Number(x.score.toFixed(3)))) }
  return { status: 'found', candidates: [toCandidate(best.state, Number(best.score.toFixed(3)))] }
}

function markdownList(label, value) {
  const items = (Array.isArray(value) ? value : (value ? [value] : [])).map((item) => typeof item === 'string' ? item : JSON.stringify(item)).filter(Boolean)
  if (!items.length) return '- ' + label + '：暂无记录'
  if (items.length === 1) return '- ' + label + '：' + items[0]
  return '- ' + label + '：\n' + items.map((item) => '  - ' + item).join('\n')
}

export function workResumeMarkdown(state) {
  if (!state) return ''
  const s = normalizeState(state)
  const lines = [
    '# 工作接续：' + (s.title || '当前工作'),
    '',
    '- 当前状态：' + (WORK_STATUS_LABEL[s.status] || s.status),
    '- 所属系统：' + (s.system || '未标注'),
    '- 当前目标：' + (s.goal || s.title || '未记录'),
    '- 当前阶段：' + (s.stage || '未记录'),
    '- 最近更新：' + (s.updatedAt || '未知'),
    markdownList('当前进度', s.currentTasks),
    markdownList('已确认事项', s.confirmedConclusions),
    markdownList('待解决问题', s.openQuestions),
    markdownList('下一步', s.nextSteps),
    markdownList('已完成', s.lastCompleted),
    markdownList('关联资料', s.relatedFiles),
    markdownList('关联记忆', s.linkedMemoryIds),
    markdownList('关键决策', s.keyDecisions),
    markdownList('相关会话', s.sessionIds && s.sessionIds.length ? s.sessionIds : (s.sessionId ? [s.sessionId] : []))
  ]
  return lines.join('\n')
}

export function compressWorkState(store, spaceId, stateId = 'work_current') {
  const state = getWorkState(store, spaceId, stateId)
  if (!state) return []
  const candidates = []
  for (const item of state.confirmedConclusions || []) {
    const text = typeof item === 'string' ? item : item.text || item.title || ''
    if (String(text).trim().length < 6) continue
    candidates.push({ title: '阶段结论：' + String(text).slice(0, 48), brief: String(text).slice(0, 100), content: String(text), type: 'decision', status: 'inbox', basis: 'user-stated', kind: 'durable', evidenceQuote: String(text), reason: '任务结束时从已确认阶段结论压缩' })
  }
  for (const item of state.lastCompleted || []) {
    const text = typeof item === 'string' ? item : item.summary || item.title || ''
    if (String(text).trim().length < 6) continue
    candidates.push({ title: '完成记录：' + String(text).slice(0, 48), brief: String(text).slice(0, 100), content: String(text), type: 'retro', status: 'inbox', basis: 'user-stated', kind: 'durable', evidenceQuote: String(text), reason: '任务结束时从完成结果压缩；仅保留可复用成果索引' })
  }
  // 阶段结论与完成记录合并，避免同一主题重复；短期文件清单和流水不进入长期候选。
  const seen = new Set()
  return candidates.filter((c) => {
    const key = c.content.slice(0, 80)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 10)
}

// ---- 从对话识别明确工作：只在有目标/进度/决策/下一步等工作信号时建任务，普通知识问答或泛继续不建新任务 ----
function splitClauses(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/[。；;！!？?\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function cleanCapture(value, max = 180) {
  return String(value || '')
    .replace(/^(?:了|的|是|为|：|:|\s)+/, '')
    .replace(/[，,；;。！!？?\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function pushUnique(list, value, max = 30) {
  const v = cleanCapture(value)
  if (!v || v.length < 2) return
  if (!list.includes(v)) list.push(v)
  if (list.length > max) list.length = max
}

function collectMatches(text, re) {
  const out = []
  let m
  while ((m = re.exec(text))) {
    const v = cleanCapture(m[1])
    if (v) out.push(v)
    if (m.index === re.lastIndex) re.lastIndex += 1
  }
  return out
}

function inferWorkSystem(text) {
  const s = String(text || '')
  if (/竞技场|段位|晋级|Rank|匹配|假人/i.test(s)) return '竞技场玩法'
  if (/机体|升星|抽取|保底|星核|共鸣碎片|角色|装备/.test(s)) return '养成系统'
  if (/周末活动|周中活动|节日|轮盘|节日活动|活动/.test(s)) return '活动'
  if (/商业化|付费|礼包|定价|商店|战令/.test(s)) return '商业化'
  if (/关卡|怪物|难度|波次|副本/.test(s)) return '关卡与怪物'
  if (/技能|战斗|伤害|冷却|护盾/.test(s)) return '战斗'
  if (/配置表|配置|字段|表结构/.test(s)) return '配置'
  return ''
}

function extractWorkFields(text) {
  const currentTasks = []
  const confirmedConclusions = []
  const openQuestions = []
  const nextSteps = []
  const lastCompleted = []
  const keyDecisions = []
  const relatedFiles = []
  let goal = ''

  const goalRe = /(?:当前目标|目标为|目标是|目标\s*[:：]|要解决的是|要解决\s*[:：]|目的是|为了)\s*(.{2,160}?)(?=[，。；;！!？?\n]|$)/g
  const goals = collectMatches(text, goalRe)
  if (goals.length) goal = goals[0]

  const progressRe = /(?:目前正在|现在正在|正在|目前|现阶段|当前进度\s*[:：]|进展到|做到|推进到|卡在)\s*(.{2,140}?)(?=[，。；;！!？?\n]|$)/g
  for (const v of collectMatches(text, progressRe)) {
    if (/^(?:确认|定下|确定使用|决定|完成|解决|交付|上线|进入)/.test(v)) continue
    pushUnique(currentTasks, v.replace(/^(?:正在|在)\s*/, ''))
  }

  const completedRe = /(?:已经完成|已完成|完成了|已解决|解决了|已交付|交付了|搞定了|做好了)\s*(.{2,120}?)(?=[，。；;！!？?\n]|$)/g
  for (const v of collectMatches(text, completedRe)) {
    if (!/^(?:工作|任务|整个项目|这个任务)$/.test(v)) pushUnique(lastCompleted, v)
  }
  const completedBeforeRe = /(.{2,40}?)(?:已完成|已解决|已交付|已上线)/g
  for (const v of collectMatches(text, completedBeforeRe)) {
    if (!/^(?:已经完成|工作|任务|整个项目)$/.test(v)) pushUnique(lastCompleted, v)
  }

  const confirmRe = /(?:已确认事项\s*[:：]?|已确认|确认了|确定了|已定|定了|统一为|就用|就按|采用|决定采用|改成|改为)\s*(.{2,140}?)(?=[，。；;！!？?\n]|$)/g
  for (const v of collectMatches(text, confirmRe)) {
    if (/^(?:工作|任务|事项)$/.test(v)) continue
    pushUnique(confirmedConclusions, v)
    if (/就用|就按|采用|决定|定了/.test(text)) pushUnique(keyDecisions, v)
  }

  const openRe = /(?:待解决问题\s*[:：]?|待解决|待确认|待验证|还没|尚未|不确定|卡在|风险\s*[:：]?|问题是|需要确认|需要验证|未解决)\s*(.{2,160}?)(?=[，。；;！!？?\n]|$)/g
  for (const v of collectMatches(text, openRe)) {
    if (/^(?:验证|确认|解决)$/.test(v)) continue
    pushUnique(openQuestions, v)
  }

  const nextRe = /(?:下一步\s*[:：]?|接下来(?:要|需要)?\s*[:：]?|之后(?:要|需要)?\s*[:：]?|后续(?:要|需要)?\s*[:：]?|然后(?:要|需要)?\s*[:：]?|准备|计划下一步\s*[:：]?)\s*(.{2,160}?)(?=[。；;！!？?\n]|$)/g
  for (const v of collectMatches(text, nextRe)) {
    for (const part of v.split(/[，,]/).map((item) => cleanCapture(item)).filter(Boolean)) {
      if (!/^(?:是什么|怎样|怎么|如何)$/.test(part)) pushUnique(nextSteps, part.replace(/^(?:下一步|接下来|然后|之后|准备)\s*/, ''))
    }
  }

  const fileRe = /(?:[A-Za-z]:\\[^\s，。；;"'<>|]+|(?:[\w.\-\u4e00-\u9fff]+\/)+[\w.\-\u4e00-\u9fff]+\.(?:xlsx|csv|json|md|lua|cs|prefab|txt|yaml|yml|pdf)|[\w.\-\u4e00-\u9fff]+\.(?:xlsx|csv|json|md|lua|cs|prefab|txt|yaml|yml|pdf))/g
  const files = String(text || '').match(fileRe) || []
  for (const f of files) if (!relatedFiles.includes(f)) relatedFiles.push(f)

  return { goal, currentTasks, confirmedConclusions, openQuestions, nextSteps, lastCompleted, keyDecisions, relatedFiles }
}

function cleanedConversationTitle(text, existingStates) {
  const s = String(text || '').trim()
  let m = s.match(/(?:我在做|我正在做|正在做|我在推进|正在推进|目前在做|现在在做|准备做|计划做|打算做|负责|工作名称是|任务名称是|项目是)\s*([^，。；;！!？?\n]{2,80})/)
  if (m) return cleanCapture(m[1])
  m = s.match(/(?:继续|接着|恢复)(?:昨天|上次|刚才)?(?:那个|这个)?(.{2,60}?)(?:[，。；;！!？?\n]|$)/)
  if (m) {
    const candidate = cleanCapture(m[1].replace(/的/g, ''))
    if (!/^(?:工作|任务|项目|事情|那个|这个)$/.test(candidate)) return candidate
  }
  m = s.match(/^([^：:\n]{2,32})[:：]/)
  if (m && !/(?:当前|目标|已确认|进度|问题|下一步|状态|系统)/.test(m[1])) return cleanCapture(m[1])
  return ''
}

function findExistingByConversation(text, existingStates) {
  if (!Array.isArray(existingStates) || !existingStates.length) return null
  const raw = String(text || '')
  const norm = normalizeTitle(raw)
  const residual = normalizeTitle(stripContinuationWords(raw))
  let best = null
  let bestScore = 0
  for (const state of existingStates) {
    if (!state || ['done', 'abandoned'].includes(canonicalWorkStatus(state.status))) continue
    let score = 0
    const titleNorm = normalizeTitle(state.title)
    if (titleNorm && norm.includes(titleNorm)) score = 1
    const baseTitle = titleNorm.replace(/(?:玩法)?(?:迭代|方案|设计|系统|功能|优化|开发|改造|调整|推进|版本)$/g, '')
    if (baseTitle.length >= 2 && norm.includes(baseTitle)) score = Math.max(score, 0.94)
    const coreTitle = baseTitle.replace(/^(?:示例|演示|demo|项目)+/g, '')
    if (coreTitle.length >= 2 && norm.includes(coreTitle)) score = Math.max(score, 0.86)
    const sysNorm = normalizeTitle(state.system)
    if (sysNorm.length >= 2 && norm.includes(sysNorm)) score = Math.max(score, 0.92)
    if (residual.length >= 2 && (titleNorm.includes(residual) || (sysNorm && sysNorm.includes(residual)))) score = Math.max(score, 0.9)
    if (!score) score = titleSimilarity(state.title, cleanedConversationTitle(raw, existingStates) || '')
    if (score > bestScore) { best = state; bestScore = score }
  }
  return best && bestScore >= 0.72 ? best : null
}

function statusFromConversation(text, existing) {
  let status = existing ? canonicalWorkStatus(existing.status) : 'open'
  if (/(?:这个)?(?:工作|任务|项目|迭代|玩法迭代).{0,6}(?:已经?完成|搞定|收尾|结束)|(?:已经?完成|搞定|收尾)(?:了)?(?:这个)?(?:工作|任务|项目)/.test(text)) status = 'done'
  else if (/放弃|不做了|终止这个|取消这个(?:工作|任务|项目)/.test(text)) status = 'abandoned'
  else if (/(?:工作|任务)?先暂停|暂停(?:这个)?(?:工作|任务)|先放一放|暂时停一下/.test(text)) status = 'paused'
  else if (/待验证|等待验证|验证阶段/.test(text)) status = 'verify'
  else if (/等待.{0,8}确认|等.{0,8}确认|待继续/.test(text)) status = 'waiting'
  return status
}

export function inferWorkSuggestion(turns, existingStates = [], { sessionId = null } = {}) {
  const cleanTurns = filterProjectTurns(Array.isArray(turns) ? turns : [])
  const userTurns = cleanTurns.filter((t) => t.role === 'user' && String(t.text || '').trim())
  if (!userTurns.length) return null
  const text = userTurns.map((t) => String(t.text).trim()).join('\n')
  const hasQuestionEnding = /[？?]\s*$/.test(text)
  const continuation = /^(?:继续|接着|恢复|还是继续|继续做|继续推进)/.test(text)

  const matched = findExistingByConversation(text, existingStates)
  const fields = extractWorkFields(text)
  const explicitTitle = cleanedConversationTitle(text, existingStates)
  const status = statusFromConversation(text, matched)
  const hasFields = fields.currentTasks.length || fields.confirmedConclusions.length || fields.openQuestions.length || fields.nextSteps.length || fields.lastCompleted.length || fields.relatedFiles.length
  const actionVerb = /(?:优化|迭代|改造|设计|实现|开发|验证|排查|修复|重构|搭建|梳理|推进|调整|确定|评估|分析|制作|落地|测试|回填|配置|检查|上线)/.test(text)
  const strongStart = /(?:我在做|我正在做|我在推进|正在推进|目前在推进|现在在推进|目标是|当前目标|要解决|我在负责|工作名称|任务名称|项目名称|当前进度|已确认事项|待解决问题|下一步\s*[:：]|目前正在|现在正在|我正在|我在)/.test(text)
  const pureQuestion = hasQuestionEnding && !fields.currentTasks.length && !fields.confirmedConclusions.length && !fields.nextSteps.length && !strongStart

  if (pureQuestion) return null
  if (continuation) {
    // 纯“继续那个……”只由 resumeWork 恢复，不新建。
    const residual = stripContinuationWords(text)
    if (!matched && !hasFields && !(explicitTitle && explicitTitle.length >= 2 && residual.length >= 2)) return null
    if (matched && !hasFields && !fields.goal) {
      const existingPatch = {
        id: matched.id,
        taskKey: matched.taskKey,
        title: matched.title,
        goal: matched.goal || '',
        status: canonicalWorkStatus(matched.status),
        system: matched.system || '',
        currentTasks: [],
        confirmedConclusions: [],
        openQuestions: [],
        nextSteps: [],
        lastCompleted: [],
        relatedFiles: [],
        keyDecisions: [],
        ...(sessionId ? { sessionId, sessionIds: [sessionId] } : {})
      }
      return { ...existingPatch, patch: existingPatch, matchedStateId: matched.id, reason: '命中已有工作，只续接不新建' }
    }
  }

  // 只有知识问答/查询/寒暄，没有工作信号时不创建。
  const knowledgeQuestion = /^(?:请问|问一下|帮我查|查一下|解释一下|为什么|怎么|如何|是什么|有哪些|是否|能不能|可以吗)/.test(text) && !strongStart && !fields.currentTasks.length
  if (knowledgeQuestion) return null

  const fieldsCount = [fields.currentTasks, fields.confirmedConclusions, fields.openQuestions, fields.nextSteps, fields.lastCompleted].filter((x) => x.length).length
  const hasGoalSignal = Boolean(fields.goal || explicitTitle)
  const substantiveExisting = Boolean(matched && fieldsCount > 0)
  const substantiveNew = Boolean(
    (strongStart && actionVerb && (explicitTitle || fields.currentTasks.length || fields.goal)) ||
    (fieldsCount >= 2 && actionVerb && (explicitTitle || fields.currentTasks.length)) ||
    (explicitTitle && actionVerb && fieldsCount >= 1)
  )
  if (!substantiveExisting && !substantiveNew) return null

  const title = (matched && matched.title) || explicitTitle || fields.currentTasks[0] || fields.goal || ''
  if (!title || title.length < 2) return null
  const patch = {
    ...(matched ? { id: matched.id, taskKey: matched.taskKey, title: matched.title } : { taskKey: stableTaskKey(title), title }),
    goal: fields.goal || (matched && matched.goal) || title,
    status,
    currentTasks: fields.currentTasks,
    confirmedConclusions: fields.confirmedConclusions,
    openQuestions: fields.openQuestions,
    nextSteps: fields.nextSteps,
    lastCompleted: fields.lastCompleted,
    relatedFiles: fields.relatedFiles,
    keyDecisions: fields.keyDecisions,
    system: (matched && matched.system) || inferWorkSystem(text) || '',
    ...(sessionId ? { sessionId, sessionIds: [sessionId] } : {})
  }
  return { ...patch, patch, matchedStateId: matched ? matched.id : '', reason: matched ? '续接已有工作并补充本轮进度' : '识别到明确工作目标与推进信息' }
}

function latestUserContinuation(turns, query) {
  if (String(query || '').trim()) return String(query).trim()
  const users = (Array.isArray(turns) ? turns : []).filter((t) => t && t.role === 'user' && String(t.text || '').trim())
  return users.length ? String(users[users.length - 1].text).trim() : ''
}

export function applyWorkConversation(store, spaceId, { turns = [], sessionId = '', query = '', now = null } = {}) {
  const cleanTurns = filterProjectTurns(Array.isArray(turns) ? turns : [])
  const userText = cleanTurns.filter((t) => t.role === 'user').map((t) => String(t.text || '').trim()).filter(Boolean).join('\n')
  const askText = latestUserContinuation(cleanTurns, query)
  const states = listWorkStates(store, spaceId)
  const continuation = /^(?:继续|接着|恢复|还是继续|继续做|继续推进)/.test(askText) || /^(?:继续|接着|恢复)/.test(userText)
  const suggestion = inferWorkSuggestion(cleanTurns, states, { sessionId })
  const stamp = now instanceof Date ? now.toISOString() : (now || undefined)

  if (!suggestion) {
    if (!continuation) return { action: 'none', state: null, reason: '没有识别到明确工作目标或进度，不创建工作' }
    const resumed = resumeWork(store, spaceId, askText || userText)
    if (resumed.status === 'found' && resumed.candidates.length) {
      const existing = resumed.candidates[0].state
      const saved = saveWorkState(store, spaceId, {
        id: existing.id, taskKey: existing.taskKey, title: existing.title, status: existing.status,
        merge: true, sessionId, updatedAt: stamp
      }, { reason: '续接已有工作（不新建任务）' })
      return { action: 'merged', state: saved, reason: '续接已有工作，不新建任务' }
    }
    if (resumed.status === 'ambiguous') return { action: 'none', state: null, candidates: resumed.candidates, reason: '存在多个接近的进行中工作，需要用户确认继续哪一个' }
    return { action: 'none', state: null, reason: '没有找到可续接的已有工作' }
  }

  const p = suggestion.patch || suggestion
  const existing = (p.id && states.find((s) => s.id === p.id)) || findMatchingWorkState(store, spaceId, { title: p.title, taskKey: p.taskKey })
  if (existing) {
    const merged = saveWorkState(store, spaceId, {
      ...p,
      id: existing.id,
      taskKey: existing.taskKey || p.taskKey,
      title: existing.title,
      merge: true,
      sessionId,
      updatedAt: stamp
    }, { reason: '跨会话自动合并工作进度' })
    return { action: 'merged', state: merged, reason: '续接已有工作并合并本轮进度' }
  }
  const created = saveWorkState(store, spaceId, {
    ...p,
    autoMerge: true,
    sessionId,
    updatedAt: stamp
  }, { reason: '从对话识别并建立短期工作记录' })
  return { action: 'created', state: created, reason: suggestion.reason || '识别到明确工作目标与推进信息' }
}
