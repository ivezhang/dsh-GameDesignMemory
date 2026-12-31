// 知微 3.0：可插拔 Embedding 适配器。默认完全本地、确定性、0 调用；外部向量服务必须显式配置才启用。
import { createHash } from 'node:crypto'
import { tokenize } from './text.js'

function hashIndex(token, dim) {
  const hex = createHash('sha1').update(token).digest('hex').slice(0, 8)
  return parseInt(hex, 16) % dim
}

export class LocalHashingEmbeddingProvider {
  constructor({ dimensions = 256 } = {}) {
    this.name = 'local-hashing'
    this.dimensions = Math.max(32, Math.min(1024, Number(dimensions) || 256))
    this.remote = false
  }

  async embed(text) {
    const vec = new Float32Array(this.dimensions)
    const tokens = tokenize(text)
    for (const token of tokens) {
      const idx = hashIndex(token, this.dimensions)
      const sign = parseInt(createHash('sha1').update(token).digest('hex').slice(8, 10), 16) % 2 ? 1 : -1
      vec[idx] += sign * (token.length >= 2 ? 1 : 0.35)
    }
    let norm = 0
    for (const v of vec) norm += v * v
    norm = Math.sqrt(norm) || 1
    for (let i = 0; i < vec.length; i++) vec[i] /= norm
    return Array.from(vec)
  }

  async embedBatch(texts) {
    const out = []
    for (const text of texts) out.push(await this.embed(text))
    return out
  }
}

export class OpenAICompatibleEmbeddingProvider {
  constructor({ baseUrl, apiKey, model, dimensions } = {}) {
    if (!baseUrl || !model) throw new Error('embedding baseUrl and model are required')
    this.name = 'openai-compatible'
    this.baseUrl = String(baseUrl).replace(/\/$/, '')
    this.apiKey = apiKey || ''
    this.model = model
    this.dimensions = dimensions
    this.remote = true
  }

  async embed(text) {
    const res = await fetch(this.baseUrl + '/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: 'Bearer ' + this.apiKey } : {}) },
      body: JSON.stringify({ model: this.model, input: String(text || '').slice(0, 8000) })
    })
    if (!res.ok) throw new Error('embedding request failed: ' + res.status)
    const data = await res.json()
    return data.data?.[0]?.embedding || []
  }
}

export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i] }
  return dot / ((Math.sqrt(na) || 1) * (Math.sqrt(nb) || 1))
}

export function createEmbeddingProvider(config = {}) {
  if (!config || config.provider === 'none' || config.enabled === false) return null
  if (config.provider === 'openai-compatible') {
    return new OpenAICompatibleEmbeddingProvider({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey || process.env[config.apiKeyEnv || ''] || '',
      model: config.model,
      dimensions: config.dimensions
    })
  }
  return new LocalHashingEmbeddingProvider({ dimensions: config.dimensions })
}

