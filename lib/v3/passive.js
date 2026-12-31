// 知微 3.1：被动学习。短句不按字数判断，按决策语义、上下文指代、用户原话证据与隐私边界判断。
// 探索/讨论/原型只进入工作上下文，不得直接固化成长期设计规则。
import { createHash } from 'node:crypto'

const GREETING = /^(?:你好|您好|嗨|hi|hello|谢谢|谢了|好的|嗯+|ok|好的谢谢)[\s，。.!！?？]*$/i
const NOISE = /(?:已交付|已完成|已推送|提交[了]?|构建成功|测试通过|运行日志|报错如下|执行流水|本轮完成)/
const WORKING_STATES = new Set(['exploring', 'discussion', 'prototype', 'temporary'])
export const DECISION_STATES = ['exploring', 'discussion', 'prototype', 'confirmed', 'rejected', 'temporary']

function clean(text) {
  return String(text || '').replace(/\s+/g, ' ').trim()
}

function rawSentences(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/(?<=[。！？!?；;])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function splitSentences(text) {
  return rawSentences(text).filter((s) => s.length >= 2 && s.length <= 600)
}

function shortQuote(text, max = 140) {
  const s = clean(text)
  return s.length > max ? s.slice(0, max) + '…' : s
}

function assistantFromQuotes(quotes) {
  const list = Array.isArray(quotes) ? quotes : []
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i]
    if (item && item.role === 'assistant' && clean(item.quote || item.text)) return clean(item.quote || item.text)
  }
  return ''
}

function contextAssistant(context = []) {
  const list = Array.isArray(context) ? context : []
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i]
    if (item && item.role === 'assistant' && clean(item.text)) return clean(item.text)
  }
  return ''
}

function idFor(parts) {
  return 'pas_' + createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16)
}

const CN_DIGIT = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十']

function ordinalOfText(text) {
  const m = String(text || '').match(/第\s*([一二两三四五六七八九十0-9]{1,2})\s*(?:版|种|个|项|套)?/)
  if (!m) return 0
  return CN_DIGIT[m[1]] || Number(m[1]) || 0
}

function hasVersionReference(text, n) {
  const t = String(text || '')
  if (!t) return false
  const cn = CN_NUM[n] || ''
  const pattern = new RegExp('第\\s*(?:' + (cn ? cn + '|' : '') + n + ')\\s*(?:版|种|个|项|套)?')
  if (pattern.test(t)) return true
  return /方案|版本|选项|备选/.test(t) && t.length >= 8
}

function optionFromContext(context, n) {
  const t = String(context || '')
  if (!t || !n) return ''
  const cn = CN_NUM[n] || ''
  const re = new RegExp('第\\s*(?:' + (cn ? cn + '|' : '') + n + ')\\s*(?:版|种|个|项|套)[^，。；;\\n]*')
  const m = t.match(re)
  return m ? clean(m[0]) : ''
}

function isGenericReference(value) {
  const s = String(value || '').replace(/[。！!？?，,\s]/g, '')
  return !s || /^(?:这个|那个|它|此|该|此方案|该方案|这个方案|那个方案|之前那个|之前的|之前的方案|旧方案|上述|前面|这样|这么|方案选择|当前方案|当前计划|方案)$/.test(s) || /^(?:第[一二两三四五六七八九十0-9]+(?:种|版|个|项|套)?)(?:方案|版本)?$/.test(s)
}

function topicFromContext(context) {
  const t = clean(context)
  if (!t) return ''
  let m = t.match(/(?:关于|针对|对于|当前|这个|该)?([\u4e00-\u9fffA-Za-z0-9_]{2,12}?)(?:的)?(?:方案|版本|选项|规则|机制|设计|口径)/)
  if (m && !/^(?:当前|这个|那个|上述|前面|相关|整体|通用|默认|主要|具体|不同|几个|三个|两个|方案|版本|选项)$/.test(m[1]) && !/[有个这那]/.test(m[1])) return m[1]
  m = t.match(/([\u4e00-\u9fffA-Za-z0-9_]{2,12}?)(?:有|分为|提供|包括).{0,6}(?:方案|版本|选项)/)
  if (m && !/^(?:方案|版本|选项|这里|下面|目前|现在|我们|可以|建议)$/.test(m[1])) return m[1]
  m = t.match(/(?:在|对|把|针对)?([\u4e00-\u9fffA-Za-z0-9_]{2,12}?)(?:上|里|中)?(?:做|改|调整|设计|讨论|选择|确定|采用)/)
  if (m && !/^(?:方案|版本|选项|我们|现在|可以|建议|这里|这样|这个|那个)$/.test(m[1])) return m[1]
  return ''
}

function stableContextKey(context) {
  const topic = topicFromContext(context)
  if (topic) return 'topic:' + normalizeKeyPart(topic)
  return 'context:' + createHash('sha1').update(String(context || '').slice(0, 160)).digest('hex').slice(0, 8)
}

