import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { mkdir, readFile, writeFile, rename, copyFile, appendFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'design-memory'

export const inject = ['tools']

const ROUTE_PATH = '/design-memory'
const STORE_VERSION = 8
const MAX_BODY_BYTES = 2 * 1024 * 1024

const ENTRY_TYPES = [
  'decision',
  'rule',
  'assumption',
  'question',
  'proposal',
  'reference',
  'metric',
  'retro',
  'process',
  'habit',
  'convention',
  'context',
  'task'
]

const TYPE_LABEL = {
  decision: '设计决策',
  rule: '设计规则',
  assumption: '设计假设',
  question: '设计问题',
  proposal: '设计方案',
  reference: '参考案例',
  metric: '数值数据',
  retro: '复盘结论',
  process: '流程约定',
  habit: '用户习惯',
  convention: '通用约定',
  context: '项目背景',
  task: '临时上下文'
}

const TYPE_HINT = {
  decision: '经过讨论并确认的设计结论',
  rule: '当前生效的玩法、数值或系统规则',
  assumption: '尚未验证的判断和推测',
  question: '需要解决的设计问题或体验问题',
  proposal: '尚待选择或实施方案',
  reference: '竞品、行业案例与设计灵感',
  metric: '具体参数、数值配置、计算结果',
  retro: '测试、玩家反馈、运营结果与经验',
  process: '团队约定、交付流程与协作规范',
  habit: '长期稳定的工作方式与表达偏好',
  convention: '需要长期遵守的命名、术语与输出标准',
  context: '项目目标、背景、约束等不变的事实',
  task: '有期限的临时事项与阶段进度'
}

const MEMORY_SCOPES = ['global', 'project']

const SCOPE_LABEL = { global: '全局', project: '项目' }

const PROTECTION_LEVELS = ['normal', 'confirmed', 'protected']

const PROTECTION_LABEL = {
  normal: '普通记忆',
  confirmed: '已确认',
  protected: '固有约定'
}

const PROTECTION_HINT = {
  normal: '允许根据新证据补充和修订',
  confirmed: '修改会保留版本与依据，可回看',
  protected: '默认锁定，只有你明确要求才能改动'
}

const CHANGE_TYPES = ['create', 'refine', 'augment', 'correct', 'conflict', 'merge', 'protect', 'status', 'restore']

const CHANGE_LABEL = {
  create: '新建',
  refine: '细化',
  augment: '补充',
  correct: '更正',
  conflict: '冲突待判',
  merge: '合并',
  protect: '保护级别变更',
  status: '状态变更',
  restore: '回滚版本'
}

const PROPOSAL_STATUSES = ['pending', 'accepted', 'rejected', 'superseded']

const PROPOSAL_STATUS_LABEL = {
  pending: '待决策',
  accepted: '已接受',
  rejected: '已拒绝',
  superseded: '已失效'
}

const EVIDENCE_TYPES = ['statement', 'confirmation', 'behavior', 'inference', 'temporary']

const EVIDENCE_LABEL = {
  statement: '用户陈述',
  confirmation: '用户确认',
  behavior: '多次行为',
  inference: 'AI 推断',
  temporary: '临时要求'
}

const RECALL_OUTCOMES = ['served', 'ignored', 'conflict']


const DOMAINS = [
  'combat',
  'growth',
  'economy',
  'level',
  'event',
  'uiux',
  'monetization',
  'social',
  'operation',
  'tech'
]

const DOMAIN_LABEL = {
  combat: '战斗系统',
  growth: '成长系统',
  economy: '经济系统',
  level: '关卡设计',
  event: '活动设计',
  uiux: 'UI/UX',
  monetization: '商业化',
  social: '社交系统',
  operation: '运营',
  tech: '技术约束'
}

const STATUSES = ['inbox', 'draft', 'pending', 'review', 'active', 'deprecated', 'archived']

const STATUS_LABEL = {
  inbox: '收件箱',
  draft: '草稿',
  pending: '候选',
  review: '待复核',
  active: '已生效',
  deprecated: '已废弃',
  archived: '已归档'
}

const STATUS_HINT = {
  inbox: '自动观察的暂存区，不进召回、不计红点，过期自动热归档',
  draft: '还没整理完，先放着',
  pending: 'AI 提的候选，还没生效',
  review: 'AI 觉得可能需要更新，等你复核',
  active: '已经生效，可以作为依据',
  deprecated: '被替代或不再适用',
  archived: '收起来，不参与日常检索'
}

const DEFAULT_AUTO_POLICY = {
  mode: 'smart',
  idleMinutes: 15,
  perSessionMax: 3,
  dailyInboxMax: 10,
  dailyCandidateMax: 3,
  inboxTtlDays: 7,
  candidateTtlDays: 14
}

const INTAKE_ORIGINS = ['auto', 'legacy', 'manual', 'passive']
const INTAKE_BASES = ['user-stated', 'assistant-derived', 'unknown']
const INTAKE_KINDS = ['durable', 'ephemeral', 'process']
const INTAKE_ACTIONS = ['keep', 'merge', 'drop']

const RELATION_GROUPS = [
  { id: 'hierarchy', label: '层级', types: ['contains', 'belongs_to', 'part_of'] },
  { id: 'business', label: '业务', types: ['appears_in', 'uses', 'drops', 'requires', 'crafted_from', 'affects', 'depends_on', 'balanced_against'] },
  { id: 'workflow', label: '流程', types: ['follows', 'precedes', 'next_step', 'triggers', 'produces', 'exception_to'] },
  { id: 'principle', label: '偏好与原则', types: ['prefers', 'avoids', 'applies_to', 'guides', 'constrains'] },
  { id: 'knowledge', label: '知识', types: ['related_to', 'derived_from', 'references', 'conflicts_with', 'supersedes', 'refines'] }
]

const RELATION_TYPES = RELATION_GROUPS.reduce((list, group) => list.concat(group.types), [])

const RELATION_LABEL = {
  contains: '包含',
  belongs_to: '属于',
  part_of: '是……的一部分',
  appears_in: '出现在',
  uses: '使用',
  drops: '掉落',
  requires: '需要',
  crafted_from: '由……制作',
  affects: '影响',
  depends_on: '依赖',
  balanced_against: '与……平衡',
  follows: '遵循',
  precedes: '先于',
  next_step: '下一环节',
  triggers: '触发',
  produces: '产出',
  exception_to: '是……的例外',
  prefers: '偏好',
  avoids: '避免',
  applies_to: '适用于',
  guides: '指导',
  constrains: '约束',
  related_to: '相关',
  derived_from: '来源于',
  references: '参考',
  conflicts_with: '冲突',
  supersedes: '替代',
  refines: '细化'
}

// 自然语言预览用："{source} 掉了 {target}" 这类，方向反过来也要读得通。
const RELATION_PHRASE = {
  contains: ['包含', '属于'],
  belongs_to: ['属于', '包含'],
  part_of: ['是……的一部分', '由……组成'],
  appears_in: ['出现在', '出现了'],
  uses: ['使用', '被……使用'],
  drops: ['掉落', '由……掉落'],
  requires: ['需要', '被……需要'],
  crafted_from: ['由……制作而成', '可以制作'],
  affects: ['影响', '受……影响'],
  depends_on: ['依赖', '支撑'],
  balanced_against: ['与……做平衡', '与……做平衡'],
  follows: ['遵循', '被……遵循'],
  precedes: ['先于', '晚于'],
  next_step: ['的下一环节是', '的上一环节是'],
  triggers: ['触发', '被……触发'],
  produces: ['产出', '由……产出'],
  exception_to: ['是……的例外', '的例外是'],
  prefers: ['偏好', '被……偏好'],
  avoids: ['避免', '被……避免'],
  applies_to: ['适用于', '被……适用'],
  guides: ['指导', '受……指导'],
  constrains: ['约束', '受……约束'],
  related_to: ['与……相关', '与……相关'],
  derived_from: ['来源于', '衍生出'],
  references: ['参考', '被……参考'],
  conflicts_with: ['与……冲突', '与……冲突'],
  supersedes: ['替代', '被……替代'],
  refines: ['细化', '被……细化']
}

const RELATION_HINT = {
  contains: '整体包含部分，例如系统包含子系统',
  belongs_to: '部分属于整体，例如怪物属于怪物系统',
  part_of: '这个对象是另一个对象的一部分',
  appears_in: '在一个场景或副本里出现',
  uses: '使用另一个对象或系统',
  drops: '被击败或采集后掉落',
  requires: '成立或制作需要另一个对象',
  crafted_from: '由另一个对象制作',
  affects: '改动这个会牵动另一个',
  depends_on: '这个成立需要另一个先成立',
  balanced_against: '和另一个对象互相制衡',
  follows: '按另一个流程走',
  precedes: '在另一个之前发生',
  next_step: '流程里的下一步',
  triggers: '触发另一个流程或对象',
  produces: '产出另一个对象或结果',
  exception_to: '是另一个规则的例外',
  prefers: '偏好某种做法',
  avoids: '避免某种做法',
  applies_to: '适用于某个范围或对象',
  guides: '指导某个设计判断',
  constrains: '约束某个范围',
  related_to: '存在关联，但没法归类',
  derived_from: '从另一个推出来',
  references: '引用别人的做法或案例',
  conflicts_with: '互相矛盾，需要裁决',
  supersedes: '取代了旧的那个',
  refines: '是另一个的更细一层'
}

const KNOWLEDGE_NODE_TYPES = [
  'project',
  'system',
  'subsystem',
  'concept',
  'workflow',
  'preference',
  'principle',
  'method'
]

const KNODE_LABEL = {
  project: '项目',
  system: '系统',
  subsystem: '子系统',
  concept: '业务对象',
  workflow: '工作流程',
  preference: '用户偏好',
  principle: '设计原则',
  method: '设计方法'
}

const KNODE_HINT = {
  project: '一个游戏项目，例如「战斗系统改造」',
  system: '项目里的一块系统，例如装备系统、怪物系统',
  subsystem: '系统下面的一层，例如掉落规则',
  concept: '具体的业务对象：怪物、装备、技能、副本、材料',
  workflow: '做一件事的固定步骤与前置条件',
  preference: '用户长期稳定的工作与表达偏好',
  principle: '可复用的设计判断标准',
  method: '做设计的具体办法'
}

// 四个知识维度。视图只做筛选，不复制数据。
const KNOWLEDGE_DIMENSIONS = [
  { id: 'project', label: '项目结构', nodeTypes: ['project', 'system', 'subsystem', 'concept'] },
  { id: 'work', label: '工作方式', nodeTypes: ['workflow'] },
  { id: 'preference', label: '偏好与原则', nodeTypes: ['preference', 'principle'] },
  { id: 'knowledge', label: '设计知识', nodeTypes: ['method', 'principle'] }
]

  const NODE_STATUSES = ['candidate', 'inferred', 'active', 'archived', 'merged']

  const NODE_STATUS_LABEL = {
    candidate: '候选',
    inferred: 'AI 推断',
    active: '已启用',
  archived: '已归档',
  merged: '已合并'
}

  const NODE_STATUS_HINT = {
    candidate: 'AI 识别或用户草拟，尚未确认',
    inferred: '按当前证据自动归纳，尚未人工确认',
    active: '正常参与检索与关系网',
  archived: '收起来，历史仍可查看',
  merged: '已并入另一个对象'
}

const RELATION_STATUS = ['suggested', 'confirmed', 'rejected']

// 关系两端可以是记忆（memory）或知识对象（node）。
const RELATION_ENDS = ['memory', 'node']


const RELATION_STATUS_LABEL = {
  suggested: '建议',
  confirmed: '已确认',
  rejected: '已拒绝'
}

const SOURCE_KINDS = ['manual', 'conversation', 'import', 'ai']

const SOURCE_LABEL = {
  manual: '手动输入',
  conversation: '对话提取',
  import: '文件导入',
  ai: 'AI 整理'
}

const COLLECTION_SOURCES = ['manual', 'ai']

const COLLECTION_STATUS = ['suggested', 'confirmed']

const COLLECTION_COLORS = ['violet', 'blue', 'teal', 'amber', 'rose', 'lime']

const LEGACY_CATEGORY_TYPE = {
  system: 'rule',
  numbers: 'metric',
  workflow: 'process',
  other: 'reference'
}

const LEGACY_STATUS = {
  draft: 'draft',
  confirmed: 'active',
  deprecated: 'deprecated'
}

const LIMITS = {
  title: 160,
  summary: 600,
  body: 40000,
  brief: 200,
  deep: 40000,
  source: 400,
  tag: 40,
  tags: 20,
  domains: 10,
  facts: 40,
  factLabel: 80,
  factValue: 400,
  relationNote: 500,
  // 3.0 双写桥会把多个项目空间的 v3 关系投影到同一份经典 JSON 状态；
  // 单项目旧上限 240 会在真实副本（已有 240 条）上截断其他空间的新关系，因此放宽到 10000。
  relations: 50000,
  collectionName: 80,
  collectionNote: 1000,
  collectionMembers: 20000,
  collections: 120,
  projects: 40,
  projectName: 60,
  views: 40,
  viewName: 40,
  history: 30,
  versions: 40,
  versionNote: 500,
  evidence: 60,
  evidenceNote: 1200,
  evidenceType: 24,
  proposals: 1000,
  proposalNote: 1200,
  recalls: 300,
  recallTask: 400,
  recallNote: 1600,
  mergeIds: 60,
  observeText: 20000,
  observeCandidates: 12,
  frames: 60,
  frameName: 60,
  frameNote: 600,
  frameMembers: 400,
  frameHue: 24,
  // 3.1 知识星系需要支持 10000 条记忆；双写桥不能在这个规模上静默截断。
  entries: 20000,
  nodes: 4000,
  nodeTitle: 120,
  nodeDescription: 4000,
  nodeAttributes: 40,
  attributeValue: 400,
  nodeMemories: 20000,
  nodeChildren: 400,
  nodeAliases: 12,
  nodeAlias: 40
}

const DEFAULT_PROJECT_ID = 'prj_default'
const DEFAULT_PROJECT_NAME = '我的项目'

const META = {
  version: STORE_VERSION,
  entryTypes: ENTRY_TYPES.map((id) => ({ id, label: TYPE_LABEL[id], hint: TYPE_HINT[id] })),
  domains: DOMAINS.map((id) => ({ id, label: DOMAIN_LABEL[id] })),
  statuses: STATUSES.map((id) => ({ id, label: STATUS_LABEL[id], hint: STATUS_HINT[id] })),
  relationTypes: RELATION_TYPES.map((id) => ({ id, label: RELATION_LABEL[id], hint: RELATION_HINT[id] })),
  relationStatuses: RELATION_STATUS.map((id) => ({ id, label: RELATION_STATUS_LABEL[id] })),
  sourceKinds: SOURCE_KINDS.map((id) => ({ id, label: SOURCE_LABEL[id] })),
  scopes: MEMORY_SCOPES.map((id) => ({ id, label: SCOPE_LABEL[id] })),
  protectionLevels: PROTECTION_LEVELS.map((id) => ({ id, label: PROTECTION_LABEL[id], hint: PROTECTION_HINT[id] })),
  changeTypes: CHANGE_TYPES.map((id) => ({ id, label: CHANGE_LABEL[id] })),
  proposalStatuses: PROPOSAL_STATUSES.map((id) => ({ id, label: PROPOSAL_STATUS_LABEL[id] })),
  evidenceTypes: EVIDENCE_TYPES.map((id) => ({ id, label: EVIDENCE_LABEL[id] })),
  collectionColors: COLLECTION_COLORS,
  collectionStatuses: COLLECTION_STATUS,
  frameColors: COLLECTION_COLORS,
  nodeTypes: KNOWLEDGE_NODE_TYPES.map((id) => ({ id, label: KNODE_LABEL[id], hint: KNODE_HINT[id] })),
  nodeStatuses: NODE_STATUSES.map((id) => ({ id, label: NODE_STATUS_LABEL[id], hint: NODE_STATUS_HINT[id] })),
  knowledgeDimensions: KNOWLEDGE_DIMENSIONS,
  relationGroups: RELATION_GROUPS.map((group) => ({ id: group.id, label: group.label, types: group.types })),
  limits: LIMITS
}

function cleanText(value, limit) {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\r\n/g, '\n').trim()
  if (!limit || text.length <= limit) return text
  return text.slice(0, limit)
}

function cleanLine(value, limit) {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/g, ' ').trim()
  if (!limit || text.length <= limit) return text
  return text.slice(0, limit)
}

function normalizeTags(raw, limit) {
  const source = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，#\s]+/) : []
  const seen = new Set()
  const tags = []
  for (const item of source) {
    const tag = cleanLine(typeof item === 'string' ? item.replace(/^#+/, '') : item, LIMITS.tag)
    if (!tag) continue
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
    if (tags.length >= (limit || LIMITS.tags)) break
  }
  return tags
}

function normalizeDomains(raw) {
  const source = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，\s]+/) : []
  const seen = new Set()
  const domains = []
  for (const item of source) {
    if (typeof item !== 'string') continue
    const value = item.trim()
    if (!value) continue
    const id = DOMAINS.includes(value)
      ? value
      : DOMAINS.find((domain) => DOMAIN_LABEL[domain] === value)
    if (!id || seen.has(id)) continue
    seen.add(id)
    domains.push(id)
  }
  return domains
}

function normalizeFacts(raw) {
  const source = Array.isArray(raw) ? raw : []
  const facts = []
  const seen = new Set()
  for (const item of source) {
    if (!item || typeof item !== 'object') continue
    const label = cleanLine(item.label, LIMITS.factLabel)
    const value = cleanText(item.value, LIMITS.factValue)
    if (!label && !value) continue
    const key = (label + '\u0000' + value).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    facts.push({ label, value })
    if (facts.length >= LIMITS.facts) break
  }
  return facts
}

function normalizeSource(raw) {
  if (!raw) return { kind: 'manual', label: '' }
  if (typeof raw === 'string') {
    const text = cleanText(raw, LIMITS.source)
    if (!text) return { kind: 'manual', label: '' }
    const kind = SOURCE_KINDS.includes(text) ? text : 'manual'
    return { kind, label: SOURCE_KINDS.includes(text) ? '' : text }
  }
  const kind = SOURCE_KINDS.includes(raw.kind) ? raw.kind : 'manual'
  return { kind, label: cleanText(raw.label || raw.text || raw.ref, LIMITS.source) }
}

function normalizeType(raw) {
  if (typeof raw !== 'string') return 'rule'
  const value = raw.trim()
  if (ENTRY_TYPES.includes(value)) return value
  const byLabel = ENTRY_TYPES.find((type) => TYPE_LABEL[type] === value)
  if (byLabel) return byLabel
  if (LEGACY_CATEGORY_TYPE[value]) return LEGACY_CATEGORY_TYPE[value]
  return 'rule'
}

function normalizeStatus(raw) {
  if (typeof raw !== 'string') return 'draft'
  const value = raw.trim()
  if (STATUSES.includes(value)) return value
  const byLabel = STATUSES.find((status) => STATUS_LABEL[status] === value)
  if (byLabel) return byLabel
  if (LEGACY_STATUS[value]) return LEGACY_STATUS[value]
  return 'draft'
}

function clampInt(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

function normalizeAutoPolicy(raw, legacyAutoObserve) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const mode = source.mode === 'off' || source.mode === 'smart'
    ? source.mode
    : legacyAutoObserve === false
      ? 'off'
      : DEFAULT_AUTO_POLICY.mode
  return {
    mode,
    idleMinutes: clampInt(source.idleMinutes, DEFAULT_AUTO_POLICY.idleMinutes, 1, 240),
    perSessionMax: clampInt(source.perSessionMax, DEFAULT_AUTO_POLICY.perSessionMax, 1, 8),
    dailyInboxMax: clampInt(source.dailyInboxMax, DEFAULT_AUTO_POLICY.dailyInboxMax, 1, 50),
    dailyCandidateMax: clampInt(source.dailyCandidateMax, DEFAULT_AUTO_POLICY.dailyCandidateMax, 0, 10),
    inboxTtlDays: clampInt(source.inboxTtlDays, DEFAULT_AUTO_POLICY.inboxTtlDays, 1, 90),
    candidateTtlDays: clampInt(source.candidateTtlDays, DEFAULT_AUTO_POLICY.candidateTtlDays, 1, 120)
  }
}

function normalizeIntake(raw, status, now) {
  const source = raw && typeof raw === 'object' ? raw : null
  if (!source) {
    if (status !== 'inbox') return null
    return {
      origin: 'legacy',
      basis: 'unknown',
      kind: 'durable',
      sessionId: '',
      cwd: '',
      evidenceQuote: '',
      hits: 1,
      sessionIds: [],
      suggestedAction: '',
      suggestionReason: '',
      snoozeUntil: '',
      archiveReason: '',
      legacyStatus: '',
      promotedAt: '',
      contextQuotes: [],
      needsReview: false
    }
  }
  const sessionIds = []
  for (const item of Array.isArray(source.sessionIds) ? source.sessionIds : []) {
    const id = cleanLine(item, 120)
    if (id && !sessionIds.includes(id)) sessionIds.push(id)
    if (sessionIds.length >= 20) break
  }
  return {
    origin: INTAKE_ORIGINS.includes(source.origin) ? source.origin : status === 'inbox' ? 'legacy' : 'auto',
    basis: INTAKE_BASES.includes(source.basis) ? source.basis : 'unknown',
    kind: INTAKE_KINDS.includes(source.kind) ? source.kind : 'durable',
    sessionId: cleanLine(source.sessionId, 120),
    cwd: cleanText(source.cwd, 400),
    evidenceQuote: cleanText(source.evidenceQuote, 600),
    hits: clampInt(source.hits, 1, 1, 100),
    sessionIds,
    suggestedAction: INTAKE_ACTIONS.includes(source.suggestedAction) ? source.suggestedAction : '',
    suggestionReason: cleanText(source.suggestionReason, 240),
    snoozeUntil: isIsoDate(source.snoozeUntil) ? source.snoozeUntil : '',
    archiveReason: cleanLine(source.archiveReason, 80),
    legacyStatus: source.legacyStatus === 'pending' || source.legacyStatus === 'review' ? source.legacyStatus : '',
    promotedAt: isIsoDate(source.promotedAt) ? source.promotedAt : '',
    contextQuotes: Array.isArray(source.contextQuotes) ? source.contextQuotes.slice(0, 10).map((q) => ({ role: cleanLine(q && q.role, 20), quote: cleanText(q && q.quote, 600) })).filter((q) => q.quote) : [],
    needsReview: Boolean(source.needsReview),
    decisionState: cleanLine(source.decisionState, 30),
    intakeKind: cleanLine(source.intakeKind, 30),
    subjectKey: cleanLine(source.subjectKey, 160),
    recordPolicy: source.recordPolicy === 'working_state' ? 'working_state' : source.recordPolicy === 'long_term' ? 'long_term' : '',
    supersedesSubject: cleanLine(source.supersedesSubject, 160),
    sessionId: cleanLine(source.sessionId, 120)
  }
}

function normalizeRootPath(raw) {
  const value = cleanText(raw, 400).trim()
  if (!value || !path.isAbsolute(value)) return ''
  const resolved = path.resolve(value)
  const root = path.parse(resolved).root
  return resolved === root ? root : resolved.replace(/[\\/]+$/, '')
}

function normalizeProjectRoots(raw) {
  const roots = []
  const seen = new Set()
  for (const item of Array.isArray(raw) ? raw : []) {
    const root = normalizeRootPath(item)
    if (!root) continue
    const key = root.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    roots.push(root)
    if (roots.length >= 8) break
  }
  return roots
}

function projectForCwd(projects, cwd) {
  const value = cleanText(cwd, 400).trim()
  if (!value || !path.isAbsolute(value)) return null
  const resolved = path.resolve(value)
  const needle = process.platform === 'win32' ? resolved.toLowerCase() : resolved
  let best = null
  let bestLength = -1
  for (const project of projects || []) {
    for (const root of project.roots || []) {
      const normalized = normalizeRootPath(root)
      if (!normalized) continue
      const prefix = process.platform === 'win32' ? normalized.toLowerCase() : normalized
      const inside = needle === prefix || needle.startsWith(prefix + path.sep) || (prefix.endsWith(path.sep) && needle.startsWith(prefix))
      if (inside && prefix.length > bestLength) {
        best = project
        bestLength = prefix.length
      }
    }
  }
  return best
}

function normalizeRelationType(raw) {
  if (typeof raw !== 'string') return 'references'
  const value = raw.trim()
  if (RELATION_TYPES.includes(value)) return value
  const byLabel = RELATION_TYPES.find((type) => RELATION_LABEL[type] === value)
  return byLabel || 'references'
}

function normalizeRelationStatus(raw) {
  if (typeof raw !== 'string') return 'suggested'
  const value = raw.trim()
  if (RELATION_STATUS.includes(value)) return value
  const byLabel = RELATION_STATUS.find((status) => RELATION_STATUS_LABEL[status] === value)
  return byLabel || 'suggested'
}

function normalizeCollectionColor(raw, index) {
  if (typeof raw === 'string' && COLLECTION_COLORS.includes(raw)) return raw
  return COLLECTION_COLORS[(index || 0) % COLLECTION_COLORS.length]
}

function isoNow() {
  return new Date().toISOString()
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !value) return false
  const stamp = Date.parse(value)
  return Number.isFinite(stamp)
}

function newEntryId() {
  return 'mem_' + Date.now().toString(36) + '_' + randomBytes(3).toString('hex')
}

function newRelationId() {
  return 'rel_' + Date.now().toString(36) + '_' + randomBytes(3).toString('hex')
}

function newCollectionId() {
  return 'col_' + Date.now().toString(36) + '_' + randomBytes(3).toString('hex')
}

function newProjectId() {
  return 'prj_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newViewId() {
  return 'view_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newFrameId() {
  return 'frm_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newVersionId() {
  return 'ver_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newEvidenceId() {
  return 'evd_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newProposalId() {
  return 'prp_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function newKnowledgeNodeId() {
  return 'knd_' + Date.now().toString(36) + '_' + randomBytes(3).toString('hex')
}

function newRecallId() {
  return 'rcl_' + Date.now().toString(36) + '_' + randomBytes(2).toString('hex')
}

function clamp01(value, fallback) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  if (num < 0) return 0
  if (num > 1) return 1
  return num
}

function deriveSummary(content, fallback) {
  const text = cleanText(content, LIMITS.body)
  const base = text || fallback || ''
  const flat = base
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (flat.length <= 140) return flat
  return flat.slice(0, 138) + '…'
}

// 第一层：一句话。给召回与列表用，必须是人能一口气念完的句子，不要电报体。
// 正文里常常是「- 结论：XXX」这种列表，先剥掉符号和冒号前的引导词再取第一句。
const BRIEF_LIMIT = 60
function deriveBrief(content, fallback) {
  const flat = String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_`>~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const first = flat.split(/(?<=[。！？!?；;])/).find((part) => part.trim().length >= 6) || flat
  const base = String(first || fallback || '')
    .replace(/^\s*(?:[-•·]\s*)?(?:结论|要点|一句话|核心|定义)\s*[:：]\s*/, '')
    .replace(/^\s*[-•·]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!base) return cleanLine(fallback, BRIEF_LIMIT)
  if (base.length <= BRIEF_LIMIT) return base
  // 截断时尽量停在逗号/顿号上，别把词劈成两半。
  const head = base.slice(0, BRIEF_LIMIT - 1)
  const cut = Math.max(
    head.lastIndexOf('，'),
    head.lastIndexOf('、'),
    head.lastIndexOf('；'),
    head.lastIndexOf('：')
  )
  if (cut >= Math.floor(BRIEF_LIMIT * 0.5)) return head.slice(0, cut) + '…'
  return head + '…'
}

function normalizeHistory(raw) {
  const source = Array.isArray(raw) ? raw : []
  const history = []
  for (const item of source) {
    if (!item || typeof item !== 'object') continue
    history.push({
      at: isIsoDate(item.at) ? item.at : isoNow(),
      note: cleanText(item.note, LIMITS.source)
    })
  }
  return history.slice(0, LIMITS.history)
}

function normalizeScope(raw) {
  return MEMORY_SCOPES.includes(raw) ? raw : 'project'
}

function normalizeProtection(raw, status) {
  if (PROTECTION_LEVELS.includes(raw)) return raw
  if (status === 'active' || status === 'archived') return 'confirmed'
  return 'normal'
}

function normalizeChangeType(raw) {
  return CHANGE_TYPES.includes(raw) ? raw : 'refine'
}

function normalizeVersion(raw, memoryId, index, now) {
  if (!raw || typeof raw !== 'object') return null
  const content = cleanText(raw.content !== undefined ? raw.content : raw.body, LIMITS.body)
  if (!content) return null
  return {
    id: cleanLine(raw.id, 64) || newVersionId(),
    memoryId,
    version: Number.isFinite(Number(raw.version)) ? Math.max(1, Math.trunc(Number(raw.version))) : index + 1,
    title: cleanLine(raw.title, LIMITS.title),
    brief: cleanLine(raw.brief, LIMITS.brief),
    content,
    deep: cleanText(raw.deep, LIMITS.deep),
    changeType: normalizeChangeType(raw.changeType),
    changeReason: cleanText(raw.changeReason || raw.reason, LIMITS.versionNote),
    evidenceIds: Array.isArray(raw.evidenceIds)
      ? raw.evidenceIds.map((item) => cleanLine(item, 64)).filter(Boolean).slice(0, 12)
      : [],
    sourceConversation: cleanLine(raw.sourceConversation, 120),
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    createdBy: cleanLine(raw.createdBy, 40) || 'ai'
  }
}

function normalizeEvidence(raw, memoryId, now) {
  if (!raw || typeof raw !== 'object') return null
  const content = cleanText(raw.content || raw.evidenceContent, LIMITS.evidenceNote)
  if (!content) return null
  return {
    id: cleanLine(raw.id, 64) || newEvidenceId(),
    memoryId: cleanLine(raw.memoryId, 64) || memoryId,
    sourceConversation: cleanLine(raw.sourceConversation, 120),
    sourceMessage: cleanLine(raw.sourceMessage, 120),
    content,
    evidenceType: EVIDENCE_TYPES.includes(raw.evidenceType || raw.type) ? raw.evidenceType || raw.type : 'statement',
    confidence: clamp01(raw.confidence, 0.6),
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now
  }
}

function normalizeProposal(raw, entryIds, now) {
  if (!raw || typeof raw !== 'object') return null
  const memoryId = cleanLine(raw.memoryId, 64)
  if (!entryIds.has(memoryId)) return null
  const proposedContent = cleanText(raw.proposedContent, LIMITS.body)
  if (!proposedContent) return null
  return {
    id: cleanLine(raw.id, 64) || newProposalId(),
    memoryId,
    title: cleanLine(raw.title, LIMITS.title),
    oldContent: cleanText(raw.oldContent, LIMITS.body),
    proposedContent,
    changeType: normalizeChangeType(raw.changeType),
    reason: cleanText(raw.reason || raw.note, LIMITS.proposalNote),
    evidenceIds: Array.isArray(raw.evidenceIds)
      ? raw.evidenceIds.map((item) => cleanLine(item, 64)).filter(Boolean).slice(0, 12)
      : [],
    confidence: clamp01(raw.confidence, 0.6),
    status: PROPOSAL_STATUSES.includes(raw.status) ? raw.status : 'pending',
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    decidedAt: isIsoDate(raw.decidedAt) ? raw.decidedAt : '',
    createdBy: cleanLine(raw.createdBy, 40) || 'ai'
  }
}

function normalizeRecall(raw, now) {
  if (!raw || typeof raw !== 'object') return null
  const task = cleanLine(raw.task, LIMITS.recallTask)
  if (!task) return null
  return {
    id: cleanLine(raw.id, 64) || newRecallId(),
    task,
    projectId: cleanLine(raw.projectId, 64),
    at: isIsoDate(raw.at || raw.createdAt) ? raw.at || raw.createdAt : now,
    ids: Array.isArray(raw.ids) ? raw.ids.map((item) => cleanLine(item, 64)).filter(Boolean).slice(0, 20) : [],
    outcome: RECALL_OUTCOMES.includes(raw.outcome) ? raw.outcome : 'served',
    note: cleanText(raw.note, LIMITS.recallNote),
    source: cleanLine(raw.source, 40) || 'agent',
    nodes: normalizeRecallNodes(raw.nodes),
    paths: normalizeRecallPaths(raw.paths)
  }
}



// 召回的「关系路径」：记忆是被哪个知识对象、经过哪条关系命中的。
// 只记录已经走过的跳（深度受限），用于调用记录里解释「为什么召回它」。
function normalizeRecallPaths(raw) {
  if (!Array.isArray(raw)) return []
  const list = []
  for (const item of raw) {
    if (!item || typeof item !== "object") continue
    const memoryId = cleanLine(item.memoryId, 64)
    if (!memoryId) continue
    const hops = []
    for (const hop of Array.isArray(item.hops) ? item.hops : []) {
      if (!hop || typeof hop !== "object") continue
      const kind = cleanLine(hop.kind, 16)
      if (kind !== "node" && kind !== "relation" && kind !== "memory") continue
      hops.push({
        kind,
        id: cleanLine(hop.id, 64),
        title: cleanLine(hop.title, LIMITS.nodeTitle),
        relationType: cleanLine(hop.relationType, 40)
      })
      if (hops.length >= 6) break
    }
    if (hops.length) list.push({ memoryId, hops })
    if (list.length >= 8) break
  }
  return list
}

function normalizeRecallNodes(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const list = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const id = cleanLine(item.id, 64)
    if (!id || seen.has(id)) continue
    seen.add(id)
    list.push({
      id,
      title: cleanLine(item.title, LIMITS.nodeTitle),
      nodeType: cleanLine(item.nodeType, 40),
      score: Math.max(0, Math.round(Number(item.score) || 0))
    })
    if (list.length >= 6) break
  }
  return list
}

function normalizeProject(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanLine(raw.id, 64) || fallbackId || newProjectId()
  const name = cleanLine(raw.name, LIMITS.projectName)
  if (!name) return null
  return {
    id,
    name,
    description: cleanText(raw.description, 600),
    color: cleanLine(raw.color, 24) || 'blue',
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 0,
    roots: normalizeProjectRoots(raw.roots),
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : isoNow()
  }
}

function normalizeFrameRect(raw) {
  if (!raw || typeof raw !== 'object') return null
  const num = (value) => {
    const n = Number(value)
    return Number.isFinite(n) ? Math.round(n) : null
  }
  const x = num(raw.x)
  const y = num(raw.y)
  const width = num(raw.w)
  const height = num(raw.h)
  if (x === null || y === null || width === null || height === null) return null
  if (Math.abs(width) < 4 || Math.abs(height) < 4) return null
  return {
    x: width < 0 ? x + width : x,
    y: height < 0 ? y + height : y,
    w: Math.abs(width),
    h: Math.abs(height)
  }
}

function normalizeFrame(raw, allowedIds, now) {
  if (!raw || typeof raw !== 'object') return null
  const name = cleanLine(raw.name, LIMITS.frameName)
  if (!name) return null
  const id = cleanLine(raw.id, 64) || newFrameId()
  const seen = new Set()
  const memberIds = []
  for (const member of Array.isArray(raw.memberIds) ? raw.memberIds : []) {
    const key = cleanLine(member, 64)
    if (!key || key === id || seen.has(key) || !allowedIds.has(key)) continue
    seen.add(key)
    memberIds.push(key)
    if (memberIds.length >= LIMITS.frameMembers) break
  }
  return {
    id,
    name,
    note: cleanText(raw.note, LIMITS.frameNote),
    color: normalizeCollectionColor(raw.color),
    rect: normalizeFrameRect(raw.rect),
    // nodeId：这个命名集合挂在哪个知识对象下面。空串=还没归属，进「未归属集合」。
    nodeId: cleanLine(raw.nodeId, 64),
    memberIds,
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isIsoDate(raw.updatedAt) ? raw.updatedAt : isIsoDate(raw.createdAt) ? raw.createdAt : now
  }
}

function normalizeLayout(raw, entryIds) {
  const source = raw && typeof raw === 'object' ? raw.positions || raw : {}
  const positions = {}
  let count = 0
  for (const key of Object.keys(source || {})) {
    if (!entryIds.has(key) || count >= 4000) continue
    const point = source[key]
    const x = Number(point && point.x)
    const y = Number(point && point.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    positions[key] = { x: Math.round(x), y: Math.round(y) }
    count += 1
  }
  // 「从视图隐藏」是纯视觉状态：只影响画布，不影响归属与业务数据。
  const hiddenSource = raw && Array.isArray(raw.hidden) ? raw.hidden : []
  const hidden = []
  for (const key of hiddenSource) {
    const id = cleanLine(key, 64)
    if (!id || !entryIds.has(id) || hidden.indexOf(id) >= 0) continue
    hidden.push(id)
    if (hidden.length >= 4000) break
  }
  return {
    positions,
    hidden,
    updatedAt: raw && isIsoDate(raw.updatedAt) ? raw.updatedAt : ''
  }
}

function normalizeEntry(raw, projectIds, now) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanLine(raw.id, 64) || newEntryId()
  const legacySummary = cleanText(raw.summary, LIMITS.summary)
  const body = cleanText(raw.body !== undefined ? raw.body : raw.content, LIMITS.body)
  const title = cleanLine(raw.title, LIMITS.title) || cleanLine(legacySummary, 60) || '未命名记忆'
  const content = body || legacySummary
  // 三层记忆：brief 一句话（召回默认只给这个）/ content 详情 / deep 最深。
  // 旧数据没有分层，按「摘要 → 正文第一句」的顺序回填一句话，不凭空造内容。
  const deep = cleanText(raw.deep !== undefined ? raw.deep : raw.deepDetail, LIMITS.deep)
  const brief =
    cleanLine(raw.brief !== undefined ? raw.brief : raw.oneLine, LIMITS.brief) ||
    (legacySummary && legacySummary.length <= BRIEF_LIMIT ? legacySummary : '') ||
    deriveBrief(content, title)
  const createdAt = isIsoDate(raw.createdAt) ? raw.createdAt : now
  const updatedAt = isIsoDate(raw.updatedAt) ? raw.updatedAt : createdAt
  const legacy =
    raw.legacy && typeof raw.legacy === 'object'
      ? {
          category: cleanLine(raw.legacy.category, 40),
          status: cleanLine(raw.legacy.status, 40),
          summary: cleanText(raw.legacy.summary, LIMITS.summary)
        }
      : null
  const projectId = projectIds.has(cleanLine(raw.projectId, 64))
    ? cleanLine(raw.projectId, 64)
    : projectIds.has(DEFAULT_PROJECT_ID)
      ? DEFAULT_PROJECT_ID
      : Array.from(projectIds)[0] || DEFAULT_PROJECT_ID
  const status = normalizeStatus(raw.status)
  const intake = normalizeIntake(raw.intake, status, now)
  const versions = []
  const versionIds = new Set()
  for (const item of Array.isArray(raw.versions) ? raw.versions : []) {
    const version = normalizeVersion(item, id, versions.length, now)
    if (!version || versionIds.has(version.id)) continue
    versionIds.add(version.id)
    versions.push(version)
    if (versions.length >= LIMITS.versions) break
  }
  if (!versions.length) {
    versions.push({
      id: newVersionId(),
      memoryId: id,
      version: 1,
      title,
      brief: brief || '',
      content,
      deep: deep || '',
      changeType: 'create',
      changeReason: '迁移自旧版本数据',
      evidenceIds: [],
      sourceConversation: '',
      createdAt,
      createdBy: 'system'
    })
  }
  const evidence = []
  const evidenceIds = new Set()
  for (const item of Array.isArray(raw.evidence) ? raw.evidence : []) {
    const record = normalizeEvidence(item, id, now)
    if (!record || evidenceIds.has(record.id)) continue
    evidenceIds.add(record.id)
    evidence.push(record)
    if (evidence.length >= LIMITS.evidence) break
  }
  const source = normalizeSource(raw.source)
  // 每条记忆都必须能说清「哪来的」：有来源标注就用标注，没有就明确记为
  // 迁移遗留（未标注来源），不当成凭空出现的知识。
  if (!evidence.length) {
    evidence.push({
      id: newEvidenceId(),
      memoryId: id,
      sourceConversation: cleanLine(raw.sourceConversation, 120),
      sourceMessage: '',
      content:
        cleanText(source.label, LIMITS.evidenceNote) ||
        '迁移自旧版本数据（人工录入，未标注来源）',
      evidenceType: raw.evidenceType && EVIDENCE_TYPES.includes(raw.evidenceType) ? raw.evidenceType : 'statement',
      confidence: cleanText(source.label, LIMITS.evidenceNote) ? 0.7 : 0.5,
      createdAt
    })
  }
  const versions2 = versions.slice(-LIMITS.versions)
  return {
    id,
    title,
    summary: legacySummary || deriveSummary(content, title),
    brief,
    content,
    deep,
    type: normalizeType(raw.type || raw.category),
    domains: normalizeDomains(raw.domains),
    tags: normalizeTags(raw.tags || raw.tag),
    status,
    intake,
    scope: normalizeScope(raw.scope),
    projectId,
    confidence: clamp01(raw.confidence, status === 'active' ? 0.85 : 0.6),
    importance: clamp01(raw.importance, raw.pinned ? 0.9 : 0.5),
    protectionLevel: normalizeProtection(raw.protectionLevel || raw.protection, status),
    source,
    facts: normalizeFacts(raw.facts),
    pinned: Boolean(raw.pinned),
    favorite: Boolean(raw.favorite || raw.starred),
    usageCount: Number.isFinite(Number(raw.usageCount)) ? Math.max(0, Math.trunc(Number(raw.usageCount))) : 0,
    lastUsedAt: isIsoDate(raw.lastUsedAt) ? raw.lastUsedAt : '',
    evidenceCount: evidence.length,
    currentVersion: versions2.length,
    supersedes: cleanLine(raw.supersedes, 64),
    supersededBy: cleanLine(raw.supersededBy, 64),
    supersededByDecision: cleanLine(raw.supersededByDecision, 30),
    subjectKey: cleanLine(raw.subjectKey, 160),
    decisionState: cleanLine(raw.decisionState, 30),
    intakeKind: cleanLine(raw.intakeKind, 30),
    recordPolicy: raw.recordPolicy === 'working_state' ? 'working_state' : raw.recordPolicy === 'long_term' ? 'long_term' : '',
    expiresAt: isIsoDate(raw.expiresAt) ? raw.expiresAt : '',
    validFrom: isIsoDate(raw.validFrom) ? raw.validFrom : createdAt,
    validTo: isIsoDate(raw.validTo) ? raw.validTo : '',
    observedAt: isIsoDate(raw.observedAt) ? raw.observedAt : updatedAt,
    lastVerifiedAt: isIsoDate(raw.lastVerifiedAt) ? raw.lastVerifiedAt : '',
    sourceVersion: cleanLine(raw.sourceVersion, 120),
    epistemic: cleanLine(raw.epistemic, 40),
    sourceDocumentId: cleanLine(raw.sourceDocumentId, 64),
    sourceDocumentPath: cleanText(raw.sourceDocumentPath, 400),
    sourceStatus: cleanLine(raw.sourceStatus, 40),
    needsRevalidation: Boolean(raw.needsRevalidation),
    versions: versions2,
    evidence,
    nodeIds: uniqueIds(raw.nodeIds || raw.knowledgeNodeIds),
    parentNodeId: cleanLine(raw.parentNodeId, 64),
    createdAt,
    updatedAt,
    history: normalizeHistory(raw.history),
    legacy: legacy && (legacy.category || legacy.status || legacy.summary) ? legacy : null
  }
}

function relationEnds(raw) {
  if (!raw || typeof raw !== 'object') return null
  const legacySource = cleanLine(raw.sourceMemoryId || raw.from, 64)
  const legacyTarget = cleanLine(raw.targetMemoryId || raw.to, 64)
  const sourceId = cleanLine(raw.sourceId, 64) || legacySource
  const targetId = cleanLine(raw.targetId, 64) || legacyTarget
  if (!sourceId || !targetId) return null
  const sourceType = raw.sourceType === 'node' || raw.sourceType === 'memory' ? raw.sourceType : legacySource ? 'memory' : ''
  const targetType = raw.targetType === 'node' || raw.targetType === 'memory' ? raw.targetType : legacyTarget ? 'memory' : ''
  return { sourceId, targetId, sourceType, targetType }
}

// 关系两端可以是记忆（memory）或知识对象（node）。
// 旧数据只带 sourceMemoryId / targetMemoryId，一律按记忆端点处理。
function normalizeRelation(raw, ends, now) {
  if (!raw || typeof raw !== 'object') return null
  const memoryIds = ends instanceof Set ? ends : ends.memory
  const nodeIds = ends instanceof Set ? new Set() : ends.node
  const pair = relationEnds(raw)
  if (!pair) return null
  const pickType = (id, declared, legacyId) => {
    if (declared === 'node') return nodeIds.has(id) ? 'node' : ''
    if (declared === 'memory') return memoryIds.has(id) ? 'memory' : ''
    if (legacyId) return memoryIds.has(id) ? 'memory' : ''
    if (nodeIds.has(id)) return 'node'
    if (memoryIds.has(id)) return 'memory'
    return ''
  }
  const sourceType = pickType(pair.sourceId, pair.sourceType, cleanLine(raw.sourceMemoryId || raw.from, 64))
  const targetType = pickType(pair.targetId, pair.targetType, cleanLine(raw.targetMemoryId || raw.to, 64))
  if (!sourceType || !targetType) return null
  if (sourceType === targetType && pair.sourceId === pair.targetId) return null
  const status = normalizeRelationStatus(raw.status)
  const relation = {
    id: cleanLine(raw.id, 64) || newRelationId(),
    sourceType,
    sourceId: pair.sourceId,
    targetType,
    targetId: pair.targetId,
    relationType: normalizeRelationType(raw.relationType || raw.type),
    description: cleanText(raw.description || raw.label || raw.note, LIMITS.relationNote),
    status,
    confidence: clamp01(raw.confidence, status === 'confirmed' ? 0.9 : 0.55),
    evidence: cleanText(raw.evidence, LIMITS.relationNote),
    source: raw.createdBy === 'ai' || raw.source === 'ai' ? 'ai' : raw.source === 'user' || raw.createdBy === 'user' ? 'user' : 'system',
    origin: cleanLine(raw.origin, 24),
    createdBy: cleanLine(raw.createdBy, 40) || 'user',
    validFrom: isIsoDate(raw.validFrom) ? raw.validFrom : '',
    validTo: isIsoDate(raw.validTo) ? raw.validTo : '',
    decidedAt: isIsoDate(raw.decidedAt) ? raw.decidedAt : '',
    decidedEvidenceHash: cleanLine(raw.decidedEvidenceHash, 80),
    autoConfirmedAt: isIsoDate(raw.autoConfirmedAt) ? raw.autoConfirmedAt : '',
    autoConfirmedBy: cleanLine(raw.autoConfirmedBy, 40),
    autoConfirmReason: cleanText(raw.autoConfirmReason, 400),
    dedupeMergedInto: cleanLine(raw.dedupeMergedInto, 64),
    dedupeReason: cleanLine(raw.dedupeReason, 80),
    reopenedAt: isIsoDate(raw.reopenedAt) ? raw.reopenedAt : '',
    reopenedBy: cleanLine(raw.reopenedBy, 40),
    importantReason: cleanText(raw.importantReason, 300),
    theme: cleanLine(raw.theme, 120),
    evidenceDetails: Array.isArray(raw.evidenceDetails) ? raw.evidenceDetails.filter((d) => typeof d === 'string' || (d && typeof d === 'object')).slice(0, 20).map((d) => typeof d === 'string' ? d : { ...d, text: cleanText(d.text || d.quote || d.description || '', 800) }) : [],
    verifiedReferences: Array.isArray(raw.verifiedReferences) ? raw.verifiedReferences.filter((d) => typeof d === 'string' || (d && typeof d === 'object')).slice(0, 20) : [],
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isIsoDate(raw.updatedAt) ? raw.updatedAt : isIsoDate(raw.createdAt) ? raw.createdAt : now
  }
  // 兼容字段：老代码按 sourceMemoryId / targetMemoryId 读写。
  relation.sourceMemoryId = sourceType === 'memory' ? relation.sourceId : ''
  relation.targetMemoryId = targetType === 'memory' ? relation.targetId : ''
  return relation
}

function normalizeNodeAttributes(raw) {
  const list = []
  const seen = new Set()
  const items = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw) : Array.isArray(raw) ? raw.map((item) => [item && item.label, item && item.value]) : []
  for (const [label, value] of items) {
    const key = cleanLine(label, LIMITS.nodeAlias)
    if (!key || seen.has(key)) continue
    const text = cleanText(typeof value === 'string' || typeof value === 'number' ? value : value && (value.text || value.value), LIMITS.attributeValue)
    if (!text) continue
    seen.add(key)
    list.push({ label: key, value: text })
    if (list.length >= LIMITS.nodeAttributes) break
  }
  return list
}

function normalizeNodeSteps(raw) {
  const steps = []
  const items = Array.isArray(raw) ? raw : []
  for (const item of items) {
    const title = cleanLine(item && (item.title || item.name), LIMITS.nodeTitle)
    if (!title) continue
    steps.push({
      id: cleanLine(item.id, 64) || 'stp_' + (steps.length + 1).toString(36) + '_' + randomBytes(2).toString('hex'),
      title,
      note: cleanText(item.note || item.description, LIMITS.attributeValue),
      memoryIds: Array.isArray(item.memoryIds) ? item.memoryIds.map((id) => cleanLine(id, 64)).filter(Boolean).slice(0, 40) : []
    })
    if (steps.length >= 40) break
  }
  return steps
}

function normalizeNodeVersions(raw, node, now) {
  const list = []
  const source = Array.isArray(raw) ? raw : []
  for (const item of source) {
    if (!item || typeof item !== 'object') continue
    const title = cleanLine(item.title, LIMITS.nodeTitle)
    if (!title) continue
    list.push({
      id: cleanLine(item.id, 64) || newVersionId(),
      version: Math.max(1, Math.round(Number(item.version) || list.length + 1)),
      title,
      description: cleanText(item.description, LIMITS.nodeDescription),
      nodeType: KNOWLEDGE_NODE_TYPES.indexOf(item.nodeType) >= 0 ? item.nodeType : node.nodeType,
      status: NODE_STATUSES.indexOf(item.status) >= 0 ? item.status : node.status,
      stepTitles: Array.isArray(item.steps) ? item.steps.map((step) => cleanLine(step && step.title, LIMITS.stepTitle)).filter(Boolean).join('\u0000') : cleanLine(item.stepTitles, 2000),
      steps: normalizeNodeSteps(item.steps),
      changeType: cleanLine(item.changeType, 24) || 'edit',
      changeReason: cleanText(item.changeReason, LIMITS.versionNote),
      createdAt: isIsoDate(item.createdAt) ? item.createdAt : now,
      createdBy: cleanLine(item.createdBy, 24) || 'user'
    })
    if (list.length >= LIMITS.versions) break
  }
  return list
}

function normalizeKnowledgeNode(raw, projectIds, now) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanLine(raw.id, 64) || newKnowledgeNodeId()
  const title = cleanLine(raw.title || raw.name, LIMITS.nodeTitle)
  if (!title) return null
  const nodeType = KNOWLEDGE_NODE_TYPES.indexOf(raw.nodeType || raw.type) >= 0 ? raw.nodeType || raw.type : 'concept'
  const projectId = cleanLine(raw.projectId, 64)
  const status = NODE_STATUSES.indexOf(raw.status) >= 0 ? raw.status : 'active'
  const attributes = normalizeNodeAttributes(raw.attributes)
  const steps = normalizeNodeSteps(raw.steps || (raw.attributes && raw.attributes.steps))
  if (steps.length) attributes.push({ label: 'steps', value: String(steps.length) + ' 步' })
  const aliases = []
  for (const item of Array.isArray(raw.aliases) ? raw.aliases : []) {
    const alias = cleanLine(item, LIMITS.nodeAlias)
    if (!alias || aliases.indexOf(alias) >= 0) continue
    aliases.push(alias)
    if (aliases.length >= LIMITS.nodeAliases) break
  }
  const node = {
    id,
    title,
    description: cleanText(raw.description || raw.summary || raw.content, LIMITS.nodeDescription),
    nodeType,
    scope: normalizeScope(raw.scope),
    projectId: projectIds.has(projectId) ? projectId : '',
    parentNodeId: cleanLine(raw.parentNodeId, 64),
    attributes,
    steps,
    aliases,
    tags: normalizeTags(raw.tags),
    status,
    confidence: clamp01(raw.confidence, status === 'active' ? 0.8 : 0.5),
    importance: clamp01(raw.importance, 0.5),
    sourceMemoryIds: uniqueIds(raw.sourceMemoryIds).slice(0, LIMITS.nodeMemories),
    relatedMemoryIds: uniqueIds(raw.relatedMemoryIds || raw.memoryIds).slice(0, LIMITS.nodeMemories),
    mergedIntoId: cleanLine(raw.mergedIntoId, 64),
    origin: cleanLine(raw.origin, 24) || (raw.createdBy === 'ai' ? 'ai' : 'user'),
    // 3.1 自动结构字段必须随经典 JSON 投影往返保留；否则经典保存会把 AI 推断误降级/丢失。
    structureState: raw.structureState === 'inferred' || raw.structureState === 'confirmed' ? raw.structureState : '',
    inferred: raw.inferred === true,
    autoKey: cleanLine(raw.autoKey, 160),
    locked: raw.locked === true,
    manualTitle: raw.manualTitle === true,
    manualParent: raw.manualParent === true,
    manualMembers: raw.manualMembers === true,
    ambiguous: raw.ambiguous === true,
    evidence: Array.isArray(raw.evidence) ? raw.evidence.filter((item) => item && (typeof item === 'object' || typeof item === 'string')).slice(0, 60) : [],
    lastBuiltAt: isIsoDate(raw.lastBuiltAt) ? raw.lastBuiltAt : '',
    acceptedAt: isIsoDate(raw.acceptedAt) ? raw.acceptedAt : '',
    archivedAt: isIsoDate(raw.archivedAt) ? raw.archivedAt : '',
    archivedReason: cleanLine(raw.archivedReason, 160),
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isIsoDate(raw.updatedAt) ? raw.updatedAt : isIsoDate(raw.createdAt) ? raw.createdAt : now
  }
  node.versions = normalizeNodeVersions(raw.versions, node, now)
  if (!node.versions.length) {
    node.versions.push({
      id: newVersionId(),
      version: 1,
      title: node.title,
      description: node.description,
      nodeType: node.nodeType,
      status: node.status,
      changeType: 'create',
      changeReason: '',
      createdAt: node.createdAt,
      createdBy: node.origin === 'ai' ? 'ai' : 'user'
    })
  }
  node.currentVersion = node.versions[node.versions.length - 1].version
  return node
}

function uniqueIds(raw) {
  const out = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const id = cleanLine(item, 64)
    if (!id || out.indexOf(id) >= 0) continue
    out.push(id)
  }
  return out
}
function normalizeCollection(raw, entryIds, projectIds, now, index) {
  if (!raw || typeof raw !== 'object') return null
  const members = []
  const seen = new Set()
  const rawMembers = Array.isArray(raw.memberIds) ? raw.memberIds : []
  for (const item of rawMembers) {
    const id = cleanLine(item, 64)
    if (!entryIds.has(id) || seen.has(id)) continue
    seen.add(id)
    members.push(id)
    if (members.length >= LIMITS.collectionMembers) break
  }
  const name = cleanLine(raw.name, LIMITS.collectionName)
  const legacy =
    raw.legacy && typeof raw.legacy === 'object'
      ? {
          category: cleanLine(raw.legacy.category, 40),
          status: cleanLine(raw.legacy.status, 40),
          summary: cleanText(raw.legacy.summary, LIMITS.summary)
        }
      : null
  const projectId = projectIds.has(cleanLine(raw.projectId, 64)) ? cleanLine(raw.projectId, 64) : DEFAULT_PROJECT_ID
  return {
    id: cleanLine(raw.id, 64) || newCollectionId(),
    name: name || '未命名集合',
    description: cleanText(raw.description || raw.note, LIMITS.collectionNote),
    projectId,
    tags: normalizeTags(raw.tags),
    memberIds: members,
    color: normalizeCollectionColor(raw.color, index),
    source: COLLECTION_SOURCES.includes(raw.source) ? raw.source : 'manual',
    status: COLLECTION_STATUS.includes(raw.status) ? raw.status : 'confirmed',
    reasons: Array.isArray(raw.reasons) ? raw.reasons.map((item) => cleanText(item, 200)).filter(Boolean).slice(0, 8) : [],
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : now,
    updatedAt: isIsoDate(raw.updatedAt) ? raw.updatedAt : now
  }
}

function normalizeView(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = cleanLine(raw.name, LIMITS.viewName)
  if (!name) return null
  const filters = raw.filters && typeof raw.filters === 'object' ? raw.filters : {}
  return {
    id: cleanLine(raw.id, 64) || newViewId(),
    name,
    filters: {
      types: Array.isArray(filters.types) ? filters.types.filter((item) => ENTRY_TYPES.includes(item)) : [],
      domains: normalizeDomains(filters.domains),
      statuses: Array.isArray(filters.statuses) ? filters.statuses.filter((item) => STATUSES.includes(item)) : [],
      relationTypes: Array.isArray(filters.relationTypes)
        ? filters.relationTypes.filter((item) => RELATION_TYPES.includes(item))
        : [],
      collectionId: cleanLine(filters.collectionId, 64),
      projectId: cleanLine(filters.projectId, 64),
      showOffline: filters.showOffline !== false
    },
    createdAt: isIsoDate(raw.createdAt) ? raw.createdAt : isoNow()
  }
}

function migrateStore(parsed) {
  const now = isoNow()
  const fromVersion = Number(parsed.version) || 1
  const rawProjects = Array.isArray(parsed.projects) ? parsed.projects : []
  const projects = []
  const projectIds = new Set()
  for (const item of rawProjects) {
    const project = normalizeProject(item)
    if (!project || projectIds.has(project.id)) continue
    projectIds.add(project.id)
    projects.push(project)
    if (projects.length >= LIMITS.projects) break
  }
  if (!projects.length) {
    projects.push({
      id: DEFAULT_PROJECT_ID,
      name: DEFAULT_PROJECT_NAME,
      description: '游戏策划工作中产生的系统规则、数值口径与设计结论。',
      color: 'blue',
      roots: [],
      createdAt: now
    })
    projectIds.add(DEFAULT_PROJECT_ID)
  }

  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : []
  const entries = []
  const entryIds = new Set()
  for (const item of rawEntries) {
    if (item && typeof item === 'object' && !item.legacy && item.category) {
      item.legacy = { category: item.category, status: item.status, summary: item.summary }
    }
    let source = item
    // v7 → v8：旧的自动候选/待复核不再压在人审队列里，统一降为收件箱，保留原状态便于追溯。
    if (fromVersion < 8 && item && typeof item === 'object' && (item.status === 'pending' || item.status === 'review')) {
      source = Object.assign({}, item, {
        status: 'inbox',
        expiresAt: new Date(Date.parse(now) + 30 * 24 * 60 * 60 * 1000).toISOString(),
        intake: Object.assign({}, item.intake || {}, {
          origin: 'legacy',
          basis: 'unknown',
          kind: 'durable',
          legacyStatus: item.status
        })
      })
    }
    const entry = normalizeEntry(source, projectIds, now)
    if (!entry || entryIds.has(entry.id)) continue
    entryIds.add(entry.id)
    entries.push(entry)
  }

  // 记忆框要先落库：关系两端允许是记忆框，校验关系时需要知道哪些框存在。
  const frames = []
  const frameIds = new Set()
  const rawFrames = Array.isArray(parsed.frames) ? parsed.frames : []
  // 记忆框可以互相嵌套，所以归一化成员时要知道「所有框」的 id，而不是只有条目。
  for (const item of rawFrames) {
    const rawId = cleanLine(item && item.id, 64)
    if (rawId) frameIds.add(rawId)
  }
  const frameMemberIds = new Set(entryIds)
  frameIds.forEach((id) => frameMemberIds.add(id))
  for (const item of rawFrames) {
    const frame = normalizeFrame(item, frameMemberIds, now)
    if (!frame || frames.some((existing) => existing.id === frame.id)) continue
    frames.push(frame)
    if (frames.length >= LIMITS.frames) break
  }
  frameIds.clear()
  frames.forEach((frame) => frameIds.add(frame.id))
  // 知识对象必须在关系之前归一化：关系两端可以是记忆、记忆区或知识对象。
  const nodes = []
  const nodeIdSet = new Set()
  for (const item of Array.isArray(parsed.nodes) ? parsed.nodes : []) {
    const node = normalizeKnowledgeNode(item, projectIds, now)
    if (!node || nodeIdSet.has(node.id)) continue
    nodeIdSet.add(node.id)
    nodes.push(node)
    if (nodes.length >= LIMITS.nodes) break
  }
  // 每个项目至少有一个 project 节点：项目本身就是一个稳定的知识对象。
  for (const project of projects) {
    if (nodes.some((node) => node.nodeType === 'project' && node.projectId === project.id)) continue
    nodes.unshift(
      normalizeKnowledgeNode(
        {
          title: project.name,
          description: project.description || '',
          nodeType: 'project',
          scope: 'project',
          projectId: project.id,
          status: 'active',
          origin: 'user',
          createdAt: project.createdAt || now
        },
        projectIds,
        now
      )
    )
    if (nodes.length >= LIMITS.nodes) break
  }
  nodes.forEach((node) => nodeIdSet.add(node.id))

  const memoryIds = new Set(entryIds)
  frameIds.forEach((id) => memoryIds.add(id))
  // 布局坐标只关心记忆与记忆区（知识对象不参与画布位置计算，另有视图布局）。
  const nodeIds = new Set(memoryIds)
  const ends = { memory: memoryIds, node: nodeIdSet }

  const relations = []
  const relationKeys = new Set()
  const rawRelations = Array.isArray(parsed.relations) ? parsed.relations : []
  for (const item of rawRelations) {
    const relation = normalizeRelation(item, ends, now)
    if (!relation) continue
    const key = relation.sourceType + '\u0000' + relation.sourceId + '\u0000' + relation.targetType + '\u0000' + relation.targetId + '\u0000' + relation.relationType
    if (relationKeys.has(key)) continue
    relationKeys.add(key)
    relations.push(relation)
    if (relations.length >= LIMITS.relations) break
  }

  if (!rawRelations.length) {
    for (const item of rawEntries) {
      if (!item || !Array.isArray(item.links)) continue
      for (const link of item.links) {
        const relation = normalizeRelation(
          {
            sourceType: 'memory',
            sourceId: item.id,
            targetType: 'memory',
            targetId: link && (link.to || link.targetId),
            relationType: 'references',
            description: link && link.label,
            status: 'confirmed',
            createdBy: 'user',
            createdAt: item.updatedAt || item.createdAt
          },
          ends,
          now
        )
        if (!relation) continue
        const key = relation.sourceType + '\u0000' + relation.sourceId + '\u0000' + relation.targetType + '\u0000' + relation.targetId + '\u0000' + relation.relationType
        if (relationKeys.has(key)) continue
        relationKeys.add(key)
        relations.push(relation)
      }
    }
  }

  const collections = []
  const collectionIds = new Set()
  // 集合成员既可以是一条记忆，也可以是一个知识对象。
  const collectionMembers = new Set(entryIds)
  nodeIdSet.forEach((id) => collectionMembers.add(id))
  const rawCollections = Array.isArray(parsed.collections)
    ? parsed.collections
    : Array.isArray(parsed.regions)
      ? parsed.regions.map((region) => ({
          id: region.id,
          name: region.name,
          description: region.note,
          memberIds: region.memberIds,
          color: region.color,
          source: 'manual',
          status: 'confirmed',
          createdAt: region.createdAt,
          updatedAt: region.updatedAt
        }))
      : []
  for (const item of rawCollections) {
    const collection = normalizeCollection(item, collectionMembers, projectIds, now, collections.length)
    if (!collection || collectionIds.has(collection.id)) continue
    collectionIds.add(collection.id)
    collections.push(collection)
    if (collections.length >= LIMITS.collections) break
  }

  const views = []
  for (const item of Array.isArray(parsed.views) ? parsed.views : []) {
    const view = normalizeView(item)
    if (!view) continue
    views.push(view)
    if (views.length >= LIMITS.views) break
  }

  const proposals = []
  const proposalIds = new Set()
  for (const item of Array.isArray(parsed.proposals) ? parsed.proposals : []) {
    const proposal = normalizeProposal(item, entryIds, now)
    if (!proposal || proposalIds.has(proposal.id)) continue
    proposalIds.add(proposal.id)
    proposals.push(proposal)
    if (proposals.length >= LIMITS.proposals) break
  }

  const recalls = []
  for (const item of Array.isArray(parsed.recalls) ? parsed.recalls : []) {
    const recall = normalizeRecall(item, now)
    if (!recall) continue
    recalls.push(recall)
    if (recalls.length >= LIMITS.recalls) break
  }

  projects.sort((left, right) => (left.order || 0) - (right.order || 0) || String(left.createdAt).localeCompare(String(right.createdAt)))
  projects.forEach((project, index) => {
    project.order = index * 10
  })

  // 记忆与知识对象的双向关联：node.relatedMemoryIds 是主表，entry.nodeIds 由它推导。
  const nodeMemoryMap = new Map()
  for (const node of nodes) {
    const linked = node.relatedMemoryIds.filter((id) => entryIds.has(id))
    node.relatedMemoryIds = linked
    node.sourceMemoryIds = node.sourceMemoryIds.filter((id) => entryIds.has(id))
    for (const id of linked) {
      if (!nodeMemoryMap.has(id)) nodeMemoryMap.set(id, [])
      nodeMemoryMap.get(id).push(node.id)
    }
  }
  for (const entry of entries) {
    const direct = uniqueIds(entry.nodeIds).filter((id) => nodeIdSet.has(id))
    const derived = nodeMemoryMap.get(entry.id) || []
    entry.nodeIds = uniqueIds(direct.concat(derived))
    entry.parentNodeId = entry.nodeIds[0] || ''
  }
  for (const node of nodes) {
    if (node.parentNodeId && !nodeIdSet.has(node.parentNodeId)) node.parentNodeId = ''
    if (node.parentNodeId === node.id) node.parentNodeId = ''
    if (node.mergedIntoId && (!nodeIdSet.has(node.mergedIntoId) || node.mergedIntoId === node.id)) node.mergedIntoId = ''
  }

  const layout = normalizeLayout(parsed.layout, nodeIds)

  return { version: STORE_VERSION, projects, entries, nodes, relations, collections, views, proposals, recalls, frames, layout }
}

function pruneStore(store) {
  const entryIds = new Set(store.entries.map((entry) => entry.id))
  const nodeIds = new Set(entryIds)
  ;(store.frames || []).forEach((frame) => nodeIds.add(frame.id))
  const knowledgeIds = new Set((store.nodes || []).map((node) => node.id))
  // 知识对象也在画布上：它的坐标、隐藏状态都属于画布节点。
  knowledgeIds.forEach((id) => nodeIds.add(id))
  const alive = (type, id) => (type === 'node' ? knowledgeIds.has(id) : nodeIds.has(id))
  // 知识对象是节点的主表：记忆上的 nodeIds / parentNodeId 跟着它修正。
  const nodeMemoryMap = new Map()
  for (const node of store.nodes || []) {
    node.relatedMemoryIds = (node.relatedMemoryIds || []).filter((id) => entryIds.has(id))
    node.sourceMemoryIds = (node.sourceMemoryIds || []).filter((id) => entryIds.has(id))
    if (node.parentNodeId && (!knowledgeIds.has(node.parentNodeId) || node.parentNodeId === node.id)) node.parentNodeId = ''
    if (node.mergedIntoId && !knowledgeIds.has(node.mergedIntoId)) node.mergedIntoId = ''
    for (const id of node.relatedMemoryIds) {
      if (!nodeMemoryMap.has(id)) nodeMemoryMap.set(id, [])
      nodeMemoryMap.get(id).push(node.id)
    }
  }
  for (const entry of store.entries) {
    const direct = uniqueIds(entry.nodeIds).filter((id) => knowledgeIds.has(id))
    entry.nodeIds = uniqueIds(direct.concat(nodeMemoryMap.get(entry.id) || []))
    entry.parentNodeId = entry.nodeIds[0] || ''
  }
  store.relations = store.relations.filter((relation) => {
    const sourceType = relation.sourceType || 'memory'
    const targetType = relation.targetType || 'memory'
    const sourceId = relation.sourceId || relation.sourceMemoryId
    const targetId = relation.targetId || relation.targetMemoryId
    return alive(sourceType, sourceId) && alive(targetType, targetId)
  })
  const collectionAlive = new Set(entryIds)
  knowledgeIds.forEach((id) => collectionAlive.add(id))
  for (const collection of store.collections) {
    const members = []
    const seen = new Set()
    for (const id of collection.memberIds) {
      if (!collectionAlive.has(id) || seen.has(id)) continue
      seen.add(id)
      members.push(id)
    }
    collection.memberIds = members
  }
  if (Array.isArray(store.proposals)) {
    store.proposals = store.proposals.filter((proposal) => entryIds.has(proposal.memoryId))
  }
  if (Array.isArray(store.recalls)) {
    for (const recall of store.recalls) {
      recall.ids = recall.ids.filter((id) => entryIds.has(id))
    }
    store.recalls = store.recalls.filter((recall) => recall.ids.length > 0 || recall.outcome !== 'served')
  }
  if (Array.isArray(store.frames)) {
    for (const frame of store.frames) {
      frame.memberIds = frame.memberIds.filter((id) => entryIds.has(id))
    }
  }
  if (store.layout && store.layout.positions) {
    const next = {}
    for (const key of Object.keys(store.layout.positions)) {
      if (nodeIds.has(key)) next[key] = store.layout.positions[key]
    }
    store.layout.positions = next
    if (Array.isArray(store.layout.hidden)) {
      store.layout.hidden = store.layout.hidden.filter((id) => nodeIds.has(id))
    }
  }
  pruneFrameMembers(store)
  return store
}

// 记忆框是「命名集合」：由人挂到某个知识对象下面，成员由人决定。
// 只要知道每个节点的坐标，成员就不该依赖用户手动维护。
function nodeCenters(store) {
  const centers = new Map()
  const positions = (store.layout && store.layout.positions) || {}
  ;(store.entries || []).forEach((entry) => {
    const point = positions[entry.id]
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      centers.set(entry.id, { x: point.x, y: point.y })
    }
  })
  ;(store.nodes || []).forEach((node) => {
    const point = positions[node.id]
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      centers.set(node.id, { x: point.x, y: point.y })
    }
  })
  ;(store.frames || []).forEach((frame) => {
    const point = positions[frame.id]
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      centers.set(frame.id, { x: point.x, y: point.y })
    }
  })
  return centers
}

function insideRect(rect, point) {
  if (!rect || !point) return false
  return point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h
}

// 记忆框现在是「命名集合」：成员由人决定，坐标只是画布上摆在哪。
// 所以保存布局不再重算成员——只把指向已删对象的悬空 id 清掉。
// 想按几何重新圈一遍，走明确的「按框内更新成员」动作（collectFrameMembers）。
function pruneFrameMembers(store) {
  const known = new Set(store.entries.map((entry) => entry.id))
  ;(store.nodes || []).forEach((node) => known.add(node.id))
  ;(store.frames || []).forEach((frame) => known.add(frame.id))
  for (const frame of store.frames || []) {
    const members = []
    for (const id of frame.memberIds || []) {
      if (id !== frame.id && known.has(id)) members.push(id)
    }
    frame.memberIds = members.slice(0, LIMITS.frameMembers)
  }
  return store
}

// 明确要求时才按坐标圈成员：画一个新框、或用户点「按框内更新」。
function collectFrameMembers(store, frame) {
  if (!frame || !frame.rect) return frame
  const centers = nodeCenters(store)
  const members = []
  for (const [id, point] of centers) {
    if (id === frame.id) continue
    if (insideRect(frame.rect, point)) members.push(id)
  }
  members.sort()
  frame.memberIds = members.slice(0, LIMITS.frameMembers)
  return frame
}

// 集合挂在哪个知识对象下：只认库里真实存在的对象，别的一律当「未归属」。
function frameAnchorId(store, raw) {
  const id = cleanLine(raw, 64)
  if (!id) return ''
  return (store.nodes || []).some((node) => node.id === id) ? id : ''
}

// 自动归类：优先按人自己整理好的记忆集合归组——集合就是已经拍好的主题。
// 已经属于某个记忆区的记忆不动，名字或锚点撞了也不重复建，所以可以反复点。
function autoCollectionPlan(store) {
  const entries = (store.entries || []).filter((entry) => entry.status === 'active')
  const live = new Set(entries.map((entry) => entry.id))
  const claimed = new Set()
  for (const frame of store.frames || []) {
    for (const id of frame.memberIds || []) if (live.has(id)) claimed.add(id)
  }
  const usedNames = new Set((store.frames || []).map((frame) => frame.name))
  const anchored = new Set((store.frames || []).map((frame) => frame.nodeId).filter(Boolean))
  const uniqueName = (base) => {
    const root = cleanLine(base, LIMITS.frameName) || '主题集合'
    let name = root
    let index = 2
    while (usedNames.has(name)) {
      const suffix = ' ' + index
      name = root.slice(0, LIMITS.frameName - suffix.length) + suffix
      index += 1
    }
    usedNames.add(name)
    return name
  }
  const pickMembers = (ids) =>
    ids.filter((id) => live.has(id) && !claimed.has(id)).slice(0, LIMITS.frameMembers)
  const groups = []

  // 第一层：按人自己的记忆集合归组（至少两条）。
  for (const collection of store.collections || []) {
    if (groups.length >= 12) break
    const memberIds = pickMembers(collection.memberIds || [])
    if (memberIds.length < 2) continue
    memberIds.forEach((id) => claimed.add(id))
    groups.push({
      key: 'collection:' + collection.id,
      name: uniqueName(collection.name),
      nodeId: '',
      anchorTitle: '',
      color: collection.color,
      memberIds,
      source: 'collection'
    })
  }

  // 第二层：挂在同一个知识对象下、又没进集合的记忆，按对象归组（至少两条）。
  for (const node of store.nodes || []) {
    if (groups.length >= 12) break
    if (node.status === 'archived') continue
    if (anchored.has(node.id)) continue
    const memberIds = pickMembers(node.relatedMemoryIds || [])
    if (memberIds.length < 2) continue
    memberIds.forEach((id) => claimed.add(id))
    groups.push({
      key: 'node:' + node.id,
      name: uniqueName(node.title),
      nodeId: node.id,
      anchorTitle: node.title,
      memberIds,
      source: 'node'
    })
  }

  // 第三层：还是散着的，按领域兜底（至少三条）。
  const byDomain = new Map()
  for (const entry of entries) {
    if (claimed.has(entry.id)) continue
    const domains = entry.domains && entry.domains.length ? entry.domains : ['_none']
    for (const domain of domains) {
      if (!byDomain.has(domain)) byDomain.set(domain, [])
      byDomain.get(domain).push(entry.id)
    }
  }
  const ordered = Array.from(byDomain.entries()).sort((left, right) => right[1].length - left[1].length)
  for (const [domain, ids] of ordered) {
    if (groups.length >= 12) break
    const memberIds = pickMembers(ids)
    if (memberIds.length < 3) continue
    const label = domain === '_none' ? '未归类记忆' : DOMAIN_LABEL[domain] || domain
    memberIds.forEach((id) => claimed.add(id))
    groups.push({
      key: 'domain:' + domain,
      name: uniqueName(label + '合集'),
      nodeId: '',
      anchorTitle: '',
      memberIds,
      source: 'domain'
    })
  }
  return groups
}

function autoFrameSummary(store, groups) {
  const titles = new Map((store.entries || []).map((entry) => [entry.id, entry.title]))
  return groups.map((group) => ({
    key: group.key,
    name: group.name,
    nodeId: group.nodeId,
    anchorTitle: group.anchorTitle,
    count: group.memberIds.length,
    sampleTitles: group.memberIds
      .slice(0, 3)
      .map((id) => titles.get(id))
      .filter(Boolean)
  }))
}

// dryRun 只算不写；实跑时才补坐标、画框、落库。
// relayout 默认开启：把同主题成员收拢成紧凑的一簇，框才不会互相压在一起。
function autoCreateFrames(store, dryRun, relayout) {
  const groups = autoCollectionPlan(store)
  const summary = autoFrameSummary(store, groups)
  if (dryRun) return { dryRun: true, groups: summary, created: [] }

  if (!store.layout || typeof store.layout !== 'object') store.layout = { positions: {}, hidden: [], updatedAt: isoNow() }
  if (!store.layout.positions || typeof store.layout.positions !== 'object') store.layout.positions = {}
  const positions = store.layout.positions
  const pack = relayout !== false
  // 新簇统一落到现有布局下方，按网格排开，避免和已经摆好的节点、旧记忆区叠在一起。
  let baseY = 140
  for (const point of Object.values(positions)) {
    const y = Number(point && point.y)
    if (Number.isFinite(y) && y + 260 > baseY) baseY = Math.round(y + 260)
  }
  if (pack) baseY += 180
  const gridColumns = Math.min(3, Math.max(1, groups.length))
  const cellWidth = 740
  const rowHeights = []
  groups.forEach((group, index) => {
    const columns = group.memberIds.length > 4 ? 3 : 2
    const row = Math.floor(index / gridColumns)
    const rows = Math.ceil(group.memberIds.length / columns)
    rowHeights[row] = Math.max(rowHeights[row] || 0, rows * 170 + 100)
  })
  const rowTops = []
  rowHeights.forEach((height, index) => {
    rowTops[index] = index === 0 ? baseY : rowTops[index - 1] + rowHeights[index - 1] + 180
  })
  let cursor = baseY

  const created = []
  groups.forEach((group, groupIndex) => {
    if ((store.frames || []).length >= LIMITS.frames) return
    const columns = group.memberIds.length > 4 ? 3 : 2
    const gridX = 140 + (groupIndex % gridColumns) * cellWidth
    const gridY = rowTops[Math.floor(groupIndex / gridColumns)]
    const memberPositions = []
    group.memberIds.forEach((id, index) => {
      if (pack) {
        const point = {
          x: gridX + (index % columns) * 260,
          y: gridY + Math.floor(index / columns) * 170
        }
        positions[id] = point
        memberPositions.push(point)
        return
      }
      const existing = positions[id]
      if (existing && Number.isFinite(Number(existing.x)) && Number.isFinite(Number(existing.y))) {
        memberPositions.push({ x: Math.round(Number(existing.x)), y: Math.round(Number(existing.y)) })
        return
      }
      const point = {
        x: 140 + (index % columns) * 230,
        y: cursor + Math.floor(index / columns) * 150
      }
      positions[id] = point
      memberPositions.push(point)
    })
    const xs = memberPositions.map((point) => point.x)
    const ys = memberPositions.map((point) => point.y)
    const rect = {
      x: Math.min.apply(null, xs) - 60,
      y: Math.min.apply(null, ys) - 50,
      w: Math.max.apply(null, xs) - Math.min.apply(null, xs) + 120,
      h: Math.max.apply(null, ys) - Math.min.apply(null, ys) + 100
    }
    const frame = {
      id: newFrameId(),
      name: group.name,
      note: '',
      color: normalizeCollectionColor(group.color || '', (store.frames || []).length + created.length),
      rect,
      nodeId: group.nodeId,
      memberIds: group.memberIds.slice(),
      createdAt: isoNow(),
      updatedAt: isoNow()
    }
    store.frames.push(frame)
    created.push({ id: frame.id, name: frame.name, count: frame.memberIds.length, nodeId: frame.nodeId })
    if (!pack) cursor += Math.ceil(group.memberIds.length / columns) * 150 + 220
  })
  pruneFrameMembers(store)
  store.layout.updatedAt = isoNow()
  return { dryRun: false, groups: summary, created }
}

function collectionIdsOf(store, entryId) {
  return store.collections.filter((collection) => collection.memberIds.includes(entryId)).map((collection) => collection.id)
}

const TYPE_KEYWORDS = {
  decision: ['决定', '定了', '确认', '结论', '拍板', '通过', '最终', '采用', '采纳', '统一', '敲定', '取舍'],
  rule: ['规则', '限制', '上限', '下限', '公式', '计算', '生效', '每日', '每次', '概率', '冷却', '必须', '不允许', '禁止', '只能'],
  assumption: ['假设', '推测', '猜测', '可能', '预计', '待验证', '不确定', '应该会', '预估', '怀疑'],
  question: ['问题', '疑问', '待解决', '怎么', '为什么', '是否', '要不要', '风险', '冲突', '卡点', '难点'],
  proposal: ['方案', '计划', '建议', '可选', '备选', '设计稿', '打算', '拟定', '初版', '尝试'],
  reference: ['竞品', '参考', '案例', '类似', '对标', '行业', '国外', '灵感', '复刻', '拆解'],
  metric: ['数值', '参数', '系数', '产出', '消耗', '时长', '倍率', '金币', '概率', '经验值', '掉落', '伤害'],
  retro: ['复盘', '测试', '反馈', '结果', '表现', '玩家', '留存', '转化', '数据', '经验总结', '问题在'],
  process: ['流程', '交付', '目录', '命名', '落位', '约定', '规范', '工作台', '提交', '备份', '索引', '版本库']
}

const DOMAIN_KEYWORDS = {
  combat: ['战斗', '技能', '伤害', '敌人', '能量', '释放', '冷却', '命中', '闪避', '护盾', 'buff', '增益', '减益', '怪物', '弹幕'],
  growth: ['成长', '等级', '升级', '经验', '属性', '天赋', '技能树', '卡牌', '抽卡', '养成', '战力', '突破', '升星'],
  economy: ['经济', '货币', '金币', '钻石', '产出', '消耗', '商店', '价格', '兑换', '通胀', '资源', '奖励', '掉落率'],
  level: ['关卡', '波次', '地图', '难度', '关卡设计', 'boss', '布局', '路径', '刷怪', '章节', '节奏'],
  event: ['活动', '限时', '赛季', '通行证', '任务', '签到', '运营日历', '节日', '联动'],
  uiux: ['ui', 'ux', '界面', '交互', '按钮', '视觉', '布局', '图标', '提示', '动效', '弹窗', '字体', '新手引导', '红点'],
  monetization: ['商业化', '付费', '内购', '充值', '礼包', '首充', '广告', '变现', '定价', '收入', '广告位', '礼包链'],
  social: ['社交', '好友', '公会', '组队', '聊天', '邀请', '师徒', '排行', '联盟', '世界频道'],
  operation: ['运营', '版本', '发布', '埋点', '留存', '转化', '公告', '客服', '数据看板', '活动排期', '复盘会'],
  tech: ['技术', '性能', '内存', '帧率', '兼容', '引擎', '服务器', '接口', '配置表', '构建', '包体', '热更', 'lua']
}

const TAG_STOPWORDS = new Set([
  '这个', '那个', '我们', '你们', '他们', '就是', '可以', '需要', '没有', '什么', '怎么', '因为', '所以',
  '但是', '如果', '然后', '现在', '目前', '已经', '还是', '一个', '一些', '这样', '那样', '这些', '那些',
  '规则', '设计', '玩家', '游戏', '问题', '方案', '记忆', '内容', '情况', '时候', '地方', '东西', '结果'
])

function lowerText(text) {
  return String(text || '').toLowerCase()
}

function countHits(text, keywords) {
  const haystack = lowerText(text)
  let score = 0
  const matched = []
  for (const keyword of keywords) {
    if (!keyword) continue
    if (haystack.includes(keyword.toLowerCase())) {
      score += Math.min(3, keyword.length)
      matched.push(keyword)
    }
  }
  return { score, matched }
}

function inferType(text) {
  let best = { type: 'assumption', score: 0, matched: [] }
  for (const type of ENTRY_TYPES) {
    const { score, matched } = countHits(text, TYPE_KEYWORDS[type] || [])
    if (score > best.score) best = { type, score, matched }
  }
  if (best.score === 0) return { type: 'assumption', score: 0, matched: [] }
  return best
}

function inferDomains(text) {
  const scored = []
  for (const domain of DOMAINS) {
    const { score, matched } = countHits(text, DOMAIN_KEYWORDS[domain] || [])
    if (score > 0) scored.push({ domain, score, matched })
  }
  scored.sort((left, right) => right.score - left.score)
  return scored.slice(0, 3)
}

function splitSentences(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '').trim())
    .filter(Boolean)
}

function suggestTitle(text) {
  const lines = splitSentences(text)
  if (!lines.length) return '未命名记忆'
  const first = lines[0]
  const sentence = first.split(/[。！？；;!?]/)[0] || first
  const title = sentence.replace(/\s+/g, ' ').trim()
  if (!title) return '未命名记忆'
  if (title.length <= 34) return title
  return title.slice(0, 32) + '…'
}

// 标签只认两种来源：库里已经在用的词（词表自收敛），以及同一篇正文里
// 至少重复出现两次的词。以前把每个 2-4 字窗口都当候选，于是切出
// 「才是其豪 / 会全表无」这类碎片，现在不再产这种词。
const GENERIC_TAGS = new Set(['口径', '配置', '流程', '规范', '方法', '说明', '记录', '问题', '结论', '方案', '细节', '规则', '经验', '备忘', '更新', '版本', '要点', '整理', '实现', '分析', '做法', '情况', '内容', '部分'])

function tokenizeForTags(text) {
  const cleaned = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[A-Za-z0-9_./\\:-]+/g, ' ')
    .replace(/[，。、；：！？（）【】《》“”‘’…—–\-+*#>`~]/g, ' ')
  const chunks = cleaned.split(/\s+/).filter(Boolean)
  const counts = new Map()
  for (const chunk of chunks) {
    if (chunk.length < 3 || chunk.length > 8) continue
    for (let size = 4; size >= 3; size -= 1) {
      for (let start = 0; start + size <= chunk.length; start += 1) {
        const token = chunk.slice(start, start + size)
        if (TAG_STOPWORDS.has(token)) continue
        counts.set(token, (counts.get(token) || 0) + size - 1)
      }
    }
  }
  return counts
}

// 标题是人写的结论，比正文里的滑窗可靠：按分隔符切开，取前两段当标签。
function tagsFromTitle(title) {
  const raw = String(title || '').replace(/\s+/g, ' ')
  const parts = raw.split(/[：:，,、；;。·|/（）()「」【】\s]+/)
  const out = []
  for (const part of parts) {
    const token = part.replace(/^[0-9]+[.、)]?\s*/, '').replace(/^[-*•]\s*/, '').trim()
    if (!token || token.length < 2 || token.length > 12) continue
    if (GENERIC_TAGS.has(token)) continue
    if (/^[0-9.%$]+$/.test(token)) continue
    if (out.some((existing) => existing.toLowerCase() === token.toLowerCase())) continue
    out.push(token)
    if (out.length >= 2) break
  }
  return out
}

function inferTags(text, corpusTags, limit) {
  const counts = new Map()
  const corpus = corpusTags || []
  const haystack = lowerText(text)
  for (const tag of corpus) {
    const key = lowerText(tag)
    if (!key || key.length < 2) continue
    const hits = haystack.split(key).length - 1
    if (hits > 0) counts.set(tag, (counts.get(tag) || 0) + hits * 6 + tag.length)
  }
  for (const token of tokenizeForTags(text).keys()) {
    if (token.length < 3) continue
    const occurrences = haystack.split(lowerText(token)).length - 1
    if (occurrences < 2) continue
    const weight = occurrences * 2 + token.length
    if (counts.has(token)) counts.set(token, counts.get(token) + weight)
    else counts.set(token, weight)
  }
  return Array.from(counts.entries())
    .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
    .slice(0, limit || 6)
    .map(([token]) => token)
}

function suggestEntry(input, store) {
  const text = cleanText(input && (input.text || input.content), LIMITS.body)
  const title = cleanLine(input && input.title, LIMITS.title) || suggestTitle(text)
  const typeGuess = inferType(text)
  const domainGuesses = inferDomains(text)
  const corpus = new Set()
  for (const entry of store.entries) {
    for (const tag of entry.tags) corpus.add(tag)
  }
  for (const collection of store.collections) {
    for (const tag of collection.tags) corpus.add(tag)
  }
  const titleTags = tagsFromTitle(title)
  const tags = Array.from(
    new Set(titleTags.concat(inferTags(text, Array.from(corpus), 6 - titleTags.length)))
  ).slice(0, 6)
  const projectGuess = guessProject(text, store, input && input.projectId)
  return {
    title,
    summary: deriveSummary(text, title),
    type: typeGuess.type,
    typeReason: typeGuess.matched.length
      ? '出现「' + typeGuess.matched.slice(0, 3).join('、') + '」等表述'
      : '没有明显类型线索，先按「设计假设」存放',
    domains: domainGuesses.map((item) => item.domain),
    domainReason: domainGuesses.length
      ? domainGuesses.map((item) => DOMAIN_LABEL[item.domain] + '（' + item.matched.slice(0, 2).join('/') + '）').join('、')
      : '没有命中领域关键词',
    tags,
    projectId: projectGuess.projectId,
    projectReason: projectGuess.reason,
    confidence: Math.max(0.2, Math.min(0.95, (typeGuess.score + domainGuesses.reduce((sum, item) => sum + item.score, 0)) / 24))
  }
}

function guessProject(text, store, preferred) {
  if (preferred && store.projects.some((project) => project.id === preferred)) {
    return { projectId: preferred, reason: '使用当前选中的项目' }
  }
  const haystack = lowerText(text)
  let best = null
  for (const project of store.projects) {
    const name = lowerText(project.name)
    const key = name.replace(/[^\u4e00-\u9fa5a-z0-9]/g, '')
    let score = 0
    if (key && haystack.includes(key)) score += 6
    const words = name.split(/[^\u4e00-\u9fa5a-z0-9]+/).filter((word) => word.length >= 2)
    for (const word of words) {
      if (haystack.includes(word)) score += 3
    }
    for (const entry of store.entries) {
      if (entry.projectId !== project.id) continue
      for (const tag of entry.tags) {
        if (tag && haystack.includes(lowerText(tag))) score += 1
      }
    }
    if (!best || score > best.score) best = { projectId: project.id, score }
  }
  if (best && best.score > 0) return { projectId: best.projectId, reason: '内容与该项目的历史记忆较为接近' }
  return {
    projectId: store.projects[0] ? store.projects[0].id : DEFAULT_PROJECT_ID,
    reason: '没有明显项目线索，先放进默认项目'
  }
}

function entryText(entry) {
  return [entry.title, entry.summary, entry.content].concat(entry.tags).join('\n')
}

function shareTags(left, right) {
  const rightSet = new Set(right.tags.map((tag) => lowerText(tag)))
  return left.tags.filter((tag) => rightSet.has(lowerText(tag)))
}

function numbersIn(text) {
  const found = String(text || '').match(/\d+(?:\.\d+)?/g)
  return found ? found.slice(0, 12) : []
}

function suggestRelationsFor(entry, store) {
  const existing = new Set()
  for (const relation of store.relations) {
    if (relation.sourceMemoryId === entry.id) existing.add(relation.targetMemoryId)
    if (relation.targetMemoryId === entry.id) existing.add(relation.sourceMemoryId)
  }
  const candidates = []
  for (const other of store.entries) {
    if (other.id === entry.id) continue
    const shared = shareTags(entry, other)
    const domainOverlap = entry.domains.filter((domain) => other.domains.includes(domain))
    let score = shared.length * 3 + domainOverlap.length * 2
    if (score <= 0) continue
    const relationType = pickRelationType(entry, other, shared, domainOverlap)
    if (!relationType) continue
    const reasons = []
    if (shared.length) reasons.push('共同标签：' + shared.slice(0, 3).join('、'))
    if (domainOverlap.length) reasons.push('同属领域：' + domainOverlap.map((domain) => DOMAIN_LABEL[domain]).join('、'))
    candidates.push({
      targetMemoryId: other.id,
      relationType,
      score,
      confidence: Math.min(0.92, 0.34 + score * 0.06),
      description: reasons.join('；'),
      reasons,
      alreadyLinked: existing.has(other.id)
    })
  }
  candidates.sort((left, right) => right.score - left.score)
  return candidates.slice(0, 6)
}

function pickRelationType(entry, other, shared, domainOverlap) {
  if (other.status === 'deprecated' && entry.status === 'active' && shared.length >= 2) return 'supersedes'
  if (entry.type === 'metric' && other.type === 'metric' && shared.length >= 1) {
    const leftNumbers = numbersIn(entryText(entry))
    const rightNumbers = numbersIn(otherText(other))
    if (leftNumbers.length && rightNumbers.length && leftNumbers.join(',') !== rightNumbers.join(',')) {
      return 'conflicts_with'
    }
  }
  if (entry.type === 'retro' && ['decision', 'rule', 'metric'].includes(other.type)) return 'derived_from'
  if (entry.type === 'rule' && other.type === 'decision') return 'refines'
  if (entry.type === 'assumption' && other.type === 'rule') return 'depends_on'
  if (shared.length >= 2) return 'references'
  if (domainOverlap.length) return 'affects'
  return null
}

function otherText(entry) {
  return entryText(entry)
}

function suggestCollections(store, projectId) {
  const entries = store.entries.filter((entry) => entry.status !== 'archived' && (!projectId || entry.projectId === projectId))
  const byDomain = new Map()
  for (const entry of entries) {
    const domains = entry.domains.length ? entry.domains : ['_none']
    for (const domain of domains) {
      if (!byDomain.has(domain)) byDomain.set(domain, [])
      byDomain.get(domain).push(entry)
    }
  }
  const existingSets = store.collections.map((collection) => ({
    collection,
    keys: new Set(collection.memberIds)
  }))
  const proposals = []
  for (const [domain, group] of byDomain) {
    if (group.length < 3) continue
    const tagCounts = new Map()
    for (const entry of group) {
      for (const tag of entry.tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)
    }
    const topTags = Array.from(tagCounts.entries())
      .filter(([, count]) => count >= 2)
      .sort((left, right) => right[1] - left[1])
      .slice(0, 3)
    const label = domain === '_none' ? '未归类记忆' : DOMAIN_LABEL[domain]
    const pushProposal = (name, members, tags, reasons) => {
      if (members.length < 3) return
      const key = new Set(members.map((entry) => entry.id))
      const duplicated = existingSets.some(({ keys }) => {
        let overlap = 0
        for (const id of key) if (keys.has(id)) overlap += 1
        const union = key.size + keys.size - overlap
        return union > 0 && overlap / union >= 0.8
      })
      if (duplicated) return
      proposals.push({
        name,
        description:
          '围绕『' + label + '』整理的 ' + members.length + ' 条记忆' + (tags.length ? '，反复出现「' + tags.join('、') + '」' : '') + '。',
        memberIds: members.map((entry) => entry.id),
        tags,
        reasons,
        projectId: members[0].projectId,
        source: 'ai',
        status: 'suggested',
        color: COLLECTION_COLORS[proposals.length % COLLECTION_COLORS.length]
      })
    }
    if (topTags.length) {
      const primary = topTags[0][0]
      const primaryMembers = group.filter((entry) => entry.tags.some((tag) => lowerText(tag) === lowerText(primary)))
      pushProposal(label + ' · ' + primary, primaryMembers, [primary], [
        '共同领域：' + label,
        '共同标签：' + primary,
        '包含 ' + primaryMembers.filter((entry) => entry.status === 'active').length + ' 条已生效记忆'
      ])
    }
    pushProposal(label, group, topTags.map(([tag]) => tag), [
      '共同领域：' + label,
      '共 ' + group.length + ' 条记忆，其中 ' + group.filter((entry) => entry.status === 'pending').length + ' 条候选'
    ])
    if (proposals.length >= 6) break
  }
  return proposals.slice(0, 6)
}

    // ---------------------------------------------------------------- assist
    // Deterministic "understanding" layer: every helper here is pure and works
    // off the local store, so the plugin can offer AI-style suggestions without
    // calling out to a model. Suggestions never mutate the store.

    function entryBody(entry) {
      return String((entry && (entry.content || entry.summary || entry.title)) || '')
    }

    function corpusOf(store) {
      const corpus = new Set()
      for (const entry of store.entries) {
        for (const tag of entry.tags) corpus.add(tag)
      }
      for (const collection of store.collections) {
        for (const tag of collection.tags) corpus.add(tag)
      }
      return corpus
    }

    function tokensOf(text) {
      return new Set(Array.from(tokenizeForTags(text).entries())
        .filter(([, weight]) => weight >= 3)
        .map(([token]) => token))
    }

    function overlapCount(left, right) {
      let hits = 0
      for (const value of left) {
        if (right.has(value)) hits += 1
      }
      return hits
    }

    // Split a note into atomic knowledge points. Conservative on purpose: a
    // single short note stays a single memory, and we never return more than
    // five pieces.
    function suggestSegments(text, store) {
      const raw = String(text || '').trim()
      if (raw.length < 60) return []
      const blocks = raw
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .filter((block) => block.length >= 12)
      let pieces = []
      if (blocks.length >= 2) {
        pieces = blocks
      } else {
        const lines = splitSentences(raw).filter((line) => line.length >= 8)
        if (lines.length < 3) return []
        pieces = lines
      }
      if (pieces.length < 2) return []

      // Greedy grouping: sentences that share tokens land in the same group.
      const groups = []
      for (const piece of pieces) {
        const tokens = tokensOf(piece)
        let target = null
        for (const group of groups) {
          if (overlapCount(tokens, group.tokens) >= 2) {
            target = group
            break
          }
        }
        if (!target) {
          target = { tokens: new Set(), pieces: [] }
          groups.push(target)
        }
        target.pieces.push(piece)
        for (const token of tokens) target.tokens.add(token)
      }
      const merged = groups
        .map((group) => group.pieces.join('\n'))
        .map((content) => content.trim())
        .filter((content) => content.length >= 24)
      if (merged.length < 2) return []

      const corpus = corpusOf(store)
      return merged.slice(0, 5).map((content) => {
        const typeGuess = inferType(content)
        const domains = inferDomains(content).map((item) => item.domain)
        return {
          title: suggestTitle(content),
          content,
          type: typeGuess.type,
          typeReason: typeGuess.matched.length
            ? '出现「' + typeGuess.matched.slice(0, 2).join('、') + '」'
            : '没有明显类型线索',
          domains,
          tags: inferTags(content, Array.from(corpus), 4),
          reason: '这段内容与其它段落的主题词重合度较低，可以单独成为一条记忆'
        }
      })
    }

    function collectionMatches(entry, store) {
      return store.collections
        .filter((collection) => collection.projectId === entry.projectId)
        .map((collection) => ({
          collection,
          shared: collection.tags.filter((tag) => entry.tags.includes(tag))
        }))
        .filter((item) => item.shared.length >= 2)
        .sort((left, right) => right.shared.length - left.shared.length)
        .slice(0, 3)
        .map((item) => ({
          collectionId: item.collection.id,
          name: item.collection.name,
          description: item.collection.description,
          shared: item.shared,
          reason: '共同主题词：' + item.shared.slice(0, 3).join('、')
        }))
    }

    function assistOrganize(entry, store) {
      const text = entryBody(entry)
      const corpus = corpusOf(store)
      const typeGuess = inferType(text)
      const domainGuesses = inferDomains(text)
      const tags = inferTags(text, Array.from(corpus), 6)
      return {
        kind: 'organize',
        entryId: entry.id,
        title: suggestTitle(text),
        summary: deriveSummary(text, entry.title),
        type: typeGuess.type,
        typeReason: typeGuess.matched.length
          ? '出现「' + typeGuess.matched.slice(0, 3).join('、') + '」等表述'
          : '没有明显类型线索',
        domains: domainGuesses.map((item) => item.domain),
        domainReason: domainGuesses.length
          ? domainGuesses
              .map((item) => DOMAIN_LABEL[item.domain] + '（' + item.matched.slice(0, 2).join('/') + '）')
              .join('、')
          : '没有命中领域关键词',
        tags,
        segments: suggestSegments(text, store),
        relations: suggestRelationsFor(entry, store).slice(0, 5),
        collections: collectionMatches(entry, store)
      }
    }

    function similarityOf(entry, other, tokens) {
      const shared = shareTags(entry, other)
      const domainOverlap = entry.domains.filter((domain) => other.domains.includes(domain))
      const tokenHits = overlapCount(tokens, tokensOf(entryText(other)))
      return {
        score: shared.length * 3 + domainOverlap.length * 2 + tokenHits,
        shared,
        domainOverlap,
        tokenHits
      }
    }

    function assistSimilar(entry, store, limit) {
      const tokens = tokensOf(entryBody(entry))
      const rows = []
      for (const other of store.entries) {
        if (other.id === entry.id || other.status === 'archived') continue
        const sim = similarityOf(entry, other, tokens)
        if (sim.score < 3) continue
        const reasons = []
        if (sim.shared.length) reasons.push('共同标签：' + sim.shared.slice(0, 3).join('、'))
        if (sim.domainOverlap.length) {
          reasons.push('同属领域：' + sim.domainOverlap.map((domain) => DOMAIN_LABEL[domain]).join('、'))
        }
        if (sim.tokenHits) reasons.push('正文主题词重合 ' + sim.tokenHits + ' 个')
        rows.push({
          entryId: other.id,
          title: other.title,
          type: other.type,
          status: other.status,
          score: sim.score,
          scoreLabel: Math.min(96, 40 + sim.score * 4),
          reasons
        })
      }
      rows.sort((left, right) => right.score - left.score)
      return { kind: 'similar', entryId: entry.id, items: rows.slice(0, limit || 5) }
    }

    function assistRelations(entry, store) {
      return {
        kind: 'relations',
        entryId: entry.id,
        items: suggestRelationsFor(entry, store).map((item) => {
          const target = store.entries.find((candidate) => candidate.id === item.targetMemoryId)
          return {
            targetMemoryId: item.targetMemoryId,
            title: target ? target.title : item.targetMemoryId,
            relationType: item.relationType,
            confidence: item.confidence,
            description: item.description,
            reasons: item.reasons,
            alreadyLinked: item.alreadyLinked
          }
        })
      }
    }

    function assistSummary(input, store) {
      let members = []
      let title = '知识总结'
      if (input && Array.isArray(input.ids) && input.ids.length) {
        const wanted = new Set(input.ids)
        members = store.entries.filter((entry) => wanted.has(entry.id))
        title = '选中 ' + members.length + ' 条记忆的主题总结'
      } else if (input && input.collectionId) {
        const collection = store.collections.find((item) => item.id === input.collectionId)
        if (!collection) throw httpError(404, 'not-found', '记忆集合不存在：' + input.collectionId)
        const wanted = new Set(collection.memberIds)
        members = store.entries.filter((entry) => wanted.has(entry.id))
        title = collection.name + '：主题总结'
      } else {
        const projectId = cleanLine(input && input.projectId, 64)
        members = store.entries.filter(
          (entry) => entry.status !== 'archived' && (!projectId || entry.projectId === projectId)
        )
        title = projectId ? '当前项目知识总结' : '全部记忆的知识总结'
      }
      if (!members.length) return { kind: 'summary', title, overview: '这里还没有可以总结的记忆。', bullets: [], themes: [], memberIds: [] }

      const byType = new Map()
      const byStatus = new Map()
      const domainCounts = new Map()
      for (const entry of members) {
        byType.set(entry.type, (byType.get(entry.type) || 0) + 1)
        byStatus.set(entry.status, (byStatus.get(entry.status) || 0) + 1)
        for (const domain of entry.domains) domainCounts.set(domain, (domainCounts.get(domain) || 0) + 1)
      }
      const count = (map) =>
        Array.from(map.entries())
          .sort((left, right) => right[1] - left[1])
          .map(([key, value]) => key + ' ' + value)
      const labelCount = (map, labels) =>
        Array.from(map.entries())
          .sort((left, right) => right[1] - left[1])
          .map(([key, value]) => (labels[key] || key) + ' ' + value + ' 条')

      const decisions = members.filter((entry) => entry.type === 'decision' && entry.status !== 'deprecated').slice(0, 6)
      const openQuestions = members.filter(
        (entry) => entry.type === 'question' || entry.status === 'pending' || entry.status === 'draft'
      ).slice(0, 6)
      const activeRules = members.filter((entry) => entry.type === 'rule' && entry.status === 'active').slice(0, 6)

      const bullets = []
      if (activeRules.length) {
        bullets.push('已生效规则 ' + activeRules.length + ' 条：' + activeRules.map((entry) => entry.title).join(' / '))
      }
      if (decisions.length) {
        bullets.push('已确认决策 ' + decisions.length + ' 条：' + decisions.map((entry) => entry.title).join(' / '))
      }
      if (openQuestions.length) {
        bullets.push('待确认或待解决 ' + openQuestions.length + ' 条：' + openQuestions.map((entry) => entry.title).join(' / '))
      }
      const deprecated = members.filter((entry) => entry.status === 'deprecated')
      if (deprecated.length) {
        bullets.push('已废弃 ' + deprecated.length + ' 条，回顾时注意不要照旧方案执行')
      }

      return {
        kind: 'summary',
        title,
        overview: '共 ' + members.length + ' 条记忆 · ' + labelCount(byType, TYPE_LABEL).join(' · '),
        bullets,
        themes: Array.from(domainCounts.entries())
          .sort((left, right) => right[1] - left[1])
          .slice(0, 6)
          .map(([domain, value]) => ({ label: DOMAIN_LABEL[domain] || domain, count: value })),
        byStatus: count(byStatus),
        memberIds: members.map((entry) => entry.id)
      }
    }

    function assistConflicts(entry, store) {
      const numbers = numbersIn(entryBody(entry))
      const rows = []
      for (const other of store.entries) {
        if (other.id === entry.id || other.status === 'archived') continue
        const shared = shareTags(entry, other)
        const domainOverlap = entry.domains.filter((domain) => other.domains.includes(domain))
        if (!shared.length && !domainOverlap.length) continue
        const otherNumbers = numbersIn(entryBody(other))
        const numberMismatch =
          numbers.length >= 2 &&
          otherNumbers.length >= 2 &&
          numbers.slice(0, 3).join(',') !== otherNumbers.slice(0, 3).join(',')
        const sameTopic =
          shared.length >= 2 && entry.type === other.type && ['rule', 'metric', 'decision'].includes(entry.type)
        if (!numberMismatch && !sameTopic) continue
        const older = String(other.updatedAt || '') < String(entry.updatedAt || '')
        const kind = numberMismatch ? 'number-mismatch' : 'topic-overlap'
        const reasons = []
        if (numberMismatch) {
          reasons.push('数值不一致：本条 ' + numbers.slice(0, 3).join(' / ') + '，旧记忆 ' + otherNumbers.slice(0, 3).join(' / '))
        }
        if (shared.length) reasons.push('共同标签：' + shared.slice(0, 3).join('、'))
        if (domainOverlap.length) reasons.push('同属领域：' + domainOverlap.map((domain) => DOMAIN_LABEL[domain]).join('、'))
        reasons.push(older ? '旧记忆更新于 ' + formatDay(other.updatedAt) + '，可能已被本条替代' : '本条比旧记忆更早，可能是旧方案')
        rows.push({
          entryId: other.id,
          title: other.title,
          type: other.type,
          status: other.status,
          updatedAt: other.updatedAt,
          kind,
          reasons,
          suggestedRelation: older ? 'supersedes' : 'conflicts_with',
          note: '知识会随时间变化，先确认是「替代」还是「适用于不同场景」，再决定关系类型'
        })
      }
      rows.sort((left, right) => (left.kind === 'number-mismatch' ? -1 : 0) - (right.kind === 'number-mismatch' ? -1 : 0))
      return { kind: 'conflicts', entryId: entry.id, items: rows.slice(0, 5) }
    }

    function assistImpact(entry, store) {
      const relate = (relation, other) => ({
        entryId: other ? other.id : '',
        title: other ? other.title : '',
        type: other ? other.type : '',
        relationType: relation.relationType,
        relationLabel: RELATION_LABEL[relation.relationType] || relation.relationType,
        status: relation.status,
        depth: relation.__depth || 1
      })
      const outgoing = []
      const incoming = []
      const seen = new Set([entry.id])
      let frontier = [{ id: entry.id, depth: 0 }]
      while (frontier.length) {
        const next = []
        for (const node of frontier) {
          for (const relation of store.relations) {
            const forward = relation.sourceMemoryId === node.id
            const backward = relation.targetMemoryId === node.id
            if (!forward && !backward) continue
            const otherId = forward ? relation.targetMemoryId : relation.sourceMemoryId
            if (!otherId || seen.has(otherId)) continue
            const other = store.entries.find((candidate) => candidate.id === otherId)
            if (!other) continue
            seen.add(otherId)
            const row = relate(Object.assign({}, relation, { __depth: node.depth + 1 }), other)
            if (forward) outgoing.push(row)
            else incoming.push(row)
            if (node.depth < 1) next.push({ id: otherId, depth: node.depth + 1 })
          }
        }
        frontier = next
      }
      return {
        kind: 'impact',
        entryId: entry.id,
        outgoing,
        incoming,
        note: outgoing.length || incoming.length
          ? '箭头方向代表关系方向：指向本条的是来源/依赖，从本条出发的是影响/细化/替代。'
          : '这条记忆目前还没有和其他记忆建立关系。'
      }
    }

    function runAssist(input, store) {
      const action = cleanLine((input && (input.analysis || input.kind)) || (input && input.action), 24)
      if (action === 'organize' || action === 'similar' || action === 'relations' || action === 'conflicts' || action === 'impact') {
        const entry = mustEntry(store, cleanLine(input && input.id, 64))
        if (action === 'organize') return assistOrganize(entry, store)
        if (action === 'similar') return assistSimilar(entry, store, input && input.limit)
        if (action === 'relations') return assistRelations(entry, store)
        if (action === 'conflicts') return assistConflicts(entry, store)
        return assistImpact(entry, store)
      }
      if (action === 'summary') return assistSummary(input || {}, store)
      throw httpError(400, 'unknown-action', '分析类型必须是 organize / similar / relations / summary / conflicts / impact')
    }

    function formatAssistResult(result, store) {
      const nameOf = (id) => {
        const entry = store.entries.find((item) => item.id === id)
        return entry ? entry.title : id
      }
      if (!result) return '没有可用的分析结果。'
      if (result.kind === 'organize') {
        const lines = [
          '整理建议（不会自动写入）',
          '标题: ' + result.title,
          '摘要: ' + result.summary,
          '类型: ' + (TYPE_LABEL[result.type] || result.type) + '（' + result.typeReason + '）',
          '领域: ' +
            (result.domains.length ? result.domains.map((domain) => DOMAIN_LABEL[domain]).join('、') : '暂时无法判断') +
            '（' + result.domainReason + '）',
          '标签: ' + (result.tags.length ? result.tags.map((tag) => '#' + tag).join(' ') : '暂无')
        ]
        if (result.segments.length) {
          lines.push('', '可以拆成 ' + result.segments.length + ' 条独立记忆：')
          result.segments.forEach((segment, index) => {
            lines.push(
              '  ' + (index + 1) + '. ' + segment.title + ' [' + (TYPE_LABEL[segment.type] || segment.type) + ']',
              '     ' + segment.content.split('\n')[0].slice(0, 90)
            )
          })
        }
        if (result.relations.length) {
          lines.push('', '可能的关系：')
          result.relations.forEach((item) => {
            lines.push(
              '  → ' + nameOf(item.targetMemoryId) + ' · ' + (RELATION_LABEL[item.relationType] || item.relationType) +
                ' · 把握 ' + Math.round(item.confidence * 100) + '%'
            )
          })
        }
        if (result.collections.length) {
          lines.push('', '可能属于的集合：')
          result.collections.forEach((item) => lines.push('  ◈ ' + item.name + '（' + item.reason + '）'))
        }
        return lines.join('\n')
      }
      if (result.kind === 'similar') {
        if (!result.items.length) return '没有找到内容相近的记忆。'
        return (
          '相近记忆：\n' +
          result.items
            .map(
              (item, index) =>
                '  ' + (index + 1) + '. ' + item.title + ' · ' + item.scoreLabel + '%\n     ' + item.reasons.join('；')
            )
            .join('\n')
        )
      }
      if (result.kind === 'relations') {
        if (!result.items.length) return '没有找到可以推荐的关系。'
        return (
          '推荐关系：\n' +
          result.items
            .map(
              (item) =>
                '  → ' + item.title + ' · ' + (RELATION_LABEL[item.relationType] || item.relationType) +
                ' · 把握 ' + Math.round(item.confidence * 100) + '%' +
                (item.alreadyLinked ? '（已有关系）' : '') +
                '\n     理由: ' + item.description
            )
            .join('\n')
        )
      }
      if (result.kind === 'summary') {
        const lines = [result.title, result.overview]
        if (result.bullets.length) {
          lines.push('')
          result.bullets.forEach((bullet) => lines.push('· ' + bullet))
        }
        if (result.themes.length) {
          lines.push('', '主题分布: ' + result.themes.map((theme) => theme.label + ' ' + theme.count).join(' · '))
        }
        return lines.join('\n')
      }
      if (result.kind === 'conflicts') {
        if (!result.items.length) return '没有发现明显的冲突或替代关系。'
        return (
          '需要确认的记忆：\n' +
          result.items
            .map(
              (item) =>
                '  · ' + item.title + '（' + formatDay(item.updatedAt) + '）\n     ' +
                item.reasons.join('；') +
                '\n     可能的关系: ' + (RELATION_LABEL[item.suggestedRelation] || item.suggestedRelation)
            )
            .join('\n') +
          '\n' + result.note
        )
      }
      if (result.kind === 'impact') {
        const lines = ['上下游分析：' + nameOf(result.entryId)]
        if (result.incoming.length) {
          lines.push('', '来源 / 依赖这条记忆：')
          result.incoming.forEach((item) => {
            lines.push('  ← ' + item.title + ' · ' + item.relationLabel + ' · 第 ' + item.depth + ' 层')
          })
        }
        if (result.outgoing.length) {
          lines.push('', '受这条记忆影响：')
          result.outgoing.forEach((item) => {
            lines.push('  → ' + item.title + ' · ' + item.relationLabel + ' · 第 ' + item.depth + ' 层')
          })
        }
        if (!result.incoming.length && !result.outgoing.length) lines.push('', result.note)
        return lines.join('\n')
      }
      return '未知的分析结果。'
    }
// --------------------------------------------------------------- evolve
// Ratchet-style memory evolution: observe -> compare -> propose/revise ->
// version + evidence -> relations. Every mutation here is deterministic and
// keeps an audit trail; nothing is ever silently overwritten.

function unique(list) {
  return Array.from(new Set(Array.isArray(list) ? list : []))
}

function memoryText(entry) {
  if (!entry) return ''
  // 召回按词面命中打分：一句话与标题都该参与，否则「正文是一句长话」的记忆永远召不回来。
  return [entry.title, entry.brief, entry.summary, entry.content, entry.deep]
    .filter((part) => typeof part === 'string' && part.trim())
    .join('\n')
}

function tokensForEntry(entry) {
  return tokensOf(memoryText(entry))
}

function relationKeyOf(sourceId, targetId, relationType) {
  return sourceId + '\u0000' + targetId + '\u0000' + relationType
}

function relationsTouching(store, entryId) {
  return store.relations.filter(
    (relation) => relation.sourceMemoryId === entryId || relation.targetMemoryId === entryId
  )
}

// A relation the user explicitly rejected must never be recreated by the
// engine: the rejected row stays in the store as a tombstone.
function relationTombstoned(store, sourceId, targetId, relationType) {
  return store.relations.some(
    (relation) =>
      relation.sourceMemoryId === sourceId &&
      relation.targetMemoryId === targetId &&
      relation.relationType === relationType &&
      relation.status === 'rejected'
  )
}

function hasRelation(store, sourceId, targetId, relationType) {
  return store.relations.some(
    (relation) =>
      relation.sourceMemoryId === sourceId &&
      relation.targetMemoryId === targetId &&
      (!relationType || relation.relationType === relationType) &&
      relation.status !== 'rejected'
  )
}

function storeEntry(store, id) {
  return store.entries.find((entry) => entry.id === id) || null
}

function pushVersion(entry, change) {
  const at = isIsoDate(change.at) ? change.at : isoNow()
  const version = {
    id: newVersionId(),
    memoryId: entry.id,
    version: entry.versions.length + 1,
    title: change.title !== undefined ? change.title : entry.title,
    brief: change.brief !== undefined ? cleanLine(change.brief, LIMITS.brief) : entry.brief || '',
    content: change.content !== undefined ? change.content : entry.content,
    deep: change.deep !== undefined ? cleanText(change.deep, LIMITS.deep) : entry.deep || '',
    changeType: normalizeChangeType(change.changeType),
    changeReason: cleanText(change.changeReason, LIMITS.versionNote),
    evidenceIds: Array.isArray(change.evidenceIds) ? change.evidenceIds : [],
    sourceConversation: cleanLine(change.sourceConversation, 120),
    createdAt: at,
    createdBy: cleanLine(change.createdBy, 40) || 'ai'
  }
  entry.versions.push(version)
  if (entry.versions.length > LIMITS.versions) {
    entry.versions = entry.versions.slice(-LIMITS.versions)
  }
  entry.currentVersion = entry.versions.length
  entry.updatedAt = version.createdAt
  return version
}

function addEvidence(entry, input) {
  const record = normalizeEvidence(input, entry.id, isoNow())
  if (!record) return null
  const duplicate = entry.evidence.find(
    (item) => item.content === record.content && item.sourceConversation === record.sourceConversation
  )
  if (duplicate) return duplicate
  entry.evidence.push(record)
  if (entry.evidence.length > LIMITS.evidence) {
    entry.evidence = entry.evidence.slice(-LIMITS.evidence)
  }
  entry.evidenceCount = entry.evidence.length
  return record
}

function pendingProposalFor(store, memoryId, changeType) {
  return (
    store.proposals.find(
      (proposal) =>
        proposal.memoryId === memoryId &&
        proposal.status === 'pending' &&
        (!changeType || proposal.changeType === changeType)
    ) || null
  )
}

function createProposal(state, entry, change) {
  const proposed = cleanText(change.content, LIMITS.body)
  if (!proposed || proposed === entry.content) return null
  const existing = pendingProposalFor(state, entry.id, change.changeType)
  if (existing) {
    existing.oldContent = entry.content
    existing.proposedContent = proposed
    existing.title = change.title !== undefined ? cleanLine(change.title, LIMITS.title) : existing.title
    existing.reason = cleanText(change.reason, LIMITS.proposalNote)
    existing.evidenceIds = Array.isArray(change.evidenceIds) ? change.evidenceIds.slice(0, 12) : existing.evidenceIds
    existing.confidence = clamp01(change.confidence, existing.confidence)
    existing.createdAt = isoNow()
    return existing
  }
  const proposal = {
    id: newProposalId(),
    memoryId: entry.id,
    title: change.title !== undefined ? cleanLine(change.title, LIMITS.title) : entry.title,
    oldContent: entry.content,
    proposedContent: proposed,
    changeType: normalizeChangeType(change.changeType),
    reason: cleanText(change.reason, LIMITS.proposalNote),
    evidenceIds: Array.isArray(change.evidenceIds) ? change.evidenceIds.slice(0, 12) : [],
    confidence: clamp01(change.confidence, 0.6),
    status: 'pending',
    createdAt: isoNow(),
    decidedAt: '',
    createdBy: 'ai'
  }
  state.proposals.unshift(proposal)
  if (state.proposals.length > LIMITS.proposals) {
    state.proposals = state.proposals.slice(0, LIMITS.proposals)
  }
  return proposal
}

// Decide whether a change may be applied directly or must wait for the user.
function revisionMode(entry, change, options) {
  const force = Boolean(options && options.force)
  if (force) return 'apply'
  if (entry.protectionLevel === 'protected') return 'propose'
  if (change.changeType === 'conflict') return 'propose'
  if (entry.status === 'active' && entry.protectionLevel === 'confirmed' && change.changeType === 'correct') {
    return 'propose'
  }
  return 'apply'
}

// Apply one ratchet step. Returns { mode, entry, version, proposal, evidence }.
function reviseEntry(state, entry, change, options) {
  const evidence = change.evidence ? addEvidence(entry, change.evidence) : null
  const mode = revisionMode(entry, change, options)
  if (mode === 'propose') {
    const proposal = createProposal(state, entry, {
      title: change.title,
      content: change.content,
      changeType: change.changeType,
      reason: change.reason,
      evidenceIds: evidence ? [evidence.id] : change.evidenceIds,
      confidence: change.confidence
    })
    if (!proposal) {
      // 观察到的内容没有带来实际变化（只是重复确认），保留证据即可。
      return { mode: 'noop', entry, proposal: null, evidence }
    }
    if (entry.status === 'active' && entry.protectionLevel !== 'protected') {
      entry.status = 'review'
    }
    return { mode: 'proposed', entry, proposal, evidence }
  }
  if (change.title !== undefined && change.title !== entry.title) {
    entry.title = cleanLine(change.title, LIMITS.title) || entry.title
  }
  if (change.content !== undefined && change.content !== entry.content) {
    entry.content = cleanText(change.content, LIMITS.body)
  }
  if (change.summary !== undefined) {
    entry.summary = cleanText(change.summary, LIMITS.summary) || deriveSummary(entry.content, entry.title)
  } else if (change.content !== undefined) {
    entry.summary = deriveSummary(entry.content, entry.title)
  }
  if (Array.isArray(change.tags)) entry.tags = normalizeTags(change.tags.concat(entry.tags))
  if (Array.isArray(change.domains)) entry.domains = normalizeDomains(change.domains.concat(entry.domains))
  if (change.type) entry.type = normalizeType(change.type)
  if (change.confidence !== undefined) entry.confidence = clamp01(change.confidence, entry.confidence)
  if (change.status) entry.status = normalizeStatus(change.status)
  const version = pushVersion(entry, {
    title: entry.title,
    content: entry.content,
    changeType: change.changeType,
    changeReason: change.reason,
    evidenceIds: evidence ? [evidence.id] : change.evidenceIds,
    sourceConversation: change.sourceConversation,
    createdBy: change.createdBy || 'ai'
  })
  entry.evidenceCount = entry.evidence.length
  return { mode: 'applied', entry, version, evidence }
}

// Incremental relation suggestions: semantic overlap only, and never
// resurrect a relation the user rejected.
function autoRelate(state, entry, options) {
  const created = []
  if (!entry) return created
  const candidates = suggestRelationsFor(entry, state)
  const limit = (options && options.limit) || 4
  for (const item of candidates) {
    if (created.length >= limit) break
    if (item.alreadyLinked) continue
    if (relationTombstoned(state, entry.id, item.targetMemoryId, item.relationType)) continue
    if (relationTombstoned(state, item.targetMemoryId, entry.id, item.relationType)) continue
    if (hasRelation(state, entry.id, item.targetMemoryId, item.relationType)) continue
    if (item.confidence < 0.45) continue
    const relation = {
      id: newRelationId(),
      sourceMemoryId: entry.id,
      targetMemoryId: item.targetMemoryId,
      relationType: normalizeRelationType(item.relationType),
      description: cleanText(item.description, LIMITS.relationNote),
      status: 'suggested',
      confidence: clamp01(item.confidence, 0.5),
      evidence: item.reasons && item.reasons.length ? item.reasons.join('；') : '',
      source: 'ai',
      createdBy: 'ai',
      createdAt: isoNow(),
      updatedAt: isoNow()
    }
    state.relations.push(relation)
    created.push(relation)
    if (state.relations.length >= LIMITS.relations) {
      state.relations = state.relations.slice(-LIMITS.relations)
    }
  }
  return created
}

function splitObservations(text) {
  const raw = String(text || '').trim()
  if (!raw) return []
  const blocks = raw
    .split(/\n\s*\n/)
    .map((block) => block.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
  const pieces = []
  for (const block of blocks) {
    const sentences = splitSentences(block).filter((line) => line.length >= 10)
    if (sentences.length >= 2) {
      for (const sentence of sentences) pieces.push(sentence)
    } else {
      pieces.push(block)
    }
  }
  const merged = []
  for (const piece of pieces) {
    const last = merged[merged.length - 1]
    if (last && last.length + piece.length <= 420) {
      merged[merged.length - 1] = last + ' ' + piece
    } else {
      merged.push(piece)
    }
  }
  return merged
    .map((piece) => cleanText(piece, 900))
    .filter((piece) => piece.length >= 12)
    .slice(0, LIMITS.observeCandidates)
}

function numbersSignature(text) {
  const found = String(text || '').match(/\d+(?:\.\d+)?/g) || []
  return new Set(found)
}

function pickChangeType(existing, candidate, seed) {
  const existingTokens = tokensForEntry(existing)
  const candidateTokens = tokensOf(candidate)
  const overlap = overlapCount(existingTokens, candidateTokens)
  const existingNumbers = numbersSignature(memoryText(existing))
  const candidateNumbers = numbersSignature(candidate)
  let sharedNumbers = 0
  for (const value of candidateNumbers) {
    if (existingNumbers.has(value)) sharedNumbers += 1
  }
  if (candidateNumbers.size && !sharedNumbers) return 'conflict'
  if (overlap <= 2) return 'conflict'
  if (candidate.length > memoryText(existing).length * 1.15) return 'augment'
  if (seed && seed.type && seed.type !== existing.type) return 'refine'
  return 'refine'
}

function composeContent(existing, candidate) {
  const base = String(existing || '').trim()
  const extra = String(candidate || '').trim()
  if (!base) return extra
  if (!extra) return base
  if (base.indexOf(extra) >= 0) return base
  // 新内容把整条旧内容包了进去：以新内容为准，别当成没变化。
  if (extra.indexOf(base) >= 0) return extra
  return base + '\n\n' + extra
}

// Automatic observation. Turns conversation text into memory candidates,
// merges into existing memories when they are clearly the same topic, and
// leaves uncertain changes as proposals or candidates for the user.
// --- 工作流程自动识别 -------------------------------------------------------
// 一段观察文本里如果出现「先 / 然后 / 最后」这类有先后关系的步骤，就可以
// 归纳成一个流程对象（workflow）。这里只做保守识别：少于三步不动，和已有
// 流程重复也不动，识别出来的对象一律是 candidate，等用户确认。
const WORKFLOW_MARKERS = [
  '首先', '第一步', '第二步', '第三步', '先', '然后', '接着', '随后', '之后', '最后', '再'
]

function workflowStepsIn(text) {
  const raw = String(text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
  const steps = []
  for (const line of raw) {
    const pieces = String(line)
      .replace(/^\s*(?:[-*+]|\d+[.、)])\s*/, '')
      .split(/[。！？!?；;]/)
    for (const piece of pieces) {
      const sentence = piece.replace(/^\s+/, '').replace(/\s+$/, '')
      if (sentence.length < 4) continue
      const numbered = /^\s*\d+[.、)]/.test(piece)
      const marked = WORKFLOW_MARKERS.some((marker) => sentence.indexOf(marker) >= 0)
      if (!numbered && !marked) continue
      const title = sentence.replace(/^\s*(?:\d+[.、)]\s*)/, '').slice(0, LIMITS.nodeTitle)
      if (steps.some((step) => step.title === title)) continue
      steps.push({ title, note: sentence.length > title.length ? sentence.slice(title.length).replace(/^[，,、\s]+/, '') : '' })
      if (steps.length >= 12) return steps
    }
  }
  return steps
}

function tagCorpus(store) {
  const corpus = new Set()
  for (const entry of (store && store.entries) || []) {
    for (const tag of entry.tags || []) corpus.add(tag)
  }
  for (const collection of (store && store.collections) || []) {
    for (const tag of collection.tags || []) corpus.add(tag)
  }
  return Array.from(corpus)
}

function suggestWorkflowNode(state, text, projectId) {
  const steps = workflowStepsIn(text)
  if (steps.length < 3) return null
  const tags = inferTags(text, tagCorpus(state), 4)
  const label = tags.length ? tags.slice(0, 2).join('·') : steps[0].title.slice(0, 14)
  const title = ('工作流程：' + label).slice(0, LIMITS.nodeTitle)
  const description = String(text || '').replace(/\s+/g, ' ').slice(0, LIMITS.nodeDescription)
  const stepTitles = steps.map((step) => step.title)
  const existing = (state.nodes || []).find((node) => {
    if (node.nodeType !== 'workflow' || node.status === 'merged') return false
    if (node.title === title) return true
    const own = (node.steps || []).map((step) => step.title)
    const shared = stepTitles.filter((stepTitle) => own.indexOf(stepTitle) >= 0)
    return shared.length >= 2
  })
  if (existing) {
    const own = (existing.steps || []).map((step) => step.title)
    const extraSteps = steps.filter((step) => own.indexOf(step.title) < 0)
    return { existing, extraSteps }
  }
  return { title, description, steps, tags, projectId }
}

function observeMemories(state, input) {
  const text = cleanText(
    input && (input.text || (Array.isArray(input.messages) ? input.messages.join('\n') : '')),
    LIMITS.observeText
  )
  if (!text) throw httpError(400, 'empty-observation', '需要提供要观察的对话内容')
  const conversationId = cleanLine(input.conversationId, 120)
  const projectId = resolveProjectId(state, input.projectId)
  const autoCreate = input.autoCreate !== false
  const protectedOnly = Boolean(input.protectedOnly)
  const candidates = splitObservations(text)
  const result = { created: [], updated: [], proposed: [], reinforced: [], skipped: [], relations: [] }

  for (const candidate of candidates) {
    const seed = suggestEntry({ content: candidate, projectId, titleHint: input.titleHint }, state)
    let best = null
    let bestScore = 0
    const probe = { content: candidate, tags: seed.tags, domains: seed.domains, title: seed.title }
    const probeTokens = tokensOf(candidate)
    for (const entry of state.entries) {
      if (entry.status === 'archived') continue
      if (entry.projectId !== projectId && entry.scope !== 'global') continue
      const sim = similarityOf(probe, entry, probeTokens)
      if (sim.score > bestScore) {
        bestScore = sim.score
        best = entry
      }
    }

    const evidence = {
      memoryId: '',
      sourceConversation: conversationId || 'conversation',
      sourceMessage: '',
      content: candidate,
      evidenceType: input.evidenceType || 'statement',
      confidence: input.confidence === undefined ? 0.7 : clamp01(input.confidence, 0.7)
    }

    if (best && bestScore >= 5) {
      const matchTokens = tokensForEntry(best)
      const candidateTokens = tokensOf(candidate)
      const existingIsSubset = overlapCount(candidateTokens, matchTokens) >= candidateTokens.size * 0.8
      if (existingIsSubset) {
        addEvidence(best, evidence)
        result.reinforced.push({ id: best.id, title: best.title })
        continue
      }
      const changeType = pickChangeType(best, candidate, seed)
      if (protectedOnly && best.protectionLevel !== 'protected') {
        result.skipped.push({ id: best.id, title: best.title, reason: '仅观察固有约定' })
        continue
      }
      const revision = reviseEntry(
        state,
        best,
        {
          // 冲突时把「新说法」原样交给用户判断，不擅自把两段拼在一起。
          content: changeType === 'conflict' ? candidate : composeContent(best.content, candidate),
          changeType,
          reason:
            changeType === 'conflict'
              ? '新对话的说法与现有记忆不一致：接受会以新说法替换正文，拒绝则保留原约定。'
              : '从对话中补充了一条更具体的信息。',
          evidence,
          sourceConversation: conversationId,
          confidence: evidence.confidence * 0.95,
          tags: seed.tags,
          domains: seed.domains
        },
        {}
      )
      if (revision.mode === 'proposed') {
        result.proposed.push({ id: best.id, title: best.title, proposalId: revision.proposal && revision.proposal.id })
      } else if (revision.mode === 'noop') {
        result.reinforced.push({ id: best.id, title: best.title })
      } else {
        result.updated.push({ id: best.id, title: best.title, changeType })
        for (const relation of autoRelate(state, best, { limit: 2 })) {
          result.relations.push({ id: relation.id, from: relation.sourceId || relation.sourceMemoryId, to: relation.targetId || relation.targetMemoryId })
        }
      }
      continue
    }

    if (!autoCreate) {
      result.skipped.push({ title: seed.title, reason: '没有匹配到已有记忆，且未开启自动新建' })
      continue
    }
    const now = isoNow()
    const entry = normalizeEntry(
      {
        title: seed.title,
        content: candidate,
        type: seed.type,
        domains: seed.domains,
        tags: seed.tags,
        status: 'pending',
        scope: 'project',
        projectId,
        source: { kind: 'ai', label: '自动观察' + (conversationId ? '：' + conversationId : '') },
        confidence: evidence.confidence,
        importance: 0.5,
        protectionLevel: 'normal',
        evidence: [evidence]
      },
      new Set(state.projects.map((project) => project.id)),
      now
    )
    entry.createdAt = now
    entry.sourceConversation = conversationId
    state.entries.unshift(entry)
    result.created.push({ id: entry.id, title: entry.title, type: entry.type })
    for (const relation of autoRelate(state, entry, { limit: 3 })) {
      result.relations.push({ id: relation.id, from: relation.sourceId || relation.sourceMemoryId, to: relation.targetId || relation.targetMemoryId })
    }
  }

  // 观察到的记忆优先挂到已有知识对象上；没有对象可挂时，给「候选对象」建议而不是硬造。
  const touchedIds = []
  for (const item of result.created.concat(result.updated, result.reinforced)) {
    if (item.id && touchedIds.indexOf(item.id) < 0) touchedIds.push(item.id)
  }
  result.nodeLinks = []
  result.nodeCandidates = []
  for (const id of touchedIds) {
    const entry = findEntry(state, id)
    if (!entry) continue
    const entryTokens = tokensOf(entry.title + '\n' + entry.content)
    let bestNode = null
    let bestScore = 0
    for (const node of state.nodes || []) {
      if (node.status !== 'active') continue
      const nodeTokens = tokensOf(node.title + '\n' + node.description + '\n' + (node.aliases || []).join(' '))
      const score = overlapCount(entryTokens, nodeTokens)
      if (score > bestScore) {
        bestScore = score
        bestNode = node
      }
    }
    if (bestNode && bestScore >= 2) {
      if (!Array.isArray(entry.nodeIds)) entry.nodeIds = []
      if (entry.nodeIds.indexOf(bestNode.id) < 0) entry.nodeIds.push(bestNode.id)
      if ((bestNode.relatedMemoryIds || []).indexOf(entry.id) < 0) bestNode.relatedMemoryIds.push(entry.id)
      if (!entry.parentNodeId) entry.parentNodeId = bestNode.id
      bestNode.updatedAt = isoNow()
      result.nodeLinks.push({ nodeId: bestNode.id, nodeTitle: bestNode.title, memoryId: entry.id, memoryTitle: entry.title, score: bestScore })
      continue
    }
    result.nodeCandidates.push({
      memoryId: entry.id,
      memoryTitle: entry.title,
      reason: bestNode ? '只和「' + bestNode.title + '」弱相关（重合 ' + bestScore + ' 个词）' : '没有可挂靠的知识对象',
      suggestion: { title: entry.title, nodeType: entry.type === 'habit' || entry.type === 'convention' ? 'preference' : 'concept', projectId: entry.projectId, memoryIds: [entry.id] }
    })
  }

  // 文本里有先后步骤时，顺手给一个流程对象候选（不会自动确认）。
  const observedText = (Array.isArray(input && input.messages) ? input.messages.join('\n') : (input && input.text) || '')
  const workflow = suggestWorkflowNode(state, observedText, (input && input.projectId) || (result.created[0] || {}).projectId)
  if (workflow && workflow.existing) {
    const extra = workflow.extraSteps || []
    // 同一串流程在多次对话里被逐步说全时，把新步骤并进同一个流程对象，而不是另建一个。
    if (!extra.length) {
      result.workflowCandidate = { skipped: true, nodeId: workflow.existing.id, nodeTitle: workflow.existing.title, reason: '已经有相似的流程对象，没有再建' }
    } else if (workflow.existing.protectionLevel === 'protected') {
      result.workflowCandidate = { skipped: true, nodeId: workflow.existing.id, nodeTitle: workflow.existing.title, reason: '这个流程对象是固有约定，需要你手动补步骤' }
    } else {
      const target = workflow.existing
      const mergedSteps = (target.steps || [])
        .map((step) => ({ id: step.id, title: step.title, note: step.note || '' }))
        .concat(extra)
      const saved = saveKnowledgeNode(state, { id: target.id, steps: mergedSteps, changeReason: '观察对话时补了 ' + extra.length + ' 个步骤' }, {})
      if (saved && saved.node) {
        result.workflowCandidate = { merged: true, nodeId: saved.node.id, nodeTitle: saved.node.title, addedSteps: extra.length, stepCount: mergedSteps.length }
        result.nodeCandidates.push({
          nodeId: saved.node.id,
          nodeTitle: saved.node.title,
          nodeType: 'workflow',
          kind: 'workflow-merge',
          stepCount: mergedSteps.length,
          reason: '这次观察又补了 ' + extra.length + ' 个步骤，已并进同一个流程对象'
        })
      }
    }
  } else if (workflow) {
    const saved = saveKnowledgeNode(
      state,
      {
        title: workflow.title,
        nodeType: 'workflow',
        description: workflow.description,
        steps: workflow.steps,
        tags: workflow.tags,
        projectId: workflow.projectId,
        status: 'candidate',
        confidence: 0.6,
        importance: 0.5
      },
      { allowDuplicate: true }
    )
    if (saved && saved.node) {
      result.nodeCandidates.push({
        nodeId: saved.node.id,
        nodeTitle: saved.node.title,
        nodeType: 'workflow',
        kind: 'workflow',
        stepCount: workflow.steps.length,
        reason: '文本里有 ' + workflow.steps.length + ' 个先后步骤，建议做成流程对象'
      })
      result.workflowCandidate = { nodeId: saved.node.id, nodeTitle: saved.node.title, stepCount: workflow.steps.length }
    }
  }
  return result
}

// Deterministic recall: rank by keyword overlap, protection, confidence,
// importance and recency. Frequency only nudges ranking, never deletes.
function rankRecall(state, input) {
  const task = cleanText(input && input.task, LIMITS.recallTask)
  if (!task) throw httpError(400, 'empty-task', '需要提供当前任务或问题')
  const projectId = cleanLine(input && input.projectId, 64) || ''
  const frameId = cleanLine(input && (input.frameId || input.frame), 64)
  // 指定记忆区时，先把它（含嵌套子框）范围的记忆圈出来，再在这个范围里排序。
  const scopeIds = frameId ? frameSubtree(state, frameId).entryIds : null
  const limit = Math.max(1, Math.min(20, Number(input && input.limit) || 6))
  const tokens = tokensOf(task)
  // 先识别任务涉及的知识对象，再顺着对象找记忆：召回的可解释性靠这条链路。
  const nodeHits = []
  for (const node of state.nodes || []) {
    if (node.status !== 'active' && node.status !== 'candidate') continue
    // 指定项目时，别的项目里的对象不参与召回（全局对象仍参与），避免跨项目误召回。
    if (projectId && node.projectId && node.projectId !== projectId && node.scope !== 'global') continue
    const haystack = [node.title, node.description, (node.aliases || []).join(' '), (node.tags || []).join(' '), (node.attributes || []).map((item) => item.label + ' ' + item.value).join(' ')].join('\n')
    let score = overlapCount(tokens, tokensOf(haystack))
    if (task.indexOf(node.title) >= 0 && node.title.length >= 2) score += 3
    for (const alias of node.aliases || []) {
      if (alias && task.indexOf(alias) >= 0) score += 2
    }
    if (!score) continue
    nodeHits.push({ node, score })
  }
  nodeHits.sort((left, right) => right.score - left.score)
  const nodeBoost = new Map()
  const nodePaths = new Map()
  // 结构化路径：记忆 ← 知识对象 ←（可选）关系 ← 另一条记忆
  const pathMap = new Map()
  for (const hit of nodeHits.slice(0, 6)) {
    for (const memoryId of hit.node.relatedMemoryIds || []) {
      nodeBoost.set(memoryId, Math.max(nodeBoost.get(memoryId) || 0, hit.score))
      if (!nodePaths.has(memoryId)) nodePaths.set(memoryId, [])
      nodePaths.get(memoryId).push(hit.node.title)
      if (!pathMap.has(memoryId)) {
        pathMap.set(memoryId, [
          { kind: 'node', id: hit.node.id, title: hit.node.title, relationType: '' },
          { kind: 'memory', id: memoryId, title: '', relationType: '' }
        ])
      }
    }
  }
  const relatedBoost = new Map()
  for (const [memoryId] of nodeBoost) {
    for (const relation of state.relations) {
      if (relation.status === 'rejected') continue
      const sourceMem = (relation.sourceType || 'memory') === 'memory' && (relation.sourceId || relation.sourceMemoryId) === memoryId
      const targetMem = (relation.targetType || 'memory') === 'memory' && (relation.targetId || relation.targetMemoryId) === memoryId
      if (!sourceMem && !targetMem) continue
      const other = sourceMem ? (relation.targetType === 'memory' ? relation.targetId : '') : (relation.sourceType === 'memory' ? relation.sourceId : '')
      if (!other) continue
      relatedBoost.set(other, Math.max(relatedBoost.get(other) || 0, 1))
      if (!nodePaths.has(other)) nodePaths.set(other, nodePaths.get(memoryId) || [])
      if (!pathMap.has(other)) {
        const base = pathMap.get(memoryId) || []
        pathMap.set(
          other,
          base.concat([
            {
              kind: 'relation',
              id: relation.id,
              title: '',
              relationType: relation.relationType
            },
            { kind: 'memory', id: other, title: '', relationType: '' }
          ])
        )
      }
    }
  }
  const rows = []
  for (const entry of state.entries) {
    if (entry.status === 'archived' || entry.status === 'deprecated') continue
    if (scopeIds && !scopeIds.has(entry.id)) continue
    // 指定项目时只召回本项目的记忆与全局记忆：别的项目的条目即使词面命中也不返回。
    if (projectId && entry.projectId && entry.projectId !== projectId && entry.scope !== 'global') continue
    const entryTokens = tokensForEntry(entry)
    let hits = overlapCount(tokens, entryTokens)
    const viaNode = nodeBoost.get(entry.id) || 0
    const viaRelation = relatedBoost.get(entry.id) || 0
    if (viaNode) hits += viaNode * 2
    else if (viaRelation) hits += 1
    for (const tag of entry.tags) {
      if (task.indexOf(tag) >= 0) hits += 2
    }
    if (!hits && entry.protectionLevel !== 'protected') continue
    let tier = 4
    if (entry.protectionLevel === 'protected' && (entry.projectId === projectId || entry.scope === 'global')) tier = 1
    else if (entry.projectId === projectId) tier = 2
    else if (entry.scope === 'global' || entry.type === 'habit') tier = 3
    const statusBonus = entry.status === 'active' ? 1.2 : entry.status === 'review' ? 0.4 : 0
    const protectionBonus = entry.protectionLevel === 'protected' ? 1.6 : entry.protectionLevel === 'confirmed' ? 0.8 : 0
    const recency = entry.updatedAt ? Math.max(0, 1 - (Date.now() - Date.parse(entry.updatedAt)) / (1000 * 60 * 60 * 24 * 365)) : 0
    const score = hits * 3 + (entry.importance || 0.5) * 2 + (entry.confidence || 0.5) + statusBonus + protectionBonus + recency
    const reasons = []
    if (viaNode) {
      const path = nodePaths.get(entry.id) || []
      reasons.push('通过知识对象「' + path.join(' → ') + '」命中任务')
    }
    if (hits) reasons.push('命中 ' + hits + ' 处任务相关词')
    if (!viaNode && viaRelation) reasons.push('与命中的知识对象存在直接关联')
    if (entry.protectionLevel === 'protected') reasons.push('固有约定，需明确遵守')
    if (entry.status === 'active') reasons.push('当前生效')
    if (entry.type === 'habit') reasons.push('长期习惯')
    if (entry.lastUsedAt) reasons.push('最近调用过')
    rows.push({
      entryId: entry.id,
      title: entry.title,
      type: entry.type,
      status: entry.status,
      protectionLevel: entry.protectionLevel,
      projectId: entry.projectId,
      confidence: entry.confidence,
      importance: entry.importance,
      score: Number(score.toFixed(2)),
      tier,
      reasons,
      paths: (pathMap.get(entry.id) || []).map((hop) =>
        hop.kind === 'memory' ? Object.assign({}, hop, { title: entry.title }) : hop
      ),
      updatedAt: entry.updatedAt
    })
  }
  rows.sort((left, right) => left.tier - right.tier || right.score - left.score)
  return {
    kind: 'recall',
    task,
    projectId,
    level: Math.max(1, Math.min(3, Number(input && input.level) || 1)),
    items: rows.slice(0, limit),
    total: rows.length,
    nodes: nodeHits.slice(0, 6).map((hit) => ({ id: hit.node.id, title: hit.node.title, nodeType: hit.node.nodeType, score: hit.score }))
  }
}

function recordRecall(state, input, ranked) {
  const ids = Array.isArray(input && input.ids) && input.ids.length
    ? input.ids.filter((id) => storeEntry(state, id))
    : (ranked ? ranked.items.map((item) => item.entryId) : [])
  const now = isoNow()
  for (const id of ids) {
    const entry = storeEntry(state, id)
    if (!entry) continue
    entry.usageCount = (entry.usageCount || 0) + 1
    entry.lastUsedAt = now
  }
  const recall = normalizeRecall(
    {
      task: (input && input.task) || (ranked && ranked.task) || '',
      projectId: (input && input.projectId) || (ranked && ranked.projectId) || '',
      ids,
      nodes: (ranked && ranked.nodes) || input.nodes || [],
      paths: ranked
        ? ranked.items
            .filter((item) => Array.isArray(item.paths) && item.paths.length)
            .map((item) => ({ memoryId: item.entryId, hops: item.paths }))
        : (input && input.paths) || [],
      outcome: (input && input.outcome) || 'served',
      note: (input && input.note) || '',
      source: (input && input.source) || 'agent',
      at: now
    },
    now
  )
  if (recall) {
    state.recalls.unshift(recall)
    if (state.recalls.length > LIMITS.recalls) {
      state.recalls = state.recalls.slice(0, LIMITS.recalls)
    }
  }
  return { recall, updated: ids }
}

// Tidy-up payload for the management center: duplicates, orphans, conflicts,
// pending proposals. Read-only.
function duplicateNodePairs(state) {
  const nodes = (state.nodes || []).filter((node) => node.status !== 'merged' && node.status !== 'archived')
  const pairs = []
  const nodeTokens = new Map()
  // 流程对象的重复判断要把步骤算进去：标题措辞不同、步骤几乎一样的两条流程，
  // 只看标题/描述是发现不了的，整理中心会漏报。
  const tokensOfNode = (node) => {
    if (!nodeTokens.has(node.id)) {
      const stepText = (node.steps || []).map((step) => step.title || '').join(' ')
      nodeTokens.set(node.id, tokensOf((node.title + ' ' + (node.description || '') + ' ' + stepText).toLowerCase()))
    }
    return nodeTokens.get(node.id)
  }
  const stepTitlesOf = (node) => (node.steps || []).map((step) => step.title).filter(Boolean)
  const sharedStepCount = (left, right) => {
    const own = stepTitlesOf(left)
    const theirs = stepTitlesOf(right)
    return own.filter((title) => theirs.indexOf(title) >= 0).length
  }
  const byType = new Map()
  for (const node of nodes) {
    const key = node.nodeType || ''
    if (!byType.has(key)) byType.set(key, [])
    byType.get(key).push(node)
  }
  for (const bucket of byType.values()) {
  for (let i = 0; i < bucket.length; i += 1) {
    for (let j = i + 1; j < bucket.length; j += 1) {
      const left = bucket[i]
      const right = bucket[j]
      if (left.nodeType !== right.nodeType) continue
      const leftTokens = tokensOfNode(left)
      const rightTokens = tokensOfNode(right)
      let shared = 0
      leftTokens.forEach((token) => {
        if (rightTokens.has(token)) shared += 1
      })
      const similarTitle =
        left.title === right.title ||
        left.title.indexOf(right.title) >= 0 ||
        right.title.indexOf(left.title) >= 0
      const sharedSteps = sharedStepCount(left, right)
      const bothWorkflow = left.nodeType === 'workflow' && right.nodeType === 'workflow'
      if (shared >= 4 || (similarTitle && shared >= 2) || (bothWorkflow && sharedSteps >= 2)) {
        pairs.push({
          a: { id: left.id, title: left.title },
          b: { id: right.id, title: right.title },
          score: shared + sharedSteps,
          reason: bothWorkflow && sharedSteps >= 2
            ? '都是流程对象，有 ' + sharedSteps + ' 个步骤同名'
            : '同类对象，名称/描述重合 ' + shared + ' 处'
        })
      }
    }
  }
  }
  return pairs
}

function tidyDuplicatePairs(state) {
  // 旧实现是 O(n^2) 全量两两比对，每对都要重新算两边的正文主题词；
  // 记忆涨到上千条后整理中心要跑七八秒。这里改成：先按类型分桶，
  // 再用「标签 → 记忆」倒排只比共同标签至少 2 个的候选，主题词每组只算一次。
  const duplicates = []
  const entries = state.entries.filter((entry) => entry.status !== 'archived')
  const byType = new Map()
  for (const entry of entries) {
    const key = entry.type || ''
    if (!byType.has(key)) byType.set(key, [])
    byType.get(key).push(entry)
  }
  const bodyTokens = new Map()
  const tokensOfBody = (entry) => {
    if (!bodyTokens.has(entry.id)) bodyTokens.set(entry.id, tokensOf(entryText(entry)))
    return bodyTokens.get(entry.id)
  }
  const titleTokens = new Map()
  const tokensOfTitle = (entry) => {
    if (!titleTokens.has(entry.id)) titleTokens.set(entry.id, tokensForEntry(entry))
    return titleTokens.get(entry.id)
  }
  for (const bucket of byType.values()) {
    if (bucket.length < 2) continue
    // 用「标签对」当桶键：同一条记忆的任意两个标签都登记一次，
    // 共享两个以上标签的两条记忆必然落进同一个桶，桶内再比对就不会退化。
    const tagIndex = new Map()
    for (const entry of bucket) {
      const tags = unique((entry.tags || []).slice(0, 8))
      for (let i = 0; i < tags.length; i += 1) {
        for (let j = i + 1; j < tags.length; j += 1) {
          const pairKey = tags[i] < tags[j] ? tags[i] + '\u0000' + tags[j] : tags[j] + '\u0000' + tags[i]
          if (!tagIndex.has(pairKey)) tagIndex.set(pairKey, [])
          tagIndex.get(pairKey).push(entry)
        }
      }
    }
    const seen = new Set()
    for (const list of tagIndex.values()) {
      if (list.length < 2) continue
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const left = list[i]
          const right = list[j]
          const key = left.id + '|' + right.id
          if (seen.has(key)) continue
          seen.add(key)
          const shared = shareTags(left, right)
          if (shared.length < 2) continue
          const domainOverlap = left.domains.filter((domain) => right.domains.includes(domain)).length
          const tokenHits = overlapCount(tokensOfTitle(left), tokensOfBody(right))
          const score = shared.length * 3 + domainOverlap * 2 + tokenHits
          if (score < 8) continue
          duplicates.push({
            a: { id: left.id, title: left.title },
            b: { id: right.id, title: right.title },
            score,
            reason: '共同标签 ' + shared.length + ' 个，正文主题词重合 ' + tokenHits + ' 个'
          })
        }
      }
    }
  }
  return duplicates
}

// 一键整理：把整理中心里风险最低的两类待办一次做完。
// 只做两件事——合并「高度重复」的记忆、确认「高置信度」的关系；
// 受保护的记忆、置信度不够的关系一律不碰，剩下的仍然留给人工判断。
function tidyApply(state, input) {
  const dryRun = !input || input.dryRun !== false
  const mergeScore = 14
  const relationConfidence = 0.9
  const merges = []
  const taken = new Set()
  const duplicates = tidyDuplicatePairs(state).slice().sort((a, b) => b.score - a.score)
  for (const pair of duplicates) {
    if (pair.score < mergeScore) continue
    const left = findEntry(state, pair.a.id)
    const right = findEntry(state, pair.b.id)
    if (!left || !right) continue
    if (left.status === 'archived' || right.status === 'archived') continue
    if (left.protectionLevel === 'protected' || right.protectionLevel === 'protected') continue
    if (taken.has(left.id) || taken.has(right.id)) continue
    // 留更早创建的那条当主记忆，后来的并进去。
    const keep = (left.createdAt || '') <= (right.createdAt || '') ? left : right
    const drop = keep === left ? right : left
    taken.add(keep.id)
    taken.add(drop.id)
    merges.push({
      targetId: keep.id,
      targetTitle: keep.title,
      removedId: drop.id,
      removedTitle: drop.title,
      score: pair.score
    })
  }
  const relations = []
  for (const relation of state.relations) {
    if (relation.status !== 'suggested') continue
    if ((relation.confidence || 0) < relationConfidence) continue
    if ((relation.sourceType || 'memory') !== 'memory' || (relation.targetType || 'memory') !== 'memory') continue
    const source = findEntry(state, relation.sourceId || relation.sourceMemoryId)
    const target = findEntry(state, relation.targetId || relation.targetMemoryId)
    if (!source || !target) continue
    relations.push({
      id: relation.id,
      sourceTitle: source.title,
      targetTitle: target.title,
      relationType: relation.relationType,
      confidence: relation.confidence
    })
  }
  const counts = { merges: merges.length, relations: relations.length }
  if (dryRun) {
    return { kind: 'tidy-apply', dryRun: true, merges, relations, counts }
  }
  const merged = []
  for (const item of merges) {
    try {
      mergeMemories(state, { ids: [item.targetId, item.removedId], targetId: item.targetId })
      merged.push(item)
    } catch (error) {
      // 单条合并失败不该让整次整理失败，记下来让用户手动处理。
    }
  }
  const confirmed = []
  for (const item of relations) {
    const relation = state.relations.find((entry) => entry.id === item.id)
    if (!relation) continue
    relation.status = 'confirmed'
    relation.updatedAt = isoNow()
    confirmed.push(item)
  }
  return {
    kind: 'tidy-apply',
    dryRun: false,
    merges: merged,
    relations: confirmed,
    counts: { merges: merged.length, relations: confirmed.length }
  }
}

// 全库整理：整理中心里「机器能安全处理」的几类毛病一次做完。
// 六个动作：删归档碎片、洗标签、补一句话、改切片标题、按集合归位、合并高重复。
// dryRun 默认 true 只出计划；真跑可撤销（tidy-full 在撤销名单里）。
function tidyTagList(tags, context) {
  const list = []
  const seen = new Set()
  for (const tag of Array.isArray(tags) ? tags : []) {
    const value = String(tag || '').trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    list.push(value)
  }
  const freq = (context && context.freq) || {}
  const kept = list.filter((tag) => {
    if (list.some((other) => other !== tag && other.length > tag.length && other.includes(tag))) return false
    const cjk = /^[\u4e00-\u9fa5]+$/.test(tag)
    if (!cjk) return true
    // 函数词开头的四字窗口基本都是从正文里切出来的碎片。
    if (tag.length >= 3 && '的是会在和与被把让对从给就也都还要这那并或而其才只不没有用'.includes(tag[0])) return false
    // 五个字以上、全库只出现一次的词，多半是一句话的残片，不是标签。
    if (tag.length >= 5 && freq[tag] === 1) return false
    return true
  })
  return kept.slice(0, 6)
}

function tidyTitleFrom(content, fallback) {
  const flat = String(content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*_`>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const first = flat.split(/(?<=[。！？；])/)[0] || flat
  let title = first.replace(/^[0-9]+[.、)]\s*/, '').trim()
  if (title.length > 32) {
    const cut = Math.max(title.lastIndexOf('，', 30), title.lastIndexOf('、', 30))
    title = cut > 12 ? title.slice(0, cut) : title.slice(0, 30)
  }
  return title || fallback
}

function pickCollectionFor(entry, collections) {
  const haystack = String(entry.title || '') + ' ' + String(entry.content || '')
  let best = null
  let bestScore = 0
  for (const collection of collections || []) {
    const name = String(collection.name || '')
    if (name.length < 2) continue
    const parts = name.split(/[·\s]+/).filter((part) => part.length >= 2)
    let score = 0
    for (const part of parts) if (haystack.includes(part)) score += part.length
    if (score > bestScore) {
      bestScore = score
      best = collection
    }
  }
  return bestScore >= 2 ? best : null
}

function tidyFull(state, input) {
  const dryRun = !input || input.dryRun !== false
  const plan = { fragments: [], tags: [], briefs: [], titles: [], collections: [], merges: [] }
  const visible = state.entries.filter((entry) => entry.status !== 'archived')
  for (const entry of state.entries) {
    if (entry.status !== 'archived' && entry.status !== 'deprecated') continue
    const numbered = /^\s*(?:[0-9]+[.、)]|[一二三四五六七八九十]+、)/.test(entry.title || '')
    const thin = String(entry.content || '').length < 160
    if (numbered && thin) plan.fragments.push({ id: entry.id, title: entry.title })
  }
  const tagFreq = {}
  for (const entry of state.entries) {
    for (const tag of entry.tags || []) tagFreq[tag] = (tagFreq[tag] || 0) + 1
  }
  for (const entry of visible) {
    const next = tidyTagList(entry.tags, { freq: tagFreq })
    if (next.join('|') !== (entry.tags || []).join('|')) {
      plan.tags.push({ id: entry.id, title: entry.title, from: entry.tags || [], to: next })
    }
  }
  for (const entry of visible) {
    if (entry.brief && !/…\s*$/.test(entry.brief)) continue
    const next = deriveBrief(entry.content, entry.title)
    if (next && next !== entry.brief) plan.briefs.push({ id: entry.id, title: entry.title, to: next })
  }
  for (const entry of visible) {
    if (!/…\s*$/.test(entry.title || '')) continue
    const next = tidyTitleFrom(entry.content, entry.title)
    if (next && next !== entry.title) plan.titles.push({ id: entry.id, title: entry.title, to: next })
  }
  const inCollection = new Set()
  for (const collection of state.collections) {
    for (const id of collection.memberIds || []) inCollection.add(id)
  }
  for (const entry of state.entries) {
    if (entry.status !== 'active' || inCollection.has(entry.id)) continue
    const target = pickCollectionFor(entry, state.collections)
    if (target) plan.collections.push({ id: entry.id, title: entry.title, collectionId: target.id, collectionName: target.name })
  }
  const duplicates = tidyDuplicatePairs(state).slice().sort((left, right) => right.score - left.score)
  const taken = new Set()
  for (const pair of duplicates) {
    if (pair.score < 14) continue
    const left = findEntry(state, pair.a.id)
    const right = findEntry(state, pair.b.id)
    if (!left || !right) continue
    if (left.status === 'archived' || right.status === 'archived') continue
    if (left.protectionLevel === 'protected' || right.protectionLevel === 'protected') continue
    if (taken.has(left.id) || taken.has(right.id)) continue
    const keep = (left.createdAt || '') <= (right.createdAt || '') ? left : right
    const drop = keep === left ? right : left
    taken.add(keep.id)
    taken.add(drop.id)
    plan.merges.push({ targetId: keep.id, targetTitle: keep.title, removedId: drop.id, removedTitle: drop.title, score: pair.score })
  }
  const counts = {
    fragments: plan.fragments.length,
    tags: plan.tags.length,
    briefs: plan.briefs.length,
    titles: plan.titles.length,
    collections: plan.collections.length,
    merges: plan.merges.length
  }
  if (dryRun) return { kind: 'tidy-full', dryRun: true, plan, counts }
  const applied = { fragments: 0, tags: 0, briefs: 0, titles: 0, collections: 0, merges: 0 }
  const now = isoNow()
  for (const item of plan.fragments) {
    try {
      deleteEntry(state, item.id)
      applied.fragments += 1
    } catch (error) {
      // 单条删不掉不该让整次整理失败
    }
  }
  for (const item of plan.tags) {
    const entry = findEntry(state, item.id)
    if (!entry) continue
    entry.tags = item.to
    entry.updatedAt = now
    applied.tags += 1
  }
  for (const item of plan.briefs) {
    const entry = findEntry(state, item.id)
    if (!entry) continue
    entry.brief = cleanLine(item.to, BRIEF_LIMIT)
    entry.updatedAt = now
    applied.briefs += 1
  }
  for (const item of plan.titles) {
    const entry = findEntry(state, item.id)
    if (!entry) continue
    entry.title = cleanLine(item.to, LIMITS.title)
    entry.updatedAt = now
    applied.titles += 1
  }
  for (const item of plan.collections) {
    const collection = state.collections.find((candidate) => candidate.id === item.collectionId)
    const entry = findEntry(state, item.id)
    if (!collection || !entry) continue
    if (!collection.memberIds.includes(entry.id)) collection.memberIds.push(entry.id)
    applied.collections += 1
  }
  for (const item of plan.merges) {
    try {
      mergeMemories(state, { ids: [item.targetId, item.removedId], targetId: item.targetId })
      applied.merges += 1
    } catch (error) {
      // 合并失败留给人工
    }
  }
  return { kind: 'tidy-full', dryRun: false, applied, counts }
}

function tidyReport(state) {
  const entries = state.entries.filter((entry) => entry.status !== 'archived')
  const duplicates = tidyDuplicatePairs(state)
  const linked = new Set()
  for (const relation of state.relations) {
    if (relation.status === 'rejected') continue
    if ((relation.sourceType || 'memory') === 'memory') linked.add(relation.sourceId || relation.sourceMemoryId)
    if ((relation.targetType || 'memory') === 'memory') linked.add(relation.targetId || relation.targetMemoryId)
  }
  const orphans = entries
    .filter((entry) => !linked.has(entry.id))
    .map((entry) => ({ id: entry.id, title: entry.title, type: entry.type }))
  const pendingProposals = state.proposals
    .filter((proposal) => proposal.status === 'pending')
    .map((proposal) => {
      const entry = findEntry(state, proposal.memoryId)
      return {
        id: proposal.id,
        memoryId: proposal.memoryId,
        title: (entry && entry.title) || proposal.title,
        changeType: proposal.changeType,
        reason: proposal.reason,
        oldContent: proposal.oldContent || '',
        proposedContent: proposal.proposedContent || '',
        confidence: proposal.confidence,
        protected: Boolean(entry && entry.protectionLevel === 'protected'),
        createdAt: proposal.createdAt
      }
    })
  const suggestedRelations = state.relations
    .filter((relation) => relation.status === 'suggested')
    .map((relation) => {
      const source = findEntry(state, relation.sourceMemoryId)
      const target = findEntry(state, relation.targetMemoryId)
      return {
        id: relation.id,
        sourceMemoryId: relation.sourceMemoryId,
        targetMemoryId: relation.targetMemoryId,
        sourceTitle: source ? source.title : '',
        targetTitle: target ? target.title : '',
        relationType: relation.relationType,
        confidence: relation.confidence,
        source: relation.source
      }
    })
  const candidateNodes = (state.nodes || []).filter((node) => node.status === 'candidate')
  const duplicateNodes = duplicateNodePairs(state)
  const inboxEntries = state.entries
    .filter((entry) => entry.status === 'inbox')
    .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
  const snoozedInbox = inboxEntries.filter(
    (entry) => entry.intake && entry.intake.snoozeUntil && entry.intake.snoozeUntil > isoNow()
  )
  return {
    kind: 'tidy',
    duplicates: duplicates.slice(0, 8),
    duplicateCount: duplicates.length,
    orphans: orphans.slice(0, 12),
    orphanCount: orphans.length,
    pendingProposals,
    pendingProposalCount: pendingProposals.length,
    suggestedRelations: suggestedRelations.slice(0, 30),
    pendingRelations: suggestedRelations.length,
    pendingMemories: state.entries.filter((entry) => entry.status === 'pending').length,
    pendingEntries: state.entries
      .filter((entry) => entry.status === 'pending')
      .slice(0, 60)
      .map((entry) => ({
        id: entry.id,
        title: entry.title,
        brief: entry.brief,
        content: entry.content,
        type: entry.type,
        projectId: entry.projectId,
        source: entry.source,
        intake: entry.intake,
        createdAt: entry.createdAt,
        expiresAt: entry.expiresAt,
        updatedAt: entry.updatedAt
      })),
    inboxEntries: inboxEntries.slice(0, 100).map((entry) => ({
      id: entry.id,
      title: entry.title,
      brief: entry.brief,
      content: entry.content,
      type: entry.type,
      projectId: entry.projectId,
      source: entry.source,
      intake: entry.intake,
      pinned: entry.pinned,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
      updatedAt: entry.updatedAt
    })),
    inboxEntryCount: inboxEntries.length,
    snoozedInboxCount: snoozedInbox.length,
    reviewMemories: state.entries.filter((entry) => entry.status === 'review').length,
    reviewEntries: state.entries
      .filter((entry) => entry.status === 'review')
      .slice(0, 12)
      .map((entry) => ({ id: entry.id, title: entry.title, type: entry.type })),
    protectedCount: state.entries.filter((entry) => entry.protectionLevel === 'protected').length,
    candidateNodes: candidateNodes.slice(0, 12).map((node) => ({
      id: node.id,
      title: node.title,
      nodeType: node.nodeType,
      reason: node.description || '',
      projectId: node.projectId
    })),
    candidateNodeCount: candidateNodes.length,
    duplicateNodes: duplicateNodes.slice(0, 8),
    duplicateNodeCount: duplicateNodes.length,
    nodes: (state.nodes || []).filter((node) => node.status !== 'merged').length
  }
}

// Merge several memories into one, keeping relations, collections and history.
function mergeMemories(state, input) {
  const ids = Array.isArray(input && input.ids) ? unique(input.ids.map((id) => cleanLine(id, 64))) : []
  if (ids.length < 2) throw httpError(400, 'need-two', '合并至少需要两条记忆')
  const targetId = cleanLine(input && input.targetId, 64) || ids[0]
  const target = mustEntry(state, targetId)
  if (target.protectionLevel === 'protected' && !(input && input.force)) {
    throw httpError(409, 'protected', '「' + target.title + '」是固有约定，请先解除保护再合并')
  }
  const removed = []
  const tags = new Set(target.tags)
  const domains = new Set(target.domains)
  const blocks = [target.content]
  for (const id of ids) {
    if (id === targetId) continue
    const entry = mustEntry(state, id)
    if (entry.protectionLevel === 'protected' && !(input && input.force)) {
      throw httpError(409, 'protected', '「' + entry.title + '」是固有约定，请先解除保护再合并')
    }
    for (const tag of entry.tags) tags.add(tag)
    for (const domain of entry.domains) domains.add(domain)
    blocks.push('## ' + entry.title + '\n' + entry.content)
    for (const relation of state.relations) {
      if (relation.sourceMemoryId === entry.id) relation.sourceMemoryId = targetId
      if (relation.targetMemoryId === entry.id) relation.targetMemoryId = targetId
    }
    for (const collection of state.collections) {
      const index = collection.memberIds.indexOf(entry.id)
      if (index >= 0) {
        collection.memberIds.splice(index, 1)
        if (collection.memberIds.indexOf(targetId) < 0) collection.memberIds.push(targetId)
      }
    }
    for (const proposal of state.proposals) {
      if (proposal.memoryId === entry.id) proposal.memoryId = targetId
    }
    target.evidence = target.evidence.concat(entry.evidence).slice(-LIMITS.evidence)
    target.evidenceCount = target.evidence.length
    removed.push(entry.id)
    state.entries = state.entries.filter((candidate) => candidate.id !== entry.id)
  }
  const deduped = []
  const seen = new Set()
  for (const relation of state.relations) {
    if (relation.sourceMemoryId === relation.targetMemoryId) continue
    const key = relationKeyOf(relation.sourceMemoryId, relation.targetMemoryId, relation.relationType)
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(relation)
  }
  state.relations = deduped
  target.tags = normalizeTags(Array.from(tags))
  target.domains = normalizeDomains(Array.from(domains))
  target.content = blocks.filter(Boolean).join('\n\n')
  target.summary = deriveSummary(target.content, target.title)
  pushVersion(target, {
    title: target.title,
    content: target.content,
    changeType: 'merge',
    changeReason: '合并了 ' + removed.length + ' 条重复记忆',
    createdBy: 'user'
  })
  return { entry: target, merged: removed, restored: false }
}


function httpError(status, code, message) {
  const error = new Error(message || code)
  error.statusCode = status
  error.code = code
  return error
}

function findEntry(store, id) {
  const key = cleanLine(id, 64)
  return store.entries.find((entry) => entry.id === key) || null
}

function mustEntry(store, id) {
  const entry = findEntry(store, id)
  if (!entry) throw httpError(404, 'entry-not-found', '记忆不存在：' + id)
  return entry
}

function findCollection(store, id) {
  const key = cleanLine(id, 64)
  return store.collections.find((collection) => collection.id === key) || null
}

function mustCollection(store, id) {
  const collection = findCollection(store, id)
  if (!collection) throw httpError(404, 'collection-not-found', '记忆集合不存在：' + id)
  return collection
}

function touchEntry(entry, note) {
  const now = isoNow()
  entry.updatedAt = now
  if (note) {
    entry.history.unshift({ at: now, note: cleanText(note, 200) })
    entry.history = entry.history.slice(0, LIMITS.history)
  }
}

function resolveProjectId(store, raw) {
  const id = cleanLine(raw, 64)
  if (id && store.projects.some((project) => project.id === id)) return id
  return store.projects[0] ? store.projects[0].id : DEFAULT_PROJECT_ID
}

function saveEntry(store, input) {
  const isUpdate = Boolean(input && input.id)
  let entry = isUpdate ? mustEntry(store, input.id) : null
  const content = cleanText(input.content !== undefined ? input.content : input.body, LIMITS.body)
  const legacySummary = cleanText(input.summary, LIMITS.summary)
  const briefInput = cleanLine(input.brief !== undefined ? input.brief : input.oneLine, LIMITS.brief)
  const deepInput = cleanText(input.deep !== undefined ? input.deep : input.deepDetail, LIMITS.deep)
  const now = isoNow()
  if (!entry) {
    if (!content && !cleanLine(input.title, LIMITS.title)) {
      throw httpError(400, 'empty-entry', '至少需要标题或正文')
    }
    const status = normalizeStatus(input.status || 'draft')
    entry = {
      id: newEntryId(),
      title: cleanLine(input.title, LIMITS.title) || suggestTitle(content),
      summary: legacySummary || deriveSummary(content, ''),
      brief:
        briefInput ||
        deriveBrief(content, cleanLine(input.title, LIMITS.title) || suggestTitle(content)),
      content,
      deep: deepInput,
      type: normalizeType(input.type),
      domains: normalizeDomains(input.domains),
      tags: normalizeTags(input.tags),
      status,
      intake: normalizeIntake(input.intake, status, now),
      scope: normalizeScope(input.scope),
      projectId: resolveProjectId(store, input.projectId),
      confidence: clamp01(input.confidence, status === 'active' ? 0.85 : 0.6),
      importance: clamp01(input.importance, 0.5),
      protectionLevel: normalizeProtection(input.protectionLevel, status),
      source: normalizeSource(input.source),
      facts: normalizeFacts(input.facts),
      pinned: Boolean(input.pinned),
      favorite: Boolean(input.favorite),
      usageCount: 0,
      lastUsedAt: '',
      evidenceCount: 0,
      currentVersion: 1,
      supersededBy: '',
      expiresAt: isIsoDate(input.expiresAt) ? input.expiresAt : '',
      versions: [],
      evidence: [],
      createdAt: now,
      updatedAt: now,
      history: [{ at: now, note: '创建' }]
    }
    pushVersion(entry, {
      title: entry.title,
      brief: entry.brief,
      content: entry.content,
      deep: entry.deep,
      changeType: 'create',
      changeReason: cleanText(input.note, LIMITS.versionNote) || '创建记忆',
      sourceConversation: cleanLine(input.sourceConversation, 120),
      createdBy: cleanLine(input.createdBy, 40) || 'user',
      at: now
    })
    if (input.source && input.source.label) {
      addEvidence(entry, {
        content: cleanText(input.evidence || input.source.label, LIMITS.evidenceNote),
        sourceConversation: cleanLine(input.sourceConversation, 120),
        evidenceType: EVIDENCE_TYPES.includes(input.evidenceType) ? input.evidenceType : 'statement',
        confidence: clamp01(input.confidence, 0.7)
      })
    }
    entry.evidenceCount = entry.evidence.length
    store.entries.unshift(entry)
    return { entry, created: true }
  }

  const contentChanged =
    (input.content !== undefined || input.body !== undefined) && content !== entry.content
  if (entry.protectionLevel === 'protected' && contentChanged && !input.force) {
    throw httpError(
      409,
      'protected',
      '「' + entry.title + '」是固有约定，需要先解除保护或明确要求修改才能改动正文'
    )
  }
  const snapshotOf = () =>
    JSON.stringify([
      entry.title,
      entry.brief,
      entry.content,
      entry.deep,
      entry.summary,
      entry.type,
      entry.status,
      entry.domains,
      entry.tags,
      entry.facts,
      entry.projectId,
      entry.source,
      entry.pinned,
      entry.favorite,
      entry.scope,
      entry.protectionLevel,
      entry.confidence,
      entry.importance
    ])
  const before = snapshotOf()
  const titleChanged = input.title !== undefined && cleanLine(input.title, LIMITS.title) !== entry.title
  if (titleChanged) entry.title = cleanLine(input.title, LIMITS.title) || entry.title
  const briefChanged = Boolean(briefInput) && briefInput !== entry.brief
  const deepChanged = input.deep !== undefined && deepInput !== entry.deep
  if (contentChanged) {
    entry.content = content
    if (!legacySummary) entry.summary = deriveSummary(content, entry.title)
  }
  if (legacySummary) entry.summary = legacySummary
  if (briefChanged) entry.brief = briefInput
  if (deepChanged) entry.deep = deepInput
  if (input.type !== undefined) entry.type = normalizeType(input.type)
  if (input.domains !== undefined) entry.domains = normalizeDomains(input.domains)
  if (input.tags !== undefined) entry.tags = normalizeTags(input.tags)
  if (input.status !== undefined) entry.status = normalizeStatus(input.status)
  if (input.intake !== undefined) entry.intake = normalizeIntake(input.intake, entry.status, now)
  if (input.scope !== undefined) entry.scope = normalizeScope(input.scope)
  if (input.projectId !== undefined) entry.projectId = resolveProjectId(store, input.projectId)
  if (input.confidence !== undefined) entry.confidence = clamp01(input.confidence, entry.confidence)
  if (input.importance !== undefined) entry.importance = clamp01(input.importance, entry.importance)
  if (input.protectionLevel !== undefined) {
    entry.protectionLevel = normalizeProtection(input.protectionLevel, entry.status)
  }
  if (input.expiresAt !== undefined) entry.expiresAt = isIsoDate(input.expiresAt) ? input.expiresAt : ''
  if (input.source !== undefined) entry.source = normalizeSource(input.source)
  if (input.facts !== undefined) entry.facts = normalizeFacts(input.facts)
  if (input.pinned !== undefined) entry.pinned = Boolean(input.pinned)
  if (input.favorite !== undefined) entry.favorite = Boolean(input.favorite)
  if (Array.isArray(input.nodeIds)) {
    entry.nodeIds = uniqueIds(input.nodeIds).filter((id) => findKnowledgeNode(store, id))
    entry.parentNodeId = entry.nodeIds[0] || ''
  }
  const after = snapshotOf()
  if (after !== before) {
    if (titleChanged || contentChanged || briefChanged || deepChanged) {
      pushVersion(entry, {
        title: entry.title,
        brief: entry.brief,
        content: entry.content,
        deep: entry.deep,
        changeType: normalizeChangeType(input.changeType || 'refine'),
        changeReason: cleanText(input.note, LIMITS.versionNote) || '编辑内容',
        sourceConversation: cleanLine(input.sourceConversation, 120),
        createdBy: cleanLine(input.createdBy, 40) || 'user'
      })
      if (input.evidence) {
        addEvidence(entry, {
          content: cleanText(input.evidence, LIMITS.evidenceNote),
          sourceConversation: cleanLine(input.sourceConversation, 120),
          evidenceType: EVIDENCE_TYPES.includes(input.evidenceType) ? input.evidenceType : 'statement',
          confidence: clamp01(input.confidence, 0.7)
        })
      }
      entry.evidenceCount = entry.evidence.length
    }
    touchEntry(entry, cleanText(input.note, 200) || '编辑内容')
  }
  return { entry, created: false }
}

function deleteEntry(store, id) {
  const entry = mustEntry(store, id)
  store.entries = store.entries.filter((item) => item.id !== entry.id)
  for (const node of store.nodes || []) {
    node.relatedMemoryIds = node.relatedMemoryIds.filter((memoryId) => memoryId !== entry.id)
    node.sourceMemoryIds = node.sourceMemoryIds.filter((memoryId) => memoryId !== entry.id)
  }
  store.relations = store.relations.filter(
    (relation) => !((relation.sourceType || 'memory') === 'memory' && (relation.sourceId || relation.sourceMemoryId) === entry.id) && !((relation.targetType || 'memory') === 'memory' && (relation.targetId || relation.targetMemoryId) === entry.id)
  )
  for (const collection of store.collections) {
    collection.memberIds = collection.memberIds.filter((memberId) => memberId !== entry.id)
  }
  if (Array.isArray(store.frames)) {
    for (const frame of store.frames) {
      frame.memberIds = frame.memberIds.filter((memberId) => memberId !== entry.id)
    }
  }
  if (store.layout && store.layout.positions) delete store.layout.positions[entry.id]
  return { deleted: entry.id, title: entry.title }
}

function setEntryStatus(store, input) {
  const entry = mustEntry(store, input.id)
  const status = normalizeStatus(input.status)
  if (entry.status === status) return { entry }
  const previous = entry.status
  entry.status = status
  if (entry.intake) {
    if (status !== 'archived') entry.intake.archiveReason = ''
    if (status !== 'inbox' && status !== 'pending') entry.intake.snoozeUntil = ''
    if (status === 'archived' && (previous === 'inbox' || previous === 'pending')) entry.intake.archiveReason = 'manual-archive'
  }
  if (status === 'active' || status === 'deprecated') entry.expiresAt = ''
  touchEntry(entry, '状态改为「' + STATUS_LABEL[status] + '」' + (cleanLine(input.note, 200) ? '：' + cleanLine(input.note, 200) : ''))
  return { entry }
}

function snoozeEntry(store, input) {
  const entry = mustEntry(store, input.id)
  if (entry.status !== 'inbox' && entry.status !== 'pending' && entry.status !== 'review') {
    throw httpError(400, 'not-snoozable', '只有收件箱、候选或待复核可以稍后处理')
  }
  const now = isoNow()
  const days = clampInt(input.days, 1, 1, 30)
  const until = isIsoDate(input.until) ? input.until : new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
  if (!entry.intake) entry.intake = normalizeIntake({}, entry.status, now)
  entry.intake.snoozeUntil = until
  touchEntry(entry, '稍后处理 · 暂缓到 ' + until.slice(0, 10))
  return { entry, snoozeUntil: until }
}

function setEntryFlag(store, input, field) {
  const entry = mustEntry(store, input.id)
  if (input[field] === undefined) return { entry }
  entry[field] = Boolean(input[field])
  touchEntry(entry, (field === 'pinned' ? '置顶' : '收藏') + (entry[field] ? '' : '取消'))
  return { entry }
}

function bulkEntries(store, input) {
  const ids = Array.isArray(input.ids) ? input.ids.map((id) => cleanLine(id, 64)).filter(Boolean) : []
  const targets = store.entries.filter((entry) => ids.includes(entry.id))
  if (!targets.length) throw httpError(400, 'empty-selection', '没有选中任何记忆')
  const op = String(input.op || '')
  const idset = targets.map((entry) => entry.id)
  if (op === 'status') {
    const status = normalizeStatus(input.value)
    for (const entry of targets) {
      const previous = entry.status
      entry.status = status
      if (entry.intake) {
        if (status !== 'archived') entry.intake.archiveReason = ''
        if (status === 'archived' && (previous === 'inbox' || previous === 'pending')) entry.intake.archiveReason = 'manual-archive'
      }
      if (status === 'active' || status === 'deprecated') entry.expiresAt = ''
      touchEntry(entry, '批量改为「' + STATUS_LABEL[status] + '」')
    }
    return { affected: idset.length, op, value: status }
  }
  if (op === 'project') {
    const projectId = resolveProjectId(store, input.value)
    for (const entry of targets) {
      entry.projectId = projectId
      touchEntry(entry, '批量移动到项目')
    }
    return { affected: idset.length, op, value: projectId }
  }
  if (op === 'favorite' || op === 'pin') {
    const field = op === 'favorite' ? 'favorite' : 'pinned'
    const value = input.value === undefined ? true : Boolean(input.value)
    for (const entry of targets) {
      entry[field] = value
      touchEntry(entry, (field === 'favorite' ? '收藏' : '置顶') + (value ? '' : '取消'))
    }
    return { affected: idset.length, op, value }
  }
  if (op === 'addTag' || op === 'removeTag') {
    const tag = cleanLine(input.value, LIMITS.tag)
    if (!tag) throw httpError(400, 'empty-tag', '标签不能为空')
    for (const entry of targets) {
      const has = (entry.tags || []).indexOf(tag) >= 0
      if (op === 'addTag' && !has) entry.tags = normalizeTags((entry.tags || []).concat([tag]))
      if (op === 'removeTag' && has) entry.tags = entry.tags.filter((item) => item !== tag)
      touchEntry(entry, (op === 'addTag' ? '批量加标签「' : '批量移除标签「') + tag + '」')
    }
    return { affected: idset.length, op, value: tag }
  }

  if (op === 'addCollection' || op === 'removeCollection') {
    const collection = mustCollection(store, input.value)
    const target = new Set(idset)
    if (op === 'addCollection') {
      for (const id of target) if (!collection.memberIds.includes(id)) collection.memberIds.push(id)
    } else {
      collection.memberIds = collection.memberIds.filter((id) => !target.has(id))
    }
    collection.updatedAt = isoNow()
    for (const entry of targets) touchEntry(entry, (op === 'addCollection' ? '加入集合「' : '移出集合「') + collection.name + '」')
    return { affected: idset.length, op, value: collection.id }
  }
  if (op === 'delete') {
    let removed = 0
    for (const entry of targets) {
      deleteEntry(store, entry.id)
      removed += 1
    }
    return { affected: removed, op }
  }
  throw httpError(400, 'unknown-bulk-op', '不支持的批量操作：' + op)
}

function isFrameId(store, id) {
  return store.frames.some((frame) => frame.id === id)
}

function findKnowledgeNode(store, id) {
  const key = cleanLine(id, 64)
  if (!key) return null
  return (store.nodes || []).find((node) => node.id === key) || null
}

// 关系两端：记忆（memory）或知识对象（node）。
function mustEnd(store, rawType, rawId, label) {
  const id = cleanLine(rawId, 64)
  if (!id) throw httpError(400, 'missing-end', label + '不能为空')
  const type = rawType === 'node' ? 'node' : 'memory'
  if (type === 'node') {
    const node = findKnowledgeNode(store, id)
    if (node) return { type: 'node', id, node }
    throw httpError(404, 'not-found', label + '（知识对象）不存在：' + id)
  }
  const entry = store.entries.find((item) => item.id === id)
  if (entry) return { type: 'memory', id, entry }
  if (isFrameId(store, id)) return { type: 'memory', id, frame: true }
  throw httpError(404, 'not-found', label + '不存在：' + id)
}

function fullRelationKey(relation) {
  return [relation.sourceType || 'memory', relation.sourceId, relation.targetType || 'memory', relation.targetId, relation.relationType].join('\u0000')
}

// 层级关系不能成环：contains / belongs_to / part_of / parentNodeId 一起看。
function hierarchyCycle(store, relation) {
  const hierarchy = ['contains', 'belongs_to', 'part_of']
  if (hierarchy.indexOf(relation.relationType) < 0) return false
  const adjacency = new Map()
  const edges = store.relations.filter((item) => hierarchy.indexOf(item.relationType) >= 0)
  for (const edge of edges) {
    const from = edge.sourceType === 'node' ? edge.sourceId : null
    const to = edge.targetType === 'node' ? edge.targetId : null
    if (!from || !to) continue
    if (!adjacency.has(from)) adjacency.set(from, [])
    adjacency.get(from).push(to)
  }
  const startId = relation.targetId
  const targetId = relation.sourceId
  if (relation.sourceType !== 'node' || relation.targetType !== 'node') return false
  const stack = [startId]
  const seen = new Set([startId])
  while (stack.length) {
    const current = stack.pop()
    if (current === targetId) return true
    for (const next of adjacency.get(current) || []) {
      if (seen.has(next)) continue
      seen.add(next)
      stack.push(next)
    }
  }
  return false
}

function saveRelation(store, input) {
  const legacySource = cleanLine(input.sourceMemoryId || input.id, 64)
  const legacyTarget = cleanLine(input.targetMemoryId, 64)
  const source = mustEnd(store, input.sourceType || (legacySource ? 'memory' : ''), cleanLine(input.sourceId, 64) || legacySource, '起点')
  const target = mustEnd(store, input.targetType || (legacyTarget ? 'memory' : ''), cleanLine(input.targetId, 64) || legacyTarget, '终点')
  if (source.type === target.type && source.id === target.id) throw httpError(400, 'self-relation', '不能把对象连到自己身上')
  const relationType = normalizeRelationType(input.relationType)
  const check = checkRelationEndpoints(store, relationType, source, target)
  if (!check.ok) throw httpError(400, 'relation-not-applicable', check.message)
  const draft = {
    sourceType: source.type,
    sourceId: source.id,
    targetType: target.type,
    targetId: target.id,
    relationType
  }
  const symmetric = SYMMETRIC_RELATIONS.indexOf(relationType) >= 0
  const existing = store.relations.find((relation) => {
    if (relation.relationType !== relationType) return false
    if (fullRelationKey(relation) === fullRelationKey(draft)) return true
    return (
      symmetric &&
      relation.sourceType === draft.targetType &&
      relation.sourceId === draft.targetId &&
      relation.targetType === draft.sourceType &&
      relation.targetId === draft.sourceId
    )
  })
  if (hierarchyCycle(store, draft)) {
    throw httpError(400, 'relation-cycle', '这条关系会让层级绕成环：' + source.id + ' → ' + target.id)
  }
  const status = normalizeRelationStatus(input.status)
  if (existing) {
    if (input.description !== undefined) existing.description = cleanText(input.description, LIMITS.relationNote)
    if (input.evidence !== undefined) existing.evidence = cleanText(input.evidence, LIMITS.relationNote)
    if (input.status !== undefined) existing.status = status
    existing.updatedAt = isoNow()
    return { relation: existing, created: false }
  }
  if (store.relations.length >= LIMITS.relations) {
    throw httpError(400, 'too-many-relations', '关联数量达到上限 ' + LIMITS.relations)
  }
  const relation = {
    id: newRelationId(),
    sourceType: source.type,
    sourceId: source.id,
    targetType: target.type,
    targetId: target.id,
    relationType,
    description: cleanText(input.description, LIMITS.relationNote),
    evidence: cleanText(input.evidence, LIMITS.relationNote),
    confidence: typeof input.confidence === 'number' ? clamp01(input.confidence, 0.8) : status === 'confirmed' ? 0.9 : 0.55,
    source: cleanLine(input.source, 24) || 'user',
    status,
    createdBy: cleanLine(input.createdBy, 40) || 'user',
    createdAt: isoNow(),
    updatedAt: isoNow(),
    sourceMemoryId: source.type === 'memory' ? source.id : '',
    targetMemoryId: target.type === 'memory' ? target.id : ''
  }
  store.relations.push(relation)
  if (source.type === 'memory' && source.entry) touchEntry(source.entry, '新增关联（' + RELATION_LABEL[relationType] + '）')
  if (target.type === 'memory' && target.entry) touchEntry(target.entry, '新增关联（' + RELATION_LABEL[relationType] + '）')
  if (source.type === 'node' && source.node) source.node.updatedAt = isoNow()
  if (target.type === 'node' && target.node) target.node.updatedAt = isoNow()
  return { relation, created: true }
}

function updateRelation(store, input) {
  const relation = store.relations.find((item) => item.id === cleanLine(input.id, 64))
  if (!relation) throw httpError(404, 'relation-not-found', '关联不存在：' + input.id)
  if (input.relationType !== undefined) relation.relationType = normalizeRelationType(input.relationType)
  if (input.description !== undefined) relation.description = cleanText(input.description, LIMITS.relationNote)
  if (input.evidence !== undefined) relation.evidence = cleanText(input.evidence, LIMITS.relationNote)
  if (input.status !== undefined) relation.status = normalizeRelationStatus(input.status)
  if (input.confidence !== undefined) relation.confidence = clamp01(input.confidence, relation.confidence)
  const target = cleanLine(input.targetId || input.targetMemoryId, 64)
  if (target) {
    const end = mustEnd(store, input.targetType || relation.targetType, target, '终点')
    if (!(end.type === relation.sourceType && end.id === relation.sourceId)) {
      relation.targetType = end.type
      relation.targetId = end.id
      relation.targetMemoryId = end.type === 'memory' ? end.id : ''
    }
  }
  const source = cleanLine(input.sourceId || input.sourceMemoryId, 64)
  if (source) {
    const end = mustEnd(store, input.sourceType || relation.sourceType, source, '起点')
    if (!(end.type === relation.targetType && end.id === relation.targetId)) {
      relation.sourceType = end.type
      relation.sourceId = end.id
      relation.sourceMemoryId = end.type === 'memory' ? end.id : ''
    }
  }
  relation.updatedAt = isoNow()
  return { relation }
}

function deleteRelation(store, input) {
  const id = cleanLine(input.id, 64)
  const relation = store.relations.find((item) => item.id === id)
  if (!relation) throw httpError(404, 'relation-not-found', '关联不存在：' + id)
  store.relations = store.relations.filter((item) => item.id !== id)
  return { deleted: id, relation }
}

function decideRelation(store, input) {
  const relation = store.relations.find((item) => item.id === cleanLine(input.id, 64))
  if (!relation) throw httpError(404, 'relation-not-found', '关联不存在：' + input.id)
  const status = normalizeRelationStatus(input.status)
  if (input.status !== undefined && status === 'rejected' && cleanLine(input.remove, 8) === 'true') {
    store.relations = store.relations.filter((item) => item.id !== relation.id)
    return { removed: relation.id, status }
  }
  if (input.status !== undefined) relation.status = status
  if (input.relationType !== undefined) relation.relationType = normalizeRelationType(input.relationType)
  if (cleanLine(input.description, LIMITS.relationNote)) relation.description = cleanText(input.description, LIMITS.relationNote)
  relation.updatedAt = isoNow()
  return { relation }
}
function checkMembers(store, raw) {
  const list = Array.isArray(raw) ? raw : []
  const entryIds = new Set(store.entries.map((entry) => entry.id))
  // 集合成员既可以是记忆，也可以是知识对象。
  for (const node of store.nodes || []) entryIds.add(node.id)
  const members = []
  const seen = new Set()
  for (const item of list) {
    const id = cleanLine(item, 64)
    if (!entryIds.has(id) || seen.has(id)) continue
    seen.add(id)
    members.push(id)
    if (members.length >= LIMITS.collectionMembers) break
  }
  return members
}

function saveCollection(store, input) {
  const isUpdate = Boolean(input && input.id) && Boolean(findCollection(store, input.id))
  const collection = isUpdate ? findCollection(store, input.id) : null
  if (!collection && store.collections.length >= LIMITS.collections) {
    throw httpError(400, 'too-many-collections', '记忆集合数量达到上限 ' + LIMITS.collections)
  }
  if (!collection) {
    const name = cleanLine(input.name, LIMITS.collectionName) || '新集合 ' + (store.collections.length + 1)
    const created = {
      id: newCollectionId(),
      name,
      description: cleanText(input.description, LIMITS.collectionNote),
      projectId: resolveProjectId(store, input.projectId),
      tags: normalizeTags(input.tags),
      memberIds: checkMembers(store, input.memberIds),
      color: normalizeCollectionColor(input.color, store.collections.length),
      source: COLLECTION_SOURCES.includes(input.source) ? input.source : 'manual',
      status: COLLECTION_STATUS.includes(input.status) ? input.status : 'confirmed',
      reasons: Array.isArray(input.reasons) ? input.reasons.map((item) => cleanText(item, 200)).filter(Boolean).slice(0, 8) : [],
      createdAt: isoNow(),
      updatedAt: isoNow()
    }
    store.collections.push(created)
    for (const id of created.memberIds) { const member = findEntry(store, id); if (member) touchEntry(member, '加入集合「' + created.name + '」') }
    return { collection: created, created: true }
  }
  if (input.name !== undefined) collection.name = cleanLine(input.name, LIMITS.collectionName) || collection.name
  if (input.description !== undefined) collection.description = cleanText(input.description, LIMITS.collectionNote)
  if (input.projectId !== undefined) collection.projectId = resolveProjectId(store, input.projectId)
  if (input.tags !== undefined) collection.tags = normalizeTags(input.tags)
  if (input.color !== undefined) collection.color = normalizeCollectionColor(input.color, store.collections.indexOf(collection))
  if (input.status !== undefined && COLLECTION_STATUS.includes(input.status)) collection.status = input.status
  if (input.memberIds !== undefined) {
    const next = checkMembers(store, input.memberIds)
    const before = new Set(collection.memberIds)
    for (const id of next) {
      if (!before.has(id)) touchEntry(mustEntry(store, id), '加入集合「' + collection.name + '」')
    }
    collection.memberIds = next
  }
  collection.updatedAt = isoNow()
  return { collection, created: false }
}

function deleteCollection(store, input) {
  const collection = mustCollection(store, input.id)
  store.collections = store.collections.filter((item) => item.id !== collection.id)
  return { deleted: collection.id, name: collection.name }
}

function collectionMembers(store, input) {
  const collection = mustCollection(store, input.id)
  const add = checkMembers(store, input.add)
  const remove = Array.isArray(input.remove) ? input.remove.map((id) => cleanLine(id, 64)) : []
  for (const id of add) {
    if (!collection.memberIds.includes(id)) {
      collection.memberIds.push(id)
      touchEntry(mustEntry(store, id), '加入集合「' + collection.name + '」')
    }
  }
  collection.memberIds = collection.memberIds.filter((id) => !remove.includes(id))
  collection.updatedAt = isoNow()
  return { collection }
}

function mergeCollections(store, input) {
  const source = mustCollection(store, (input && (input.id || input.sourceId)))
  const target = mustCollection(store, (input && (input.intoId || input.targetId)))
  if (source.id === target.id) throw httpError(400, 'merge-self', '不能把集合合并到自己')
  for (const id of source.memberIds) {
    if (!target.memberIds.includes(id)) target.memberIds.push(id)
  }
  target.updatedAt = isoNow()
  store.collections = store.collections.filter((item) => item.id !== source.id)
  return { collection: target, mergedFrom: source.name }
}

function splitCollection(store, input) {
  const source = mustCollection(store, (input && (input.id || input.sourceId)))
  const members = checkMembers(store, input.memberIds)
  if (!members.length) throw httpError(400, 'empty-split', '请选择要拆出去的记忆')
  const created = {
    id: newCollectionId(),
    name: cleanLine(input.name, LIMITS.collectionName) || source.name + ' · 拆分',
    description: cleanText(input.description, LIMITS.collectionNote) || '从「' + source.name + '」拆出的子集合',
    projectId: source.projectId,
    tags: normalizeTags(input.tags || source.tags),
    memberIds: members,
    color: normalizeCollectionColor(input.color, store.collections.length),
    source: 'manual',
    status: 'confirmed',
    reasons: [],
    createdAt: isoNow(),
    updatedAt: isoNow()
  }
  source.memberIds = source.memberIds.filter((id) => !members.includes(id))
  source.updatedAt = isoNow()
  store.collections.push(created)
  return { collection: created, source: source }
}

function saveProject(store, input) {
  const existing = input && input.id ? store.projects.find((project) => project.id === cleanLine(input.id, 64)) : null
  if (!existing && store.projects.length >= LIMITS.projects) {
    throw httpError(400, 'too-many-projects', '项目数量达到上限 ' + LIMITS.projects)
  }
  if (!existing) {
    const name = cleanLine(input.name, LIMITS.projectName)
    if (!name) throw httpError(400, 'empty-name', '项目名称不能为空')
    const project = {
      id: newProjectId(),
      name,
      description: cleanText(input.description, 600),
      color: cleanLine(input.color, 24) || 'blue',
      order: store.projects.length * 10,
      roots: normalizeProjectRoots(input.roots),
      createdAt: isoNow()
    }
    if (Number.isFinite(Number(input.order))) project.order = Number(input.order)
    store.projects.push(project)
    store.projects.sort((left, right) => (left.order || 0) - (right.order || 0))
    return { project, created: true }
  }
  if (input.name !== undefined) existing.name = cleanLine(input.name, LIMITS.projectName) || existing.name
  if (input.description !== undefined) existing.description = cleanText(input.description, 600)
  if (input.color !== undefined) existing.color = cleanLine(input.color, 24) || existing.color
  if (input.roots !== undefined) existing.roots = normalizeProjectRoots(input.roots)
  if (input.order !== undefined && Number.isFinite(Number(input.order))) {
    existing.order = Number(input.order)
    store.projects.sort((left, right) => (left.order || 0) - (right.order || 0))
  }
  return { project: existing, created: false }
}

function reorderProjects(store, input) {
  const ids = Array.isArray(input && input.ids) ? input.ids.map((id) => cleanLine(id, 64)).filter(Boolean) : []
  if (!ids.length) throw httpError(400, 'empty-order', '需要提供项目顺序')
  const known = new Map(store.projects.map((project) => [project.id, project]))
  const next = []
  for (const id of ids) {
    const project = known.get(id)
    if (!project) continue
    known.delete(id)
    next.push(project)
  }
  for (const project of known.values()) next.push(project)
  next.forEach((project, index) => {
    project.order = index * 10
  })
  store.projects = next
  return { projects: store.projects.map((project) => project.id) }
}

function saveFrame(store, input) {
  const nodeIds = new Set(store.entries.map((entry) => entry.id))
  store.frames.forEach((item) => nodeIds.add(item.id))
  const id = cleanLine(input && input.id, 64)
  const existing = id ? store.frames.find((frame) => frame.id === id) : null
  const name = cleanLine(input && input.name, LIMITS.frameName)
  let memberIds = null
  if (Array.isArray(input && input.memberIds)) {
    const seen = new Set()
    memberIds = []
    for (const raw of input.memberIds) {
      const key = cleanLine(raw, 64)
      if (!key || key === id || seen.has(key) || !nodeIds.has(key)) continue
      seen.add(key)
      memberIds.push(key)
      if (memberIds.length >= LIMITS.frameMembers) break
    }
  }
  const rect = normalizeFrameRect(input && input.rect)
  const anchor = frameAnchorId(store, input && input.nodeId)
  if (existing) {
    if (name) existing.name = name
    if (memberIds) existing.memberIds = memberIds
    if (input && input.rect !== undefined) existing.rect = rect
    if (input && input.nodeId !== undefined) existing.nodeId = anchor
    if (input && input.color !== undefined) existing.color = normalizeCollectionColor(input.color)
    if (input && input.note !== undefined) existing.note = cleanText(input.note, LIMITS.frameNote)
    existing.updatedAt = isoNow()
    // 成员以客户端提交的那份为准（画框的当下它最清楚框里有什么）；
    // 没提交成员时保留原有成员，绝不按坐标重算——框是命名集合，不是空间容器。
    if (existing.rect && !memberIds) pruneFrameMembers(store)
    return { frame: existing, created: false }
  }
  if (store.frames.length >= LIMITS.frames) throw httpError(400, 'too-many-frames', '记忆框数量达到上限 ' + LIMITS.frames)
  if (!name) throw httpError(400, 'empty-name', '记忆框名称不能为空')
  const frame = {
    id: id || newFrameId(),
    name,
    note: cleanText(input && input.note, LIMITS.frameNote),
    color: normalizeCollectionColor(input && input.color),
    rect,
    nodeId: anchor,
    memberIds: memberIds || [],
    createdAt: isoNow(),
    updatedAt: isoNow()
  }
  store.frames.push(frame)
  // 客户端画框时一般会带上成员；万一没带，这一下才按几何圈一次，之后不再自动重算。
  if (frame.rect && !memberIds) collectFrameMembers(store, frame)
  pruneFrameMembers(store)
  return { frame, created: true }
}

function deleteFrame(store, input) {
  const id = cleanLine(input && input.id, 64)
  const frame = store.frames.find((item) => item.id === id)
  if (!frame) throw httpError(404, 'frame-not-found', '记忆框不存在：' + id)
  store.frames = store.frames.filter((item) => item.id !== id)
  // 框本身可能是关系的一端，删框时把挂在它身上的关系一起收掉，避免留下悬空线。
  store.relations = store.relations.filter(
    (relation) => relation.sourceMemoryId !== id && relation.targetMemoryId !== id
  )
  // 被删的框可能还挂在别的框里（嵌套），一并摘掉。
  for (const other of store.frames) {
    other.memberIds = (other.memberIds || []).filter((member) => member !== id)
  }
  if (store.layout && store.layout.positions) delete store.layout.positions[id]
  return { deleted: id, name: frame.name }
}

// 拖动落库：只更新坐标与显式提交的成员/归属，不再按几何重算成员。
function syncFrames(store, input) {
  const incoming = Array.isArray(input && input.frames) ? input.frames : []
  const nodeIds = new Set(store.entries.map((entry) => entry.id))
  store.frames.forEach((frame) => nodeIds.add(frame.id))
  // 同步只改坐标和显式提交的成员；没提交成员的框保持原样，不再按几何重算。
  let updated = 0
  for (const patch of incoming) {
    const frame = store.frames.find((item) => item.id === cleanLine(patch && patch.id, 64))
    if (!frame) continue
    if (patch && patch.rect !== undefined) frame.rect = normalizeFrameRect(patch.rect)
    if (patch && patch.nodeId !== undefined) frame.nodeId = frameAnchorId(store, patch.nodeId)
    if (Array.isArray(patch && patch.memberIds)) {
      const seen = new Set()
      const members = []
      for (const raw of patch.memberIds) {
        const key = cleanLine(raw, 64)
        if (!key || key === frame.id || seen.has(key) || !nodeIds.has(key)) continue
        seen.add(key)
        members.push(key)
        if (members.length >= LIMITS.frameMembers) break
      }
      frame.memberIds = members
    }
    frame.updatedAt = isoNow()
    updated += 1
  }
  pruneFrameMembers(store)
  return { frames: store.frames, updated }
}

function saveLayout(store, input) {
  const nodeIds = new Set(store.entries.map((entry) => entry.id))
  store.frames.forEach((frame) => nodeIds.add(frame.id))
  // 知识对象也在画布上，它的坐标与隐藏状态同样属于布局。
  store.nodes.forEach((node) => nodeIds.add(node.id))
  // 只改隐藏状态时不必带上坐标：没传 positions 就沿用已有位置，避免把布局洗掉。
  const provided = input && input.positions
  const source = provided || (store.layout && store.layout.positions) || {}
  const positions = {}
  for (const key of Object.keys(source)) {
    if (!nodeIds.has(key)) continue
    const point = source[key]
    const x = Number(point && point.x)
    const y = Number(point && point.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    positions[key] = { x: Math.round(x), y: Math.round(y) }
  }
  const hidden = []
  if (input && Array.isArray(input.hidden)) {
    for (const key of input.hidden) {
      const id = cleanLine(key, 64)
      if (!id || !nodeIds.has(id) || hidden.indexOf(id) >= 0) continue
      hidden.push(id)
      if (hidden.length >= 4000) break
    }
  } else if (store.layout && Array.isArray(store.layout.hidden)) {
    for (const key of store.layout.hidden) {
      if (nodeIds.has(key) && hidden.indexOf(key) < 0) hidden.push(key)
    }
  }
  store.layout = { positions, hidden, updatedAt: isoNow() }
  // 布局保存只动坐标和隐藏状态；框的成员是人定的，不再被一次保存重算。
  pruneFrameMembers(store)
  return { layout: store.layout, saved: Object.keys(positions).length, frames: store.frames }
}

function clearLayout(store) {
  store.layout = { positions: {}, hidden: [], updatedAt: '' }
  return { cleared: true }
}

function importStore(state, input) {
  const data = input && (input.data || input.payload)
  if (!data || typeof data !== 'object') throw httpError(400, 'empty-import', '导入内容为空')
  const mode = input && input.mode === 'replace' ? 'replace' : 'merge'
  let incoming = null
  try {
    incoming = migrateStore(data)
  } catch (error) {
    throw httpError(400, 'bad-import', '导入文件不是有效的知微数据：' + (error && error.message))
  }
  if (!incoming.entries.length) throw httpError(400, 'empty-import', '导入文件里没有记忆')
  const imported = { entries: 0, relations: 0, collections: 0, projects: 0, frames: 0, nodes: 0, skipped: 0 }
  if (mode === 'replace') {
    state.projects = incoming.projects
    state.entries = incoming.entries
    state.relations = incoming.relations
    state.collections = incoming.collections
    state.views = incoming.views
    state.proposals = incoming.proposals || []
    state.recalls = incoming.recalls || []
    state.frames = incoming.frames || []
    state.nodes = incoming.nodes || []
    state.layout = incoming.layout || { positions: {}, updatedAt: '' }
    imported.entries = incoming.entries.length
    imported.relations = incoming.relations.length
    imported.collections = incoming.collections.length
    imported.projects = incoming.projects.length
    imported.frames = (incoming.frames || []).length
    imported.nodes = (incoming.nodes || []).length
    return { imported, mode }
  }
  const projectIds = new Set(state.projects.map((project) => project.id))
  const entryIds = new Set(state.entries.map((entry) => entry.id))
  const relationKeys = new Set(state.relations.map((relation) => relation.sourceMemoryId + '\u0000' + relation.targetMemoryId + '\u0000' + relation.relationType))
  const collectionIds = new Set(state.collections.map((collection) => collection.id))
  const frameIds = new Set(state.frames.map((frame) => frame.id))
  const nodeIds = new Set(state.nodes.map((node) => node.id))
  for (const project of incoming.projects) {
    if (projectIds.has(project.id) || state.projects.length >= LIMITS.projects) continue
    projectIds.add(project.id)
    state.projects.push(project)
    imported.projects += 1
  }
  for (const entry of incoming.entries) {
    if (entryIds.has(entry.id) || state.entries.length >= LIMITS.entries) {
      imported.skipped += 1
      continue
    }
    entryIds.add(entry.id)
    state.entries.push(entry)
    imported.entries += 1
  }
  for (const relation of incoming.relations) {
    const key = relation.sourceMemoryId + '\u0000' + relation.targetMemoryId + '\u0000' + relation.relationType
    if (relationKeys.has(key)) continue
    relationKeys.add(key)
    state.relations.push(relation)
    imported.relations += 1
  }
  for (const collection of incoming.collections) {
    if (collectionIds.has(collection.id)) continue
    collectionIds.add(collection.id)
    state.collections.push(collection)
    imported.collections += 1
  }
  for (const frame of incoming.frames || []) {
    if (frameIds.has(frame.id)) continue
    frameIds.add(frame.id)
    state.frames.push(frame)
    imported.frames += 1
  }
  // 知识对象是 2.4 之后的主体，导入时漏掉它等于把对象层清空。
  for (const node of incoming.nodes || []) {
    if (nodeIds.has(node.id) || state.nodes.length >= LIMITS.nodes) {
      imported.skipped += 1
      continue
    }
    nodeIds.add(node.id)
    state.nodes.push(node)
    imported.nodes += 1
  }
  return { imported, mode }
}

// 删项目时把它名下的东西全部搬到剩下的第一个项目，并且把代表这个项目的
// project 知识对象连根清掉（它只属于这个项目，留着会变成孤立的空壳）。
function projectNodeIdsOf(store, projectIds) {
  const ids = new Set()
  for (const node of store.nodes || []) {
    if (node.nodeType !== 'project') continue
    if (projectIds.has(node.projectId)) ids.add(node.id)
  }
  return ids
}

function dropNodesAndRelations(store, nodeIds) {
  if (!nodeIds.size) return 0
  const before = (store.relations || []).length
  store.relations = (store.relations || []).filter((relation) => {
    const ends = [
      relation.sourceType === 'node' ? relation.sourceId : '',
      relation.targetType === 'node' ? relation.targetId : ''
    ]
    return !ends.some((id) => id && nodeIds.has(id))
  })
  store.nodes = (store.nodes || []).filter((node) => !nodeIds.has(node.id))
  return before - (store.relations || []).length
}

function deleteProject(store, input) {
  const id = cleanLine(input && (input.id || input.projectId), 64)
  if (store.projects.length <= 1) throw httpError(400, 'last-project', '至少保留一个项目')
  const project = store.projects.find((item) => item.id === id)
  if (!project) throw httpError(404, 'project-not-found', '项目不存在：' + id)
  store.projects = store.projects.filter((item) => item.id !== id)
  const fallback = store.projects[0].id
  const moved = { entries: 0, nodes: 0, collections: 0, frames: 0, views: 0, relations: 0 }
  for (const entry of store.entries) {
    if (entry.projectId !== id) continue
    entry.projectId = fallback
    moved.entries += 1
  }
  for (const node of store.nodes || []) {
    if (node.projectId !== id || node.nodeType === 'project') continue
    node.projectId = fallback
    moved.nodes += 1
  }
  for (const collection of store.collections) {
    if (collection.projectId !== id) continue
    collection.projectId = fallback
    moved.collections += 1
  }
  for (const frame of store.frames || []) {
    if (frame.projectId !== id) continue
    frame.projectId = fallback
    moved.frames += 1
  }
  for (const view of store.views || []) {
    if (!view.filters || view.filters.projectId !== id) continue
    view.filters.projectId = fallback
    moved.views += 1
  }
  moved.relations = dropNodesAndRelations(store, projectNodeIdsOf(store, new Set([id])))
  return { deleted: id, name: project.name, movedTo: fallback, moved: moved }
}

// 项目空间多选后批量迁移：把 sourceIds 里的项目并进 targetId。
// 关系不搬（两端都还在），只改归属；源项目自己的 project 知识对象直接清掉。
function mergeProjects(store, input) {
  const targetId = cleanLine(input && input.targetId, 64)
  const rawSources = Array.isArray(input && input.sourceIds) ? input.sourceIds : []
  const sourceIds = []
  const seenSource = new Set()
  for (const raw of rawSources) {
    const id = cleanLine(raw, 64)
    if (!id || id === targetId || seenSource.has(id)) continue
    seenSource.add(id)
    sourceIds.push(id)
  }
  if (!targetId) throw httpError(400, 'empty-target', '需要指定要迁移到的项目')
  if (!sourceIds.length) throw httpError(400, 'empty-source', '先选要迁移的项目')
  const target = store.projects.find((project) => project.id === targetId)
  if (!target) throw httpError(404, 'project-not-found', '项目不存在：' + targetId)
  const sources = []
  for (const id of sourceIds) {
    const project = store.projects.find((item) => item.id === id)
    if (project) sources.push(project)
  }
  if (!sources.length) throw httpError(404, 'project-not-found', '要迁移的项目都不存在')
  if (store.projects.length - sources.length < 1) throw httpError(400, 'last-project', '至少保留一个项目')
  const sourceSet = new Set(sources.map((project) => project.id))
  const moved = { entries: 0, nodes: 0, collections: 0, frames: 0, views: 0, relations: 0 }
  for (const entry of store.entries) {
    if (!sourceSet.has(entry.projectId)) continue
    entry.projectId = targetId
    moved.entries += 1
  }
  for (const node of store.nodes || []) {
    if (!sourceSet.has(node.projectId) || node.nodeType === 'project') continue
    node.projectId = targetId
    moved.nodes += 1
  }
  for (const collection of store.collections) {
    if (!sourceSet.has(collection.projectId)) continue
    collection.projectId = targetId
    moved.collections += 1
  }
  for (const frame of store.frames || []) {
    if (!sourceSet.has(frame.projectId)) continue
    frame.projectId = targetId
    moved.frames += 1
  }
  for (const view of store.views || []) {
    if (!view.filters || !sourceSet.has(view.filters.projectId)) continue
    view.filters.projectId = targetId
    moved.views += 1
  }
  moved.relations = dropNodesAndRelations(store, projectNodeIdsOf(store, sourceSet))
  store.projects = store.projects.filter((project) => !sourceSet.has(project.id))
  store.projects.forEach((project, index) => {
    project.order = index * 10
  })
  return { targetId: targetId, targetName: target.name, mergedFrom: sources.map((item) => item.name), moved: moved }
}

function saveView(store, input) {
  const name = cleanLine(input.name, LIMITS.viewName)
  if (!name) throw httpError(400, 'empty-name', '视图名称不能为空')
  const existing = input.id ? store.views.find((view) => view.id === cleanLine(input.id, 64)) : null
  if (existing) {
    existing.name = name
    existing.filters = normalizeView({ filters: input.filters, name }).filters
    return { view: existing, created: false }
  }
  if (store.views.length >= LIMITS.views) throw httpError(400, 'too-many-views', '保存的视图过多')
  const view = { id: newViewId(), name, filters: normalizeView({ filters: input.filters, name }).filters, createdAt: isoNow() }
  store.views.push(view)
  return { view, created: true }
}

function deleteView(store, input) {
  const id = cleanLine((input && (input.id || input.viewId)), 64)
  store.views = store.views.filter((view) => view.id !== id)
  return { deleted: id }
}

function serializeState(state) {
  const membership = new Map()
  for (const collection of state.collections) {
    for (const id of collection.memberIds) {
      if (!membership.has(id)) membership.set(id, [])
      membership.get(id).push(collection.id)
    }
  }
  const relationsByEnd = new Map()
  const pushEnd = (type, id, relation) => {
    const key = type + ':' + id
    if (!relationsByEnd.has(key)) relationsByEnd.set(key, [])
    relationsByEnd.get(key).push(relation)
  }
  for (const relation of state.relations) {
    const sourceType = relation.sourceType || 'memory'
    const targetType = relation.targetType || 'memory'
    const sourceId = relation.sourceId || relation.sourceMemoryId
    const targetId = relation.targetId || relation.targetMemoryId
    pushEnd(sourceType, sourceId, relation)
    pushEnd(targetType, targetId, relation)
  }
  const entries = state.entries.map((entry) => ({
    ...entry,
    relatedCollectionIds: membership.get(entry.id) || [],
    relationIds: (relationsByEnd.get('memory:' + entry.id) || []).map((relation) => relation.id)
  }))
  for (const node of state.nodes) {
    node.relatedCollectionIds = membership.get(node.id) || []
    node.relationIds = (relationsByEnd.get('node:' + node.id) || []).map((relation) => relation.id)
    node.childIds = state.nodes.filter((item) => item.parentNodeId === node.id && item.id !== node.id).map((item) => item.id)
  }
  const pending = state.proposals.filter((proposal) => proposal.status === 'pending')
  const decided = state.proposals.filter((proposal) => proposal.status !== 'pending').slice(0, 30)
  return {
    version: STORE_VERSION,
    meta: META,
    projects: state.projects,
    entries,
    nodes: state.nodes,
    relations: state.relations,
    collections: state.collections,
    views: state.views,
    proposals: pending.concat(decided),
    recalls: state.recalls.slice(0, 30),
    frames: state.frames || [],
    layout: state.layout || { positions: {}, updatedAt: '' }
  }
}

function computeStats(state) {
  const byType = {}
  const byStatus = {}
  const byDomain = {}
  for (const entry of state.entries) {
    byType[entry.type] = (byType[entry.type] || 0) + 1
    byStatus[entry.status] = (byStatus[entry.status] || 0) + 1
    for (const domain of entry.domains) byDomain[domain] = (byDomain[domain] || 0) + 1
  }
  const nodes = state.nodes || []
  const byNodeType = {}
  for (const node of nodes) byNodeType[node.nodeType] = (byNodeType[node.nodeType] || 0) + 1
  // 「待确认」只放还没进库的东西：候选记忆、候选对象、建议关系、待确认的修改建议。
  // 草稿是人自己写到一半的记忆，不算候选，单独计数（drafts），在列表里按状态筛。
  const pendingMemories = state.entries.filter((entry) => entry.status === 'pending').length
  const inboxEntries = state.entries.filter((entry) => entry.status === 'inbox').length
  const drafts = state.entries.filter((entry) => entry.status === 'draft').length
  const candidateNodes = nodes.filter((node) => node.status === 'candidate').length
  const suggestedRelations = state.relations.filter((relation) => relation.status === 'suggested').length
  const pendingProposals = state.proposals.filter((proposal) => proposal.status === 'pending').length
  return {
    entries: state.entries.length,
    nodes: nodes.length,
    byNodeType,
    candidateNodes,
    archivedNodes: nodes.filter((node) => node.status === 'archived').length,
    relations: state.relations.length,
    suggestedRelations,
    confirmedRelations: state.relations.filter((relation) => relation.status === 'confirmed').length,
    proposedRelations: state.relations.filter((relation) => relation.source === 'ai' && relation.status === 'suggested').length,
    collections: state.collections.length,
    suggestedCollections: state.collections.filter((collection) => collection.status === 'suggested').length,
    projects: state.projects.length,
    pendingMemories,
    inboxEntries,
    drafts,
    // 侧栏红点只算真正需要你点头的东西；收件箱与海量关系建议默认不催办。
    inbox: pendingMemories + candidateNodes + pendingProposals,
    favorites: state.entries.filter((entry) => entry.favorite).length,
    pendingProposals,
    review: state.entries.filter((entry) => entry.status === 'review').length,
    protected: state.entries.filter((entry) => entry.protectionLevel === 'protected').length,
    confirmed: state.entries.filter((entry) => entry.protectionLevel === 'confirmed').length,
    recalls: state.recalls.length,
    lastRecallAt: state.recalls.length ? state.recalls[0].at : '',
    frames: (state.frames || []).length,
    byType,
    byStatus,
    byDomain
  }
}

function setEntryProtection(state, input) {
  const entry = mustEntry(state, cleanLine(input && input.id, 64))
  const level = PROTECTION_LEVELS.includes(input && input.level) ? input.level : 'normal'
  if (entry.protectionLevel === level) return { entry, changed: false }
  const previous = entry.protectionLevel
  entry.protectionLevel = level
  pushVersion(entry, {
    title: entry.title,
    content: entry.content,
    changeType: 'protect',
    changeReason:
      cleanText(input && input.note, LIMITS.versionNote) ||
      '保护级别：' + PROTECTION_LABEL[previous] + ' → ' + PROTECTION_LABEL[level],
    createdBy: 'user'
  })
  touchEntry(entry, '保护级别改为' + PROTECTION_LABEL[level])
  return { entry, changed: true, previous }
}

function restoreVersion(state, input) {
  const entry = mustEntry(state, cleanLine(input && input.id, 64))
  const versionId = cleanLine(input && input.versionId, 64)
  const version = entry.versions.find((item) => item.id === versionId)
  if (!version) throw httpError(404, 'version-not-found', '这个版本不存在：' + versionId)
  if (entry.protectionLevel === 'protected' && !(input && input.force)) {
    throw httpError(409, 'protected', '「' + entry.title + '」是固有约定，请先解除保护再回滚版本')
  }
  const before = entry.content
  entry.content = version.content
  entry.title = version.title || entry.title
  entry.brief = version.brief || deriveBrief(entry.content, entry.title)
  entry.deep = version.deep || ''
  entry.summary = deriveSummary(entry.content, entry.title)
  const created = pushVersion(entry, {
    title: entry.title,
    brief: entry.brief,
    content: entry.content,
    deep: entry.deep,
    changeType: 'restore',
    changeReason: '回滚到第 ' + version.version + ' 版（' + CHANGE_LABEL[version.changeType] + '）',
    evidenceIds: version.evidenceIds,
    createdBy: 'user'
  })
  touchEntry(entry, '回滚到第 ' + version.version + ' 版')
  return { entry, version: created, previousContent: before }
}

function addEntryEvidence(state, input) {
  const entry = mustEntry(state, cleanLine(input && input.id, 64))
  const record = addEvidence(entry, {
    content: input && (input.content || input.evidenceContent || input.evidence),
    sourceConversation: input && input.sourceConversation,
    sourceMessage: input && input.sourceMessage,
    evidenceType: input && input.evidenceType,
    confidence: input && input.confidence
  })
  if (!record) throw httpError(400, 'empty-evidence', '需要提供证据内容')
  entry.evidenceCount = entry.evidence.length
  touchEntry(entry, '新增证据')
  return { entry, evidence: record }
}

function decideProposal(state, input) {
  const proposal = state.proposals.find(
    (item) => item.id === cleanLine(input && (input.id || input.proposalId), 64)
  )
  if (!proposal) throw httpError(404, 'proposal-not-found', '更新建议不存在：' + (input && input.id))
  if (proposal.status !== 'pending') throw httpError(409, 'decided', '这条建议已经处理过了')
  const entry = mustEntry(state, proposal.memoryId)
  const decision = cleanLine(input && input.decision, 16)
  if (decision === 'reject') {
    proposal.status = 'rejected'
    proposal.decidedAt = isoNow()
    if (entry.status === 'review') entry.status = 'active'
    touchEntry(entry, '拒绝了一条更新建议')
    return { proposal, entry, accepted: false }
  }
  proposal.status = 'accepted'
  proposal.decidedAt = isoNow()
  const content = cleanText((input && input.content) || proposal.proposedContent, LIMITS.body)
  const title = cleanLine((input && input.title) || proposal.title, LIMITS.title) || entry.title
  entry.title = title
  entry.content = content
  entry.summary = deriveSummary(content, title)
  if (entry.status === 'review') entry.status = 'active'
  pushVersion(entry, {
    title,
    content,
    changeType: proposal.changeType === 'conflict' ? 'correct' : proposal.changeType,
    changeReason: proposal.reason || '接受更新建议',
    evidenceIds: proposal.evidenceIds,
    createdBy: 'user'
  })
  touchEntry(entry, '接受了更新建议（' + CHANGE_LABEL[proposal.changeType] + '）')
  return { proposal, entry, accepted: true }
}

    // Restore a snapshot that the browser kept before a destructive action.
    // Used by the "撤销" affordance; ids and timestamps are preserved so the
    // graph, collections and relations keep pointing at the same memory.
    async function restoreEntry(state, input) {
      const raw = input && input.entry
      if (!raw || typeof raw !== 'object') throw httpError(400, 'invalid-entry', '需要提供要恢复的记忆内容')
      const id = cleanLine(raw.id, 64)
      if (!id) throw httpError(400, 'invalid-entry', '要恢复的记忆缺少 id')
      if (findEntry(state, id)) throw httpError(409, 'already-exists', '这条记忆还在，不需要恢复')
      const projectIds = new Set(state.projects.map((project) => project.id))
      const entry = normalizeEntry(Object.assign({}, raw, { id: id }), projectIds, isoNow())
      if (!entry) throw httpError(400, 'invalid-entry', '无法恢复这条记忆')
      state.entries.unshift(entry)

      const entryIds = new Set(state.entries.map((item) => item.id))
      const restoredRelations = []
      const knownRelations = new Set(state.relations.map((relation) => relation.id))
      const rawRelations = Array.isArray(input.relations) ? input.relations.slice(0, LIMITS.relations) : []
      for (const item of rawRelations) {
        const relation = normalizeRelation(item, entryIds, isoNow())
        if (!relation || knownRelations.has(relation.id)) continue
        const duplicate = state.relations.some(
          (existing) =>
            existing.sourceMemoryId === relation.sourceMemoryId &&
            existing.targetMemoryId === relation.targetMemoryId &&
            existing.relationType === relation.relationType
        )
        if (duplicate) continue
        knownRelations.add(relation.id)
        state.relations.push(relation)
        restoredRelations.push(relation.id)
      }

      const restoredCollections = []
      const touched = Array.isArray(input.collectionIds) ? input.collectionIds : []
      for (const collectionId of touched) {
        const collection = findCollection(state, cleanLine(collectionId, 64))
        if (!collection) continue
        if (!collection.memberIds.includes(entry.id)) collection.memberIds.push(entry.id)
        restoredCollections.push(collection.id)
      }
      return { entry: entry, restored: true, restoredRelations: restoredRelations, restoredCollections: restoredCollections }
    }

    async function restoreCollection(state, input) {
      const raw = input && input.collection
      if (!raw || typeof raw !== 'object') throw httpError(400, 'invalid-collection', '需要提供要恢复的集合内容')
      const id = cleanLine(raw.id, 64)
      if (id && findCollection(state, id)) throw httpError(409, 'already-exists', '这个集合还在，不需要恢复')
      const entryIds = new Set(state.entries.map((entry) => entry.id))
      const projectIds = new Set(state.projects.map((project) => project.id))
      const collection = normalizeCollection(
        Object.assign({}, raw, { id: id || newCollectionId() }),
        entryIds,
        projectIds,
        isoNow(),
        state.collections.length
      )
      if (!collection) throw httpError(400, 'invalid-collection', '无法恢复这个集合')
      state.collections.unshift(collection)
      return { collection: collection, restored: true }
    }
// 知识对象（KnowledgeNode）：项目 / 系统 / 子系统 / 业务对象 / 流程 / 偏好 / 原则 / 方法。
// 记忆负责「具体发生过什么」，知识对象负责「它在知识结构里是什么位置」。

const SYMMETRIC_RELATIONS = ['related_to', 'conflicts_with', 'balanced_against']

// 每种关系对两端对象类型的要求。'*' 表示不限。
// 只拦明显不合理的组合（例如怪物掉落怪物系统），不做过度限制。
const RELATION_ENDPOINT_RULES = {
  contains: { source: ['project', 'system', 'subsystem', '*'], target: ['system', 'subsystem', 'concept', 'workflow', '*'] },
  belongs_to: { source: ['system', 'subsystem', 'concept', 'workflow', '*'], target: ['project', 'system', 'subsystem', '*'] },
  part_of: { source: ['*'], target: ['*'] },
  appears_in: { source: ['concept'], target: ['concept'] },
  uses: { source: ['*'], target: ['*'] },
  drops: { source: ['concept'], target: ['concept'] },
  requires: { source: ['*'], target: ['*'] },
  crafted_from: { source: ['concept'], target: ['concept'] },
  affects: { source: ['*'], target: ['*'] },
  depends_on: { source: ['*'], target: ['*'] },
  balanced_against: { source: ['concept', 'system', '*'], target: ['concept', 'system', '*'] },
  follows: { source: ['workflow', '*'], target: ['workflow'] },
  precedes: { source: ['workflow', '*'], target: ['workflow', '*'] },
  next_step: { source: ['workflow', '*'], target: ['workflow', '*'] },
  triggers: { source: ['*'], target: ['*'] },
  produces: { source: ['*'], target: ['*'] },
  exception_to: { source: ['*'], target: ['*'] },
  prefers: { source: ['preference', '*'], target: ['*'] },
  avoids: { source: ['preference', '*'], target: ['*'] },
  applies_to: { source: ['*'], target: ['*'] },
  guides: { source: ['principle', 'method', '*'], target: ['*'] },
  constrains: { source: ['principle', 'preference', '*'], target: ['*'] },
  related_to: { source: ['*'], target: ['*'] },
  derived_from: { source: ['*'], target: ['*'] },
  references: { source: ['*'], target: ['*'] },
  conflicts_with: { source: ['*'], target: ['*'] },
  supersedes: { source: ['*'], target: ['*'] },
  refines: { source: ['*'], target: ['*'] }
}

function endpointTypeOf(store, end) {
  if (!end) return '*'
  if (end.type === 'memory') return 'memory'
  return (end.node && end.node.nodeType) || '*'
}

function checkRelationEndpoints(store, relationType, source, target) {
  const rule = RELATION_ENDPOINT_RULES[relationType]
  if (!rule) return { ok: true }
  const sourceType = endpointTypeOf(store, source)
  const targetType = endpointTypeOf(store, target)
  const allow = (list, actual) => list.indexOf('*') >= 0 || list.indexOf(actual) >= 0
  if (!allow(rule.source, sourceType) || !allow(rule.target, targetType)) {
    return {
      ok: false,
      message:
        '「' +
        (KNODE_LABEL[sourceType] || '记忆') +
        '」不能对「' +
        (KNODE_LABEL[targetType] || '记忆') +
        '」使用「' +
        RELATION_LABEL[relationType] +
        '」。换一个关系类型，或者先把两端的对象类型理清。'
    }
  }
  return { ok: true }
}

// 自然语言预览：方向错了用户一眼能看出来。
function describeRelation(store, relation) {
  const nameOf = (type, id) => {
    if (type === 'node') {
      const node = findKnowledgeNode(store, id)
      return node ? node.title : id
    }
    const entry = store.entries.find((item) => item.id === id)
    if (entry) return entry.title
    const frame = store.frames.find((item) => item.id === id)
    return frame ? '记忆区「' + frame.name + '」' : id
  }
  const phrase = RELATION_PHRASE[relation.relationType] || ['关联', '关联']
  const source = nameOf(relation.sourceType, relation.sourceId)
  const target = nameOf(relation.targetType, relation.targetId)
  const text = phrase[0].indexOf('……') >= 0 ? phrase[0].replace('……', target) : phrase[0] + ' ' + target
  return source + ' ' + text
}

function nodeMemoryIdsOf(store, node) {
  return (node.relatedMemoryIds || []).filter((id) => store.entries.some((entry) => entry.id === id))
}

function syncNodeMemoryLinks(store, node) {
  node.relatedMemoryIds = (node.relatedMemoryIds || []).filter((id) => store.entries.some((entry) => entry.id === id))
  for (const entry of store.entries) {
    const has = entry.nodeIds && entry.nodeIds.indexOf(node.id) >= 0
    if (has) continue
  }
  for (const id of node.relatedMemoryIds) {
    const entry = store.entries.find((item) => item.id === id)
    if (!entry) continue
    if (!Array.isArray(entry.nodeIds)) entry.nodeIds = []
    if (entry.nodeIds.indexOf(node.id) < 0) entry.nodeIds.push(node.id)
    if (!entry.parentNodeId) entry.parentNodeId = node.id
  }
  for (const entry of store.entries) {
    if (!Array.isArray(entry.nodeIds)) continue
    if (!node.relatedMemoryIds.includes(entry.id)) entry.nodeIds = entry.nodeIds.filter((id) => id !== node.id)
    if (entry.nodeIds.length === 0 && entry.parentNodeId === node.id) entry.parentNodeId = ''
  }
}

function findSimilarNodes(store, input) {
  const title = cleanLine(input.title, LIMITS.nodeTitle)
  if (!title) return []
  const nodeType = KNOWLEDGE_NODE_TYPES.indexOf(input.nodeType) >= 0 ? input.nodeType : ''
  const projectId = cleanLine(input.projectId, 64)
  const out = []
  for (const node of store.nodes || []) {
    if (node.id === cleanLine(input.id, 64)) continue
    let score = 0
    if (node.title === title) score += 6
    else if (node.title.indexOf(title) >= 0 || title.indexOf(node.title) >= 0) score += 4
    if (nodeType && node.nodeType === nodeType) score += 2
    if (projectId && node.projectId === projectId) score += 2
    const aliasHit = (node.aliases || []).some((alias) => alias && (alias === title || title.indexOf(alias) >= 0))
    if (aliasHit) score += 4
    if (score >= 4) out.push({ nodeId: node.id, title: node.title, nodeType: node.nodeType, score })
  }
  return out.sort((left, right) => right.score - left.score).slice(0, 5)
}

function saveKnowledgeNode(store, input, options) {
  const opts = options || {}
  const id = cleanLine(input && input.id, 64)
  const existing = id ? findKnowledgeNode(store, id) : null
  if (id && !existing) throw httpError(404, 'node-not-found', '知识对象不存在：' + id)
  const title = cleanLine((input && input.title) || (existing ? existing.title : ''), LIMITS.nodeTitle)
  if (!title) throw httpError(400, 'empty-title', '知识对象需要一个名字')
  const similar = findSimilarNodes(store, Object.assign({}, input, { id: existing ? existing.id : '' }))
  if (!existing && similar.length && !opts.allowDuplicate) {
    return {
      duplicate: similar,
      created: false,
      relation: null,
      node: null
    }
  }
  const now = isoNow()
  if (!existing) {
    if ((store.nodes || []).length >= LIMITS.nodes) {
      throw httpError(400, 'too-many-nodes', '知识对象数量达到上限 ' + LIMITS.nodes)
    }
    const node = normalizeKnowledgeNode(
      Object.assign({}, input, {
        id: id || newKnowledgeNodeId(),
        title,
        scope: input.scope || 'project',
        status: NODE_STATUSES.indexOf(input.status) >= 0 ? input.status : 'active',
        origin: input.origin || (input.createdBy === 'ai' ? 'ai' : 'user'),
        createdAt: now,
        updatedAt: now
      }),
      new Set(store.projects.map((project) => project.id)),
      now
    )
    if (!node) throw httpError(400, 'invalid-node', '知识对象参数不合法')
    if (node.parentNodeId) {
      const parent = findKnowledgeNode(store, node.parentNodeId)
      if (!parent) node.parentNodeId = ''
    }
    store.nodes.push(node)
    if (!node.projectId) node.projectId = resolveProjectId(store, input.projectId)
    if (Array.isArray(input.memoryIds)) {
      for (const memoryId of input.memoryIds) {
        const entry = store.entries.find((item) => item.id === cleanLine(memoryId, 64))
        if (!entry) continue
        if (node.relatedMemoryIds.indexOf(entry.id) < 0) node.relatedMemoryIds.push(entry.id)
      }
    }
    syncNodeMemoryLinks(store, node)
    return { node, created: true, duplicate: [] }
  }
  const stepSignature = (node) => (node.steps || []).map((step) => step.title).join('\u0000')
  const before = {
    title: existing.title,
    description: existing.description,
    status: existing.status,
    nodeType: existing.nodeType,
    parentNodeId: existing.parentNodeId,
    scope: existing.scope,
    stepSignature: stepSignature(existing)
  }
  if (input.title !== undefined) existing.title = title
  if (input.description !== undefined) existing.description = cleanText(input.description, LIMITS.nodeDescription)
  if (input.nodeType !== undefined && KNOWLEDGE_NODE_TYPES.indexOf(input.nodeType) >= 0) {
    if (input.nodeType !== existing.nodeType && !opts.forceTypeChange) {
      const affected = store.relations.filter(
        (relation) => (relation.sourceType === 'node' && relation.sourceId === existing.id) || (relation.targetType === 'node' && relation.targetId === existing.id)
      )
      const invalid = affected.filter((relation) => {
        const next = Object.assign({}, existing, { nodeType: input.nodeType })
        const other = relation.sourceType === 'node' && relation.sourceId === existing.id ? relation.targetId : relation.sourceId
        const otherEnd =
          relation.sourceType === 'node' && relation.sourceId === existing.id
            ? { type: 'node', id: other, node: findKnowledgeNode(store, other) }
            : { type: relation.sourceType, id: other }
        const selfEnd = { type: 'node', id: existing.id, node: next }
        const pair = relation.sourceType === 'node' && relation.sourceId === existing.id ? [selfEnd, otherEnd] : [otherEnd, selfEnd]
        return !checkRelationEndpoints(store, relation.relationType, pair[0], pair[1]).ok
      })
      if (invalid.length) {
        return {
          requiresConfirmation: true,
          affectedRelations: invalid.map((relation) => ({ id: relation.id, relationType: relation.relationType, description: relation.description })),
          node: existing
        }
      }
    }
    existing.nodeType = input.nodeType
  }
  if (input.scope !== undefined) existing.scope = normalizeScope(input.scope)
  if (input.projectId !== undefined) existing.projectId = resolveProjectId(store, input.projectId)
  if (input.parentNodeId !== undefined) {
    const parentId = cleanLine(input.parentNodeId, 64)
    if (parentId && !findKnowledgeNode(store, parentId)) throw httpError(404, 'node-not-found', '父级对象不存在：' + parentId)
    if (parentId && parentId === existing.id) throw httpError(400, 'self-parent', '不能把自己设成自己的父级')
    existing.parentNodeId = parentId
  }
  if (input.tags !== undefined) existing.tags = normalizeTags(input.tags)
  if (input.aliases !== undefined) existing.aliases = (input.aliases || []).map((item) => cleanLine(item, LIMITS.nodeAlias)).filter(Boolean).slice(0, LIMITS.nodeAliases)
  if (input.attributes !== undefined) existing.attributes = normalizeNodeAttributes(input.attributes)
  if (input.steps !== undefined) existing.steps = normalizeNodeSteps(input.steps)
  if (input.status !== undefined && NODE_STATUSES.indexOf(input.status) >= 0) existing.status = input.status
  if (input.confidence !== undefined) existing.confidence = clamp01(input.confidence, existing.confidence)
  if (input.importance !== undefined) existing.importance = clamp01(input.importance, existing.importance)
  if (Array.isArray(input.memoryIds)) {
    existing.relatedMemoryIds = uniqueIds(input.memoryIds).slice(0, LIMITS.nodeMemories)
  }
  let changed = before.title !== existing.title || before.nodeType !== existing.nodeType || before.parentNodeId !== existing.parentNodeId || before.scope !== existing.scope
  if (changed) existing.updatedAt = isoNow()
  const contentChanged =
    before.title !== existing.title ||
    before.description !== existing.description ||
    before.status !== existing.status ||
    before.nodeType !== existing.nodeType ||
    before.stepSignature !== stepSignature(existing)
  if (contentChanged) {
    const changeType =
      before.nodeType !== existing.nodeType
        ? 'retyped'
        : before.status !== existing.status
        ? existing.status === 'archived'
          ? 'archived'
          : 'status'
        : before.title !== existing.title
        ? 'renamed'
        : 'edit'
    pushNodeVersion(store, existing, changeType, cleanText(input.changeReason || input.note || '', LIMITS.versionNote), input.createdBy === 'ai' ? 'ai' : 'user')
    changed = true
  }
  syncNodeMemoryLinks(store, existing)
  return { node: existing, created: false, duplicate: [], changed }
}

function pushNodeVersion(store, node, changeType, reason, createdBy) {
  const now = isoNow()
  if (!Array.isArray(node.versions)) node.versions = []
  const last = node.versions.length ? node.versions[node.versions.length - 1] : null
  const stepTitles = (node.steps || []).map((step) => step.title).join('\u0000')
  if (
    last &&
    last.title === node.title &&
    last.description === node.description &&
    last.nodeType === node.nodeType &&
    last.status === node.status &&
    (last.stepTitles || '') === stepTitles
  ) {
    return null
  }
  const version = {
    id: newVersionId(),
    version: (node.currentVersion || (last ? last.version : 0)) + 1,
    title: node.title,
    description: node.description,
    nodeType: node.nodeType,
    status: node.status,
    stepTitles,
    steps: (node.steps || []).map((step) => ({ title: step.title, note: step.note || '' })),
    changeType: changeType || 'edit',
    changeReason: cleanText(reason || '', LIMITS.versionNote),
    createdAt: now,
    createdBy: createdBy || 'user'
  }
  node.versions.push(version)
  while (node.versions.length > LIMITS.versions) node.versions.shift()
  node.currentVersion = version.version
  node.updatedAt = now
  return version
}

function restoreNodeVersion(store, input) {
  const nodeId = cleanLine(input && (input.nodeId || input.id), 64)
  const node = findKnowledgeNode(store, nodeId)
  if (!node) throw httpError(404, 'node-not-found', '知识对象不存在：' + nodeId)
  const versionId = cleanLine(input && (input.versionId || input.version), 64)
  const target = (node.versions || []).find((item) => item.id === versionId || String(item.version) === versionId)
  if (!target) throw httpError(404, 'version-not-found', '版本不存在：' + versionId)
  node.title = target.title
  node.description = target.description
  if (Array.isArray(target.steps)) node.steps = normalizeNodeSteps(target.steps)
  if (KNOWLEDGE_NODE_TYPES.indexOf(target.nodeType) >= 0) node.nodeType = target.nodeType
  const version = pushNodeVersion(store, node, 'restore', (input && input.changeReason) || '回滚到第 ' + target.version + ' 版', 'user')
  return { node, version, restored: true }
}

function linkMemoryToNode(store, input) {
  const node = findKnowledgeNode(store, input.nodeId || input.id)
  if (!node) throw httpError(404, 'node-not-found', '知识对象不存在：' + (input.nodeId || input.id))
  const memoryId = cleanLine(input.memoryId, 64)
  const entry = store.entries.find((item) => item.id === memoryId)
  if (!entry) throw httpError(404, 'not-found', '记忆不存在：' + memoryId)
  if (node.relatedMemoryIds.indexOf(entry.id) < 0) node.relatedMemoryIds.push(entry.id)
  if (!Array.isArray(entry.nodeIds)) entry.nodeIds = []
  if (entry.nodeIds.indexOf(node.id) < 0) entry.nodeIds.push(node.id)
  node.updatedAt = isoNow()
  const role = cleanLine(input.role, 24)
  if (role === 'source' && node.sourceMemoryIds.indexOf(entry.id) < 0) node.sourceMemoryIds.push(entry.id)
  touchEntry(entry, '关联到知识对象「' + node.title + '」')
  return { node, entry }
}

function unlinkMemoryFromNode(store, input) {
  const node = findKnowledgeNode(store, input.nodeId || input.id)
  if (!node) throw httpError(404, 'node-not-found', '知识对象不存在：' + (input.nodeId || input.id))
  const memoryId = cleanLine(input.memoryId, 64)
  const entry = store.entries.find((item) => item.id === memoryId)
  if (!entry) throw httpError(404, 'not-found', '记忆不存在：' + memoryId)
  node.relatedMemoryIds = node.relatedMemoryIds.filter((id) => id !== entry.id)
  entry.nodeIds = (entry.nodeIds || []).filter((id) => id !== node.id)
  if (entry.parentNodeId === node.id) entry.parentNodeId = ''
  node.sourceMemoryIds = node.sourceMemoryIds.filter((id) => id !== entry.id)
  node.updatedAt = isoNow()
  return { node, entry, unlinked: true }
}

function nodeTargetId(input) {
  return cleanLine(input && (input.id || input.nodeId), 64)
}

function archiveKnowledgeNode(store, input) {
  const id = nodeTargetId(input)
  const node = findKnowledgeNode(store, id)
  if (!node) throw httpError(404, 'node-not-found', '知识对象不存在：' + id)
  const target = input.status && NODE_STATUSES.indexOf(input.status) >= 0 ? input.status : 'archived'
  node.status = target
  node.updatedAt = isoNow()
  return { node }
}

function deleteKnowledgeNode(store, input) {
  const id = nodeTargetId(input)
  const node = findKnowledgeNode(store, id)
  if (!node) throw httpError(404, 'node-not-found', '知识对象不存在：' + id)
  if (input.mode === 'hard') {
    store.relations = store.relations.filter(
      (relation) => !(relation.sourceType === 'node' && relation.sourceId === node.id) && !(relation.targetType === 'node' && relation.targetId === node.id)
    )
    for (const child of store.nodes) {
      if (child.parentNodeId === node.id) child.parentNodeId = ''
    }
    for (const entry of store.entries) {
      entry.nodeIds = (entry.nodeIds || []).filter((id) => id !== node.id)
      if (entry.parentNodeId === node.id) entry.parentNodeId = ''
    }
    for (const collection of store.collections) {
      collection.memberIds = collection.memberIds.filter((id) => id !== node.id)
    }
    store.nodes = store.nodes.filter((item) => item.id !== node.id)
    return { deleted: node.id, node, mode: 'hard' }
  }
  node.status = 'archived'
  node.updatedAt = isoNow()
  return { deleted: node.id, node, mode: 'archive' }
}

function restoreKnowledgeNode(store, input) {
  const id = nodeTargetId(input)
  const node = findKnowledgeNode(store, id)
  if (node) {
    node.status = 'active'
    node.updatedAt = isoNow()
    return { node, restored: true }
  }
  const raw = input && (input.node || (input.entry && input.entry.node))
  if (!raw) throw httpError(400, 'missing-node', '恢复知识对象需要完整的对象数据')
  const normalized = normalizeKnowledgeNode(
    Object.assign({}, raw, { status: 'active' }),
    new Set(store.projects.map((project) => project.id)),
    isoNow()
  )
  if (!normalized) throw httpError(400, 'invalid-node', '知识对象数据不合法')
  if (findKnowledgeNode(store, normalized.id)) throw httpError(409, 'conflict', '这个知识对象还在，不需要恢复')
  store.nodes.push(normalized)
  syncNodeMemoryLinks(store, normalized)
  return { node: normalized, restored: true }
}

function mergeKnowledgeNodes(store, input) {
  const targetId = cleanLine(input.targetId || input.intoId || input.id, 64)
  const sourceId = cleanLine(input.sourceId, 64)
  const target = findKnowledgeNode(store, targetId)
  const source = findKnowledgeNode(store, sourceId)
  if (!target) throw httpError(404, 'node-not-found', '主对象不存在：' + targetId)
  if (!source) throw httpError(404, 'node-not-found', '要合并的对象不存在：' + sourceId)
  if (target.id === source.id) throw httpError(400, 'self-merge', '不能把自己合并到自己')
  const kept = {
    description: target.description || source.description,
    tags: uniqueIds((target.tags || []).concat(source.tags || [])),
    aliases: uniqueIds((target.aliases || []).concat(source.aliases || [])).slice(0, LIMITS.nodeAliases),
    attributes: (target.attributes || []).slice(),
    steps: (target.steps || []).slice()
  }
  for (const attribute of source.attributes || []) {
    if (!kept.attributes.some((item) => item.label === attribute.label)) kept.attributes.push(attribute)
  }
  if (!kept.steps.length) kept.steps = (source.steps || []).slice()
  const memoryIds = uniqueIds((target.relatedMemoryIds || []).concat(source.relatedMemoryIds || [])).slice(0, LIMITS.nodeMemories)
  const movedRelations = []
  store.relations = store.relations.filter((relation) => {
    if (relation.sourceType === 'node' && relation.sourceId === source.id) {
      relation.sourceId = target.id
      movedRelations.push(relation.id)
    }
    if (relation.targetType === 'node' && relation.targetId === source.id) {
      relation.targetId = target.id
      movedRelations.push(relation.id)
    }
    if (relation.sourceType === 'node' && relation.targetType === 'node' && relation.sourceId === relation.targetId) return false
    return true
  })
  const seen = new Set()
  store.relations = store.relations.filter((relation) => {
    const key = fullRelationKey(relation)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  for (const node of store.nodes) {
    if (node.parentNodeId === source.id) node.parentNodeId = target.id
  }
  for (const entry of store.entries) {
    if (entry.parentNodeId === source.id) entry.parentNodeId = target.id
  }
  target.description = cleanText(kept.description, LIMITS.nodeDescription)
  target.tags = normalizeTags(kept.tags)
  target.aliases = kept.aliases
  target.attributes = normalizeNodeAttributes(kept.attributes)
  target.steps = normalizeNodeSteps(kept.steps)
  target.relatedMemoryIds = memoryIds
  target.sourceMemoryIds = uniqueIds((target.sourceMemoryIds || []).concat(source.sourceMemoryIds || []))
  target.updatedAt = isoNow()
  source.status = 'merged'
  source.mergedIntoId = target.id
  source.updatedAt = isoNow()
  syncNodeMemoryLinks(store, target)
  return { node: target, mergedFrom: source, movedRelations: movedRelations.length, memoryIds: memoryIds.length }
}

function nodeSubtree(store, nodeId) {
  const root = findKnowledgeNode(store, nodeId)
  if (!root) throw httpError(404, 'node-not-found', '知识对象不存在：' + nodeId)
  const nodeIds = new Set([root.id])
  const queue = [root.id]
  while (queue.length) {
    const current = queue.shift()
    for (const node of store.nodes) {
      if (node.parentNodeId !== current || nodeIds.has(node.id)) continue
      nodeIds.add(node.id)
      queue.push(node.id)
    }
    for (const relation of store.relations) {
      if (relation.relationType !== 'contains' || relation.sourceType !== 'node' || relation.sourceId !== current) continue
      if (relation.targetType !== 'node' || nodeIds.has(relation.targetId)) continue
      nodeIds.add(relation.targetId)
      queue.push(relation.targetId)
    }
  }
  const memoryIds = new Set()
  for (const node of store.nodes) {
    if (!nodeIds.has(node.id)) continue
    for (const id of node.relatedMemoryIds || []) memoryIds.add(id)
  }
  return { root, nodeIds, memoryIds }
}

function describeEntry(entry, state) {
  const parts = ['[' + TYPE_LABEL[entry.type] + ' / ' + STATUS_LABEL[entry.status] + '] ' + entry.title]
  parts.push('id=' + entry.id)
  if (entry.brief) parts.push('一句话: ' + entry.brief)
  if (entry.domains.length) parts.push('领域: ' + entry.domains.map((domain) => DOMAIN_LABEL[domain]).join('、'))
  if (entry.tags.length) parts.push('标签: ' + entry.tags.map((tag) => '#' + tag).join(' '))
  const project = state.projects.find((item) => item.id === entry.projectId)
  if (project) parts.push('项目: ' + project.name)
  if (entry.relatedCollectionIds && entry.relatedCollectionIds.length) {
    parts.push(
      '集合: ' +
        entry.relatedCollectionIds
          .map((id) => {
            const collection = state.collections.find((item) => item.id === id)
            return collection ? '「' + collection.name + '」' : ''
          })
          .filter(Boolean)
          .join('、')
    )
  }
  if (entry.nodeIds && entry.nodeIds.length) {
    parts.push(
      '知识对象: ' +
        entry.nodeIds
          .map((id) => {
            const node = findKnowledgeNode(state, id)
            return node ? '「' + node.title + '」(' + KNODE_LABEL[node.nodeType] + ')' : ''
          })
          .filter(Boolean)
          .join('、')
    )
  }
  const relations = state.relations.filter(
    (relation) =>
      (relation.sourceType === 'memory' && relation.sourceId === entry.id) ||
      (relation.targetType === 'memory' && relation.targetId === entry.id)
  )
  if (relations.length) parts.push('关联: ' + relations.length + ' 条')
  return parts.join('\n  ')
}

function describeEntryFull(entry, state) {
  const lines = []
  lines.push('【' + entry.title + '】')
  lines.push('id=' + entry.id + ' · ' + TYPE_LABEL[entry.type] + ' · ' + STATUS_LABEL[entry.status])
  const project = state.projects.find((item) => item.id === entry.projectId)
  if (project) lines.push('项目: ' + project.name)
  if (entry.domains.length) lines.push('领域: ' + entry.domains.map((domain) => DOMAIN_LABEL[domain]).join('、'))
  if (entry.tags.length) lines.push('标签: ' + entry.tags.map((tag) => '#' + tag).join(' '))
  if (entry.brief) lines.push('一句话: ' + entry.brief)
  if (entry.content) lines.push('详情:\n' + entry.content)
  if (entry.deep) lines.push('最深:\n' + entry.deep)
  if (entry.facts.length) {
    lines.push('要点:')
    for (const fact of entry.facts) lines.push('  - ' + fact.label + ' = ' + fact.value)
  }
  if (entry.source && (entry.source.kind !== 'manual' || entry.source.label)) {
    lines.push('来源: ' + SOURCE_LABEL[entry.source.kind] + (entry.source.label ? ' · ' + entry.source.label : ''))
  }
  if (entry.nodeIds && entry.nodeIds.length) {
    lines.push('知识对象:')
    for (const id of entry.nodeIds) {
      const node = findKnowledgeNode(state, id)
      if (!node) continue
      lines.push('  - [' + KNODE_LABEL[node.nodeType] + '] ' + node.title + '（id=' + node.id + '）')
    }
  }
  const outgoing = state.relations.filter((relation) => (relation.sourceType || 'memory') === 'memory' && (relation.sourceId || relation.sourceMemoryId) === entry.id)
  const incoming = state.relations.filter((relation) => (relation.targetType || 'memory') === 'memory' && (relation.targetId || relation.targetMemoryId) === entry.id)
  if (outgoing.length) {
    lines.push('关联到:')
    for (const relation of outgoing) {
      const target = state.entries.find((item) => item.id === relation.targetMemoryId)
      lines.push(
        '  - [' + RELATION_LABEL[relation.relationType] + '] ' + (target ? target.title : relation.targetMemoryId) +
        ' (' + RELATION_STATUS_LABEL[relation.status] + ')' + (relation.description ? ' — ' + relation.description : '')
      )
    }
  }
  if (incoming.length) {
    lines.push('被关联:')
    for (const relation of incoming) {
      const source = state.entries.find((item) => item.id === relation.sourceMemoryId)
      lines.push(
        '  - [' + RELATION_LABEL[relation.relationType] + '] ' + (source ? source.title : relation.sourceMemoryId) +
        ' (' + RELATION_STATUS_LABEL[relation.status] + ')'
      )
    }
  }
  const collections = state.collections.filter((collection) => collection.memberIds.includes(entry.id))
  if (collections.length) {
    lines.push('所属集合: ' + collections.map((collection) => '「' + collection.name + '」(' + collection.memberIds.length + ')').join('、'))
  }
  if (entry.history.length) {
    lines.push('最近改动:')
    for (const item of entry.history.slice(0, 5)) lines.push('  - ' + item.at + ' ' + item.note)
  }
  return lines.join('\n')
}

function frameSubtree(state, frameId) {
  const byId = new Map(state.frames.map((frame) => [frame.id, frame]))
  const root = byId.get(frameId)
  if (!root) throw httpError(404, 'frame-not-found', '记忆框不存在：' + frameId)
  const seen = new Set()
  const entries = new Set()
  const walk = (frame) => {
    if (!frame || seen.has(frame.id)) return
    seen.add(frame.id)
    for (const member of frame.memberIds || []) {
      const nested = byId.get(member)
      if (nested) walk(nested)
      else entries.add(member)
    }
  }
  walk(root)
  return { frame: root, entryIds: entries, frameIds: seen }
}

function searchKnowledgeNodes(state, query) {
  const needle = cleanLine(query.query || query.q, 200).toLowerCase()
  const nodeType = KNOWLEDGE_NODE_TYPES.indexOf(query.nodeType) >= 0 ? query.nodeType : ''
  const status = NODE_STATUSES.indexOf(query.status) >= 0 ? query.status : ''
  const projectId = cleanLine(query.projectId, 64)
  return (state.nodes || [])
    .filter((node) => {
      if (node.status === 'merged' && !query.includeMerged) return false
      if (nodeType && node.nodeType !== nodeType) return false
      if (status && node.status !== status) return false
      if (projectId && node.projectId !== projectId) return false
      if (Array.isArray(query.nodeTypes) && query.nodeTypes.length && query.nodeTypes.indexOf(node.nodeType) < 0) return false
      if (!needle) return true
      const haystack = [
        node.title,
        node.description,
        (node.aliases || []).join(' '),
        (node.tags || []).join(' '),
        (node.attributes || []).map((item) => item.label + ' ' + item.value).join(' '),
        KNODE_LABEL[node.nodeType]
      ]
        .join('\n')
        .toLowerCase()
      return haystack.includes(needle)
    })
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
}

function searchEntries(state, query) {
  const needle = cleanLine(query.query || query.q, 200).toLowerCase()
  const type = query.type ? normalizeType(query.type) : ''
  const domain = query.domain ? normalizeDomains(query.domain)[0] : ''
  const status = query.status ? normalizeStatus(query.status) : ''
  const projectId = cleanLine(query.projectId, 64)
  const collectionId = cleanLine(query.collectionId, 64)
  const frameId = cleanLine(query.frameId, 64)
  let collection = null
  if (collectionId) {
    collection = state.collections.find((item) => item.id === collectionId)
    if (!collection) throw httpError(404, 'collection-not-found', '记忆集合不存在：' + collectionId)
  }
  // 记忆框是空间容器：在框里找记忆时把嵌套的子框一起展开。
  const frameScope = frameId ? frameSubtree(state, frameId).entryIds : null
  return state.entries
    .filter((entry) => {
      if (type && entry.type !== type) return false
      if (domain && !entry.domains.includes(domain)) return false
      if (status && entry.status !== status) return false
      if (projectId && entry.projectId !== projectId) return false
      if (collection && !collection.memberIds.includes(entry.id)) return false
      if (frameScope && !frameScope.has(entry.id)) return false
      if (query.favorites === true && !entry.favorite) return false
      if (!needle) return true
      const haystack = [
        entry.title,
        entry.summary,
        entry.content,
        entry.tags.join(' '),
        entry.domains.map((id) => DOMAIN_LABEL[id]).join(' '),
        TYPE_LABEL[entry.type]
      ]
        .join('\n')
        .toLowerCase()
      return haystack.includes(needle)
    })
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
}

function searchToolDescription() {
  return [
    '检索「知微」记忆库。返回匹配记忆的标题、类型、状态、领域、标签、所属集合与关联数量。',
    'query 走全文检索（标题/摘要/正文/标签/领域/类型名）；id 用于精确读取一条记忆的完整内容。',
    'type: decision 设计决策 / rule 设计规则 / assumption 设计假设 / question 设计问题 / proposal 设计方案 / reference 参考案例 / metric 数值数据 / retro 复盘结论 / process 流程约定。',
    'domain: combat 战斗 / growth 成长 / economy 经济 / level 关卡 / event 活动 / uiux 界面交互 / monetization 商业化 / social 社交 / operation 运营 / tech 技术。',
    'status: draft 草稿 / pending 候选 / active 已生效 / deprecated 已废弃 / archived 已归档。'
  ].join('\n')
}

function writeParameters() {
  return {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: [
          'entry-save',
          'entry-organize',
          'entry-delete',
          'entry-status',
          'entry-flag',
          'entry-bulk',
          'entry-collections',
          'entry-restore',
          'entry-protect',
          'entry-version-restore',
          'evidence-add',
          'proposal-decide',
          'memory-merge',
          'memory-observe',
          'memory-recall',
          'memory-tidy',
          'tidy-apply',
          'tidy-full',
          'collection-restore',
          'relation-create',
          'relation-update',
          'relation-decide',
          'relation-delete',
          'collection-save',
          'collection-delete',
          'collection-members',
          'collection-merge',
          'collection-split',
          'project-save',
          'project-delete',
          'project-merge',
          'project-reorder',
          'frame-save',
          'frame-delete',
          'frame-sync',
          'layout-save',
          'layout-clear',
          'node-save',
          'node-delete',
          'node-archive',
          'node-restore',
          'node-merge',
          'node-link-memory',
          'node-unlink-memory', 'node-version-restore',
          'import'
        ],
        description:
          'entry-save 新建或更新记忆（带 id 即更新，正文变化会记版本）；新建时正文会先被整理成人话三层（要原样存传 raw: true）；entry-organize 把已有记忆重新整理成三层（传 ids，最多 20 条）；entry-delete 删除记忆；entry-status 改状态；entry-flag 切换收藏或置顶；entry-bulk 批量改状态/项目/收藏/集合；entry-collections 单条记忆增删所属集合（传 add / remove 数组）；entry-protect 设置保护级别（normal / confirmed / protected）；entry-version-restore 回滚到某个历史版本；evidence-add 给记忆补一条来源证据；proposal-decide 接受或拒绝 AI 修改建议（decision: accept / reject）；memory-merge 合并重复记忆；memory-observe 从对话观察沉淀记忆（自动对比、更新或生成建议）；memory-recall 按当前任务检索最该被调用的记忆；memory-tidy 返回整理中心数据；tidy-apply 一键整理（合并高度重复的记忆、确认高置信关系，dryRun 默认 true 只预览）；tidy-full 全库整理（删归档碎片、洗标签、补一句话、改切片标题、按集合归位、合并高重复；dryRun 默认 true 只预览）；relation-create 建立带类型的关联；relation-update 改关联；relation-decide 确认或拒绝 AI 建议的关联；collection-save 新建或修改记忆集合；collection-members 增删集合成员；collection-merge / collection-split 合并或拆分集合；entry-restore / collection-restore 恢复刚被删除的记忆或集合（撤销用，保留原 id）；project-save / project-delete 管理项目空间；project-merge 把 sourceIds 里的几个项目并进 targetId（记忆、知识对象、记忆区、视图一起迁走）；project-reorder 调整项目顺序（传 ids 数组）；frame-save / frame-delete 管理关系图上的记忆框（框住一组记忆，方便阅读）；layout-save 保存关系图的手动布局（positions: {记忆id: {x, y}}）；layout-clear 清空手动布局；import 导入外部 JSON（mode: merge / replace）；node-save 新建或更新知识对象（nodeType: project/system/subsystem/concept/workflow/preference/principle/method）；node-delete 归档或删除知识对象（mode: hard 才真删）；node-archive / node-restore；node-merge 合并重复对象（targetId 保留、sourceId 并入）；node-link-memory / node-unlink-memory 关联或解除关联记忆。'
      },
      id: { type: 'string', description: '记忆 / 集合 / 关联 / 项目的 id（更新时必填）' },
      title: { type: 'string', description: '记忆标题，一句话说清是什么' },
      summary: { type: 'string', description: '一句话摘要，不填会从正文自动生成' },
      brief: { type: 'string', description: '第一层：一句话结论（≤60 字，人话）。不填就自动整理；填了就覆盖自动整理的结果' },
      content: { type: 'string', description: '第二层：详情，支持 Markdown（≤4000 字为宜）。新建时不填 brief 会被自动整理成人话' },
      deep: { type: 'string', description: '第三层：最深，写清什么时候、做什么、为什么、怎么执行、坑和例外' },
      organize: { type: 'boolean', description: '强制重新整理成三层（更新已有记忆时用），默认只在新建时整理' },
      raw: { type: 'boolean', description: 'true 表示正文原样入库，不整理成人话' },
      type: { type: 'string', enum: ENTRY_TYPES, description: '记忆类型' },
      domains: { type: 'array', items: { type: 'string', enum: DOMAINS }, description: '业务领域，可多选' },
      tags: { type: 'array', items: { type: 'string' }, description: '标签' },
      status: { type: 'string', enum: STATUSES, description: '状态' },
      projectId: { type: 'string', description: '所属项目 id' },
      source: {
        type: 'object',
        description: '来源：kind 取 manual / conversation / import / ai，label 记录出处',
        properties: {
          kind: { type: 'string', enum: SOURCE_KINDS },
          label: { type: 'string' }
        },
        additionalProperties: false
      },
      facts: {
        type: 'array',
        description: '关键要点，每项 {label, value}',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, value: { type: 'string' } },
          additionalProperties: false
        }
      },
      favorite: { type: 'boolean', description: '是否收藏' },
      pinned: { type: 'boolean', description: '是否置顶' },
      scope: { type: 'string', enum: MEMORY_SCOPES, description: '作用范围：project 项目内 / global 全局通用' },
      confidence: { type: 'number', description: '可信度 0–1' },
      importance: { type: 'number', description: '重要程度 0–1' },
      protectionLevel: {
        type: 'string',
        enum: PROTECTION_LEVELS,
        description: '保护级别：normal 普通 / confirmed 已确认 / protected 固有约定（默认锁定）'
      },
      level: { type: 'string', enum: PROTECTION_LEVELS, description: 'entry-protect: 目标保护级别' },
      versionId: { type: 'string', description: 'entry-version-restore: 要回滚到的版本 id' },
        changeReason: { type: 'string', description: '这次修改的原因、依据或来源，会写进对象的历史版本' },
      decision: { type: 'string', description: 'proposal-decide: accept 或 reject' },
      evidence: { type: 'string', description: '新增证据内容（entry-save / evidence-add）' },
      evidenceType: { type: 'string', enum: EVIDENCE_TYPES, description: '证据类型' },
      sourceConversation: { type: 'string', description: '来源对话标识' },
      sourceMessage: { type: 'string', description: '来源消息标识' },
      text: { type: 'string', description: 'memory-observe: 要观察的对话或笔记原文' },
      messages: { type: 'array', items: { type: 'string' }, description: 'memory-observe: 对话片段数组' },
      conversationId: { type: 'string', description: 'memory-observe: 来源对话 id' },
      autoCreate: { type: 'boolean', description: 'memory-observe: 没有匹配到已有记忆时是否新建候选记忆（默认 true）' },
      task: { type: 'string', description: 'memory-recall: 当前任务或问题' },
      outcome: { type: 'string', enum: RECALL_OUTCOMES, description: 'memory-recall: 本次调用结果' },
      force: { type: 'boolean', description: '跳过固有约定保护（只在用户明确要求修改时使用）' },
      note: { type: 'string', description: '本次改动说明，写入改动记录' },
      ids: { type: 'array', items: { type: 'string' }, description: '批量操作的记忆 id 列表' },
      sourceMemoryId: { type: 'string', description: '关系起点记忆 id' },
      targetMemoryId: { type: 'string', description: '关系终点记忆 id' },
      targetId: { type: 'string', description: 'targetMemoryId 的别名' },
      relationType: { type: 'string', enum: RELATION_TYPES, description: '关系类型' },
      description: { type: 'string', description: '关系说明或集合简介' },
      relationStatus: { type: 'string', enum: RELATION_STATUS, description: '关系状态' },
      name: { type: 'string', description: '集合或项目名称' },
      color: { type: 'string', description: '集合或项目的颜色标识' },
      memberIds: { type: 'array', items: { type: 'string' }, description: '集合成员记忆 id / 记忆框成员记忆 id' },
      positions: {
        type: 'object',
        description: 'layout-save: 手动布局，键是记忆 id，值是 {x, y}',
        additionalProperties: true
      },
      data: { type: 'object', description: 'import: 要导入的知微 JSON 数据', additionalProperties: true },
      mode: { type: 'string', enum: ['merge', 'replace'], description: 'import: merge 按 id 合并（默认）/ replace 覆盖现有库' },
      order: { type: 'number', description: 'project-save: 项目排序值（越小越靠前）' },
      add: { type: 'array', items: { type: 'string' }, description: 'collection-members: 要加入的记忆 id' },
      remove: { type: 'array', items: { type: 'string' }, description: 'collection-members: 要移出的记忆 id' },
      intoId: { type: 'string', description: 'collection-merge: 合并进哪个集合 id' },
      field: { type: 'string', description: 'entry-flag: favorite 或 pinned' },
      op: { type: 'string', description: 'entry-bulk: status / project / favorite / pin / addTag / removeTag / addCollection / removeCollection / delete' },
      collectionId: { type: 'string', description: 'entry-bulk: 目标集合 id' },
      kind: { type: 'string', description: 'view-save: 视图类型，目前为 graph' },
      config: { type: 'object', description: 'view-save: 视图配置（筛选与折叠状态）' },
      viewId: { type: 'string', description: 'view-delete: 视图 id' },
      nodeId: { type: 'string', description: '知识对象 id（node-save 更新、node-link-memory 等）' },
      memoryId: { type: 'string', description: 'node-link-memory / node-unlink-memory: 记忆 id' },
      nodeType: {
        type: 'string',
        enum: KNOWLEDGE_NODE_TYPES,
        description: '知识对象类型：project 项目 / system 系统 / subsystem 子系统 / concept 业务对象 / workflow 工作流程 / preference 用户偏好 / principle 设计原则 / method 设计方法'
      },
      parentNodeId: { type: 'string', description: '父级知识对象 id' },
      sourceType: { type: 'string', enum: RELATION_ENDS, description: '关系起点类型：memory / node' },
      targetType: { type: 'string', enum: RELATION_ENDS, description: '关系终点类型：memory / node' },
      sourceId: { type: 'string', description: '关系起点 id（配合 sourceType）' },
      aliases: { type: 'array', items: { type: 'string' }, description: '知识对象的别名，用于模糊匹配与复用' },
      attributes: {
        type: 'object',
        description: '知识对象扩展属性，键值对，例如 { "阵营": "中立", "战斗定位": "远程" }',
        additionalProperties: true
      },
      steps: {
        type: 'array',
        description: '工作流程的步骤（按顺序）',
        items: {
          type: 'object',
          properties: { title: { type: 'string' }, note: { type: 'string' } },
          additionalProperties: true
        }
      },
      memoryIds: { type: 'array', items: { type: 'string' }, description: '知识对象关联的记忆 id 列表' },
      allowDuplicate: { type: 'boolean', description: 'node-save: 允许创建与已有对象相似的新对象' },
      forceTypeChange: { type: 'boolean', description: 'node-save: 改类型会影响已有关系时，确认后强制修改' },
      includeMerged: { type: 'boolean', description: '搜索时是否包含已合并的对象' },
      entry: {
        type: 'object',
        description: 'entry-restore: 要恢复的记忆快照（保留 id / createdAt / updatedAt）',
        additionalProperties: true
      },
      relations: {
        type: 'array',
        description: 'entry-restore: 一并恢复的关联快照',
        items: { type: 'object', additionalProperties: true }
      },
      collection: {
        type: 'object',
        description: 'collection-restore: 要恢复的集合快照（保留 id）',
        additionalProperties: true
      },
      collectionIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'entry-restore: 恢复后重新加入这些集合'
      }
    },
    required: ['action'],
    additionalProperties: false
  }
}

function parseModelJson(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  let parsed = null
  try {
    parsed = JSON.parse(text.slice(start, end + 1))
  } catch (error) {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const out = {}
  if (typeof parsed.title === 'string' && parsed.title.trim()) out.title = cleanLine(parsed.title, LIMITS.title)
  if (typeof parsed.summary === 'string' && parsed.summary.trim()) out.summary = cleanText(parsed.summary, LIMITS.summary)
  if (parsed.type && ENTRY_TYPES.includes(parsed.type)) out.type = parsed.type
  if (Array.isArray(parsed.domains)) out.domains = normalizeDomains(parsed.domains)
  if (Array.isArray(parsed.tags)) out.tags = normalizeTags(parsed.tags)
  return Object.keys(out).length ? out : null
}

function applyAction(state, input) {
  const action = cleanLine(input.action, 40)
  switch (action) {
    case 'entry-save':
      return saveEntry(state, input)
    case 'entry-delete':
      return deleteEntry(state, input.id)
    case 'entry-restore':
      return restoreEntry(state, input)
    case 'collection-restore':
      return restoreCollection(state, input)
    case 'entry-status':
      return setEntryStatus(state, input)
    case 'entry-snooze':
      return snoozeEntry(state, input)
    case 'entry-flag':
      return setEntryFlag(state, input, cleanLine(input.field, 20) === 'pinned' ? 'pinned' : 'favorite')
    case 'entry-bulk':
      return bulkEntries(state, input)
    case 'entry-collections': {
      const id = cleanLine(input.id, 64)
      mustEntry(state, id)
      const add = Array.isArray(input.add) ? input.add : []
      const remove = Array.isArray(input.remove) ? input.remove : []
      for (const collectionId of add) {
        bulkEntries(state, { ids: [id], op: 'addCollection', collectionId })
      }
      for (const collectionId of remove) {
        bulkEntries(state, { ids: [id], op: 'removeCollection', collectionId })
      }
      return { entry: findEntry(state, id), added: add.length, removed: remove.length }
    }
    case 'entry-protect':
      return setEntryProtection(state, input)
    case 'entry-version-restore':
      return restoreVersion(state, input)
    case 'evidence-add':
      return addEntryEvidence(state, input)
    case 'proposal-decide':
      return decideProposal(state, input)
    case 'memory-merge':
      return mergeMemories(state, input)
    case 'memory-observe':
      return observeMemories(state, input)
    case 'memory-recall': {
      const ranked = rankRecall(state, input)
      const logged = recordRecall(state, input, ranked)
      return Object.assign({}, ranked, { logged: logged.recall ? logged.recall.id : '', updated: logged.updated })
    }
    case 'tidy-apply':
      return tidyApply(state, input)
    case 'tidy-full':
      return tidyFull(state, input)
    case 'memory-tidy':
      return tidyReport(state)
    case 'node-save':
      return saveKnowledgeNode(state, input, {
        allowDuplicate: input.allowDuplicate === true,
        forceTypeChange: input.forceTypeChange === true
      })
    case 'node-delete':
      return deleteKnowledgeNode(state, input)
    case 'node-archive':
      return archiveKnowledgeNode(state, { ...input, status: input.status || 'archived' })
    case 'node-restore':
      return restoreKnowledgeNode(state, input)
    case 'node-merge':
      return mergeKnowledgeNodes(state, input)
    case 'node-link-memory':
      return linkMemoryToNode(state, input)
    case 'node-unlink-memory':
      return unlinkMemoryFromNode(state, input)
    case 'node-version-restore':
      return restoreNodeVersion(state, input)
    case 'relation-create':
      return saveRelation(state, input)
    case 'relation-update':
      return updateRelation(state, input)
    case 'relation-decide':
      return decideRelation(state, { ...input, status: input.relationStatus || input.status })
    case 'relation-delete':
      return deleteRelation(state, input)
    case 'collection-save':
      return saveCollection(state, input)
    case 'collection-delete':
      return deleteCollection(state, input)
    case 'collection-members':
      return collectionMembers(state, input)
    case 'collection-merge':
      return mergeCollections(state, input)
    case 'collection-split':
      return splitCollection(state, input)
    case 'project-save':
      return saveProject(state, input)
    case 'project-delete':
      return deleteProject(state, input)
    case 'project-merge':
      return mergeProjects(state, input)
    case 'view-save':
      return saveView(state, input)
    case 'view-delete':
      return deleteView(state, input)
    case 'project-reorder':
      return reorderProjects(state, input)
    case 'frame-save':
      return saveFrame(state, input)
    case 'frame-delete':
      return deleteFrame(state, input)
    case 'frame-sync':
      return syncFrames(state, input)
    case 'layout-save':
      return saveLayout(state, input)
    case 'layout-clear':
      return clearLayout(state)
    case 'import':
      return importStore(state, input)
    default:
      throw httpError(400, 'unknown-action', '未知操作：' + action)
  }
}

function formatWriteResult(result, state) {
  if (result.node && (result.created || result.changed !== undefined || result.mergedFrom !== undefined)) {
    const node = result.node
    const lines = [
      (result.mergedFrom ? '已合并知识对象：「' + result.mergedFrom.title + '」并入「' + node.title + '」' : result.created ? '已新建知识对象：' + node.title : '已更新知识对象：' + node.title),
      'id=' + node.id + ' · ' + KNODE_LABEL[node.nodeType] + ' · ' + NODE_STATUS_LABEL[node.status],
      '关联记忆 ' + (node.relatedMemoryIds || []).length + ' 条' + (node.children && node.children.length ? ' · 子对象 ' + node.children.length + ' 个' : '')
    ]
    if (result.mergedFrom) lines.push('已迁移关系 ' + (result.movedRelations || 0) + ' 条，记忆 ' + (result.memoryIds || 0) + ' 条')
    return lines.join('\n')
  }
  if (result.duplicate && result.duplicate.length) {
    return (
      '已有相似的知识对象，先确认是同一个还是新对象：\n' +
      result.duplicate.map((item) => '- ' + item.title + '（' + KNODE_LABEL[item.nodeType] + '，id=' + item.nodeId + '）').join('\n') +
      '\n如果确认是新对象，重试时带 allowDuplicate: true。'
    )
  }
  if (result.requiresConfirmation) {
    return '改类型会影响 ' + result.affectedRelations.length + ' 条已有关系：\n' + result.affectedRelations.map((item) => '- [' + RELATION_LABEL[item.relationType] + '] ' + (item.description || item.id)).join('\n') + '\n确认后带 forceTypeChange: true 再保存。'
  }
  if (result.unlinked) {
    return '已解除关联：「' + result.node.title + '」与「' + result.entry.title + '」不再关联，记忆本身仍然保留。'
  }
  if (result.deleted && result.mode) {
    return result.mode === 'hard' ? '已删除知识对象：' + result.deleted + '（相关关系与关联已清理）' : '已归档知识对象：' + result.deleted + '（历史仍可查看，可恢复）'
  }
  if (result.restored && result.node) {
    return '已恢复知识对象：' + result.node.title + '\nid=' + result.node.id
  }
  if (result.restored && result.entry) {
    return (
      '已恢复记忆：' + result.entry.title + '\nid=' + result.entry.id +
      (result.restoredRelations.length ? '\n恢复关联 ' + result.restoredRelations.length + ' 条' : '')
    )
  }
  if (result.restored && result.collection) {
    return '已恢复集合：' + result.collection.name + '\nid=' + result.collection.id
  }
  if (result.kind === 'organize') {
    const lines = ['整理完成 ' + result.items.length + ' 条：']
    for (const item of result.items) lines.push('- ' + item.title + '：' + item.brief)
    if (result.skipped && result.skipped.length) {
      lines.push(
        '跳过 ' + result.skipped.length + ' 条：' +
          result.skipped.map((item) => item.id + '（' + item.reason + '）').join('、')
      )
    }
    return lines.join('\n')
  }
  if (result.kind === 'recall') {
    const level = Math.max(1, Math.min(3, Number(result.level) || 1))
    const lines = [
      '按任务「' + result.task + '」召回 ' + result.items.length + ' 条记忆' +
        (level > 1
          ? '（展开到第 ' + level + ' 层）'
          : '（默认只给一句话；要看详情传 level: 2，要看怎么执行传 level: 3）') +
        '：'
    ]
    for (const item of result.items) {
      const entry = state.entries.find((candidate) => candidate.id === item.entryId)
      lines.push(
        '- [P' + item.tier + '] ' + (entry ? entry.title : item.title) +
        '（' + TYPE_LABEL[item.type] + ' · ' + STATUS_LABEL[item.status] +
        (item.protectionLevel === 'protected' ? ' · 固有约定' : '') + '）id=' + item.entryId
      )
      if (!entry) continue
      const brief = entry.brief || deriveBrief(entry.content, entry.title)
      if (brief) lines.push('  ' + brief)
      if (level >= 2 && entry.content) {
        const detail = String(entry.content).replace(/\s+/g, ' ').slice(0, level >= 3 ? 1200 : 400)
        lines.push('  详情：' + detail)
      }
      if (level >= 3 && entry.deep) {
        lines.push('  最深：' + String(entry.deep).replace(/\s+/g, ' ').slice(0, 1600))
      }
    }
    if (!result.items.length) lines.push('- 没有相关记忆')
    return lines.join('\n')
  }
  if (result.kind === 'tidy') {
    return (
      '整理中心：修改建议 ' + result.pendingProposals + ' 条 · 建议关系 ' + result.pendingRelations +
      ' 条 · 候选记忆 ' + result.pendingMemories + ' 条 · 待复核 ' + result.reviewMemories + ' 条\n' +
      '疑似重复 ' + result.duplicates.length + ' 组 · 孤立记忆 ' + result.orphans.length + ' 条 · 固有约定 ' +
      result.protectedCount + ' 条'
    )
  }
  if (result.proposal) {
    return result.accepted
      ? '已接受更新建议并记入版本：' + result.entry.title + '\nid=' + result.entry.id
      : '已拒绝更新建议：' + result.entry.title + '\nid=' + result.entry.id
  }
  if (result.version) {
    return '已回滚版本：' + result.entry.title + ' → 第 ' + result.version.version + ' 版\nid=' + result.entry.id
  }
  if (result.evidence) {
    return '已补一条证据：' + result.entry.title + '\n证据 id=' + result.evidence.id
  }
  if (result.merged && result.merged.length) {
    return '已合并 ' + result.merged.length + ' 条记忆到「' + result.entry.title + '」\nid=' + result.entry.id
  }
  if (result.entry) {
    return (result.created ? '已保存记忆：' : '已更新记忆：') + result.entry.title + '\nid=' + result.entry.id
  }
  if (result.deleted) {
    return '已删除：' + result.deleted + (result.title ? '（' + result.title + '）' : '')
  }
  if (result.relation) {
    const source = state.entries.find((entry) => entry.id === result.relation.sourceMemoryId)
    const target = state.entries.find((entry) => entry.id === result.relation.targetMemoryId)
    return (
      (result.created ? '已建立关联：' : '已更新关联：') +
      (source ? source.title : result.relation.sourceMemoryId) +
      ' —[' + RELATION_LABEL[result.relation.relationType] + ']→ ' +
      (target ? target.title : result.relation.targetMemoryId) +
      '（' + RELATION_STATUS_LABEL[result.relation.status] + '）'
    )
  }
  if (result.mergedFrom) {
    return '已把「' + result.mergedFrom + '」合并进「' + result.collection.name + '」'
  }
  if (result.collection) {
    return (result.created ? '已创建集合「' : '已更新集合「') + result.collection.name + '」（' + result.collection.memberIds.length + ' 条记忆）'
  }
  if (result.project) {
    return (result.created ? '已创建项目「' : '已更新项目「') + result.project.name + '」'
  }
  if (result.view) {
    return '已保存视图「' + result.view.name + '」'
  }
  if (result.affected !== undefined) {
    return '已处理 ' + result.affected + ' 条记忆（' + result.op + '）'
  }
  return JSON.stringify(result)
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(payload)
}

function sendRaw(res, status, text, headOnly) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  if (headOnly) res.end()
  else res.end(text)
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw httpError(413, 'payload-too-large', '请求体过大')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
    return parsed
  } catch (error) {
    throw httpError(400, 'invalid-json', '请求体不是合法 JSON 对象')
  }
}

function isLoopbackOrigin(value) {
  if (value === undefined || value === null || value === '') return true
  try {
    const url = new URL(String(value))
    return (
      url.protocol === 'http:' &&
      (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1' || url.hostname === '[::1]')
    )
  } catch (error) {
    return false
  }
}

// ---------------------------------------------------------------------------
// 提示层：把库里「有什么」压成一张每轮重读的索引卡。
// 规则放 section（稳定、进前缀缓存），事实放 context（每轮刷新）——
// 卡只回答「库里有什么」，不承担「该不该查」；后者在 section 里写死。
// 生成必须确定：同样的库只能得到同样的字，否则每轮都变，前缀缓存白搭。
// ---------------------------------------------------------------------------

const INDEX_GROUPS = [
  { label: '战斗与关卡', domains: ['combat', 'level'] },
  { label: '成长与经济', domains: ['growth', 'economy', 'monetization'] },
  { label: '活动与运营', domains: ['event', 'operation'] },
  { label: '界面与社交', domains: ['uiux', 'social'] },
  { label: '技术约束', domains: ['tech'] },
  { label: '通用与流程', domains: [] }
]

const INDEX_TITLE_LIMIT = 14
const INDEX_MAX_PER_GROUP = 4
const INDEX_MIN_PER_GROUP = 1
const INDEX_MAX_PROTECTED = 8
// 中文按 1.6 字/token 粗估：960 字 ≈ 600 token。超了先砍每组条数，★ 行不砍。
const INDEX_CHAR_BUDGET = 960
const INDEX_SEARCH_LINE = '未列出的条目用 design_memory_search 查'

function indexTitle(entry) {
  const raw = String(entry.title || entry.summary || '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  return raw.length > INDEX_TITLE_LIMIT ? raw.slice(0, INDEX_TITLE_LIMIT) + '…' : raw
}

function indexGroupLabel(entry) {
  // 只认第一个领域：一条记忆归一组，多领域不会在卡里被重复计数。
  const primary = Array.isArray(entry.domains) ? entry.domains[0] : ''
  const rule = INDEX_GROUPS.find((item) => item.domains.includes(primary))
  return (rule || INDEX_GROUPS[INDEX_GROUPS.length - 1]).label
}

function indexOrder(left, right) {
  const leftProtected = left.protectionLevel === 'protected' ? 0 : 1
  const rightProtected = right.protectionLevel === 'protected' ? 0 : 1
  if (leftProtected !== rightProtected) return leftProtected - rightProtected
  const leftStamp = String(left.updatedAt || '')
  const rightStamp = String(right.updatedAt || '')
  if (leftStamp !== rightStamp) return leftStamp < rightStamp ? 1 : -1
  return indexTitle(left).localeCompare(indexTitle(right), 'zh')
}

function buildMemoryIndexCard(state) {
  const entries = Array.isArray(state && state.entries) ? state.entries : []
  const live = entries.filter((entry) => entry && entry.status === 'active')
  // 空库不注入任何东西：宁可少一段提示，也不要塞一行没内容的表头。
  if (!live.length) return ''
  const nodes = (Array.isArray(state && state.nodes) ? state.nodes : []).filter(
    (node) => node && node.status !== 'merged'
  )
  const hidden = entries.filter((entry) => entry && entry.status !== 'active')
  const countStatus = (ids) => hidden.filter((entry) => ids.includes(entry.status)).length
  const pending = countStatus(['draft', 'pending', 'review'])
  const dropped = countStatus(['deprecated', 'archived'])
  const extras = []
  if (pending) extras.push(pending + ' 条草稿/候选')
  if (dropped) extras.push(dropped + ' 条已废弃')
  const head =
    '记忆索引（' + live.length + ' 条已生效 / ' + nodes.length + ' 个知识对象' +
    (extras.length ? '；另 ' + extras.join('、') + '未列' : '') + '）：'

  const groups = new Map()
  for (const rule of INDEX_GROUPS) groups.set(rule.label, [])
  for (const entry of live) groups.get(indexGroupLabel(entry)).push(entry)
  for (const list of groups.values()) list.sort(indexOrder)
  const protectedList = live
    .filter((entry) => entry.protectionLevel === 'protected')
    .sort(indexOrder)

  const draw = (perGroup) => {
    const lines = [head]
    let shown = 0
    for (const [label, list] of groups) {
      if (!list.length) continue
      const slice = list.slice(0, perGroup)
      shown += slice.length
      lines.push(
        label + ' ' + list.length + '：' +
        slice.map(indexTitle).filter(Boolean).join(' / ') +
        (slice.length < list.length ? ' …' : '')
      )
    }
    if (protectedList.length) {
      lines.push('★ 固有约定：' + protectedList.slice(0, INDEX_MAX_PROTECTED).map(indexTitle).filter(Boolean).join(' / '))
    }
    if (shown < live.length) lines.push(INDEX_SEARCH_LINE)
    return lines.join('\n')
  }

  let perGroup = INDEX_MAX_PER_GROUP
  let card = draw(perGroup)
  while (card.length > INDEX_CHAR_BUDGET && perGroup > INDEX_MIN_PER_GROUP) {
    perGroup -= 1
    card = draw(perGroup)
  }
  return card
}

export function apply(ctx) {
  const home = process.env.DSH_HOME || path.join(homedir(), '.dsh')
  const defaultDir = path.join(home, 'design-memory')
  const configFile = path.join(defaultDir, 'config.json')
  let storageDir = defaultDir
  let storageFile = path.join(storageDir, 'memories.json')
  const state = {
    version: STORE_VERSION,
    projects: [],
    entries: [],
    relations: [],
    collections: [],
    views: [],
    proposals: [],
    recalls: [],
    frames: [],
    layout: { positions: {}, updatedAt: '' }
  }
  let chain = Promise.resolve()
  // 用户选择的整理模型：provider + model。留空表示只用本地启发式整理。
  let modelRoute = { provider: '', model: '', enabled: false }
  // 自动观察：默认智能模式，只在命中项目根目录的会话里工作，空闲后批量整理进收件箱。
  let autoPolicy = { ...DEFAULT_AUTO_POLICY }
  let sessionModes = {}
  let recentSessions = {}
  let lastMaintenanceDate = ''
  let configExtras = {}
  let v3Enabled = false
  let v3Runtime = null
  let workingDirectoryService = null
  try {
    ctx.inject(['workingDirectory'], (workCtx) => {
      workingDirectoryService = workCtx && workCtx.workingDirectory ? workCtx.workingDirectory : null
    })
  } catch (error) {
    workingDirectoryService = null
  }
  let observationQueueFile = path.join(storageDir, 'observation-queue.json')

  async function ensureV3Runtime() {
    if (v3Runtime) return v3Runtime
    const mod = await import('./lib/v3/runtime.js')
    const dataDir = path.resolve((configExtras.v3 && configExtras.v3.dataDir) || storageDir)
    v3Runtime = new mod.V3Runtime({ dataDir })
    v3Runtime._onBackgroundComplete = () => absorbV3Runtime(v3Runtime).catch(() => {})
    return v3Runtime
  }

  // 索引卡缓存：条数、已生效数、最新更新时间、固有约定数、知识对象数都没变，
  // 说明库没被写过，直接返回上次那张卡；任何一次写库都会改其中至少一个。
  let indexMemo = { key: '', text: '' }
  function memoryIndexCard() {
    const entries = Array.isArray(state.entries) ? state.entries : []
    let latest = ''
    let activeCount = 0
    let protectedCount = 0
    for (const entry of entries) {
      if (!entry) continue
      const stamp = String(entry.updatedAt || '')
      if (stamp > latest) latest = stamp
      if (entry.status === 'active') activeCount += 1
      if (entry.status === 'active' && entry.protectionLevel === 'protected') protectedCount += 1
    }
    const nodes = Array.isArray(state.nodes) ? state.nodes.length : 0
    const key = entries.length + '|' + activeCount + '|' + latest + '|' + protectedCount + '|' + nodes
    if (key === indexMemo.key) return indexMemo.text
    indexMemo = { key, text: buildMemoryIndexCard(state) }
    return indexMemo.text
  }

  async function readConfig() {
    try {
      const raw = await readFile(configFile, 'utf8')
      const parsed = JSON.parse(raw)
      configExtras = Object.fromEntries(
        Object.entries(parsed || {}).filter(([key]) => !['storageFile', 'autoObserve', 'autoPolicy', 'sessionModes', 'recentSessions', 'lastMaintenanceDate', 'model'].includes(key))
      )
      v3Enabled = Boolean(parsed && parsed.v3 && parsed.v3.enabled)
      const custom = parsed && typeof parsed.storageFile === 'string' ? parsed.storageFile.trim() : ''
      if (custom && path.isAbsolute(custom)) {
        storageFile = custom
        storageDir = path.dirname(custom)
        observationQueueFile = path.join(storageDir, 'observation-queue.json')
      }
      if (parsed && parsed.model && typeof parsed.model === 'object') {
        modelRoute = {
          provider: cleanLine(parsed.model.provider, 80),
          model: cleanLine(parsed.model.model, 120),
          enabled: parsed.model.enabled === true
        }
      }
      if (parsed && parsed.autoPolicy && typeof parsed.autoPolicy === 'object') {
        autoPolicy = normalizeAutoPolicy(parsed.autoPolicy, parsed.autoObserve)
      } else if (parsed && parsed.autoObserve === false) {
        autoPolicy = normalizeAutoPolicy({ mode: 'off' }, false)
      }
      if (parsed && parsed.sessionModes && typeof parsed.sessionModes === 'object') {
        const nextModes = {}
        const entries = Object.entries(parsed.sessionModes).slice(-200)
        for (const [id, mode] of entries) {
          const key = cleanLine(id, 120)
          if (key && (mode === 'off' || mode === 'auto')) nextModes[key] = mode
        }
        sessionModes = nextModes
      }
      if (parsed && parsed.recentSessions && typeof parsed.recentSessions === 'object') {
        recentSessions = parsed.recentSessions
      }
      if (parsed && isIsoDate(parsed.lastMaintenanceDate)) lastMaintenanceDate = String(parsed.lastMaintenanceDate).slice(0, 10)
    } catch (error) {
      // 没有配置文件就用默认位置
    }
  }

  async function writeConfig() {
    try {
      await mkdir(defaultDir, { recursive: true })
      await writeFile(
        configFile,
        JSON.stringify(
          {
            ...configExtras,
            storageFile,
            autoObserve: autoPolicy.mode !== 'off',
            autoPolicy,
            sessionModes: Object.fromEntries(Object.entries(sessionModes).slice(-200)),
            recentSessions: Object.fromEntries(
              Object.entries(recentSessions)
                .sort((left, right) => String(right[1].lastAt || '').localeCompare(String(left[1].lastAt || '')))
                .slice(0, 20)
            ),
            lastMaintenanceDate,
            model: modelRoute
          },
          null,
          2
        ),
        'utf8'
      )
    } catch (error) {
      console.warn('[design-memory] 写入配置失败：', error && error.message)
    }
  }

  // 宿主把模型能力注册成 cordis 服务 `llm`；通过 inject 拿到它，拿不到就只用本地启发式。
  let llmRuntime = null
  try {
    ctx.inject(['llm'], (llmCtx) => {
      llmRuntime = llmCtx.llm || null
    })
  } catch (error) {
    llmRuntime = null
  }

  function llmService() {
    const llm = llmRuntime
    if (!llm) return null
    if (typeof llm.prepareCall !== 'function' && typeof llm.stream !== 'function') return null
    return llm
  }

  async function listModelChoices() {
    const llm = llmService()
    if (!llm) return { available: false, providers: [], models: [], reason: 'no-llm-service' }
    const providers = []
    const models = []
    try {
      const routes = await llm.listProviders()
      for (const route of routes || []) {
        const id = cleanLine(route && (route.id || route.provider), 80)
        if (!id) continue
        providers.push({ id, name: cleanLine(route.name || route.displayName || id, 80) })
        try {
          const list = await llm.listModels(id)
          for (const item of list || []) {
            const modelId = cleanLine(item && item.id, 120)
            if (!modelId) continue
            models.push({ provider: id, id: modelId, name: cleanLine(item.name || item.displayName || modelId, 120) })
          }
        } catch (error) {
          // 某个 provider 查不到模型就跳过，不影响其他 provider
        }
      }
    } catch (error) {
      return { available: false, providers: [], models: [], reason: 'list-failed', message: String((error && error.message) || error) }
    }
    return { available: models.length > 0, providers, models }
  }

  function makeUserMessage(text) {
    return {
      id: 'zwm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      role: 'user',
      content: [{ type: 'text', text: String(text == null ? '' : text) }],
      source: { kind: 'design-memory' }
    }
  }

  function collectChunkText(chunk) {
    if (!chunk || typeof chunk !== 'object') return ''
    // 推理增量单独走一路时别混进正文。
    if (chunk.type === 'reasoning' || chunk.type === 'thinking' || chunk.kind === 'reasoning') return ''
    if (typeof chunk.text === 'string') return chunk.text
    if (typeof chunk.delta === 'string') return chunk.delta
    if (chunk.content && typeof chunk.content.text === 'string') return chunk.content.text
    if (Array.isArray(chunk.content)) {
      let out = ''
      for (const part of chunk.content) {
        if (part && part.type === 'text' && typeof part.text === 'string') out += part.text
      }
      return out
    }
    return ''
  }

  // 用宿主模型跑一次文本生成；拿不到模型或出错都返回空字符串，由调用方回退。
  async function askModel(systemText, userText, maxTokens) {
    const llm = llmService()
    if (!llm || !modelRoute.enabled || !modelRoute.provider || !modelRoute.model) return ''
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 45000)
    try {
      const messages = [makeUserMessage(userText)]
      const base = {
        provider: modelRoute.provider,
        model: modelRoute.model,
        maxTokens: maxTokens || 1400
      }
      let text = ''
      if (typeof llm.prepareCall === 'function') {
        const call = await llm.prepareCall(base, controller.signal, (controls) => ({ ...controls }))
        const options = Object.assign({}, call.config, {
          messages,
          system: systemText,
          sessionId: 'design-memory',
          purpose: 'zhiwei-organize',
          signal: controller.signal
        })
        for await (const chunk of call.stream(options)) text += collectChunkText(chunk)
      } else {
        const options = Object.assign({}, base, {
          messages,
          system: systemText,
          sessionId: 'design-memory',
          purpose: 'zhiwei-organize',
          signal: controller.signal
        })
        for await (const chunk of llm.stream(options)) text += collectChunkText(chunk)
      }
      clearTimeout(timer)
      return text.trim()
    } catch (error) {
      clearTimeout(timer)
      console.warn('[design-memory] 模型整理失败，回退本地启发式：', error && error.message)
      return ''
    }
  }

  // 三层记忆：写库时把材料整理成「一句话 / 详情 / 最深」。
  // 只在写记忆时跑一次，远比每轮把几百字正文塞进上下文便宜。
  const ORGANIZE_SYSTEM = [
    '你在整理一个游戏策划的长期记忆库。把材料整理成三层，全部说人话：短句，主谓宾齐全，像同事口头交接那样。不要电报体，不要堆参数，不要表格，不要「结论：」「要点：」这类前缀，也不要「本记忆」这种腔调。',
    '第一层 brief：一句话说清结论，60 字以内，念出来别人能听懂。',
    '第二层 detail：2 到 4 句，说清这是什么、边界在哪、为什么这么定，300 字以内。',
    '第三层 deep：分段写清什么时候用、什么场景下用、依据和出处、具体怎么执行（步骤、参数、配置路径），以及踩过的坑和例外。材料里没有的就留空，不要编。',
    '材料里的专有名词、数值和路径原样保留，不要改写成别的东西。',
    '只输出一个 JSON 对象：{"brief":"…","detail":"…","deep":"…"}。不要代码块标记，不要额外解释。'
  ].join('\n')

  function parseOrganizeAnswer(raw) {
    const data = extractJsonObject(raw)
    if (!data) return null
    // 模型偶尔会把键名写成中文或同义词，这里一并认下，免得只拿到半份结果。
    const pick = (...keys) => {
      for (const key of keys) {
        const value = data[key]
        if (typeof value === 'string' && value.trim()) return value
      }
      return ''
    }
    const brief = cleanLine(pick('brief', 'oneLine', 'summary', '一句话', '摘要'), LIMITS.brief)
    const detail = cleanText(pick('detail', 'content', 'details', '详情', '正文'), LIMITS.body)
    const deep = cleanText(pick('deep', 'deepest', 'detail2', '最深', '细节'), LIMITS.deep)
    if (!brief && !detail) return null
    if (looksLikeReasoning(brief) && looksLikeReasoning(detail)) return null
    return { brief, detail, deep: deep.trim() === '暂无' ? '' : deep }
  }

  // 推理模型会把「我要输出 JSON……」的思考过程一起流出来。这类文本一旦当成正文存进去，
  // 记忆就变成了一段自言自语——宁可回退到本地规则，也不收。
  function looksLikeReasoning(value) {
    const text = String(value || '')
    if (!text.trim()) return false
    const head = text.slice(0, 240).toLowerCase()
    if (/(we need|need to (produce|answer|organize|output|respond)|json only|let me|the user (asks|wants)|answer in (chinese|json)|here('| i)s the json)/.test(head)) {
      return true
    }
    if (/(我们需要(回答|整理|输出|把)|需要整理成|需要输出|只输出\s*json|整理成三层\s*json|回答用户)/.test(text.slice(0, 240))) {
      return true
    }
    const latin = (head.match(/[a-z]/g) || []).length
    const cjk = (head.match(/[\u4e00-\u9fa5]/g) || []).length
    return latin > 40 && latin > cjk * 2
  }

  // 从可能夹着思考过程的回答里挑出真正的 JSON：按括号配平逐个试，优先认带 brief/detail 的对象。
  function extractJsonObject(raw) {
    const text = String(raw || '')
    if (!text.trim()) return null
    const starts = []
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '{') starts.push(i)
    }
    for (let s = starts.length - 1; s >= 0; s -= 1) {
      const start = starts[s]
      let depth = 0
      for (let i = start; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1
        else if (text[i] === '}') {
          depth -= 1
          if (depth === 0) {
            const slice = text.slice(start, i + 1)
            try {
              const parsed = JSON.parse(slice)
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                if ('brief' in parsed || 'detail' in parsed || 'deep' in parsed) return parsed
              }
            } catch (error) {
              // 继续试上一个 {
            }
            break
          }
        }
      }
    }
    return null
  }

  // 拿不到模型时的兜底：一句话取正文里第一个像样的句子，详情留原文，最深留空。
  // 不假装会整理，只是不丢内容。
  function fallbackLayers(text, title) {
    const detail = cleanText(text, LIMITS.body)
    return { brief: deriveBrief(detail, title), detail, deep: '' }
  }

  async function organizeLayers(title, text) {
    const material = cleanText(text, 8000)
    if (!material.trim()) return null
    const answer = await askModel(
      ORGANIZE_SYSTEM,
      '标题：' + (cleanLine(title, LIMITS.title) || '（无）') + '\n\n材料：\n' + material,
      2600
    )
    if (looksLikeReasoning(answer)) {
      return fallbackLayers(material, cleanLine(title, LIMITS.title))
    }
    const parsed = parseOrganizeAnswer(answer)
    if (parsed) {
      return {
        brief: parsed.brief || deriveBrief(parsed.detail, title),
        detail: parsed.detail || material,
        deep: parsed.deep || ''
      }
    }
    // 没按 JSON 回但也给了像样的一段话：当作详情收下，别拿原文把它盖掉。
    const prose = looksLikeReasoning(answer) ? '' : cleanMemoryProse(answer)
    if (prose) {
      return { brief: deriveBrief(prose, cleanLine(title, LIMITS.title)), detail: prose, deep: '' }
    }
    // 只剩「在思考」或「什么都没给」两种情况：再要一次，明确不要思考过程。
    const retry = await askModel(
      ORGANIZE_SYSTEM.concat('\n重要：只输出那个 JSON 对象本身，第一个字符必须是 {，不要任何思考、解释或前后缀。'),
      '标题：' + (cleanLine(title, LIMITS.title) || '（无）') + '\n\n材料：\n' + material,
      2600
    )
    const second = parseOrganizeAnswer(retry)
    if (second) {
      return {
        brief: second.brief || deriveBrief(second.detail, title),
        detail: second.detail || material,
        deep: second.deep || ''
      }
    }
    const retryProse = looksLikeReasoning(retry) ? '' : cleanMemoryProse(retry)
    noteOrganizeMiss(title, answer, retry)
    if (retryProse) {
      return { brief: deriveBrief(retryProse, cleanLine(title, LIMITS.title)), detail: retryProse, deep: '' }
    }
    return fallbackLayers(material, cleanLine(title, LIMITS.title))
  }

  // 整理失败时留一份原始回答，方便下次判断是模型在思考还是解析出了岔子。
  async function noteOrganizeMiss(title, first, second) {
    try {
      const path = storageFile.replace(/memories\.json$/, 'organize-miss.log')
      const line = [
        '--- ' + isoNow() + ' ' + cleanLine(title, LIMITS.title),
        '[1] ' + String(first || '').slice(0, 1200),
        '[2] ' + String(second || '').slice(0, 1200)
      ].join('\n') + '\n'
      await appendFile(path, line, 'utf8').catch(() => {})
    } catch (error) {
      // 记日志失败不影响主流程
    }
  }

  function modelStatus() {
    return {
      enabled: modelRoute.enabled,
      provider: modelRoute.provider,
      model: modelRoute.model,
      available: Boolean(llmService())
    }
  }
  async function load() {
    await readConfig()
    if (v3Enabled) {
      const runtime = await ensureV3Runtime()
      const exported = runtime.store.exportLegacyState()
      if ((exported.entries && exported.entries.length) || (exported.projects && exported.projects.some((p) => p.id !== 'plugin_dev'))) {
        const migrated = migrateStore(exported)
        state.version = migrated.version
        state.projects = migrated.projects
        state.entries = migrated.entries
        state.relations = migrated.relations
        state.collections = migrated.collections
        state.views = migrated.views
        state.proposals = migrated.proposals || []
        state.recalls = migrated.recalls || []
        state.nodes = migrated.nodes || []
        state.frames = migrated.frames || []
        state.layout = migrated.layout || { positions: {}, updatedAt: '' }
        pruneStore(state)
        await save()
        return
      }
    }
    let parsed = null
    try {
      const raw = await readFile(storageFile, 'utf8')
      parsed = JSON.parse(raw)
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        Object.assign(state, migrateStore({}))
        await save()
        return
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      try {
        await copyFile(storageFile, storageFile + '.corrupt-' + stamp)
      } catch (copyError) {
        // 备份失败不阻塞启动
      }
      console.warn('[design-memory] 读取记忆库失败，已重置：', error && error.message)
      Object.assign(state, migrateStore({}))
      return
    }
    const migrated = migrateStore(parsed || {})
    state.version = migrated.version
    state.projects = migrated.projects
    state.entries = migrated.entries
    state.relations = migrated.relations
    state.collections = migrated.collections
    state.views = migrated.views
    state.proposals = migrated.proposals || []
    state.recalls = migrated.recalls || []
    state.nodes = migrated.nodes || []
    state.frames = migrated.frames || []
    state.layout = migrated.layout || { positions: {}, updatedAt: '' }
    pruneStore(state)
    if (v3Enabled) {
      const runtime = v3Runtime || (await ensureV3Runtime())
      await runtime.store.replaceLegacyState(state)
    }
    if (!parsed || parsed.version !== STORE_VERSION) {
      if (parsed) {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-')
        try {
          await copyFile(storageFile, storageFile + '.before-v' + STORE_VERSION + '-' + stamp)
        } catch (error) {
          // 时间戳备份失败时还有 save() 的 .bak 兜底
        }
      }
      await save()
    }
  }

  async function save() {
    if (v3Enabled) {
      const runtime = v3Runtime || (await ensureV3Runtime())
      await runtime.store.replaceLegacyState(state)
    }
    await mkdir(storageDir, { recursive: true })
    if (existsSync(storageFile)) {
      try {
        await copyFile(storageFile, storageFile + '.bak')
      } catch (error) {
        // 备份失败继续写，避免丢数据
      }
    }
    const payload = JSON.stringify(state, null, 2)
    const temp = storageFile + '.tmp'
    await writeFile(temp, payload, 'utf8')
    await rename(temp, storageFile)
  }

  function persist(mutate) {
    const task = chain.then(async () => {
      const result = await mutate(state)
      pruneStore(state)
      await save()
      return result
    })
    chain = task.catch(() => {})
    return task
  }

  // 全局撤销：每次写操作前留一份深拷贝，最多留 5 步。
  // 刻意不收 layout-save（拖一下节点就一帧）、memory-recall / memory-observe /
  // search / export（只读或日志类），否则撤销栈会被噪声刷满。
  const UNDO_LIMIT = 5
  const undoStack = []
  const UNDOABLE_ACTIONS = new Set([
    'entry-save', 'entry-delete', 'entry-status', 'entry-snooze', 'entry-flag', 'entry-bulk',
    'entry-collections', 'entry-restore', 'entry-protect', 'entry-version-restore',
    'evidence-add', 'proposal-decide', 'memory-merge',
    'relation-create', 'relation-update', 'relation-decide', 'relation-delete',
    'collection-save', 'collection-delete', 'collection-members',
    'collection-merge', 'collection-split', 'collection-restore', 'tidy-apply', 'tidy-full',
    'project-save', 'project-delete', 'project-merge', 'project-reorder',
    'frame-save', 'frame-delete', 'frame-sync',
    'node-save', 'node-delete', 'node-archive', 'node-restore', 'node-merge',
    'node-link-memory', 'node-unlink-memory', 'node-version-restore',
    'import'
  ])

  function cloneState() {
    try {
      return JSON.parse(JSON.stringify(state))
    } catch (error) {
      return null
    }
  }

  function replaceState(target, next) {
    if (!next) return
    for (const key of Object.keys(target)) delete target[key]
    Object.assign(target, next)
  }

  function undoInfo() {
    const last = undoStack.length ? undoStack[undoStack.length - 1] : null
    return {
      count: undoStack.length,
      limit: UNDO_LIMIT,
      last: last ? { action: last.action, at: last.at } : null
    }
  }

  // 写记忆前的整理：新建记忆默认把正文整理成人话三层；
  // 已有记忆只在明确要求时（organize: true）才重写，避免改个字就把全文洗一遍。
  async function prepareWriteInput(params) {
    const action = cleanLine(params && params.action, 40)
    if (action !== 'entry-save') return params
    const content = String(params && params.content !== undefined ? params.content : (params && params.body) || '')
    if (!content.trim()) return params
    const hasBrief = String(params.brief !== undefined ? params.brief : params.oneLine || '').trim()
    const isUpdate = Boolean(params.id)
    const wanted = params.organize === true || (!isUpdate && !hasBrief && params.raw !== true)
    if (!wanted) return params
    const layers = await organizeLayers(params.title, content)
    if (!layers) return params
    return Object.assign({}, params, {
      brief: hasBrief || layers.brief,
      content: layers.detail || content,
      deep: params.deep !== undefined && String(params.deep).trim() ? params.deep : layers.deep
    })
  }

  // entry-organize：把已有记忆逐条重写成人话三层。模型调用在写盘之前完成，
  // 落库仍然走 persist，一次事务写完。
  async function runOrganize(params) {
    const ids = (Array.isArray(params.ids) ? params.ids : [])
      .map((id) => cleanLine(id, 64))
      .filter(Boolean)
      .slice(0, 20)
    if (!ids.length) throw httpError(400, 'empty-ids', '需要提供要整理的记忆 id（ids 数组）')
    const prepared = []
    const skipped = []
    for (const id of ids) {
      const entry = findEntry(state, id)
      if (!entry) {
        skipped.push({ id, reason: '记忆不存在' })
        continue
      }
      if (entry.protectionLevel === 'protected' && params.force !== true) {
        skipped.push({ id, reason: '固有约定，需 force: true' })
        continue
      }
      // 只喂正文：一句话是派生出来的（会剥掉下划线和星号），混进材料再回退就会把原文改脏。
      const layers = await organizeLayers(entry.title, entry.content)
      if (!layers) {
        skipped.push({ id, reason: '整理失败（模型没给出结果）' })
        continue
      }
      prepared.push({ id, layers })
    }
    return persist((current) => {
      const items = []
      for (const item of prepared) {
        const entry = findEntry(current, item.id)
        if (!entry) continue
        saveEntry(current, {
          id: item.id,
          brief: item.layers.brief,
          content: item.layers.detail,
          deep: item.layers.deep,
          changeType: 'refine',
          note: '整理成人话三层',
          createdBy: 'ai',
          force: true
        })
        items.push({ id: item.id, title: entry.title, brief: item.layers.brief })
      }
      return { kind: 'organize', items, skipped }
    })
  }

  const ready = load()

  // 当前 DSH 的工具契约要求每个工具声明输出：schema + render（可选 presentationMeta）。
  // 知微的四个工具都直接产出给人和模型读的中文文本，因此统一按 string 输出渲染。
  const TEXT_OUTPUT = {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : String(value === undefined || value === null ? '' : value) }]
  }

  function stats() {
    return computeStats(state)
  }

  function payload() {
    return { ok: true, ...serializeState(state), stats: stats(), undo: undoInfo(), storagePath: storageFile, v3: { enabled: v3Enabled } }
  }

  ctx.tools.register({
    name: 'design_memory_search',
    description: searchToolDescription(),
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '精确读取某条记忆的完整内容' },
        query: { type: 'string', description: '全文检索关键词' },
        type: { type: 'string', enum: ENTRY_TYPES, description: '按记忆类型过滤' },
        domain: { type: 'string', enum: DOMAINS, description: '按业务领域过滤' },
        status: { type: 'string', enum: STATUSES, description: '按状态过滤' },
        projectId: { type: 'string', description: '按项目过滤' },
        collectionId: { type: 'string', description: '只看某个集合里的记忆' },
        frameId: { type: 'string', description: '只看某个记忆区（关系图上的框，含嵌套子框）里的记忆' },
        favorites: { type: 'boolean', description: '只看收藏' },
        nodeType: {
          type: 'string',
          enum: KNOWLEDGE_NODE_TYPES,
          description: '只看某类知识对象（project/system/subsystem/concept/workflow/preference/principle/method）'
        },
        limit: { type: 'number', description: '返回条数，默认 12，最多 40' }
      },
      additionalProperties: false
    },
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      const id = cleanLine(params && params.id, 64)
      if (id) {
        const entry = findEntry(state, id)
        if (!entry) throw httpError(404, 'entry-not-found', '记忆不存在：' + id)
        return describeEntryFull(entry, state)
      }
      const limit = Math.max(1, Math.min(40, Number(params && params.limit) || 12))
      const wantNodes = params && (params.nodeType || params.nodesOnly === true || params.kind === 'node')
      const nodes = searchKnowledgeNodes(state, params || {}).slice(0, limit)
      const results = wantNodes ? [] : searchEntries(state, params || {})
      const blocks = []
      if (nodes.length) {
        blocks.push(
          '知识对象 ' +
            nodes.length +
            ' 个：\n' +
            nodes.map((node, index) => index + 1 + '. [' + KNODE_LABEL[node.nodeType] + '] ' + node.title + '（' + node.status + '）\n   id=' + node.id + ' · 关联记忆 ' + (node.relatedMemoryIds || []).length + ' 条' + (node.projectId ? ' · 项目 ' + node.projectId : '')).join('\n')
        )
      }
      if (results.length) {
        blocks.push(
          '记忆 ' +
            results.length +
            ' 条，显示前 ' +
            Math.min(limit, results.length) +
            ' 条：\n' +
            results
              .slice(0, limit)
              .map((entry, index) => index + 1 + '. ' + describeEntry(entry, state))
              .join('\n\n')
        )
      }
      if (!blocks.length) return '没有找到匹配的知识对象或记忆。'
      return blocks.join('\n\n') + '\n\n（用 id 读取单条全文；node-save 可新建知识对象，node-link-memory 可把记忆挂到对象上）'
    }
  })

  ctx.tools.register({
    name: 'design_memory_write',
    description: [
      '写入「知微」记忆库：保存记忆、改状态、建立带类型的关系、维护记忆集合与项目空间。',
      '新建记忆只需 title + content，其余字段可省略，类型与领域会按内容兜底。',
      '记忆分三层：brief 一句话 / content 详情 / deep 最深（什么时候用、为什么、怎么执行）。新建时正文会被自动整理成人话三层；要原样存传 raw: true，要指定一句话就传 brief。',
      '关系类型: belongs_to 归属于 / depends_on 依赖于 / affects 影响 / derived_from 来源于 / references 参考 / conflicts_with 冲突 / supersedes 替代 / refines 细化。',
      '新建集合传 name + memberIds；改集合只传要变的字段。'
    ].join('\n'),
    parameters: writeParameters(),
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      const input = params || {}
      if (cleanLine(input.action, 40) === 'entry-organize') {
        return formatWriteResult(await runOrganize(input), state)
      }
      const prepared = await prepareWriteInput(input)
      const result = await persist((current) => applyAction(current, prepared))
      return formatWriteResult(result, state)
    }
  })

  ctx.tools.register({
    name: 'design_memory_suggest',
    description: [
      '基于现有记忆库给出「知微」的整理建议：',
      'entry —— 传入一段原始笔记，返回建议的标题、类型、领域、标签、项目及判断理由；',
      'relations —— 传入记忆 id，返回它可能与其他记忆存在的关系（含关系类型与理由）；',
      'collections —— 返回可以把哪些记忆归成一个主题集合（含名称、简介、归类理由）。',
      '建议只是建议：确认前不会写入记忆库，需要用户确认后再用 design_memory_write 落库。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['entry', 'relations', 'collections'], description: '建议类型' },
        text: { type: 'string', description: 'entry: 待归纳的原始笔记' },
        title: { type: 'string', description: 'entry: 已知标题（可选）' },
        id: { type: 'string', description: 'relations: 记忆 id' },
        projectId: { type: 'string', description: 'collections: 只在这个项目里聚类' }
      },
      required: ['action'],
      additionalProperties: false
    },
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      const action = cleanLine(params && params.action, 20)
      if (action === 'entry') {
        const suggestion = suggestEntry(params, state)
        return [
          '建议标题: ' + suggestion.title,
          '建议类型: ' + TYPE_LABEL[suggestion.type] + '（' + suggestion.typeReason + '）',
          '建议领域: ' +
            (suggestion.domains.length ? suggestion.domains.map((domain) => DOMAIN_LABEL[domain]).join('、') : '暂时无法判断') +
            '（' + suggestion.domainReason + '）',
          '建议标签: ' + (suggestion.tags.length ? suggestion.tags.map((tag) => '#' + tag).join(' ') : '暂无'),
          '建议项目: ' + suggestion.projectId + '（' + suggestion.projectReason + '）',
          '置信度: ' + Math.round(suggestion.confidence * 100) + '%'
        ].join('\n')
      }
      if (action === 'relations') {
        const entry = mustEntry(state, params && params.id)
        const suggestions = suggestRelationsFor(entry, state)
        if (!suggestions.length) return '暂时没有找到可以推荐的关联。'
        return suggestions
          .map((item) => {
            const target = state.entries.find((candidate) => candidate.id === item.targetMemoryId)
            return (
              '→ ' + (target ? target.title : item.targetMemoryId) +
              '\n   关系: ' + RELATION_LABEL[item.relationType] +
              ' · 把握 ' + Math.round(item.confidence * 100) + '%' +
              '\n   理由: ' + item.description
            )
          })
          .join('\n\n')
      }
      if (action === 'collections') {
        const proposals = suggestCollections(state, cleanLine(params && params.projectId, 64))
        if (!proposals.length) return '暂时没有值得单独成团的记忆。'
        return proposals
          .map((proposal) => {
            return (
              '◈ ' + proposal.name + '（' + proposal.memberIds.length + ' 条）\n   ' +
              proposal.description + '\n   理由: ' + proposal.reasons.join('；') +
              '\n   成员: ' +
              proposal.memberIds
                .slice(0, 8)
                .map((id) => {
                  const entry = state.entries.find((item) => item.id === id)
                  return entry ? entry.title : id
                })
                .join(' / ')
            )
          })
          .join('\n\n')
      }
      throw httpError(400, 'unknown-action', '建议类型必须是 entry / relations / collections')
    }
  })

  ctx.tools.register({
    name: 'design_memory_analyze',
    description: [
      '对「知微」记忆库做一次只读分析，帮助 AI 在对话里给出更准确的整理和建议：',
      'organize —— 一条记忆的类型/领域/标签建议、可拆分的原子知识片段、推荐关联与所属集合；',
      'similar —— 找出与这条记忆内容相近的其它记忆（含相近理由）；',
      'relations —— 这条记忆与其他记忆可能存在的带类型关系；',
      'summary —— 对一个项目、一个集合或一组记忆生成主题总结；',
      'conflicts —— 检查可能冲突的记忆，并提示是「被替代」还是「适用不同场景」；',
      'impact —— 分析一条记忆的上下游：谁来源/依赖它，它影响/细化了谁。',
      '所有结果都是建议，不会修改任何数据。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['organize', 'similar', 'relations', 'summary', 'conflicts', 'impact'],
          description: '分析类型'
        },
        id: { type: 'string', description: 'organize/similar/relations/conflicts/impact: 记忆 id' },
        ids: { type: 'array', items: { type: 'string' }, description: 'summary: 指定一组记忆 id' },
        collectionId: { type: 'string', description: 'summary: 对这个记忆集合做总结' },
        projectId: { type: 'string', description: 'summary: 只总结这个项目' },
        limit: { type: 'number', description: 'similar: 返回条数（默认 5）' }
      },
      required: ['action'],
      additionalProperties: false
    },
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      const result = runAssist(params, state)
      return formatAssistResult(result, state)
    }
  })

  ctx.tools.register({
    name: 'design_memory_observe',
    description: [
      '把一段对话或笔记交给「知微」自动观察、沉淀成长期记忆。',
      '它会先检索已有记忆：能整合的整合（会记版本与证据），不确定的给更新建议，全新的存成候选记忆（status=pending，等你确认）。',
      '默认不会覆盖任何已确认或固有约定的内容：固有约定的改动只会生成「待确认的修改建议」。',
      '适合在完成一次需求讨论、方案评审、问题排查后调用；不需要用户手动整理。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '要观察的对话或笔记原文（优先）' },
        messages: { type: 'array', items: { type: 'string' }, description: '对话片段数组（没有整段文本时使用）' },
        conversationId: { type: 'string', description: '来源对话标识，便于日后追溯' },
        projectId: { type: 'string', description: '归属项目 id' },
        autoCreate: { type: 'boolean', description: '没有匹配到已有记忆时是否新建候选记忆，默认 true' },
        protectedOnly: { type: 'boolean', description: '只观察固有约定相关内容' }
      },
      additionalProperties: false
    },
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      const result = await persist((current) => observeMemories(current, params || {}))
      const lines = []
      if (result.created.length) {
        lines.push('新沉淀 ' + result.created.length + ' 条候选记忆：')
        for (const item of result.created) lines.push('  · ' + item.title + '（' + TYPE_LABEL[item.type] + '）id=' + item.id)
      }
      if (result.updated.length) {
        lines.push('已在原记忆上继续完善 ' + result.updated.length + ' 条：')
        for (const item of result.updated) lines.push('  · ' + item.title + '（' + CHANGE_LABEL[item.changeType] + '）')
      }
      if (result.proposed.length) {
        lines.push('生成 ' + result.proposed.length + ' 条待确认的修改建议（固有约定或存在冲突）：')
        for (const item of result.proposed) lines.push('  · ' + item.title + '（建议 id=' + item.proposalId + '）')
      }
      if (result.reinforced.length) lines.push('已有记忆再次被印证 ' + result.reinforced.length + ' 条（只补了证据，没有改内容）')
      if (result.skipped.length) lines.push('跳过 ' + result.skipped.length + ' 条（' + result.skipped.map((item) => item.reason).join('；') + '）')
      if (result.relations.length) lines.push('顺便发现 ' + result.relations.length + ' 条可能的关联，等你确认')
      return lines.length ? lines.join('\n') : '这次没有发现需要沉淀的新信息。'
    }
  })

  ctx.tools.register({
    name: 'design_memory_recall',
    description: [
      '按当前任务从「知微」里取回最该用的记忆，并记录一次真实调用。',
      '系统提示里「记忆索引」列到的任一条命中当前任务时必须调用；写交付物（方案 / md / xlsx / 拆解稿 / 配置表）之前必须调用。',
      '默认只返回每条的一句话（第一层），够用就别展开；要看详情传 level: 2，要看怎么执行/坑传 level: 3。',
      '优先级：当前项目已生效且受保护的约定 → 当前项目相关记忆 → 全局用户习惯 → 其它。',
      '返回的每条都带优先级、类型、状态、保护级别和命中理由；固有约定会标明「固有约定，需明确遵守」。',
      '历史方案和已废弃记忆默认不会被当成当前有效规则。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: '当前任务或问题，例如「写一版活动公告」' },
        projectId: { type: 'string', description: '当前项目 id' },
        spaceId: { type: 'string', description: '知微 3.0 记忆空间 id；不填使用当前激活空间（v3 启用时生效）' },
        frameId: { type: 'string', description: '只在这个记忆区里找（关系图上的框，含嵌套子框）' },
        level: { type: 'number', description: '展开到第几层，默认 1 只给一句话，2 给详情，3 给最深' },
        limit: { type: 'number', description: '取回条数，默认 6，最多 20' }
      },
      required: ['task'],
      additionalProperties: false
    },
    output: TEXT_OUTPUT,
    async execute(params) {
      await ready
      if (v3Enabled && !params.projectId) {
        const runtime = await ensureV3Runtime()
        const out = await runtime.handle({ action: 'v3.recall.context', task: params.task, query: params.task, spaceId: params.spaceId, level: params.level, limit: params.limit, tokenBudget: 1600 })
        return out.context || '【知微当前空间 · 无可召回知识】'
      }
      const result = await persist((current) => {
        const ranked = rankRecall(current, params || {})
        recordRecall(current, params || {}, ranked)
        return ranked
      })
      return formatWriteResult(result, state)
    }
  })

  // 宿主准入：DSH 自己的 /api 通道走 connection.admit，插件自己的路由不该绕开同一条栅栏。
  //   requestRejection → 信任栅栏（Host / Origin），401 表示没有会话、403 表示来路不对
  //   admit            → 把 cookie 换成 peer 身份，只认 owner；别的 peer 一律拒
  // 适配层：宿主没挂 connection 服务时（或者它不是我们认识的形状）退回本机 Origin 检查，
  // 面板不至于打不开；只要宿主给了准入层，就一定走准入层。
  function admitRequest(connection, req) {
    if (!connection || typeof connection.requestRejection !== 'function') return null
    let rejection
    try {
      rejection = connection.requestRejection(req)
    } catch (error) {
      console.warn('[design-memory] trust check failed:', error && error.message)
      return { status: 403, code: 'forbidden-origin', message: '无法确认这次请求的来路，已拒绝' }
    }
    if (rejection !== undefined) {
      return rejection === 401
        ? { status: 401, code: 'unauthorized', message: '需要从 DSH 页面发起请求才能访问知微' }
        : { status: 403, code: 'forbidden-origin', message: '只允许来自本机 DSH 页面的请求' }
    }
    if (typeof connection.admit !== 'function') return null
    let admission
    try {
      admission = connection.admit(req)
    } catch (error) {
      console.warn('[design-memory] peer admission failed:', error && error.message)
      return { status: 403, code: 'forbidden-peer', message: '无法确认这次请求的身份，已拒绝' }
    }
    const peer = admission && admission.peer
    if (!peer) {
      return admission && admission.rejection === 401
        ? { status: 401, code: 'unauthorized', message: '需要从 DSH 页面发起请求才能访问知微' }
        : { status: 403, code: 'forbidden-peer', message: '只允许本机 DSH 页面的会话访问知微' }
    }
    const kind = peer.principal && peer.principal.kind
    if (kind !== 'owner') {
      return { status: 403, code: 'forbidden-peer', message: '只允许 owner 身份的会话访问知微' }
    }
    return null
  }

  // v3 写入后把 SQLite 投影回经典 JSON，确保旧面板与启动加载仍看到同一份数据。
  async function absorbV3Runtime(runtime) {
    const exported = runtime.store.exportLegacyState()
    const migrated = migrateStore(exported)
    await persist((current) => {
      current.version = migrated.version
      current.projects = migrated.projects
      current.entries = migrated.entries
      current.relations = migrated.relations
      current.collections = migrated.collections
      current.views = migrated.views
      current.proposals = migrated.proposals || []
      current.recalls = migrated.recalls || []
      current.nodes = migrated.nodes || []
      current.frames = migrated.frames || []
      current.layout = migrated.layout || { positions: {}, updatedAt: '' }
      return {}
    })
  }

  async function handler(req, res, connection) {
    try {
      const blocked = admitRequest(connection, req)
      if (blocked) {
        return sendJson(res, blocked.status, { ok: false, error: { code: blocked.code, message: blocked.message } })
      }
      const requestOrigin = req.headers.origin
      if (requestOrigin !== undefined && !isLoopbackOrigin(requestOrigin)) {
        return sendJson(res, 403, { ok: false, error: { code: 'forbidden-origin', message: '只允许来自本机 DSH 页面的请求' } })
      }
      const url = new URL(req.url || '/', 'http://localhost')
      // 3.0 工作台静态页：与 API 共用同一条准入栅栏，只提供白名单内的三个文件。
      if (url.pathname === ROUTE_PATH + '/workbench' || url.pathname === ROUTE_PATH + '/workbench/' || url.pathname === ROUTE_PATH + '/workbench/index.html') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('allow', 'GET, HEAD')
          return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '工作台页面只支持 GET' } })
        }
        const body = await readFile(new URL('./lib/v3/workbench/index.html', import.meta.url), 'utf8')
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'SAMEORIGIN' })
        return res.end(req.method === 'HEAD' ? undefined : body)
      }
      if (url.pathname === ROUTE_PATH + '/workbench/style.css' || url.pathname === ROUTE_PATH + '/workbench/app.js' || url.pathname === ROUTE_PATH + '/workbench/galaxy.css' || url.pathname === ROUTE_PATH + '/workbench/galaxy.js') {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader('allow', 'GET, HEAD')
          return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '工作台资源只支持 GET' } })
        }
        const asset = path.basename(url.pathname)
        const isCss = asset.endsWith('.css')
        const body = await readFile(new URL('./lib/v3/workbench/' + asset, import.meta.url), 'utf8')
        res.writeHead(200, { 'content-type': (isCss ? 'text/css' : 'application/javascript') + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
        return res.end(req.method === 'HEAD' ? undefined : body)
      }
      if (url.pathname !== ROUTE_PATH + '/api' && !url.pathname.startsWith(ROUTE_PATH + '/api/')) {
        return sendJson(res, 404, { ok: false, error: { code: 'not-found', message: '未知的知微接口' } })
      }
      await ready
      if (req.method === 'GET' || req.method === 'HEAD') {
        return sendRaw(res, 200, JSON.stringify(payload()), req.method === 'HEAD')
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'GET, POST')
        return sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '只支持 GET / POST' } })
      }
      const contentType = String(req.headers['content-type'] || '')
      if (!contentType.includes('application/json')) {
        return sendJson(res, 415, {
          ok: false,
          error: { code: 'unsupported-media-type', message: '请求需要 content-type: application/json' }
        })
      }
      const input = await readJsonBody(req)
      const action = cleanLine(input.action, 40)
      if (action.startsWith('v3.')) {
        const runtime = await ensureV3Runtime()
        const result = await runtime.handle(input)
        const absorb =
          (action === 'v3.passive.extract' && input.save !== false) ||
          action === 'v3.observe.process' ||
          action === 'v3.learn.run' ||
          action === 'v3.entry.save' ||
          action === 'v3.entry.status' ||
          action === 'v3.entry.snooze' ||
          action === 'v3.entry.delete' ||
          action === 'v3.entry.bulk' ||
          action === 'v3.entry.flag' ||
          action === 'v3.proposal.decide' ||
          action === 'v3.relation.decide' ||
          action === 'v3.node.linkMemory' ||
          action === 'v3.work.toKnowledge' ||
          action === 'v3.organization.build' ||
          action === 'v3.organization.action' ||
          action === 'v3.organization.relation.curate' ||
          action === 'v3.organization.relation.group' ||
          action === 'v3.space.update' ||
          action === 'v3.collection.save' ||
          action === 'v3.collection.members' ||
          action === 'v3.collection.delete'
        if (v3Enabled && absorb) {
          await absorbV3Runtime(runtime)
        }
        return sendJson(res, 200, { ok: true, ...(result || {}) })
      }
      if (action === 'suggest.entry') {
        return sendJson(res, 200, { ok: true, suggestion: suggestEntry(input, state) })
      }
      if (action === 'entry.organize') {
        const text = input.content !== undefined ? input.content : input.text
        const layers = await organizeLayers(input.title, text)
        return sendJson(res, 200, {
          ok: true,
          organized: layers || { brief: '', detail: '', deep: '' }
        })
      }
      if (action === 'suggest.entry.batch') {
        const items = Array.isArray(input.items) ? input.items.slice(0, 40) : []
        return sendJson(res, 200, {
          ok: true,
          suggestions: items.map((item) => suggestEntry(item, state))
        })
      }
      if (action === 'suggest.relations') {
        const entry = mustEntry(state, input.id)
        return sendJson(res, 200, { ok: true, suggestions: suggestRelationsFor(entry, state) })
      }
      if (action === 'suggest.collections') {
        return sendJson(res, 200, { ok: true, suggestions: suggestCollections(state, cleanLine(input.projectId, 64)) })
      }
      if (action === 'models.list' || action === 'models') {
        const choices = await listModelChoices()
        return sendJson(res, 200, { ok: true, model: modelStatus(), available: choices.available, providers: choices.providers, models: choices.models })
      }
      if (action === 'settings.model') {
        modelRoute = {
          provider: cleanLine(input.provider, 80),
          model: cleanLine(input.model, 120),
          enabled: input.enabled === true
        }
        await writeConfig()
        return sendJson(res, 200, { ok: true, model: modelStatus() })
      }
      if (action === 'ai.analyze') {
        const result = runAssist(input, state)
        const kind = cleanLine(input.analysis || input.kind, 24)
        if (result && (kind === 'organize' || kind === 'organize' === String(result.kind))) {
          const entry = findEntry(state, cleanLine(input.id, 64))
          if (entry) {
            const prompt = [
              '标题：' + entry.title,
              '正文：' + entry.content,
              '现有标签：' + entry.tags.join('、')
            ].join('\n')
            const raw = await askModel(
              '你是游戏策划知识库的整理助手。请只输出 JSON，字段：title(不超过40字)、summary(一句话摘要)、type(decision/rule/assumption/question/proposal/reference/metric/retro/process/habit/convention/context/task 之一)、domains(从 combat/growth/economy/level/event/uiux/monetization/social/operation/tech 里多选)、tags(3-6个短词)。不要输出解释。',
              prompt,
              900
            )
            const parsed = raw ? parseModelJson(raw) : null
            if (parsed) {
              result.model = parsed
              result.mode = 'model'
            } else {
              result.mode = 'heuristic'
              result.note = '模型没有返回可用结果，已使用本地整理'
            }
          }
        }
        return sendJson(res, 200, { ok: true, result })
      }

      if (action === 'memory-tidy' || action === 'tidy') {
        return sendJson(res, 200, { ok: true, report: tidyReport(state) })
      }
      if (action === 'settings.get' || action === 'settings') {
        return sendJson(res, 200, {
          ok: true,
          settings: {
            storagePath: storageFile,
            defaultPath: path.join(defaultDir, 'memories.json'),
            exists: existsSync(storageFile),
            autoObserve: autoPolicy.mode !== 'off',
            autoPolicy,
            sessionModes,
            recentSessions: recentSessionList(),
            autoStats: autoSummary(),
            v3: { enabled: v3Enabled, dataDir: path.resolve((configExtras.v3 && configExtras.v3.dataDir) || storageDir) },
            projects: state.projects,
            model: modelStatus()
          },
          counts: stats()
        })
      }
      if (action === 'settings.auto-observe' || action === 'settings.autoObserve') {
        autoPolicy = normalizeAutoPolicy({ ...autoPolicy, mode: input.enabled !== false ? 'smart' : 'off' }, input.enabled !== false)
        await writeConfig()
        return sendJson(res, 200, { ok: true, autoObserve: autoPolicy.mode !== 'off', autoPolicy })
      }
      if (action === 'settings.auto-policy' || action === 'settings.autoPolicy') {
        const next = Object.assign({}, autoPolicy, input.policy && typeof input.policy === 'object' ? input.policy : input)
        autoPolicy = normalizeAutoPolicy(next, autoPolicy.mode !== 'off')
        await writeConfig()
        return sendJson(res, 200, { ok: true, autoPolicy, autoObserve: autoPolicy.mode !== 'off' })
      }
      if (action === 'sessions.list') {
        return sendJson(res, 200, { ok: true, sessions: recentSessionList() })
      }
      if (action === 'session.mode') {
        const id = cleanLine(input.sessionId || input.id, 120)
        if (!id) throw httpError(400, 'empty-session', '缺少会话 id')
        const mode = input.mode === 'off' ? 'off' : 'auto'
        if (mode === 'off') sessionModes[id] = 'off'
        else delete sessionModes[id]
        const keys = Object.keys(sessionModes)
        if (keys.length > 200) {
          for (const key of keys.slice(0, keys.length - 200)) delete sessionModes[key]
        }
        await writeConfig()
        return sendJson(res, 200, { ok: true, sessionId: id, mode, sessions: recentSessionList() })
      }
      if (action === 'auto.flush') {
        const result = await flushAllSessions()
        await writeConfig()
        return sendJson(res, 200, { ok: true, ...result, ...serializeState(state), stats: stats(), storagePath: storageFile })
      }
      if (action === 'inbox.promote' || action === 'inbox.maintenance') {
        const result = await runDailyMaintenance(true, input.promote !== false)
        return sendJson(res, 200, { ok: true, ...result, ...serializeState(state), stats: stats(), storagePath: storageFile })
      }
      if (action === 'inbox.sweep') {
        const result = await runDailyMaintenance(true, false)
        return sendJson(res, 200, { ok: true, ...result, ...serializeState(state), stats: stats(), storagePath: storageFile })
      }
      if (action === 'settings.storage') {
        const target = cleanLine(input.path, 400)
        if (!target) throw httpError(400, 'empty-path', '请填写存储文件路径')
        if (!path.isAbsolute(target)) throw httpError(400, 'bad-path', '请填写绝对路径')
        const file = /\.json$/i.test(target) ? target : path.join(target, 'memories.json')
        const dir = path.dirname(file)
        await mkdir(dir, { recursive: true })
        if (existsSync(file) && path.resolve(file) !== path.resolve(storageFile)) {
          await copyFile(file, file + '.before-switch')
        }
        storageFile = file
        storageDir = dir
        observationQueueFile = path.join(storageDir, 'observation-queue.json')
        await persist(async () => ({}))
        await writeConfig()
        return sendJson(res, 200, { ok: true, storagePath: storageFile, ...serializeState(state), stats: stats() })
      }
      if (action === 'export') {
        const wantedProjectId = input && typeof input.projectId === 'string' ? cleanLine(input.projectId, 64) : ''
        if (wantedProjectId) {
          const project = (state.projects || []).find((item) => item.id === wantedProjectId)
          if (!project) throw httpError(404, 'project-not-found', '项目不存在：' + wantedProjectId)
          const projectEntries = (state.entries || []).filter((entry) => entry.projectId === wantedProjectId)
          const projectNodes = (state.nodes || []).filter((node) => node.projectId === wantedProjectId)
          const keepIds = new Set()
          for (const entry of projectEntries) keepIds.add(entry.id)
          for (const node of projectNodes) keepIds.add(node.id)
          const projectRelations = (state.relations || []).filter(
            (relation) => keepIds.has(relation.sourceId) && keepIds.has(relation.targetId)
          )
          const projectCollections = (state.collections || []).filter(
            (collection) =>
              collection.projectId === wantedProjectId ||
              (collection.memberIds || []).some((id) => keepIds.has(id))
          )
          const projectFrames = (state.frames || []).filter(
            (frame) =>
              frame.projectId === wantedProjectId ||
              (frame.memberIds || []).some((id) => keepIds.has(id))
          )
          const positions = {}
          const allPositions = (state.layout && state.layout.positions) || {}
          for (const id of keepIds) if (allPositions[id]) positions[id] = allPositions[id]
          const hidden = ((state.layout && state.layout.hidden) || []).filter((id) => keepIds.has(id))
          return sendJson(res, 200, {
            ok: true,
            exportedAt: isoNow(),
            scope: 'project',
            projectId: wantedProjectId,
            data: {
              version: STORE_VERSION,
              projects: [project],
              entries: projectEntries,
              nodes: projectNodes,
              relations: projectRelations,
              collections: projectCollections,
              views: [],
              proposals: [],
              recalls: [],
              frames: projectFrames,
              layout: { positions: positions, hidden: hidden, updatedAt: (state.layout && state.layout.updatedAt) || '' }
            }
          })
        }
        return sendJson(res, 200, {
          ok: true,
          exportedAt: isoNow(),
          data: {
            version: STORE_VERSION,
            projects: state.projects,
            entries: state.entries,
            nodes: state.nodes || [],
            relations: state.relations,
            collections: state.collections,
            views: state.views,
            proposals: state.proposals,
            recalls: state.recalls,
            frames: state.frames,
            layout: state.layout
          }
        })
      }
      // 撤销：把上一份快照整体换回去，再走一次正常存盘（prune 与 .bak 都照旧）。
      if (action === 'undo') {
        const snap = undoStack.pop()
        if (!snap) throw httpError(400, 'nothing-to-undo', '没有可以撤销的操作')
        const undone = await persist((current) => {
          replaceState(current, snap.state)
          return { undone: true, action: snap.action, at: snap.at }
        })
        return sendJson(res, 200, { ok: true, ...undone, ...serializeState(state), stats: stats(), undo: undoInfo(), storagePath: storageFile })
      }
      // 收录与重写都要调模型，只能放在这里：applyAction 是同步的。
      const modelReady = () => modelRoute.enabled && Boolean(modelRoute.provider) && Boolean(modelRoute.model)
      const pushUndo = (snapshot) => {
        if (!snapshot) return
        undoStack.push({ state: snapshot, action: action, at: isoNow() })
        if (undoStack.length > UNDO_LIMIT) undoStack.splice(0, undoStack.length - UNDO_LIMIT)
      }
      // 按主题归类：dryRun 只把计划回给前端预览，实跑才建记忆区。
      if (action === 'frame-auto' || action === 'frame-auto-create') {
        const dryRun = action === 'frame-auto-create' ? false : input.dryRun !== false
        if (dryRun) {
          const preview = autoCreateFrames(state, true)
          return sendJson(res, 200, { ok: true, groups: preview.groups, created: [] })
        }
        const before = cloneState()
        const result = await persist((current) => autoCreateFrames(current, false, input.relayout !== false))
        pushUndo(before)
        return sendJson(res, 200, {
          ok: true,
          groups: result.groups,
          created: result.created,
          ...serializeState(state),
          stats: stats(),
          undo: undoInfo(),
          storagePath: storageFile
        })
      }
      if (action === 'memory-observe') {
        const result = await persist((current) => observeMemories(current, input))
        let rewritten = 0
        if (modelReady()) {
          const fresh = (result.created || []).slice(0, 6)
          for (const item of fresh) {
            const entry = findEntry(state, item.id)
            if (!entry) continue
            const text = await rewriteMemoryText(entry.title, entry.content)
            if (!text || text === entry.content) continue
            await persist((current) => {
              const target = findEntry(current, item.id)
              if (!target) return {}
              target.content = text
              touchEntry(target, '正文被精简重写（收录时）')
              return {}
            })
            rewritten += 1
          }
        }
        return sendJson(res, 200, {
          ok: true,
          ...result,
          rewritten: rewritten,
          ...serializeState(state),
          stats: stats(),
          undo: undoInfo(),
          storagePath: storageFile
        })
      }
      if (action === 'entry-condense') {
        const id = cleanLine(input.id, 64)
        const entry = mustEntry(state, id)
        if (entry.protectionLevel === 'protected') {
          throw httpError(400, 'protected-entry', '固有约定的正文不能自动改写')
        }
        if (!modelReady()) throw httpError(400, 'no-model', '先在设置里配一个整理用的模型')
        const layers = await organizeLayers(entry.title, entry.content)
        if (!layers) throw httpError(502, 'model-failed', '模型没有返回可用的正文')
        const snapshot = cloneState()
        const done = await persist((current) => {
          const target = findEntry(current, id)
          if (!target) throw httpError(404, 'entry-not-found', '记忆不存在')
          saveEntry(current, {
            id,
            brief: layers.brief,
            content: layers.detail,
            deep: layers.deep,
            changeType: 'refine',
            note: '整理成人话三层',
            createdBy: 'ai',
            force: true
          })
          return { entry: target }
        })
        pushUndo(snapshot)
        return sendJson(res, 200, {
          ok: true,
          ...done,
          ...serializeState(state),
          stats: stats(),
          undo: undoInfo(),
          storagePath: storageFile
        })
      }
      if (action === 'entry-condense-all' || action === 'inbox-condense') {
        if (!modelReady()) throw httpError(400, 'no-model', '先在设置里配一个整理用的模型')
        const wanted = Array.isArray(input.ids) ? input.ids : []
        const limit = Math.min(Math.max(Number(input.limit) || 10, 1), 20)
        const ids = wanted.length
          ? wanted
              .map((id) => cleanLine(id, 64))
              .filter(Boolean)
              .slice(0, limit)
          : state.entries
              .filter((entry) => entry.status === 'pending' && entry.protectionLevel !== 'protected')
              .slice(0, limit)
              .map((entry) => entry.id)
        const snapshot = cloneState()
        let rewritten = 0
        const failed = []
        for (const id of ids) {
          const entry = findEntry(state, id)
          if (!entry || entry.protectionLevel === 'protected') continue
          const layers = await organizeLayers(entry.title, entry.content)
          if (!layers) {
            failed.push(id)
            continue
          }
          await persist((current) => {
            saveEntry(current, {
              id,
              brief: layers.brief,
              content: layers.detail,
              deep: layers.deep,
              changeType: 'refine',
              note: '整理成人话三层',
              createdBy: 'ai',
              force: true
            })
            return {}
          })
          rewritten += 1
        }
        pushUndo(snapshot)
        return sendJson(res, 200, {
          ok: true,
          rewritten: rewritten,
          failed: failed.length,
          ...serializeState(state),
          stats: stats(),
          undo: undoInfo(),
          storagePath: storageFile
        })
      }
      let writeInput = input
      if (action === 'entry-organize') {
        const organized = await runOrganize(input)
        return sendJson(res, 200, {
          ok: true,
          ...organized,
          ...serializeState(state),
          stats: stats(),
          undo: undoInfo(),
          storagePath: storageFile
        })
      }
      // 面板的「记一条」可以要求入库时顺手整理成人话三层；编辑器里的三层是用户自己填的，原样保存。
      if (action === 'entry-save' && input.organize === true) {
        const text = String(input.content !== undefined ? input.content : input.body || '')
        if (text.trim() && !String(input.brief || '').trim()) {
          const layers = await organizeLayers(input.title, text)
          if (layers) {
            writeInput = Object.assign({}, input, {
              brief: layers.brief,
              content: layers.detail,
              deep: input.deep !== undefined && String(input.deep).trim() ? input.deep : layers.deep
            })
          }
        }
      }
      const undoSnapshot = UNDOABLE_ACTIONS.has(action) ? cloneState() : null
      const result = await persist((current) => applyAction(current, writeInput))
      if (undoSnapshot) {
        undoStack.push({ state: undoSnapshot, action: action, at: isoNow() })
        if (undoStack.length > UNDO_LIMIT) undoStack.splice(0, undoStack.length - UNDO_LIMIT)
      }
      return sendJson(res, 200, { ok: true, ...result, ...serializeState(state), stats: stats(), undo: undoInfo(), storagePath: storageFile })
    } catch (error) {
      const status = Number.isInteger(error && error.status)
        ? error.status
        : Number.isInteger(error && error.statusCode)
          ? error.statusCode
          : 500
      if (status >= 500) console.warn('[design-memory] api failure:', error)
      return sendJson(res, status, {
        ok: false,
        error: { code: (error && error.code) || 'internal-error', message: (error && error.message) || '未知错误' }
      })
    }
  }

  // 注册路由的同时拿到 connection：两者都是 DSH Web 端必备服务，
  // 没有 connection 就没有页面，所以这里按「必定存在」注入；
  // 真遇到缺服务的老宿主，admitRequest 会退回本机 Origin 检查。
  ctx.inject(['webServer', 'connection'], (webCtx) => {
    const connection = webCtx.connection
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PATH,
        handler: (req, res) => handler(req, res, connection)
      }),
      'design-memory: 知微 knowledge api'
    )
  })

  // --- 自动观察 / 分诊台 -----------------------------------------------------
  // 自动观察不再每轮抢跑：会话消息只进缓冲，空闲 / 会话释放 / 手动触发时才批量整理。
  // 产出永远只进收件箱；每日预筛选少量送候选；已生效条目只能生成修改提案。
  const AUTO_OBSERVE_MIN_CHARS = 80
  const AUTO_OBSERVE_MAX_CHARS = 12000
  const AUTO_OBSERVE_MAX_SESSIONS = 12
  const observeSlots = new Map()
  let maintenanceTimer = null

  function localDayKey(value) {
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) return ''
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return y + '-' + m + '-' + d
  }

  function sessionKeyOf(session) {
    const id = session && session.id
    if (id === undefined || id === null) return ''
    return String(id)
  }

  function messageTextOf(content) {
    if (!Array.isArray(content)) return ''
    let out = ''
    for (const block of content) {
      if (block && block.type === 'text' && typeof block.text === 'string') out += block.text
    }
    return out
  }

  function sessionCwdOf(session) {
    try {
      if (workingDirectoryService && typeof workingDirectoryService.get === 'function') {
        const value = workingDirectoryService.get(session)
        if (value && path.isAbsolute(String(value))) return String(value)
      }
    } catch (error) {
      // 宿主没有 workingDirectory 服务时退回 header.cwd
    }
    const header = session && session.header
    if (header && typeof header.cwd === 'string' && path.isAbsolute(header.cwd)) return header.cwd
    return ''
  }

  function rememberSession(session) {
    const key = sessionKeyOf(session)
    if (!key) return
    const cwd = sessionCwdOf(session)
    const project = projectForCwd(state.projects, cwd)
    recentSessions[key] = {
      id: key,
      cwd,
      projectId: project ? project.id : '',
      projectName: project ? project.name : '',
      lastAt: isoNow()
    }
    const keys = Object.keys(recentSessions)
    if (keys.length > 40) {
      keys
        .sort((left, right) => String(recentSessions[left].lastAt || '').localeCompare(String(recentSessions[right].lastAt || '')))
        .slice(0, keys.length - 40)
        .forEach((id) => delete recentSessions[id])
    }
  }

  function recentSessionList() {
    return Object.values(recentSessions)
      .filter((item) => item && item.id)
      .sort((left, right) => String(right.lastAt || '').localeCompare(String(left.lastAt || '')))
      .slice(0, 20)
      .map((item) => ({
        id: item.id,
        cwd: item.cwd || '',
        projectId: item.projectId || '',
        projectName: item.projectName || '',
        lastAt: item.lastAt || '',
        mode: sessionModes[item.id] === 'off' ? 'off' : 'auto'
      }))
  }

  function autoSummary() {
    const entries = state.entries || []
    const today = localDayKey(Date.now())
    const inboxList = entries.filter((entry) => entry.status === 'inbox')
    return {
      inbox: inboxList.length,
      snoozed: inboxList.filter((entry) => entry.intake && entry.intake.snoozeUntil && entry.intake.snoozeUntil > isoNow()).length,
      candidates: entries.filter((entry) => entry.status === 'pending').length,
      todayInbox: inboxList.filter((entry) => localDayKey(entry.createdAt) === today && entry.intake && entry.intake.origin === 'auto').length,
      todayPromoted: entries.filter((entry) => entry.intake && entry.intake.promotedAt && localDayKey(entry.intake.promotedAt) === today).length
    }
  }

  function observeSlotFor(session) {
    const key = sessionKeyOf(session)
    if (!key) return null
    let slot = observeSlots.get(key)
    if (!slot) {
      while (observeSlots.size >= AUTO_OBSERVE_MAX_SESSIONS) {
        const oldest = observeSlots.keys().next()
        if (oldest.done) break
        const victim = observeSlots.get(oldest.value)
        if (victim && victim.timer) clearTimeout(victim.timer)
        observeSlots.delete(oldest.value)
      }
      slot = {
        key,
        lines: [],
        userLines: [],
        assistantLines: [],
        v3Pending: [],
        v3Context: [],
        v3SpaceId: '',
        v3Busy: false,
        v3Timer: null,
        chars: 0,
        lastAt: 0,
        running: false,
        cwd: '',
        projectId: '',
        timer: null
      }
      observeSlots.set(key, slot)
    }
    return slot
  }

  function clearSlotTimer(slot) {
    if (slot && slot.timer) {
      clearTimeout(slot.timer)
      slot.timer = null
    }
  }

  function clearV3Timer(slot) {
    if (slot && slot.v3Timer) {
      clearTimeout(slot.v3Timer)
      slot.v3Timer = null
    }
  }

  function clearSlotBuffer(slot) {
    if (!slot) return
    slot.lines = []
    slot.userLines = []
    slot.assistantLines = []
    slot.chars = 0
  }

  function rememberTurnText(slot, role, text) {
    const clean = cleanText(observationMaterialOf(role, text), 2400)
    if (!clean) return
    slot.lines.push(role + '：' + clean)
    if (role === '用户') slot.userLines.push(clean)
    else slot.assistantLines.push(clean)
    slot.chars += clean.length
    while (slot.lines.length > 1 && slot.chars > AUTO_OBSERVE_MAX_CHARS) {
      const dropped = slot.lines.shift()
      slot.chars -= Math.max(0, dropped.length - 3)
      if (String(dropped).startsWith('用户：')) slot.userLines.shift()
      else slot.assistantLines.shift()
    }
  }

  // 3.1 被动学习走本地确定性通道：保留全部短句与最近上下文，不再要求累计 80 字后才观察。
  function rememberV3Turn(slot, role, text) {
    if (!slot) return
    const raw = cleanText(String(text || '').replace(/\r\n?/g, '\n'), 2400)
    if (!raw) return
    slot.v3Pending = Array.isArray(slot.v3Pending) ? slot.v3Pending : []
    slot.v3Pending.push({ role, text: raw, at: isoNow() })
    if (slot.v3Pending.length > 30) slot.v3Pending = slot.v3Pending.slice(-30)
  }

  function kickV3Turns(slot, delayMs) {
    if (!slot || !v3Enabled || autoPolicy.mode === 'off' || sessionModes[slot.key] === 'off') return
    clearV3Timer(slot)
    const wait = Number.isFinite(delayMs) ? Math.max(0, delayMs) : 3500
    slot.v3Timer = setTimeout(() => {
      slot.v3Timer = null
      void flushV3Turns(slot)
    }, wait)
    if (slot.v3Timer && typeof slot.v3Timer.unref === 'function') slot.v3Timer.unref()
  }

  function resolveV3SlotSpace(runtime, slot) {
    const list = runtime.store.listSpaces()
    const kindAllowed = (sp) => sp && ['project', 'plugin_dev'].includes(sp.kind)
    if (slot.v3SpaceId) {
      const cached = runtime.store.getSpace(slot.v3SpaceId)
      if (kindAllowed(cached)) return cached.id
    }
    for (const candidate of [slot.projectId, ...(slot.spaceCandidates || [])].filter(Boolean)) {
      const byId = runtime.store.getSpace(candidate)
      if (kindAllowed(byId)) return byId.id
    }
    if (slot.key) {
      const binding = runtime.store.getSessionBinding(slot.key)
      if (binding && binding.mode !== 'off') {
        const bound = runtime.store.getSpace(binding.spaceId)
        if (kindAllowed(bound)) return bound.id
      }
    }
    const resolved = runtime.store.resolveSpace({ cwd: slot.cwd || '' })
    if (resolved && kindAllowed(resolved.space)) return resolved.space.id
    return ''
  }

  async function flushV3Turns(slot) {
    if (!slot || slot.v3Busy || !Array.isArray(slot.v3Pending) || !slot.v3Pending.length) return
    if (!v3Enabled || autoPolicy.mode === 'off' || sessionModes[slot.key] === 'off' || !slot.cwd) { slot.v3Pending = []; return }
    slot.v3Busy = true
    const pending = slot.v3Pending.slice()
    const context = (slot.v3Context || []).slice(-4)
    try {
      const runtime = await ensureV3Runtime()
      const spaceId = resolveV3SlotSpace(runtime, slot)
      if (!spaceId) {
        // 未匹配任何项目空间时不写入；不把工作目录内容默认写进 temp 或其他项目。
        slot.v3Pending = []
        return
      }
      slot.v3SpaceId = spaceId
      const turns = context.concat(pending)
      const passive = await runtime.handle({ action: 'v3.passive.extract', spaceId, turns, save: true, projectScoped: true, sessionId: slot.key })
      const work = await runtime.handle({ action: 'v3.work.auto', spaceId, turns, sessionId: slot.key })
      await absorbV3Runtime(runtime)
      slot.v3Pending = slot.v3Pending.slice(pending.length)
      slot.v3Context = turns.slice(-6)
      if ((passive && ((passive.saved || []).length || (passive.merged || []).length || (passive.updated || []).length || passive.skippedPrivate)) || (work && work.action !== 'none')) {
        console.log('[design-memory] 被动学习：' + ((passive.saved || []).length + (passive.merged || []).length) + ' 条知识，工作状态 ' + (work.action || 'none'))
      }
    } catch (error) {
      console.warn('[design-memory] 3.1 被动学习暂存失败，保留待重试：', error && error.message)
      // 失败不清空待处理轮次；退避后重试，避免静默丢短句。
      v3RetrySlots.set(slot.key, { slot, at: Date.now() + 15000 })
    } finally {
      slot.v3Busy = false
      if (slot.v3Pending && slot.v3Pending.length && !v3RetrySlots.has(slot.key)) kickV3Turns(slot, 1200)
      void saveObservationQueue()
    }
  }

  const v3RetrySlots = new Map()
  const v3RetryTimer = setInterval(() => {
    if (!v3RetrySlots.size) return
    const now = Date.now()
    for (const [key, item] of v3RetrySlots) {
      if (item.at > now) continue
      v3RetrySlots.delete(key)
      void flushV3Turns(item.slot)
    }
  }, 5000)
  if (v3RetryTimer && typeof v3RetryTimer.unref === 'function') v3RetryTimer.unref()

  // 自动观察只吃「像结论的正文」：助手回复里的章节标题、条目符号、表格、代码和
  // 工作日志（提交 / 推送 / 快照 / 测试数字）都不是记忆素材。少了这道过滤，
  // 待整理里就会出现「三、旧记忆怎么处理」这种标题当记忆的候选。
  const OBSERVE_HEADING = /^(?:#{1,6}\s|[一二三四五六七八九十]+[、.]|第[一二三四五六七八九十]+[步部分节]|\|)/
  const OBSERVE_MARKUP = /^(?:[-*+•]\s|>\s|```)/
  const OBSERVE_BOLD_ONLY = /^\*\*[^*]{0,100}\*\*[:：]?$/
  const OBSERVE_WORKLOG = /(这次带上去|已推送|推送完成|快照|备份|回滚|分支|仓库|克隆|提交|commit|git |npm |node --check|SUMMARY|测试数字|冒烟|用例|\.mjs\b|\.js\b|zw-|settings\.|console\.)/
  const OBSERVE_REQUEST = /^(?:帮我|你帮我|麻烦|请|看看|改改|要不要|是不是|为什么|怎么|如何|能否|可以吗|继续|再来|就按|先这样|好吧|好的)/

  function observationMaterialOf(role, text) {
    const raw = String(text || '').replace(/\r\n/g, '\n')
    if (!raw) return ''
    const kept = []
    for (const block of raw.split(/\n\s*\n/)) {
      const line = block.replace(/\s+/g, ' ').trim()
      if (line.length < 24) continue
      if (OBSERVE_HEADING.test(line)) continue
      if (OBSERVE_MARKUP.test(line)) continue
      if (OBSERVE_BOLD_ONLY.test(line)) continue
      if (line.indexOf('|') >= 0) continue
      if (OBSERVE_WORKLOG.test(line)) continue
      if (role === '用户') {
        if (/[？?]$/.test(line)) continue
        if (line.length < 40 && OBSERVE_REQUEST.test(line)) continue
      }
      if ((line.match(/[\u4e00-\u9fff]/g) || []).length < 8) continue
      kept.push(line)
    }
    return kept.join('\n')
  }

  async function saveObservationQueue() {
    try {
      await mkdir(storageDir, { recursive: true })
      const slots = []
      for (const slot of observeSlots.values()) {
        if (!slot || !slot.lines.length) continue
        slots.push({
          key: slot.key,
          lines: slot.lines,
          userLines: slot.userLines,
          assistantLines: slot.assistantLines,
          v3Pending: slot.v3Pending || [],
          v3Context: slot.v3Context || [],
          v3SpaceId: slot.v3SpaceId || '',
          chars: slot.chars,
          lastAt: slot.lastAt,
          cwd: slot.cwd,
          projectId: slot.projectId
        })
      }
      await writeFile(observationQueueFile, JSON.stringify({ version: 1, slots }, null, 2), 'utf8')
    } catch (error) {
      // 缓冲持久化失败不影响主流程
    }
  }

  function scheduleSessionFlush(slot, delayMs) {
    if (!slot) return
    clearSlotTimer(slot)
    const wait = Number.isFinite(delayMs) ? Math.max(0, delayMs) : autoPolicy.idleMinutes * 60 * 1000
    slot.timer = setTimeout(() => {
      slot.timer = null
      void flushSession(slot)
    }, wait)
    if (slot.timer && typeof slot.timer.unref === 'function') slot.timer.unref()
  }

  function canObserveSlot(slot) {
    if (!slot) return false
    if (autoPolicy.mode === 'off') return false
    if (sessionModes[slot.key] === 'off') return false
    if (!slot.cwd) return false
    const project = projectForCwd(state.projects, slot.cwd)
    if (!project) return false
    slot.projectId = project.id
    return true
  }

  const CONDENSE_SYSTEM = [
    '你是游戏策划知识库的编辑。把用户给的记忆原文改写成一条能独立读懂的结论。',
    '要求：',
    '1. 先结论后依据：第一句说清定了什么，后面补条件、数字或例外。',
    '2. 只保留会改变决策的信息：具体数字、阈值、范围、优先级、责任归属、例外情况。',
    '3. 删掉过程叙述、寒暄、工具日志、时间指代（这一轮 / 刚才 / 上面）、第一人称和「我建议」这类口气。',
    '4. 不要复述原文，也不要照抄句子；用短句或条目，最多 4 句或 4 条要点。',
    '5. 不超过 240 字；没有信息量的句子直接删掉。',
    '只输出改写后的正文，不要标题、不要解释、不要代码块。'
  ].join('\n')

  function cleanMemoryProse(raw) {
    let text = String(raw || '').replace(/\r\n/g, '\n').trim()
    if (!text) return ''
    text = text.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```\s*$/, '').trim()
    text = text.replace(/^(?:正文|改写后?的?正文|记忆正文)\s*[:：]\s*/, '')
    text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    if (text.length < 12) return ''
    return text.length > 600 ? text.slice(0, 600).trim() : text
  }

  async function rewriteMemoryText(title, text) {
    const raw = await askModel(
      CONDENSE_SYSTEM,
      '标题：' + cleanLine(title, LIMITS.title) + '\n原文：\n' + cleanText(text, 4000),
      600
    )
    if (looksLikeReasoning(raw)) return ''
    return cleanMemoryProse(raw)
  }

  const TRIAGE_SYSTEM = [
    '你在维护一个游戏策划的长期记忆库。给你「库里已有的记忆索引」和「一段刚空下来的会话记录」，做一次批量分诊。',
    '',
    '只输出 JSON 数组，不要解释，不要代码块围栏；最多 3 个对象。没有值得留的就输出 []。每个对象字段：',
    '{"action":"create|merge|skip","targetId":"要合并/更新的记忆 id（merge 时必填）","type":"decision|rule|assumption|question|proposal|reference|metric|retro|process|habit|convention|context|task","title":"一句话标题","brief":"一句话结论，不超过60字","content":"压缩后的正文，2-4句或4条要点，保留数字与条件，不超过240字","deep":"最深一层：什么时候用、为什么、怎么执行、有哪些坑；没有就留空","basis":"user-stated|assistant-derived","kind":"durable|ephemeral|process","evidenceQuote":"从对应发言里逐字摘录的一句原文","confidence":0.6,"reason":"为什么这样分诊","suggestedAction":"keep|merge|drop","suggestionReason":"一句给用户看的建议理由"}',
    '',
    '判断标准：',
    '- skip：寒暄、过程汇报、工具日志、只在这一轮成立的临时状态、索引里已经表达过的内容。没有把握就不输出。',
    '- merge：这段会话补充、修正了已有记忆，或与已有条目是同一件事；targetId 必须取自索引。',
    '- create：出现了新的稳定结论（决策、规则、数值口径、流程约定、可复用假设），索引里没有对应的。',
    '- basis：用户明确说定/确认/要求记住 → user-stated；只是助手推导、总结或建议 → assistant-derived。',
    '- kind：可长期复用 → durable；有时间窗、会过期 → ephemeral；工作流水/验收过程 → process（一律不记）。',
    '- evidenceQuote 必须逐字来自对应角色：user-stated 必须摘用户原话，assistant-derived 必须摘助手原话。找不到原文就不要输出这一项。',
    '- suggestedAction 是给用户的建议，不是替用户决定。',
    '',
    'content 是给未来的自己看的结论，不是聊天摘抄：先结论后依据，删掉「这一轮」「刚才」「上面」这类指代，不要复述原话。'
  ].join('\n')

  function memoryIndexForTriage(current) {
    const rows = (current.entries || [])
      .filter((entry) => ['active', 'pending', 'inbox', 'review', 'protected'].includes(entry.status))
      .slice(0, 80)
    if (!rows.length) return '（空库）'
    return rows.map((entry) => '- ' + entry.id + ' [' + entry.status + '] ' + entry.title).join('\n')
  }

  function extractLooseJson(raw) {
    const text = String(raw || '').trim()
    if (!text) return null
    try {
      const direct = JSON.parse(text)
      if (direct && typeof direct === 'object') return direct
    } catch (error) {
      // 继续从文本里找 JSON
    }
    for (let i = 0; i < text.length; i += 1) {
      const startChar = text[i]
      if (startChar !== '[' && startChar !== '{') continue
      let depth = 0
      let inString = false
      let escaped = false
      for (let j = i; j < text.length; j += 1) {
        const ch = text[j]
        if (inString) {
          if (escaped) escaped = false
          else if (ch === '\\') escaped = true
          else if (ch === '"') inString = false
          continue
        }
        if (ch === '"') {
          inString = true
          continue
        }
        if (ch === '[' || ch === '{') depth += 1
        else if (ch === ']' || ch === '}') {
          depth -= 1
          if (depth === 0) {
            try {
              const parsed = JSON.parse(text.slice(i, j + 1))
              if (parsed && typeof parsed === 'object') return parsed
            } catch (error) {
              // 继续试下一个起点
            }
            break
          }
        }
      }
    }
    return null
  }

  function parseBatchAnswer(raw) {
    const parsed = extractLooseJson(raw)
    if (!parsed) return null
    let list = []
    if (Array.isArray(parsed)) list = parsed
    else if (Array.isArray(parsed.items)) list = parsed.items
    else if (typeof parsed.action === 'string') list = [parsed]
    else return null
    const out = []
    for (const item of list.slice(0, 3)) {
      if (!item || typeof item !== 'object') continue
      const action = String(item.action || '').trim().toLowerCase()
      if (action === 'skip') continue
      if (action !== 'create' && action !== 'merge' && action !== 'update') continue
      const content = cleanMemoryProse(item.content) || cleanText(item.content, 600)
      if (!content) continue
      const basis = item.basis === 'user-stated' ? 'user-stated' : item.basis === 'assistant-derived' ? 'assistant-derived' : 'unknown'
      const kind = INTAKE_KINDS.includes(item.kind) ? item.kind : 'durable'
      out.push({
        action: action === 'update' ? 'merge' : action,
        targetId: cleanLine(item.targetId, 64),
        title: cleanLine(item.title, LIMITS.title),
        type: normalizeType(item.type),
        content,
        brief: cleanLine(item.brief, BRIEF_LIMIT),
        deep: cleanText(item.deep, LIMITS.deep),
        basis,
        kind,
        evidenceQuote: cleanText(item.evidenceQuote || item.quote, 600),
        confidence: clamp01(item.confidence, 0.6),
        reason: cleanText(item.reason, 240),
        suggestedAction: INTAKE_ACTIONS.includes(item.suggestedAction) ? item.suggestedAction : '',
        suggestionReason: cleanText(item.suggestionReason, 240)
      })
    }
    return out
  }

  async function judgeSessionBatch(batch) {
    if (!modelRoute.enabled || !modelRoute.provider || !modelRoute.model) return null
    const material = cleanText(batch.lines.join('\n'), 5000)
    if (!material) return null
    const answer = await askModel(
      TRIAGE_SYSTEM,
      '【已有记忆索引】\n' + memoryIndexForTriage(state) + '\n\n【这段会话】\n' + material,
      1500
    )
    return parseBatchAnswer(answer)
  }

  function bigramBag(value) {
    const text = String(value || '').toLowerCase().replace(/[\s，。；：、（）()「」“”"'·\-—_/*`]/g, '')
    const bag = new Set()
    for (let index = 0; index + 1 < text.length; index += 1) bag.add(text.slice(index, index + 2))
    return bag
  }

  function jaccardOf(left, right) {
    if (!left.size || !right.size) return 0
    let shared = 0
    for (const item of left) if (right.has(item)) shared += 1
    return shared / (left.size + right.size - shared)
  }

  function similarEntryFor(current, decision) {
    const title = String(decision.title || '')
    if (title.trim().length < 4) return null
    const bag = bigramBag(title)
    let best = null
    let bestScore = 0
    for (const entry of current.entries) {
      if (entry.status === 'archived' || entry.status === 'deprecated') continue
      const score = jaccardOf(bag, bigramBag(entry.title))
      if (score > bestScore) {
        bestScore = score
        best = entry
      }
    }
    return bestScore >= 0.4 ? best : null
  }

  function compactEvidence(value) {
    return String(value || '').replace(/\s+/g, '').trim()
  }

  function quoteMatches(quote, lines) {
    const needle = compactEvidence(quote)
    if (needle.length < 6) return false
    return compactEvidence((lines || []).join('\n')).includes(needle)
  }

  function evidenceQuoteOkay(item, batch) {
    if (!item.evidenceQuote) return false
    if (item.basis === 'user-stated') return quoteMatches(item.evidenceQuote, batch.userLines)
    if (item.basis === 'assistant-derived') return quoteMatches(item.evidenceQuote, batch.assistantLines)
    return quoteMatches(item.evidenceQuote, batch.userLines) || quoteMatches(item.evidenceQuote, batch.assistantLines)
  }

  function addInboxEvidence(entry, item, conversationId, now) {
    if (!entry.intake) entry.intake = normalizeIntake({}, entry.status, now)
    if (!entry.intake.sessionIds.includes(conversationId)) {
      entry.intake.sessionIds.push(conversationId)
      entry.intake.hits = (entry.intake.hits || 0) + 1
    }
    addEvidence(entry, {
      content: item.evidenceQuote || item.reason || item.content,
      sourceConversation: conversationId,
      evidenceType: item.basis === 'user-stated' ? 'statement' : 'inference',
      confidence: item.confidence
    })
  }

  function triageInboxCreate(current, item, slot, conversationId, now) {
    const projectIds = new Set(current.projects.map((project) => project.id))
    const seed = suggestEntry({ text: item.content, title: item.title, projectId: slot.projectId }, current)
    const intake = normalizeIntake(
      {
        origin: 'auto',
        basis: item.basis,
        kind: item.kind,
        sessionId: conversationId,
        cwd: slot.cwd,
        evidenceQuote: item.evidenceQuote,
        hits: 1,
        sessionIds: [conversationId],
        suggestedAction: item.suggestedAction || (item.kind === 'ephemeral' ? 'drop' : 'keep'),
        suggestionReason:
          item.suggestionReason ||
          item.reason ||
          (item.basis === 'user-stated' ? '用户明确说定的结论' : '助手推导，先留在收件箱'),
        promotedAt: ''
      },
      'inbox',
      now
    )
    const entry = normalizeEntry(
      {
        title: item.title || seed.title,
        content: item.content,
        brief: item.brief || deriveBrief(item.content, item.title || seed.title),
        deep: item.deep || '',
        type: ENTRY_TYPES.includes(item.type) ? item.type : seed.type,
        domains: seed.domains,
        tags: seed.tags,
        status: 'inbox',
        scope: 'project',
        projectId: slot.projectId,
        source: { kind: 'ai', label: '自动观察：' + conversationId },
        confidence: item.confidence,
        importance: 0.5,
        protectionLevel: 'normal',
        expiresAt: new Date(Date.parse(now) + autoPolicy.inboxTtlDays * 24 * 60 * 60 * 1000).toISOString(),
        intake,
        evidence: [
          {
            content: item.evidenceQuote || item.reason || item.content,
            sourceConversation: conversationId,
            evidenceType: item.basis === 'user-stated' ? 'statement' : 'inference',
            confidence: item.confidence
          }
        ]
      },
      projectIds,
      now
    )
    entry.createdAt = now
    entry.updatedAt = now
    entry.sourceConversation = conversationId
    entry.history.unshift({ at: now, note: '自动观察：进入收件箱（' + (item.basis === 'user-stated' ? '用户原话' : '助手推导') + '）' })
    current.entries.unshift(entry)
    return { kind: 'created', title: entry.title }
  }

  function applyBatchItem(current, item, slot, conversationId, now) {
    if (item.kind === 'process') return { kind: 'skipped', title: item.title, reason: '过程流水不记' }
    if (item.targetId) {
      const target = findEntry(current, item.targetId)
      if (target) {
        if (target.status === 'active') {
          if (item.basis !== 'user-stated') return { kind: 'skipped', title: target.title, reason: '助手推导不能修改已生效记忆' }
          if (item.content && item.content !== target.content) {
            const proposal = createProposal(current, target, {
              content: item.content,
              title: item.title || target.title,
              changeType: 'refine',
              reason: '自动观察建议更新：' + (item.reason || item.suggestionReason || '出现新口径'),
              confidence: item.confidence
            })
            return proposal
              ? { kind: 'proposed', title: target.title }
              : { kind: 'skipped', title: target.title, reason: '没有新内容' }
          }
          addInboxEvidence(target, item, conversationId, now)
          touchEntry(target, '自动观察：补充了一条证据（已生效正文没改）')
          return { kind: 'merged', title: target.title }
        }
        if (target.status === 'inbox' || target.status === 'pending' || target.status === 'review') {
          addInboxEvidence(target, item, conversationId, now)
          if ((target.status === 'inbox' || target.status === 'pending') && item.basis === 'user-stated' && item.content !== target.content) {
            target.content = item.content
            if (item.brief) target.brief = item.brief
            if (item.deep) target.deep = item.deep
          }
          touchEntry(target, '自动观察：和已有条目是同一件事，补证据' + ((target.status === 'inbox' || target.status === 'pending') && item.basis === 'user-stated' ? '并更新正文' : ''))
          return { kind: 'merged', title: target.title }
        }
        return { kind: 'skipped', title: target.title, reason: '目标状态不可自动更新' }
      }
    }
    const similar = similarEntryFor(current, item)
    if (similar) {
      if (similar.status === 'active') {
        if (item.basis !== 'user-stated') return { kind: 'skipped', title: similar.title, reason: '助手推导不能修改已生效记忆' }
        if (item.content && item.content !== similar.content) {
          const proposal = createProposal(current, similar, {
            content: item.content,
            title: item.title || similar.title,
            changeType: 'refine',
            reason: '自动观察发现相似结论：' + (item.reason || item.suggestionReason || '出现补充口径'),
            confidence: item.confidence
          })
          return proposal ? { kind: 'proposed', title: similar.title } : { kind: 'skipped', title: similar.title, reason: '没有新内容' }
        }
      } else if (similar.status === 'inbox' || similar.status === 'pending' || similar.status === 'review') {
        addInboxEvidence(similar, item, conversationId, now)
        touchEntry(similar, '自动观察：合并到已有条目，只补证据')
        return { kind: 'merged', title: similar.title }
      }
      return { kind: 'skipped', title: similar.title, reason: '相似条目状态不可自动更新' }
    }
    return triageInboxCreate(current, item, slot, conversationId, now)
  }

  async function flushSession(slot) {
    if (!slot || slot.running) return null
    clearSlotTimer(slot)
    if (!canObserveSlot(slot)) {
      clearSlotBuffer(slot)
      return null
    }
    // v3 已启用时，短句、决策与工作断点由本地被动学习通道处理，不再重复调用旧版批量模型分诊。
    if (v3Enabled) {
      if (slot.v3Pending && slot.v3Pending.length) void flushV3Turns(slot)
      clearSlotBuffer(slot)
      slot.lastAt = Date.now()
      await saveObservationQueue()
      return null
    }
    if (slot.chars < AUTO_OBSERVE_MIN_CHARS) {
      clearSlotBuffer(slot)
      await saveObservationQueue()
      return null
    }
    const today = localDayKey(Date.now())
    const todayInbox = state.entries.filter(
      (entry) => entry.status === 'inbox' && entry.intake && entry.intake.origin === 'auto' && localDayKey(entry.createdAt) === today
    ).length
    if (todayInbox >= autoPolicy.dailyInboxMax) {
      console.log('[design-memory] 自动观察：今日收件箱已达上限 ' + autoPolicy.dailyInboxMax + '，本次跳过')
      clearSlotBuffer(slot)
      await saveObservationQueue()
      return null
    }
    const batch = {
      lines: slot.lines.slice(),
      userLines: slot.userLines.slice(),
      assistantLines: slot.assistantLines.slice()
    }
    clearSlotBuffer(slot)
    slot.running = true
    slot.lastAt = Date.now()
    await saveObservationQueue()
    const conversationId = 'dsh:' + slot.key
    try {
      const decisions = await judgeSessionBatch(batch)
      if (!Array.isArray(decisions) || !decisions.length) {
        console.log('[design-memory] 自动观察：这段会话没有值得进收件箱的内容')
        return { created: 0, merged: 0, proposed: 0, skipped: 0 }
      }
      const limited = decisions.slice(0, autoPolicy.perSessionMax)
      const outcome = await persist((current) => {
        const now = isoNow()
        const counts = { created: 0, merged: 0, proposed: 0, skipped: 0 }
        for (const item of limited) {
          if (!evidenceQuoteOkay(item, batch)) {
            counts.skipped += 1
            console.log('[design-memory] 自动观察：跳过「' + (item.title || '未命名') + '」（证据对不上原文）')
            continue
          }
          const result = applyBatchItem(current, item, slot, conversationId, now)
          counts[result.kind] = (counts[result.kind] || 0) + 1
          if (result.kind === 'created' || result.kind === 'proposed') {
            console.log('[design-memory] 自动观察：' + (result.kind === 'created' ? '新建收件箱条目' : '生成修改提案') + '「' + result.title + '」')
          }
        }
        return counts
      })
      return outcome
    } catch (error) {
      console.warn('[design-memory] 自动观察失败：', error && error.message)
      return null
    } finally {
      slot.running = false
      if (slot.lines.length) scheduleSessionFlush(slot)
      await saveObservationQueue()
    }
  }

  async function flushAllSessions() {
    const totals = { sessions: 0, created: 0, merged: 0, proposed: 0, skipped: 0 }
    for (const slot of observeSlots.values()) {
      if (!slot || slot.running || !slot.lines.length) continue
      clearSlotTimer(slot)
      const result = await flushSession(slot)
      if (result) {
        totals.sessions += 1
        for (const key of ['created', 'merged', 'proposed', 'skipped']) totals[key] += result[key] || 0
      }
    }
    await saveObservationQueue()
    return totals
  }

  function scoreInboxEntry(entry) {
    let score = entry.intake && entry.intake.basis === 'user-stated' ? 5 : 0
    score += Math.min(6, (entry.intake && entry.intake.hits) || 1) * 2
    if (entry.intake && entry.intake.evidenceQuote) score += 1
    if (['convention', 'rule', 'decision', 'process'].includes(entry.type)) score += 2
    if (/[0-9]/.test(entry.content || '')) score += 1
    if (entry.pinned) score += 3
    return score
  }

  function promoteInboxCandidates(current, now) {
    const today = localDayKey(now)
    const already = current.entries.filter(
      (entry) => entry.intake && entry.intake.promotedAt && localDayKey(entry.intake.promotedAt) === today
    ).length
    let remaining = Math.max(0, autoPolicy.dailyCandidateMax - already)
    if (!remaining) return []
    const promoted = []
    const eligible = current.entries
      .filter((entry) => {
        if (entry.status !== 'inbox') return false
        if (!entry.intake || entry.intake.basis !== 'user-stated' || entry.intake.kind === 'ephemeral') return false
        if (entry.intake.origin !== 'auto') return false
        if (entry.intake.suggestedAction === 'drop') return false
        if (entry.intake.suggestedAction === 'merge') return false
        if (entry.intake.snoozeUntil && entry.intake.snoozeUntil > now) return false
        if (entry.expiresAt && entry.expiresAt <= now) return false
        return true
      })
      .sort((left, right) => scoreInboxEntry(right) - scoreInboxEntry(left) || String(left.createdAt).localeCompare(String(right.createdAt)))
    for (const entry of eligible) {
      if (remaining <= 0) break
      entry.status = 'pending'
      entry.expiresAt = new Date(Date.parse(now) + autoPolicy.candidateTtlDays * 24 * 60 * 60 * 1000).toISOString()
      entry.intake.promotedAt = now
      if (!entry.intake.suggestedAction) entry.intake.suggestedAction = 'keep'
      if (!entry.intake.suggestionReason) entry.intake.suggestionReason = '用户明确说定，值得你确认'
      touchEntry(entry, '每日预筛：从收件箱转为候选')
      autoRelate(current, entry, { limit: 2 })
      promoted.push({ id: entry.id, title: entry.title, suggestedAction: entry.intake.suggestedAction })
      remaining -= 1
    }
    return promoted
  }

  function sweepExpired(current, now) {
    let archived = 0
    for (const entry of current.entries) {
      if (entry.pinned || entry.protectionLevel !== 'normal') continue
      if (!entry.expiresAt || entry.expiresAt > now) continue
      let reason = ''
      if (entry.status === 'inbox') reason = 'inbox-expired'
      else if (entry.status === 'pending' && entry.intake && (entry.intake.origin === 'auto' || entry.intake.promotedAt)) reason = 'candidate-expired'
      if (!reason) continue
      entry.status = 'archived'
      if (entry.intake) entry.intake.archiveReason = reason
      touchEntry(entry, reason === 'inbox-expired' ? '收件箱到期：自动热归档（可恢复）' : '候选到期：自动热归档（可恢复）')
      archived += 1
    }
    return archived
  }

  async function runDailyMaintenance(force, promote) {
    const today = localDayKey(Date.now())
    if (!force && lastMaintenanceDate === today) {
      return { skipped: true, date: today, promoted: [], archived: 0 }
    }
    const result = await persist((current) => {
      const now = isoNow()
      const archived = sweepExpired(current, now)
      const promoted = promote ? promoteInboxCandidates(current, now) : []
      return { promoted, archived }
    })
    lastMaintenanceDate = today
    await writeConfig()
    if (result.promoted.length || result.archived) {
      console.log('[design-memory] 每日维护：预筛 ' + result.promoted.length + ' 条候选，自动热归档 ' + result.archived + ' 条')
    }
    return { skipped: false, date: today, promoted: result.promoted, archived: result.archived }
  }

  function startMaintenanceTimers() {
    const run = () => {
      ready.then(() => runDailyMaintenance(false, true)).catch(() => {})
    }
    const first = setTimeout(run, 60 * 1000)
    if (first && typeof first.unref === 'function') first.unref()
    maintenanceTimer = setInterval(run, 30 * 60 * 1000)
    if (maintenanceTimer && typeof maintenanceTimer.unref === 'function') maintenanceTimer.unref()
  }

  async function restoreObservationQueue() {
    try {
      if (!existsSync(observationQueueFile)) return
      const parsed = JSON.parse(await readFile(observationQueueFile, 'utf8'))
      const saved = Array.isArray(parsed && parsed.slots) ? parsed.slots : []
      for (const item of saved.slice(0, AUTO_OBSERVE_MAX_SESSIONS)) {
        if (!item || !item.key || !Array.isArray(item.lines) || !item.lines.length) continue
        if (autoPolicy.mode === 'off' || sessionModes[item.key] === 'off') continue
        const project = projectForCwd(state.projects, item.cwd)
        if (!project && !(v3Enabled && item.cwd)) continue
        const slot = observeSlotFor({ id: item.key })
        slot.lines = item.lines.map((line) => String(line)).slice(-40)
        slot.userLines = Array.isArray(item.userLines) ? item.userLines.map((line) => String(line)) : []
        slot.assistantLines = Array.isArray(item.assistantLines) ? item.assistantLines.map((line) => String(line)) : []
        slot.chars = slot.lines.reduce((sum, line) => sum + Math.max(0, line.length - 3), 0)
        slot.lastAt = Number(item.lastAt) || Date.now()
        slot.cwd = item.cwd || ''
        slot.projectId = project ? project.id : ''
        slot.v3Pending = Array.isArray(item.v3Pending) ? item.v3Pending.slice(-30) : []
        slot.v3Context = Array.isArray(item.v3Context) ? item.v3Context.slice(-6) : []
        slot.v3SpaceId = item.v3SpaceId || ''
        const remaining = slot.lastAt + autoPolicy.idleMinutes * 60 * 1000 - Date.now()
        if (project) scheduleSessionFlush(slot, remaining)
        if (v3Enabled && slot.v3Pending.length) kickV3Turns(slot, 2500)
      }
    } catch (error) {
      // 缓冲文件损坏时清掉它，别让启动失败
      try {
        await writeFile(observationQueueFile, JSON.stringify({ version: 1, slots: [] }, null, 2), 'utf8')
      } catch (writeError) {
        // ignore
      }
    }
  }

  // 宿主契约万一没有 session 事件（老版本或测试替身），少一条兜底也不该连累其它能力。
  try {
    if (typeof ctx.on === 'function') {
      ctx.on('session/event', (session, event) => {
        if (!event || typeof event.type !== 'string') return
        const type = event.type
        if (type !== 'user/message' && type !== 'assistant/message' && type !== 'turn/end') return
        const key = sessionKeyOf(session)
        if (!key) return
        rememberSession(session)
        const slot = observeSlotFor(session)
        if (!slot) return
        slot.cwd = sessionCwdOf(session) || slot.cwd
        const allowed = canObserveSlot(slot)
        const v3Allowed = v3Enabled && autoPolicy.mode !== 'off' && sessionModes[slot.key] !== 'off' && Boolean(slot.cwd)
        if (!allowed && !v3Allowed) {
          clearSlotTimer(slot)
          clearV3Timer(slot)
          clearSlotBuffer(slot)
          slot.v3Pending = []
          slot.v3Context = []
          return
        }
        if (!allowed) {
          clearSlotTimer(slot)
          clearSlotBuffer(slot)
        }
        if (type === 'turn/end') {
          if (allowed && slot.lines.length) {
            slot.lastAt = Date.now()
            scheduleSessionFlush(slot)
            void saveObservationQueue()
          }
          if (v3Allowed && slot.v3Pending.length) kickV3Turns(slot)
          return
        }
        const data = event.data || {}
        if (type === 'user/message') {
          // 只收人打的字：agent.inject 注入的上下文（文件变更、技能内容、定时任务）不是用户意图。
          const source = data.source || {}
          if (source.kind !== 'user') return
          const text = messageTextOf(data.content)
          if (allowed) rememberTurnText(slot, '用户', text)
          if (v3Allowed) { rememberV3Turn(slot, 'user', text); kickV3Turns(slot) }
          void saveObservationQueue()
          return
        }
        const message = data.message
        if (!message || message.role !== 'assistant') return
        const assistantText = messageTextOf(message.content)
        if (allowed) rememberTurnText(slot, '助手', assistantText)
        if (v3Allowed) rememberV3Turn(slot, 'assistant', assistantText)
        void saveObservationQueue()
      })
      ctx.on('session/disposed', (session) => {
        const key = sessionKeyOf(session)
        if (!key) return
        const slot = observeSlots.get(key)
        observeSlots.delete(key)
        if (slot) {
          clearSlotTimer(slot)
          clearV3Timer(slot)
          if (slot.v3Pending && slot.v3Pending.length) void flushV3Turns(slot)
          if (slot.lines.length) void flushSession(slot)
        }
        void saveObservationQueue()
      })
    }
  } catch (error) {
    console.warn('[design-memory] 自动观察没有挂上：', error && error.message)
  }

  ready.then(() => {
    return restoreObservationQueue().then(() => {
      startMaintenanceTimers()
      return runDailyMaintenance(false, true)
    })
  }).catch(() => {})

  // 静态提示：告诉模型「知微」存在，以及什么时候必须召回、什么时候该沉淀。
  // 真实调用仍然通过 design_memory_recall / design_memory_observe 工具完成，
  // 不伪造自动注入，也不在用户不知情时改库。
  // 规则写死在 section 里（稳定、进前缀缓存）；库里有什么由 context 每轮刷新。
  // 宿主契约万一变了（没有 systemPrompt 服务，或签名不同），只该少一段提示，
  // 不能连累工具与 HTTP 路由注册 —— 所以整体包一层 try/catch。
  try {
    ctx.inject(['systemPrompt'], (promptCtx) => {
      const prompt = promptCtx && promptCtx.systemPrompt
      if (!prompt || typeof prompt.section !== "function") return
      prompt.section({
      name: 'design-memory:zhiwei',
      order: 700,
      text: [
        '你有一个长期记忆库「知微」（工具：design_memory_recall / design_memory_observe / design_memory_search / design_memory_write / design_memory_suggest / design_memory_analyze）。',
        '',
        '必须先召回的情形（命中任一条就查，别靠猜）：',
        '1. 本条消息或你要做的事，命中下面「记忆索引」里任一条的标题、对象或领域；',
        '2. 要写交付物（md / xlsx / 方案 / 拆解稿 / 配置表）之前；',
        '3. 你的结论与已召回内容冲突，或要改一条已生效的约定；',
        '4. 换系统、换文件，或任务目标变了。',
        '召回时 task 填用户原话；同会话任务没变可复用上次结果。',
        '以下不必查：纯读取事实、纯格式转换、与历史口径无关的代码实现。',
        '',
        '取回之后：保护级别为「固有约定」的必须遵守，除非用户明确要求改变；',
        '历史方案与已废弃记忆不能当现行规则。',
        '',
        '沉淀：一段讨论、评审、排期或排查有了稳定结论，用 design_memory_observe 存结论，',
        '不存聊天记录。不代用户确认新约定；没有依据不改固有约定，拿不准交给用户判断。'
        ].join('\n')
      })
      // 动态事实：索引卡只描述当前库，不写规则。宿主每轮重读 text，
      // 所以写库后下一轮自然跟着变，不需要重载插件。
      if (typeof prompt.context !== 'function') return
      prompt.context({
        name: 'design-memory:index',
        // 数字 order 不依赖宿主枚举表：context() 只校验 order 是不是有限数。
        order: 900,
        text: () => memoryIndexCard()
      })
    })
  } catch (error) {
    console.warn('[design-memory] system prompt section skipped:', error && error.message)
  }
}
