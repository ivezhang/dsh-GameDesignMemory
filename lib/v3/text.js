// 知微 3.0：本地中文分词、术语展开与 FTS5 文本特征。
// 不依赖外部 NLP 库：Intl.Segmenter 负责词边界，项目词典负责别名，CJK n-gram 负责短词与切词差异兜底。

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const WORD = /[A-Za-z0-9_\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const STOP = new Set(['的', '了', '和', '与', '及', '或', '是', '在', '有', '把', '被', '对', '为', '中', '上', '下', '按', '会', '要', '能', '可', '用', '以', '等', '于', '这个', '那个', '这些', '那些', '怎么', '如何', '什么', '为什么', '是否', '吗', '呢', '啊', '哪里', '哪个', '哪些', '是什么', '可以', '能否', '需要', '多少', '结论', '问题', '一下', '请问', '帮我', '告诉'])
const STOP_PHRASES = [...STOP].filter((item) => item.length >= 2)
const NGRAM_NOISE = new Set(['的', '了', '吗', '呢', '啊', '吧', '嘛', '算', '按', '是', '怎', '么'])

function asText(value) {
  return String(value == null ? '' : value)
}

export function normalizeText(value) {
  return asText(value).normalize('NFKC').replace(/\r\n?/g, '\n').toLowerCase()
}

export function segmentWords(value) {
  const text = normalizeText(value)
  if (!text) return []
  let parts = []
  try {
    const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
    for (const item of segmenter.segment(text)) {
      const piece = String(item.segment || '').trim()
      if (piece) parts.push(piece)
    }
  } catch {
    parts = text.split(/[\s，。；：、,.!?！？:;()（）\[\]【】"'“”‘’<>《》]+/).filter(Boolean)
  }
  return parts.filter((piece) => WORD.test(piece) && !STOP.has(piece))
}

function cjkRuns(text) {
  const runs = []
  let current = ''
  for (const ch of text) {
    if (CJK.test(ch)) current += ch
    else {
      if (current) runs.push(current)
      current = ''
    }
  }
  if (current) runs.push(current)
  return runs
}

export function charNgrams(text, sizes = [2, 3]) {
  const out = []
  for (const run of cjkRuns(normalizeText(text))) {
    for (const size of sizes) {
      if (run.length < size) continue
      for (let i = 0; i + size <= run.length; i++) out.push(run.slice(i, i + size))
    }
  }
  return out
}

export function identifiers(text) {
  const out = []
  const raw = asText(text)
  const re = /[A-Za-z_][A-Za-z0-9_.$/-]*[A-Za-z0-9_]?|[0-9]+(?:\.[0-9]+)?%?/g
  let match
  while ((match = re.exec(raw))) {
    const token = match[0].toLowerCase()
    if (token.length >= 2 && !STOP.has(token)) out.push(token)
  }
  return out
}

export function tokenize(value) {
  const text = normalizeText(value)
  const words = segmentWords(text)
  const ids = identifiers(asText(value))
  const grams = charNgrams(text).filter((token) => {
    if (STOP.has(token)) return false
    if (STOP_PHRASES.some((phrase) => token.includes(phrase))) return false
    for (const ch of token) if (NGRAM_NOISE.has(ch)) return false
    return true
  })
  const terms = []
  const seen = new Set()
  for (const token of words.concat(ids, grams)) {
    const t = String(token || '').trim()
    if (!t || t.length > 80 || seen.has(t) || STOP.has(t)) continue
    // 单字中文（如「按」「是」）噪音大于信息；数字与字母标识保留，中文靠词与 2/3-gram 覆盖。
    if (t.length < 2 && CJK.test(t)) continue
    if (t.length < 2 && !/[0-9a-z]/.test(t)) continue
    seen.add(t)
    terms.push(t)
  }
  return terms
}

export function indexText(...values) {
  // 保留原文里的英文标识符与数字，同时写入分词/n-gram；FTS 查询共用同一套词表。
  const raw = values.filter((v) => v != null && v !== '').join('\n')
  const base = tokenize(raw)
  const extra = []
  for (const value of values) {
    if (Array.isArray(value)) extra.push(...value.flatMap((v) => tokenize(v)))
  }
  const seen = new Set()
  const out = []
  for (const token of base.concat(extra)) {
    if (seen.has(token)) continue
    seen.add(token)
    out.push(token)
  }
  return out.join(' ')
}

export function ftsQuery(query, extraTerms = []) {
  const terms = []
  const seen = new Set()
  for (const token of tokenize(query).concat(extraTerms.flatMap((v) => tokenize(v)))) {
    const t = String(token || '').replace(/"/g, '""')
    if (!t || seen.has(t)) continue
    seen.add(t)
    terms.push('"' + t + '"')
    if (terms.length >= 48) break
  }
  return terms.join(' OR ')
}

export function estimateTokens(text) {
  const raw = asText(text)
  if (!raw) return 0
  const cjk = (raw.match(/[\u3400-\u9fff]/g) || []).length
  const rest = raw.length - cjk
  return Math.ceil(cjk * 0.9 + rest / 3.8)
}

export function keywordTerms(value) {
  const text = normalizeText(value)
  const seen = new Set()
  const out = []
  for (const token of segmentWords(text).concat(identifiers(asText(value)))) {
    const t = String(token || '').trim()
    if (!t || t.length > 80 || seen.has(t) || STOP.has(t)) continue
    if (t.length < 2 && CJK.test(t)) continue
    if (t.length < 2 && !/[0-9a-z]/.test(t)) continue
    seen.add(t)
    out.push(t)
  }
  return out
}

export function keywordCoverage(query, text) {
  return coverageOfTerms(tokenize(query), text)
}

export function coverageOfTerms(terms, text) {
  const q = new Set((terms || []).filter((t) => t && (t.length >= 2 || /[0-9]/.test(t))))
  if (!q.size) return 0
  const doc = asText(text).toLowerCase()
  let hit = 0
  for (const token of q) {
    if (doc.includes(token)) hit += 1
  }
  return Math.min(1, hit / q.size)
}