function normalizeKeyPart(raw) {
  let s = String(raw || '').toLowerCase()
    .replace(/[，。！？?；;、:：\s"'“”‘’（）()\[\]【】《》]/g, '')
  s = s.replace(/^(?:把|将|这个|那个|当前|暂时|临时|先|就|还是|建议|关于|针对|对于|我们|你们的?|方案选择)+/g, '')
  s = s.replace(/(?:的方案|方案|版本|选项)$/g, '')
  s = s.replace(/(?:改为|改成|调整为|调到|设为|设成|换成|变为|取消|不用了|不要了|作废了?|否决了?)+$/g, '')
  return s.slice(0, 64)
}

// 同一主题多轮演化：只要主题一致，就应能匹配到已有知识，而不是生成一串互不相关的整句哈希。
export function candidateSubjectKey(item) {
  if (typeof item === 'string') {
    const text = clean(item)
    if (!text) return ''
    const m = text.match(/^(.{1,28}?)(?:改成|改为|调整为|调到|设为|设成|换成|变为)/)
    if (m && !isGenericReference(m[1])) return 'topic:' + normalizeKeyPart(m[1])
    return 'topic:' + normalizeKeyPart(text)
  }
  if (!item || typeof item !== 'object') return ''
  if (item.subjectKey) return item.subjectKey
  const context = assistantFromQuotes(item.contextQuotes) || item.assistantContext || ''
  let raw = item.subject || item.topic || ''
  if (isGenericReference(raw)) {
    raw = item.topicFromContext || topicFromContext(context) || ''
    if (raw) return 'topic:' + normalizeKeyPart(raw)
    if (context) return stableContextKey(context)
  }
  if (!raw && item.value) raw = item.value
  if (!raw) raw = String(item.title || item.evidenceQuote || '').replace(/^(?:采用|选|用户确认|已确认|否决|取消|探索方向|原型试验|待讨论|暂定|临时决定)[：:\s]*/g, '')
  if (!raw) return ''
  const normalized = normalizeKeyPart(raw)
  return normalized ? 'topic:' + normalized : ''
}

function entrySubjectKey(entry) {
  if (!entry) return ''
  if (entry.subjectKey) return entry.subjectKey
  if (entry.intake && entry.intake.subjectKey) return entry.intake.subjectKey
  if (entry.subject) return 'topic:' + normalizeKeyPart(entry.subject)
  const m = String(entry.title || '').match(/^(.{1,28}?)(?:改为|改成|调整为|调到|设为|设为|取消|不用了|作废|暂缓|改为)/)
  if (m && !isGenericReference(m[1])) return 'topic:' + normalizeKeyPart(m[1])
  return ''
}

export function findCandidateMergeTarget(candidate, existingEntries) {
  if (!candidate || !Array.isArray(existingEntries)) return null
  const key = candidateSubjectKey(candidate)
  const subject = normalizeKeyPart(candidate.subject || '')
  let best = null
  let bestScore = 0
  for (const entry of existingEntries) {
    if (!entry || ['archived', 'deprecated'].includes(entry.status)) continue
    let score = 0
    const ekey = entrySubjectKey(entry)
    if (key && ekey && key === ekey) score = 100
    else if (subject.length >= 2 && subject !== '方案选择') {
      const title = normalizeKeyPart(entry.title || '')
      if (title.includes(subject) || subject.includes(title) && title.length >= 2) score = 55
    }
    if (!score) continue
    if (entry.status === 'active') score += 5
    if (score > bestScore || (score === bestScore && String(entry.updatedAt || '') > String(best?.updatedAt || ''))) {
      best = entry
      bestScore = score
    }
  }
  return best
}

// ---- 隐私边界：私人生活咨询不进入项目记忆；业务语境的“健康/伤害/成长”不误伤。 ----
function isPrivateSentence(text) {
  const s = clean(text)
  if (!s) return false
  const business = /(玩家|用户|付费|商业化|经济效益|经济系统|经济健康|系统健康|健康度|战斗|角色|数值|留存|转化|ARPU|LTV|策划|配置表|新手保护|产品|项目|游戏|玩法|关卡|技能|机制|投放|奖励|活动方案|收入模型|游戏收入|项目收入)/i.test(s)
  if (!business && /^(?:先|那就|记得|建议|要注意|还是)?(?:好好休息|多休息|注意休息|早点休息|先休息|去医院看看|多喝水|多喝热水)/.test(s)) return true
  const personalAnchor = /(我|本人|自己|家里|家人|父母|爸妈|孩子|儿子|女儿|男朋友|女朋友|老公|老婆|对象)/.test(s)
  const directSymptom = /^(?:最近|这两天|这周|昨晚|今天|最近总是|最近一直)?(?:失眠|睡不着|头疼|头痛|发烧|感冒|生病|不舒服|肚子疼|胃疼|牙疼|过敏|咳嗽|去医院|看病|吃药|住院|体检|怀孕|抑郁|焦虑|心情不好)/.test(s)
  const directLife = /^(?:最近|最近手头|这几个月|这个月)?(?:房贷|房租|车贷|工资|存款|收入|家里|家人|孩子|父母|感情|情绪|睡眠)/.test(s)
  const strongPersonal = /(失眠|睡不着|头疼|头痛|发烧|感冒|生病|不舒服|肚子疼|胃疼|牙疼|过敏|咳嗽|去医院|看病|吃药|住院|体检|怀孕|抑郁|焦虑|心理健康|情绪低落|心情不好|减脂|减肥|房贷|房租|车贷|结婚|离婚|吵架|分手|男朋友|女朋友|老公|老婆|对象|恋爱|家人|父母|爸妈|孩子|儿子|女儿|退休|养老|私事|私人事务)/.test(s)
  const lifePattern = /(?:我|本人|自己|家里|家人|父母|孩子|男朋友|女朋友|老公|老婆|对象)[^。！？\n]{0,20}(?:旅游计划|度假|旅游|存款|工资|收入|理财|找工作|跳槽|搬家|生日|感情|情绪|心理)[^。！？\n]{0,12}(?!模型|分析|指标|数据|方案|系统|设计|商业化|项目|游戏)/
  if (!personalAnchor && !directSymptom && !directLife) return false
  if (!strongPersonal && !lifePattern.test(s)) return false

  if (business) {
    // 业务对象做主语或修饰语时（如“让玩家失眠的机制/玩家健康指标”），不是用户私人问题。
    const businessSubject = /(?:玩家|用户|角色|系统|游戏|项目|产品|机制|设计|配置|数值)[^，。！？]{0,8}(?:失眠|睡不着|头疼|头痛|发烧|感冒|生病|不舒服|肚子疼|胃疼|牙疼|过敏|咳嗽|去医院|看病|吃药|住院|体检|怀孕|抑郁|焦虑|心理健康|情绪低落|心情不好|减脂|减肥|房贷|房租|车贷|结婚|离婚|吵架|分手|家人|父母|孩子)/.test(s)
    if (businessSubject) return false
    const personalCue = /(?:我|本人|自己|家里|家人|父母|孩子|男朋友|女朋友|老公|老婆|对象)[^。！？\n]{0,16}(?:失眠|睡不着|头疼|头痛|发烧|感冒|生病|不舒服|肚子疼|胃疼|牙疼|过敏|咳嗽|去医院|看病|吃药|住院|体检|怀孕|抑郁|焦虑|心理健康|情绪低落|心情不好|减脂|减肥|房贷|房租|车贷|结婚|离婚|吵架|分手|恋爱|旅游|度假|家人|父母|孩子|退休|养老)/.test(s)
    const directCue = /^(?:我|本人|自己)(?:最近|这两天|这周|今天|有点|有些|一直|总是|经常|昨晚|周末|打算|准备|计划|想|要)[^，。！？]{0,12}(?:失眠|睡不着|头疼|头痛|发烧|感冒|生病|不舒服|肚子疼|胃疼|牙疼|过敏|咳嗽|去医院|看病|吃药|住院|体检|怀孕|抑郁|焦虑|情绪低落|心情不好|减脂|减肥|旅游|度假|存款|工资|收入|理财|找工作|跳槽|搬家|生日)/.test(s)
    if (!personalCue && !directCue) return false
    // 明确业务主语紧邻症状或生活安排时仍不判私人。
    if (/(?:玩家|用户|角色|系统|游戏|项目|产品|机制|设计|配置|商业化)[^，。！？]{0,10}(?:旅游|度假|收入|存款|工资|理财|房贷|生活|心理|情绪)/.test(s) && !/(?:我|本人|自己)(?:最近|这两天|这周|周末|打算|准备|计划|想|要)[^，。！？]{0,12}(?:旅游|度假|存款|工资|收入|理财|找工作|跳槽|搬家|生日)/.test(s)) return false
  }
  return true
}

export function isPrivateContent(text) {
  const s = clean(text)
  if (!s) return false
  return rawSentences(s).some((sentence) => isPrivateSentence(sentence))
}

// 保留同一轮里的项目句，只剔除私人句；纯私人轮返回空文本并标记 private。
export function sanitizeTurns(turns) {
  const list = Array.isArray(turns) ? turns : []
  return list.map((turn) => {
    const t = turn && typeof turn === 'object' ? turn : { role: 'user', text: String(turn || '') }
    const original = String(t.text || '')
    if (!original.trim()) return { ...t, text: '', private: t.private === true, privateFiltered: false, privateSkippedCount: 0 }
    const sentences = rawSentences(original)
    const kept = []
    let skipped = 0
    for (const sentence of sentences) {
      if (!isPrivateSentence(sentence)) {
        kept.push(sentence)
        continue
      }
      // 同一轮里用逗号隔开的项目句仍保留；整句私人内容才丢弃。
      const clauses = sentence.split(/(?<=[，,])/)
      if (clauses.length <= 1) {
        skipped += 1
        continue
      }
      for (const clause of clauses) {
        if (isPrivateSentence(clause) || /^(?:先不聊|不聊这个|算了|不说这个|这个先放放)/.test(clause.trim())) {
          skipped += 1
          continue
        }
        kept.push(clause)
      }
    }
    const text = skipped ? kept.join('') : original
    return {
      ...t,
      text,
      private: t.private === true || (sentences.length > 0 && kept.length === 0),
      privateFiltered: skipped > 0,
      privateSkippedCount: skipped
    }
  })
}

export function filterProjectTurns(turns) {
  return sanitizeTurns(turns).filter((turn) => !turn.private && clean(turn.text))
}

// 决策语义分类：探索、待讨论、原型、临时、明确拍板/否决，互不混淆。
export function classifyDecisionState(text, context = []) {
  const s = clean(text)
  if (!s) return 'none'
  // 提问/商量优先归入待讨论；明确拍板的短句（就这么定了）不带问号。
  if (/^要不|要不要|改成这样|是否|怎么样|可不可以|行不行|好不好|对吗|可以吗|商量一下|讨论一下|方案.{0,12}(?:好|行|可以|怎么选)|版本.{0,8}(?:好|行|怎么选)|第.{1,3}(?:种|版|个).{0,10}(?:好吗|可以吗|行吗|怎么样|呢)|(?:这样|这个方案|这个版本|这个想法).{0,10}(?:好吗|可以吗|行吗|怎么样|吗)|能不能改|可不可以改/.test(s)) return 'discussion'
  // 临时/暂缓不是长期结论。
  if (/(?:暂定|暂时|临时|暂缓|先这样|先这样吧|先不改|先这么|回头再|以后再说|先观察|先等等|先放一放)/.test(s) && !/(?:就这么定|放进计划|纳入计划|加入计划|列入计划)/.test(s)) return 'temporary'
  // 明确的否决、取消、替代。
  if (/(?:取消|不用了|不要了|否决|放弃|作废|不采用|不做了|不再用|不再采用|之前那个不用|旧方案不用|这个方案不用|不换[位位]?了)/.test(s)) return 'rejected'
  // 试验方案；带“我感觉可以试试”的仍是探索，不在此列。
  if (/(?:做原型|原型验证|做个原型|先试试|试验|试运行|试一下|小范围试|跑个原型|prototype)/i.test(s) && !/(?:我感觉|我觉得|或许|也许).*(?:试试|试一下)/.test(s)) return 'prototype'
  // 探索与开放想法。
  if (/(?:我感觉|我觉得|感觉可以|可以试试|试试看|也许|或许|可能|可以考虑|不妨|探索一下|有个想法|先看看|想尝试)/.test(s) && !/(?:就这么定|放进计划|纳入计划|确认|定了)/.test(s)) return 'exploring'
  // 明确拍板、采纳、规则变更。
  if (/(?:就这么定|就这么办|就这么处理|确定了?|确认了?|定了|就定|拍板|决定|采用|就用|就选|就按|还是用|按第.{1,4}(?:版|种|个)|第.{1,4}(?:种|版|个).{0,8}(?:好|可以|就行|采用)|放进计划|纳入计划|加入计划|列入计划|以后都这么|以后都按|以后都照|每次|每天|每周|必须|只能|禁止|不得|改成|改为|设为|设成|换成|调整为|调到)/.test(s)) return 'confirmed'
  return 'none'
}

function candidate(base) {
  const state = base.decisionState || classifyDecisionState(base.evidenceQuote || base.quote || '')
  const intakeKind = base.intakeKind || (state === 'none' ? 'confirmed' : state)
  const working = WORKING_STATES.has(state)
  const needsReview = Boolean(base.needsReview)
  const policy = base.recordPolicy || (working || state === 'none' || needsReview ? 'working_state' : 'long_term')
  const kind = working || state === 'none' || policy !== 'long_term'
    ? 'ephemeral'
    : (base.kind === 'process' ? 'process' : 'durable')
  const quote = base.quote || base.evidenceQuote || ''
  const built = {
    id: idFor([base.role || 'user', quote, base.action || 'create', base.title || '']),
    title: base.title,
    brief: base.brief || base.title,
    content: base.content || base.brief || base.title,
    type: base.type || (state === 'temporary' ? 'assumption' : state === 'exploring' || state === 'discussion' || state === 'prototype' ? 'proposal' : 'rule'),
    kind,
    status: base.status || (working ? 'inbox' : (needsReview ? 'pending' : 'inbox')),
    basis: 'user-stated',
    action: base.action || 'create',
    evidenceQuote: quote,
    contextQuotes: base.contextQuotes || [],
    needsReview,
    uncertaintyReason: base.uncertaintyReason || '',
    subject: base.subject || '',
    value: base.value || '',
    confidence: base.confidence === undefined ? (needsReview ? 0.45 : 0.82) : base.confidence,
    reason: base.reason || '',
    decisionState: state,
    intakeKind,
    recordPolicy: policy,
    topicFromContext: base.topicFromContext || ''
  }
  built.subjectKey = base.subjectKey || candidateSubjectKey(built)
  built.supersedesSubject = base.supersedesSubject || ((built.action === 'reject' || built.action === 'supersede') ? built.subjectKey : '')
  return built
}

export function extractPassiveCandidates(input) {
  const rawTurns = Array.isArray(input) ? input : (Array.isArray(input?.turns) ? input.turns : [])
  const turns = sanitizeTurns(rawTurns)
  const out = []
  const seen = new Set()
  for (let index = 0; index < turns.length; index++) {
    const turn = turns[index] || {}
    if (turn.role !== 'user' || turn.private || !clean(turn.text)) continue
    const priorContext = turns.slice(0, index).filter((t) => t && !t.private && (t.role === 'user' || t.role === 'assistant'))
    const assistantContext = contextAssistant(priorContext)
    const contextQuotes = assistantContext ? [{ role: 'assistant', quote: shortQuote(assistantContext, 240) }] : []
    for (const rawSentence of splitSentences(turn.text)) {
      const text = clean(rawSentence)
      if (!text || GREETING.test(text)) continue
      const state = classifyDecisionState(text, priorContext)
      const found = []
      const add = (item) => { found.push(item) }
      const assistResolved = Boolean(assistantContext && assistantContext.length >= 4)
      const contextTopic = assistantContext ? (topicFromContext(assistantContext) || stableContextKey(assistantContext)) : ''

      // 1) 明确的参数/规则变更（有独立主语，无需靠指代；纯讨论/探索不走这里）。
      let m = text.match(/^(.{1,28}?)(?:改成|改为|调整为|调到|设为|设成|换成|变为)(.+?)[。！!]?$/)
      if (m && !/[？?]$/.test(text) && !WORKING_STATES.has(state) && !isGenericReference(clean(m[1]))) {
        let subject = clean(m[1])
        const value = clean(m[2]).replace(/[。！!]$/, '')
        add({
          title: subject + '改为 ' + value,
          brief: subject + '改为 ' + value,
          content: subject + '由用户确认改为 ' + value + '。原话：「' + text + '」',
          type: 'rule', action: 'update', subject, value,
          needsReview: false,
          reason: '用户明确修正参数/规则'
        })
      }

      // 2) 明确的否决/取消/替代。指代（这个/之前那个/旧方案）必须由前文助手方案定位。
      if (!found.length) {
        m = text.match(/^(.{1,24}?)(取消|不用了|不要了|否决|放弃|作废|不采用|不做了|不再用了|不再采用)[。！!，,\s]*$/)
        const bareReject = /^(?:这个|那个|它|此方案|该方案|这个方案|那个方案|之前那个|旧方案|之前的方案)?(?:取消|不用了|不要了|否决|放弃|作废|不采用|不做了|算了)[。！!，,\s]*$/.test(text)
        if (m || bareReject) {
          const rawSubject = m ? clean(m[1]) : ''
          const needsContext = !rawSubject || isGenericReference(rawSubject)
          let subject = rawSubject && !needsContext ? rawSubject : ''
          if (needsContext && assistResolved) subject = contextTopic || shortQuote(assistantContext, 40)
          const unresolved = needsContext && !assistResolved
          if (needsContext && !assistResolved) subject = '当前方案'
          const displaySubject = subject || '当前方案'
          add({
            title: '否决：' + displaySubject + (unresolved ? '（指代待确认）' : ''),
            brief: (needsContext ? '用户否决了前文方案' : '用户否决了「' + displaySubject + '」') + (assistResolved && needsContext ? '：' + shortQuote(assistantContext, 70) : ''),
            content: '用户明确否决/取消方案。原话：「' + text + '」。' + (assistResolved ? '对应前文方案：' + shortQuote(assistantContext, 240) : (needsContext ? '未找到明确前文方案，保留待判断，不猜测。' : '')),
            type: 'decision', action: 'reject', subject: displaySubject, value: '否决',
            needsReview: unresolved,
            uncertaintyReason: unresolved ? '指代会话里没有可定位的方案' : '',
            contextQuotes: assistResolved ? contextQuotes : [],
            topicFromContext: needsContext && assistResolved ? contextTopic : '',
            reason: assistResolved && needsContext ? '结合前文助手方案恢复指代并记录否决原因' : (unresolved ? '无法明确指代，保留待判断' : '用户明确否决/取消')
          })
        }
      }
      // 2b) “不换位了，各自在原地动。”——明确否定原规则并给出替代。
      if (!found.length) {
        m = text.match(/^不([\u4e00-\u9fffA-Za-z0-9_]{1,10})了[，,、\s]*(.*?)[。！!]?$/)
        if (m && !/^(?:用|做|要|会|能|想|在|再|算)$/.test(m[1])) {
          const subject = clean(m[1])
          const rest = clean(m[2]).replace(/[。！!]$/, '')
          add({
            title: subject + '取消' + (rest ? '，改为' + rest : ''),
            brief: subject + '不再执行' + (rest ? '；改为：' + rest : ''),
            content: '用户否决了「' + subject + '」方案' + (rest ? '，新的口径是：' + rest : '') + '。原话：「' + text + '」',
            type: 'decision', action: 'supersede', subject, value: rest,
            needsReview: false,
            reason: '用户明确否定原方案' + (rest ? '并给出替代口径' : '')
          })
        }
      }
      // 2c) 具体否决短语（非“不X了”结构）。
      if (!found.length && /(?:这个方案不用了|这个方案不要了|这个方案放弃|这个方案不用|这个方案算了|这个不用了)/.test(text)) {
        const unresolved = !assistResolved
        add({
          title: '否决当前方案' + (assistResolved ? '：' + shortQuote(contextTopic || assistantContext, 30) : '（指代待确认）'),
          brief: '用户否决了当前方案' + (assistResolved ? '（' + shortQuote(assistantContext, 60) + '）' : ''),
          content: '用户明确否决当前方案，原话：「' + text + '」。' + (assistResolved ? '被否决方案来自前文：' + shortQuote(assistantContext, 200) : '未找到明确的前文方案，保留待判断。'),
          type: 'decision', action: 'reject', subject: assistResolved ? (contextTopic || shortQuote(assistantContext, 40)) : '当前方案', value: '否决',
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '指代会话里没有可定位的方案' : '',
          contextQuotes: assistResolved ? contextQuotes : [],
          reason: assistResolved ? '结合前文助手方案恢复指代' : '无法明确指代，保留待判断'
        })
      }

      // 3) 版本/方案选择（含“就用第一版”“第三种好，放进计划里”）。
      if (!found.length && state === 'confirmed') {
        const planChoice = text.match(/((?:第[一二两三四五六七八九十0-9]+)(?:版|种|个|项|套))/)
        if (planChoice) {
          const chosen = planChoice[1]
          const n = ordinalOfText(chosen)
          const hasPlan = /放进计划|纳入计划|加入计划|列入计划/.test(text)
          const withBackup = text.match(/(?:就按|就采用|就选|还是用|按|采用|选|用|就用)\s*(第[一二两三四五六七八九十0-9]+版)(?:[，,\s]*(第[一二两三四五六七八九十0-9]+版)(?:备用|备选|先留着)?)?/)
          if (withBackup) {
            const primary = withBackup[1]
            const backup = withBackup[2] || ''
            const nPrimary = ordinalOfText(primary)
            const resolved = Boolean(assistantContext && hasVersionReference(assistantContext, nPrimary))
            add({
              title: '采用' + primary + (backup ? '，' + backup + '备用' : ''),
              brief: '设计采用' + primary + (backup ? '；' + backup + '作为备用' : ''),
              content: '用户拍板采用' + primary + (backup ? '，' + backup + '备用' : '') + '。原话：「' + text + '」。' + (assistantContext ? '对应前文方案：' + shortQuote(assistantContext, 200) : ''),
              type: 'decision', action: 'confirm', subject: '方案选择', value: primary + (backup ? ' / 备用 ' + backup : ''),
              needsReview: !resolved,
              uncertaintyReason: resolved ? '' : '没有可定位的前文方案',
              contextQuotes: assistantContext ? contextQuotes : [],
              topicFromContext: resolved ? contextTopic : '',
              reason: resolved ? '用户确认版本并保留备用' : '版本指代缺少前文'
            })
          } else if (hasPlan || /就用|就按|采用|选用|放进计划|纳入计划|加入计划|列入计划/.test(text)) {
            const resolved = Boolean(assistantContext && hasVersionReference(assistantContext, n))
            add({
              title: hasPlan ? '将' + chosen + '纳入计划' : '采用' + chosen,
              brief: hasPlan ? '用户确认' + chosen + '并纳入计划' : '设计采用' + chosen,
              content: '用户明确选择' + chosen + (hasPlan ? '并放进计划' : '') + '。原话：「' + text + '」。' + (assistantContext ? '对应前文方案：' + shortQuote(assistantContext, 200) : ''),
              type: 'decision', action: 'confirm', subject: '方案选择', value: chosen,
              needsReview: !resolved,
              uncertaintyReason: resolved ? '' : '没有可定位的前文版本/方案',
              contextQuotes: assistantContext ? contextQuotes : [],
              topicFromContext: resolved ? contextTopic : '',
              reason: resolved ? '用户明确选择方案并确认采纳' : '版本指代缺少前文'
            })
          }
        }
      }

      // 4) 短句明确拍板/否决（结合前文恢复“这么/这样/这个”）。
      if (!found.length && state === 'confirmed' && /^(?:可以|好|行|同意|确认|确认了|没问题|定了|就这么定了|就这么定|就这么办|就这个|就这样|按这个来|就按这个|用这个|根据这个|以后都这么处理|以后都这么做|以后都这样|以后都按这个|就按这个方案|就按它|采用这个|采用这个方案)[。！!，,\s]*$/.test(text)) {
        const needsContext = /(?:这么|这样|这个|它|该方案|此方案|上述|就按这个|根据这个|用这个|就这样|就这个|定了|可以|好|行|同意|没问题|以后都)/.test(text)
        const hasContext = Boolean(assistantContext && assistantContext.length >= (needsContext ? 4 : 1))
        const unresolved = needsContext && !hasContext
        add({
          title: '用户确认' + (hasContext ? '：' + shortQuote(assistantContext, 28) : (unresolved ? '（指代待确认）' : '')),
          brief: '用户确认了前文方案' + (hasContext ? '：' + shortQuote(assistantContext, 70) : ''),
          content: '用户确认原话：「' + text + '」。' + (hasContext ? '被确认的前文方案：' + shortQuote(assistantContext, 240) : '未找到明确前文方案，保留待判断，不猜测。'),
          type: 'decision', action: 'confirm', subject: hasContext ? (contextTopic || '方案选择') : '', value: text,
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '省略表达缺少可定位的前文方案' : '',
          contextQuotes: hasContext ? contextQuotes : [],
          topicFromContext: hasContext ? contextTopic : '',
          reason: hasContext ? '结合前文恢复省略指代，同时保存用户确认原话' : '无法明确指代，保留待判断'
        })
      }

      // 5) 探索方向：允许记录想法，但只进入工作上下文，不固化成长期规则。
      if (!found.length && state === 'exploring') {
        const subject = assistantContext ? (topicFromContext(assistantContext) || shortQuote(assistantContext, 36)) : ''
        const unresolved = !assistResolved
        add({
          title: '探索方向：' + (subject ? shortQuote(subject, 36) : shortQuote(text, 36)),
          brief: '尚在探索：' + shortQuote(text, 70),
          content: '这是探索性想法，不是已确认决策。原话：「' + text + '」。' + (assistantContext ? '讨论背景：' + shortQuote(assistantContext, 200) : '尚未定位到具体方案，只保留为工作上下文。'),
          type: 'proposal', action: 'create', subject: subject ? shortQuote(subject, 60) : '', value: text,
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '探索想法缺少可定位的上下文对象' : '',
          contextQuotes: assistantContext ? contextQuotes : [],
          topicFromContext: assistantContext ? contextTopic : '',
          reason: '探索性表达，进入工作上下文，不作长期设计规则'
        })
      }

      // 6) 待讨论方案：问句/商量语气，不直接固化。
      if (!found.length && state === 'discussion' && /(?:要不|要不要|改成这样|这样改|这样好|方案.{0,12}(?:好|行|可以|怎么样|怎么选)|第.{1,3}(?:种|版|个).{0,10}(?:好吗|可以吗|行吗|怎么样|呢)|是否(?:应该|要|可以)(?:改|换|调|做|选|用))/.test(text)) {
        const subject = assistantContext ? (topicFromContext(assistantContext) || shortQuote(assistantContext, 36)) : ''
        const unresolved = !assistResolved
        add({
          title: '待讨论：' + (subject ? shortQuote(subject, 36) : shortQuote(text, 36)),
          brief: '待讨论方案：' + shortQuote(text, 70),
          content: '这是待讨论/询问中的方案，不是最终决策。原话：「' + text + '」。' + (assistantContext ? '讨论背景：' + shortQuote(assistantContext, 200) : '尚未定位到具体方案，保留为待讨论。'),
          type: 'proposal', action: 'create', subject: subject ? shortQuote(subject, 60) : '', value: text,
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '待讨论表达缺少可定位的上下文方案' : '',
          contextQuotes: assistantContext ? contextQuotes : [],
          topicFromContext: assistantContext ? contextTopic : '',
          reason: '讨论/询问表达，不固化为长期规则'
        })
      }

      // 7) 原型试验：保留试验口径，不作为长期规则；需要前文定位“这个方案”。
      if (!found.length && state === 'prototype') {
        const subject = assistantContext ? (topicFromContext(assistantContext) || shortQuote(assistantContext, 36)) : ''
        const unresolved = /(?:这个|那个|这样|这个方案|该方案)/.test(text) && !assistResolved
        add({
          title: '原型试验：' + (subject ? shortQuote(subject, 36) : shortQuote(text, 36)),
          brief: '先做原型/试验：' + shortQuote(text, 70),
          content: '这是试验方案，不是已确认的长期设计。原话：「' + text + '」。' + (assistantContext ? '试验对象：' + shortQuote(assistantContext, 200) : '尚未定位到具体对象，保留为试验想法。'),
          type: 'proposal', action: 'create', subject: subject ? shortQuote(subject, 60) : '', value: text,
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '原型试验的指代缺少前文方案' : '',
          contextQuotes: assistantContext ? contextQuotes : [],
          topicFromContext: assistantContext ? contextTopic : '',
          reason: '原型/试验方案，进入工作上下文，不作长期规则'
        })
      }

      // 8) 临时决定：明确会变化，不进长期规则。
      if (!found.length && state === 'temporary') {
        let explicitSubject = ''
        let tm = text.match(/(?:暂时|临时|暂缓|先)(?:先)?不改\s*([\u4e00-\u9fffA-Za-z0-9_]{1,24})/)
        if (!tm) tm = text.match(/^([\u4e00-\u9fffA-Za-z0-9_]{1,24}?)(?:暂时|临时|暂缓)(?:先)?(?:不改|这样|保持|不动|放|暂停)/)
        if (!tm) tm = text.match(/^([\u4e00-\u9fffA-Za-z0-9_]{1,24}?)(?:暂时|临时)先不改/)
        if (tm && !isGenericReference(clean(tm[1]))) explicitSubject = clean(tm[1])
        const subject = explicitSubject || (assistantContext ? (topicFromContext(assistantContext) || shortQuote(assistantContext, 36)) : '')
        const unresolved = !explicitSubject && !assistResolved
        add({
          title: subject ? '暂缓调整：' + shortQuote(subject, 36) : '暂定（指代待确认）',
          brief: '暂时保持现状：' + shortQuote(text, 70),
          content: '这是临时决定，后续可能变化。原话：「' + text + '」。' + (assistantContext ? '当前背景：' + shortQuote(assistantContext, 200) : '未定位到具体对象。'),
          type: 'assumption', action: 'create', subject: subject ? shortQuote(subject, 60) : '', value: text,
          needsReview: unresolved,
          uncertaintyReason: unresolved ? '临时决定缺少可定位的上下文对象' : '',
          contextQuotes: assistantContext ? contextQuotes : [],
          topicFromContext: assistantContext ? contextTopic : '',
          reason: '临时口径，仅保留为工作上下文，后续需重新确认'
        })
      }

      // 9) 明确规则/流程/约定。
      if (!found.length && !/[？?]$/.test(text) && !NOISE.test(text)) {
        if (/^(.{2,24}?)(?:按|按照)(.{2,40}?)(?:来)?(?:匹配|分配|计算|排序|处理|执行|结算|发放|走)/.test(text)) {
          m = text.match(/^(.{2,24}?)(?:按|按照)(.{2,40}?)(?:来)?(?:匹配|分配|计算|排序|处理|执行|结算|发放|走)/)
          add({
            title: clean(m[1]) + '按' + clean(m[2]) + '处理',
            brief: clean(m[1]) + '按' + clean(m[2]) + '执行',
            content: text + '。原话：「' + text + '」',
            type: 'rule', action: 'create', subject: clean(m[1]), value: clean(m[2]),
            needsReview: false,
            reason: '用户明确给出的业务规则'
          })
        } else if (/^(?:每次|每天|每周|每月|每局|每关|每轮|默认|以后|今后|长期|必须|只能|只准|不得|禁止|不再)/.test(text) && !/^(?:以后都这么处理|以后都这么做|以后都这样|暂时先)/.test(text)) {
          add({
            title: shortQuote(text, 48),
            brief: shortQuote(text, 70),
            content: text + '。原话：「' + text + '」',
            type: /^(?:每次|每天|每周|每月|每局|每关|每轮|默认|以后|今后)/.test(text) ? 'process' : 'rule',
            action: 'create', subject: shortQuote(text, 40), value: text,
            needsReview: false,
            reason: '用户明确给出的长期约定或限制'
          })
        } else if (/(?:定了|确认了|拍板|决定|就定|先暂定|暂定)/.test(text) && !/^(?:好的|收到|知道了)/.test(text)) {
          const temporary = /暂定|暂时/.test(text)
          add({
            title: shortQuote(text, 48),
            brief: shortQuote(text, 70),
            content: text + '。原话：「' + text + '」',
            type: temporary ? 'assumption' : 'decision',
            action: 'create', subject: '', value: text,
            needsReview: !temporary && !assistResolved,
            reason: temporary ? '用户暂定口径，保留为工作上下文' : '用户明确拍板'
          })
        }
      }

      for (const item of found) {
        if (NOISE.test(text) && !/定了|就这么定|决定|必须|禁止|不得|改成|改为|取消|不用了|就按|就用|采用/.test(text)) continue
        if (/'/.test(item.title) || !item.title) continue
        const full = candidate({
          ...item,
          quote: text,
          evidenceQuote: text,
          role: 'user',
          contextQuotes: item.contextQuotes || [],
          decisionState: item.decisionState || (state === 'none' ? 'confirmed' : state),
          needsReview: item.needsReview,
          uncertaintyReason: item.uncertaintyReason
        })
        if (seen.has(full.id)) continue
        seen.add(full.id)
        out.push(full)
      }
    }
  }
  return out
}

export class ObservationQueue {
  constructor(store, spaceId) {
    this.store = store
    this.spaceId = spaceId
    this.db = store.spaceDb(spaceId)
  }

  enqueue({ sessionId = '', rawText = '', payload = {}, idempotencyKey = '' } = {}) {
    return this.db.enqueueObservation({ sessionId, rawText, payload, idempotencyKey })
  }

  claim(options) {
    return this.db.claimObservation(options)
  }

  complete(id, payload) {
    return this.db.completeObservation(id, payload)
  }

  fail(id, error, options) {
    return this.db.failObservation(id, error, options)
  }

  recover() {
    return this.db.recoverStaleObservations()
  }

  async processNext(handler, { leaseMs = 60000, retryDelayMs = 5000 } = {}) {
    const item = this.claim({ leaseMs })
    if (!item) return null
    try {
      const result = await handler({
        ...item,
        payload: JSON.parse(item.payload_json || '{}')
      })
      this.complete(item.id, result == null ? {} : result)
      return { item, ok: true, result }
    } catch (error) {
      // 原始 raw_text 不清空，失败只回队列，attempts 已递增。
      this.fail(item.id, error && error.message ? error.message : String(error), {
        retryAt: new Date(Date.now() + retryDelayMs).toISOString()
      })
      return { item, ok: false, error: error && error.message ? error.message : String(error) }
    }
  }
}
