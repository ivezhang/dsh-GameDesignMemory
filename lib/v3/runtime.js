// 知微 3.0：供 DSH 插件 HTTP / 工具层调用的运行时门面。
import { openV3Store, V3_SCHEMA_VERSION } from './storage.js'
import { recall, formatRecallContext, recordRecallExposure, expandRecallItems } from './recall.js'
import { extractPassiveCandidates, ObservationQueue, findCandidateMergeTarget, sanitizeTurns } from './passive.js'
import { DocumentIndexer, detectProjectChanges } from './learning.js'
import { ensureMentalModels, refreshMentalModels, updateMentalModel, mentalModelMarkdown, listMentalChanges } from './mental.js'
import { saveWorkState, getWorkState, listWorkStates, resumeWork, compressWorkState, applyWorkConversation, workResumeMarkdown } from './cognition.js'
import { buildProjectStructure, organizationOverview, applyOrganizationAction, curateRelations, decideRelationGroup, explainRelation, triageOverview } from './organization.js'
import { answerProjectQuestion, buildTimeline, discoverKnowledge, getSystemContext } from './insight.js'
import { createEmbeddingProvider } from './embedding.js'
import { createHash } from 'node:crypto'

function nowIso() { return new Date().toISOString() }

const DOMAIN_LABEL = { combat: '战斗', growth: '养成', economy: '经济', event: '活动', uiux: '界面交互', tech: '技术实现', operation: '运营', monetization: '商业化', level: '关卡', social: '社交' }
function entrySystem(entry) {
  const domain = (entry && entry.domains || [])[0]
  return DOMAIN_LABEL[domain] || domain || '知识库'
}

function activeId(store) {
  const current = store.getSetting('activeSpaceId', '')
  if (current && store.getSpace(current)) return current
  const preferred = store.listSpaces().find((s) => s.kind === 'project') || store.listSpaces().find((s) => s.kind === 'plugin_dev') || store.getSpace('temp')
  if (preferred) store.setSetting('activeSpaceId', preferred.id)
  return preferred ? preferred.id : 'temp'
}

export class V3Runtime {
  constructor({ dataDir, embedding = null } = {}) {
    this.store = openV3Store({ dataDir })
    this.embedding = createEmbeddingProvider(embedding)
    this._backgroundJobs = new Map()
  }

  close() { this.store.close() }

  status() {
    const active = activeId(this.store)
    return {
      version: '3.1.0', schemaVersion: V3_SCHEMA_VERSION,
      activeSpaceId: active,
      storage: { driver: 'sqlite', managementFile: this.store.managementFile, spacesDir: this.store.spacesDir },
      spaces: this.store.listSpaces().map((s) => ({ ...s, stats: this.store.spaceDb(s.id).stats() })),
      embedding: this.embedding ? { name: this.embedding.name, dimensions: this.embedding.dimensions || null, remote: this.embedding.remote } : null
    }
  }

  spaceSummary(spaceId) {
    const id = spaceId && this.store.getSpace(spaceId) ? spaceId : activeId(this.store)
    return { id, stats: this.store.spaceDb(id).stats(), space: this.store.getSpace(id) }
  }

  _spaceId(input) {
    const explicit = input && (input.spaceId || input.id)
    if (explicit && this.store.getSpace(explicit) && input.useExplicit !== false && input.action && !String(input.action).startsWith('v3.space.')) return explicit
    if (input && input.spaceId && this.store.getSpace(input.spaceId)) return input.spaceId
    return activeId(this.store)
  }

  _candidateToEntry(candidate, spaceId) {
    const now = nowIso()
    const id = candidate.id || ('pas_' + createHash('sha1').update(spaceId + now + candidate.title).digest('hex').slice(0, 16))
    const working = candidate.recordPolicy === 'working_state' || candidate.kind === 'ephemeral'
    const status = candidate.needsReview && !working ? 'pending' : (candidate.status && !working ? candidate.status : 'inbox')
    const decisionTags = { exploring: '探索方向', discussion: '待讨论方案', prototype: '试验方案', confirmed: '已确认决策', rejected: '已否决', temporary: '临时决策' }
    const intake = {
      origin: 'passive', basis: 'user-stated', kind: candidate.kind || 'durable', evidenceQuote: candidate.evidenceQuote || '',
      suggestedAction: candidate.needsReview ? 'drop' : (working ? 'keep' : 'keep'), suggestionReason: candidate.uncertaintyReason || candidate.reason || '',
      hits: 1, sessionIds: candidate.sessionId ? [candidate.sessionId] : [], snoozeUntil: '', archiveReason: '', legacyStatus: '', promotedAt: '',
      contextQuotes: candidate.contextQuotes || [], needsReview: Boolean(candidate.needsReview), decisionState: candidate.decisionState || 'confirmed',
      intakeKind: candidate.intakeKind || candidate.decisionState || 'confirmed', subjectKey: candidate.subjectKey || '', recordPolicy: working ? 'working_state' : 'long_term',
      supersedesSubject: candidate.supersedesSubject || '', sessionId: candidate.sessionId || ''
    }
    return {
      id, title: candidate.title, brief: candidate.brief || candidate.title, content: candidate.content || candidate.brief || candidate.title, deep: '',
      type: candidate.type || 'decision', domains: [], tags: ['被动学习'].concat(decisionTags[candidate.decisionState] ? [decisionTags[candidate.decisionState]] : []),
      status, scope: 'project', projectId: spaceId, subjectKey: candidate.subjectKey || '', decisionState: candidate.decisionState || 'confirmed',
      intakeKind: candidate.intakeKind || candidate.decisionState || 'confirmed', recordPolicy: working ? 'working_state' : 'long_term',
      expiresAt: working ? new Date(Date.now() + 7 * 864e5).toISOString() : undefined,
      protectionLevel: 'normal', confidence: candidate.confidence || 0.75, importance: 0.5, pinned: false,
      createdAt: now, updatedAt: now, validFrom: now, validTo: '', observedAt: now, lastVerifiedAt: '',
      source: { kind: 'conversation', label: '被动学习' },
      intake,
      evidence: [{ id: 'ev_' + id.slice(-8), content: candidate.evidenceQuote || candidate.content || candidate.title, evidenceType: 'statement', confidence: candidate.confidence || 0.75, createdAt: now, contextQuotes: candidate.contextQuotes || [] }],
      versions: [{ id: 'ver_' + id.slice(-8) + '_1', version: 1, title: candidate.title, brief: candidate.brief || candidate.title, content: candidate.content || candidate.brief || candidate.title, deep: '', changeType: 'create', changeReason: working ? '被动学习：记录探索/讨论过程，不固化为长期规则' : '被动学习：用户原话', createdAt: now, createdBy: 'user' }],
      currentVersion: 1, history: [{ at: now, note: candidate.needsReview ? '被动学习：指代不明确，待判断' : (working ? '被动学习：记录为' + (decisionTags[candidate.decisionState] || '过程事项') + '，未提升为正式规则' : '被动学习：写入收件箱') }],
      usageCount: 0, lastUsedAt: '', supersededBy: '', supersedes: '', supersedesBy: ''
    }
  }

  _newEntryId() {
    return 'mem_' + createHash('sha1').update([Date.now(), Math.random()].join('|')).digest('hex').slice(0, 14)
  }

  _applyEntryInput(existing, input, spaceId) {
    const now = nowIso()
    const base = existing || {
      id: input.id || this._newEntryId(), createdAt: now, updatedAt: now, validFrom: now, validTo: '',
      observedAt: now, lastVerifiedAt: '', scope: 'project', projectId: spaceId, protectionLevel: 'normal',
      confidence: 0.75, importance: 0.5, pinned: false, favorite: false, status: 'pending', type: 'rule',
      source: { kind: 'manual', label: '工作台' }, evidence: [], versions: [], history: [], tags: [], domains: [], facts: [],
      usageCount: 0, lastUsedAt: '', supersededBy: '', supersedes: ''
    }
    const next = { ...base }
    for (const key of ['title', 'brief', 'content', 'deep', 'type', 'status', 'protectionLevel', 'scope', 'projectId', 'pinned', 'favorite', 'confidence', 'importance', 'intake', 'expiresAt', 'validFrom', 'validTo', 'sourceVersion', 'supersedes', 'supersededBy', 'epistemic']) {
      if (input[key] !== undefined) next[key] = input[key]
    }
    if (Array.isArray(input.domains)) next.domains = input.domains
    if (Array.isArray(input.tags)) next.tags = input.tags
    if (Array.isArray(input.facts)) next.facts = input.facts
    if (Array.isArray(input.evidence)) next.evidence = input.evidence
    if (existing) next.id = existing.id
    else next.id = input.id || this._newEntryId()
    next.title = String(next.title || '').slice(0, 160)
    next.content = String(next.content || '')
    next.brief = String(next.brief || next.content).slice(0, 60)
    next.projectId = next.projectId || spaceId
    next.updatedAt = now
    if (!existing) {
      next.createdAt = now
      next.validFrom = next.validFrom || now
      next.observedAt = next.observedAt || now
      next.history = [{ at: now, note: '工作台新建' }]
    } else {
      next.history = (next.history || []).slice()
      next.history.unshift({ at: now, note: input.note || '工作台编辑' })
      next.history = next.history.slice(0, 60)
    }
    if (!Array.isArray(next.evidence) || !next.evidence.length) {
      next.evidence = [{ id: 'ev_' + next.id.slice(-8), content: next.brief || next.content.slice(0, 120), evidenceType: 'statement', confidence: next.confidence || 0.75, createdAt: now }]
    }
    next.evidenceCount = next.evidence.length
    if (!Array.isArray(next.versions) || !next.versions.length) {
      next.versions = [{ id: 'ver_' + next.id.slice(-8) + '_1', version: 1, title: next.title, brief: next.brief, content: next.content, deep: next.deep || '', changeType: 'create', changeReason: existing ? '编辑' : '新建', createdAt: next.createdAt || now, createdBy: 'user' }]
      next.currentVersion = 1
    } else if (existing && (next.title !== base.title || next.content !== base.content || next.brief !== base.brief || next.deep !== base.deep)) {
      const ver = (next.versions.length || 1) + 1
      next.versions.push({ id: 'ver_' + next.id.slice(-8) + '_' + ver, version: ver, title: next.title, brief: next.brief, content: next.content, deep: next.deep || '', changeType: 'refine', changeReason: input.note || '工作台编辑', createdAt: now, createdBy: 'user' })
      next.currentVersion = ver
    }
    return next
  }

  _spaceProfile(spaceId, patch) {
    const key = 'spaceProfile:' + spaceId
    const current = this.store.getSetting(key, null) || {}
    if (!patch) return current
    const next = { ...current, ...patch, updatedAt: nowIso() }
    this.store.setSetting(key, next)
    return next
  }

  _event(db, event) {
    try { return db.recordKnowledgeEvent({ at: nowIso(), ...event }) } catch { return null }
  }

  _relationEvidenceHash(rel) {
    const details = Array.isArray(rel.evidenceDetails) ? rel.evidenceDetails.map((d) => (typeof d === 'string' ? { type: 'evidence', text: d, verified: false } : { ...d })) : []
    const refs = (Array.isArray(rel.verifiedReferences) ? rel.verifiedReferences : []).map((ref) => {
      if (typeof ref === 'string') return { type: 'verified_reference', text: ref, verified: true }
      if (!ref || typeof ref !== 'object') return null
      return { type: ref.type || 'verified_reference', verified: ref.verified !== false, text: String(ref.text || ref.description || ref.path || ref.locator || JSON.stringify(ref)).slice(0, 800) }
    }).filter(Boolean)
    return createHash('sha1').update(JSON.stringify({
      details: details.map((d) => ({ type: d.type || '', text: d.text || '', verified: d.verified === true })),
      refs: refs.map((r) => ({ type: r.type || '', text: r.text || '', verified: r.verified !== false })),
      evidence: String(rel.evidence || rel.evidenceText || rel.proof || '')
    })).digest('hex')
  }

  _entryBrief(entry) {
    return { id: entry.id, title: entry.title, status: entry.status, brief: entry.brief, content: entry.content, domains: entry.domains || [], updatedAt: entry.updatedAt }
  }

  _recordEntryChange(db, kind, entry, { before = null, summary = '', detail = {}, source = 'runtime' } = {}) {
    return this._event(db, {
      kind, system: entrySystem(entry), title: entry.title, summary: summary || (entry.brief || entry.title),
      refType: 'entry', refId: entry.id,
      detail: { ...detail, before: before ? this._entryBrief(before) : null, after: this._entryBrief(entry) }, source
    })
  }

  _refreshDerived(spaceId, { organize = true, mental = true } = {}) {
    const out = { organization: null, brain: null }
    try { if (organize) out.organization = buildProjectStructure(this.store, spaceId) } catch (error) { out.organizationError = error && error.message ? error.message : String(error) }
    try { if (mental) out.brain = refreshMentalModels(this.store, spaceId) } catch (error) { out.brainError = error && error.message ? error.message : String(error) }
    return out
  }

  _addVersion(entry, before, reason, changeType = 'refine') {
    const now = nowIso()
    entry.updatedAt = now
    entry.versions = Array.isArray(entry.versions) ? entry.versions.slice() : []
    const ver = (entry.currentVersion || entry.versions.length || 1) + 1
    entry.versions.push({ id: 'ver_' + entry.id.slice(-8) + '_' + ver, version: ver, title: entry.title, brief: entry.brief, content: entry.content, deep: entry.deep || '', changeType, changeReason: reason, createdAt: now, createdBy: 'user' })
    entry.currentVersion = ver
    entry.history = Array.isArray(entry.history) ? entry.history.slice() : []
    entry.history.unshift({ at: now, note: reason })
    entry.history = entry.history.slice(0, 60)
  }

  _appendCandidateEvidence(entry, candidate, sessionId = '') {
    const now = nowIso()
    entry.evidence = Array.isArray(entry.evidence) ? entry.evidence.slice() : []
    const quote = candidate.evidenceQuote || candidate.content || candidate.title
    if (!entry.evidence.some((ev) => ev && ev.content === quote)) {
      entry.evidence.push({ id: 'ev_' + createHash('sha1').update([entry.id, quote, now].join('|')).digest('hex').slice(0, 12), content: quote, evidenceType: 'statement', confidence: candidate.confidence || 0.8, createdAt: now, contextQuotes: candidate.contextQuotes || [], sessionId })
    }
    entry.evidenceCount = entry.evidence.length
  }

  _applyPassiveCandidate(db, spaceId, candidate, sessionId = '') {
    const now = nowIso()
    const working = candidate.recordPolicy === 'working_state' || candidate.kind === 'ephemeral'
    if (db.getEntry(candidate.id)) return { type: 'duplicate', id: candidate.id, title: candidate.title }
    let target = findCandidateMergeTarget(candidate, db.listEntries())
    if (working && target && target.status === 'active') target = null
    if (target) {
      const before = JSON.parse(JSON.stringify(target))
      const action = candidate.action || 'create'
      const retire = action === 'reject' || action === 'supersede'
      // 受保护约定不允许静默改写，只生成待确认提案。
      if (target.status === 'active' && target.protectionLevel === 'protected') {
        const proposedStatus = retire ? 'deprecated' : target.status
        const proposedContent = retire ? target.content : (candidate.content || target.content)
        const pending = db.listRecords('proposals').find((p) => p && p.memoryId === target.id && (!p.status || p.status === 'pending' || p.status === 'suggested') && p.proposedContent === proposedContent && (p.proposedStatus || '') === (retire ? 'deprecated' : ''))
        if (pending) return { type: 'duplicate', id: pending.id, title: target.title }
        const proposal = {
          id: 'prp_' + createHash('sha1').update([spaceId, target.id, proposedContent, now].join('|')).digest('hex').slice(0, 16),
          memoryId: target.id, title: candidate.title, oldContent: target.content, proposedContent,
          proposedStatus: retire ? 'deprecated' : '', changeType: retire ? 'supersede' : 'refine',
          reason: '被动学习检测到对受保护约定的变更，须人工确认：' + (candidate.reason || candidate.evidenceQuote || '').slice(0, 160),
          status: 'pending', confidence: candidate.confidence || 0.8, evidenceIds: (target.evidence || []).map((ev) => ev.id).filter(Boolean), evidenceQuote: candidate.evidenceQuote || '',
          createdAt: now, updatedAt: now
        }
        db.putRecord('proposals', proposal)
        this._event(db, { kind: 'protected_change_proposed', system: entrySystem(target), title: target.title, summary: '受保护约定收到新口径，生成待确认修改提案', refType: 'proposal', refId: proposal.id, detail: { memoryId: target.id, proposedStatus: proposal.proposedStatus } })
        return { type: 'proposed', id: proposal.id, title: target.title }
      }
      if (target.status === 'active') {
        if (retire) {
          let replacement = null
          if (action === 'supersede' && candidate.value && !/^(?:否决|取消|不用了|作废|放弃)$/.test(String(candidate.value).trim()) && candidate.value !== target.brief) {
            replacement = this._candidateToEntry({ ...candidate, id: undefined, action: 'create', needsReview: false }, spaceId)
            replacement.sessionId = sessionId
            replacement.createdAt = now; replacement.updatedAt = now
            replacement.source = { kind: 'conversation', label: '被动学习 · 替代旧口径' }
            replacement.supersedes = target.id
            this._appendCandidateEvidence(replacement, candidate, sessionId)
            db.putEntry(replacement)
          }
          this._appendCandidateEvidence(target, candidate, sessionId)
          target.status = 'deprecated'
          target.validTo = now
          target.supersededBy = replacement ? replacement.id : ''
          target.supersededByDecision = candidate.decisionState || 'rejected'
          this._addVersion(target, before, '被动学习：用户否决/替代旧口径' + (candidate.evidenceQuote ? ' — ' + candidate.evidenceQuote : ''), 'supersede')
          db.putEntry(target)
          this._recordEntryChange(db, replacement ? 'entry_replaced' : 'entry_retired', target, { before, summary: replacement ? '旧口径被替代：' + target.title + ' → ' + replacement.title : '用户否决旧口径：' + target.title, detail: { replacementId: replacement ? replacement.id : '', reason: candidate.reason || '', decisionState: candidate.decisionState } })
          if (replacement) this._recordEntryChange(db, 'entry_added', replacement, { summary: '新口径替代旧知识：' + target.title, detail: { replaces: target.id } })
          return { type: 'updated', id: target.id, title: target.title, replacementId: replacement ? replacement.id : '', retired: true }
        }
        this._appendCandidateEvidence(target, candidate, sessionId)
        const changed = (candidate.content && candidate.content !== target.content) || (candidate.brief && candidate.brief !== target.brief)
        if (changed) {
          target.content = candidate.content || target.content
          target.brief = (candidate.brief || target.brief || '').slice(0, 60)
          target.title = target.title || candidate.title
          target.subjectKey = target.subjectKey || candidate.subjectKey || ''
          target.decisionState = candidate.decisionState || target.decisionState || 'confirmed'
          this._addVersion(target, before, '被动学习：同一主题演进' + (candidate.evidenceQuote ? ' — ' + candidate.evidenceQuote : ''), 'refine')
        } else {
          target.updatedAt = now
          target.history = Array.isArray(target.history) ? target.history.slice() : []
          target.history.unshift({ at: now, note: '被动学习：补充印证证据（正文未变）' })
        }
        db.putEntry(target)
        this._recordEntryChange(db, changed ? 'entry_updated' : 'entry_reinforced', target, { before, summary: changed ? '现行规则更新：' + target.title : '再次印证：' + target.title, detail: { reason: candidate.reason || '', decisionState: candidate.decisionState || '' } })
        return { type: 'updated', id: target.id, title: target.title }
      }
      // 收件箱 / 候选中的同一主题：持续合并演进，不堆积碎片。
      this._appendCandidateEvidence(target, candidate, sessionId)
      if (retire) {
        target.status = 'archived'
        target.validTo = now
        target.intake = target.intake || {}
        target.intake.archiveReason = 'cancelled-before-approval'
        this._addVersion(target, before, '被动学习：采纳前已取消/否决' + (candidate.evidenceQuote ? ' — ' + candidate.evidenceQuote : ''), 'supersede')
        db.putEntry(target)
        return { type: 'updated', id: target.id, title: target.title, retired: true }
      }
      target.content = candidate.content || target.content
      target.brief = (candidate.brief || target.brief || '').slice(0, 60)
      target.title = candidate.title || target.title
      target.intake = { ...(target.intake || {}), origin: 'passive', decisionState: candidate.decisionState || 'confirmed', intakeKind: candidate.intakeKind || candidate.decisionState || 'confirmed', subjectKey: candidate.subjectKey || target.intake?.subjectKey || '', recordPolicy: working ? 'working_state' : 'long_term', hits: (target.intake?.hits || 1) + 1, needsReview: Boolean(candidate.needsReview), suggestionReason: candidate.uncertaintyReason || candidate.reason || '' }
      if (!candidate.needsReview && target.status === 'pending' && !working) target.status = 'inbox'
      if (candidate.needsReview && !working) target.status = 'pending'
      target.updatedAt = now
      target.history = Array.isArray(target.history) ? target.history.slice() : []
      target.history.unshift({ at: now, note: '被动学习：同主题多轮讨论合并' + (candidate.evidenceQuote ? ' — ' + candidate.evidenceQuote.slice(0, 80) : '') })
      const beforeVer = target.currentVersion || (target.versions || []).length || 1
      if (beforeVer <= 12) this._addVersion(target, before, '被动学习：同主题合并演进', 'refine')
      db.putEntry(target)
      return { type: 'merged', id: target.id, title: target.title }
    }
    const entry = this._candidateToEntry({ ...candidate, sessionId }, spaceId)
    entry.sessionId = sessionId
    db.putEntry(entry)
    return { type: 'created', id: entry.id, title: entry.title, entry }
  }

  _ingestPassive(spaceId, { turns = [], save = true, sessionId = '' } = {}) {
    const inputTurns = Array.isArray(turns) ? turns : []
    const sanitized = sanitizeTurns(inputTurns)
    const skippedPrivate = sanitized.filter((t) => t.role === 'user' && (t.private || t.privateSkippedCount)).length
    const candidates = extractPassiveCandidates(inputTurns)
    const db = this.store.spaceDb(spaceId)
    const saved = [], merged = [], updated = [], proposed = [], duplicates = []
    if (save !== false) {
      for (const c of candidates) {
        const result = this._applyPassiveCandidate(db, spaceId, c, sessionId)
        if (result.type === 'created') { saved.push({ id: result.id, title: result.title, status: result.entry.status, decisionState: c.decisionState, recordPolicy: c.recordPolicy }) }
        else if (result.type === 'merged') merged.push({ id: result.id, title: result.title })
        else if (result.type === 'updated') { updated.push({ id: result.id, title: result.title, replacementId: result.replacementId || '', retired: Boolean(result.retired) }); merged.push({ id: result.id, title: result.title }) }
        else if (result.type === 'proposed') proposed.push({ id: result.id, memoryId: result.id, title: result.title, proposalId: result.id })
        else if (result.type === 'duplicate') duplicates.push({ id: result.id, title: result.title })
      }
      if (updated.length) {
        try { refreshMentalModels(this.store, spaceId) } catch {}
      }
    }
    return { candidates, saved, merged, updated, proposed, duplicates, skippedPrivate: skippedPrivate ? 1 : 0 }
  }

  _qaMarkdown(result) {
    const lines = ['# ' + (result.topic || result.query || '项目分析'), '']
    if (result.summary) lines.push(result.summary, '')
    if (result.answer) lines.push(result.answer, '')
    if (Array.isArray(result.confirmed) && result.confirmed.length) {
      lines.push('## 已确认事实')
      for (const it of result.confirmed.slice(0, 12)) lines.push('- ' + (it.title || '') + '：' + (it.text || it.brief || '') + (it.id ? '（' + it.id + '）' : ''))
      lines.push('')
    }
    if (Array.isArray(result.inferred) && result.inferred.length) {
      lines.push('## AI 推断（未确认，需核对）')
      for (const it of result.inferred.slice(0, 12)) lines.push('- ' + (it.title || '') + '：' + (it.text || it.brief || '') + (it.reason ? '（理由：' + it.reason + '）' : ''))
      lines.push('')
    }
    if (Array.isArray(result.evidence) && result.evidence.length) {
      lines.push('## 可追溯依据')
      for (const ev of result.evidence.slice(0, 16)) lines.push('- ' + (ev.title || ev.id || ev.type || '依据') + '：' + String(ev.text || '').slice(0, 240))
    }
    return lines.join('\n').trim()
  }

  _contextMarkdown(ctx, keys = null, itemFilter = null, note = '') {
    const lines = ['# ' + (ctx.target ? ctx.target.title : '系统上下文'), '']
    if (note) lines.push('> ' + note, '')
    for (const section of ctx.sections || []) {
      if (keys && !keys.includes(section.key)) continue
      const items = typeof itemFilter === 'function' ? (section.items || []).filter(itemFilter) : (section.items || [])
      lines.push('## ' + section.title)
      if (!items.length) lines.push('暂无记录')
      else for (const it of items.slice(0, 16)) lines.push('- ' + (it.title || '') + '：' + String(it.brief || it.summary || it.text || '').replace(/\s+/g, ' ').slice(0, 300))
      lines.push('')
    }
    return lines.join('\n').trim()
  }

  _systemAction(spaceId, targetId, action) {
    const ctx = getSystemContext(this.store, spaceId, { targetId, format: 'context' })
    const titleName = ctx.target ? ctx.target.title : targetId
    if (action === 'proposal') {
      const r = getSystemContext(this.store, spaceId, { targetId, format: 'proposal' })
      return { title: '系统策划案骨架 · ' + titleName, markdown: r.markdown, result: r }
    }
    if (action === 'handoff' || action === 'new_session') {
      const r = getSystemContext(this.store, spaceId, { targetId, format: 'handoff' })
      return { title: (action === 'new_session' ? '基于系统开始新会话 · ' : '交接摘要 · ') + titleName, markdown: r.markdown, result: r }
    }
    if (action === 'impact') {
      const r = answerProjectQuestion(this.store, spaceId, { query: '修改这个会影响什么？', focusId: targetId })
      return { title: '修改影响分析 · ' + titleName, markdown: this._qaMarkdown(r), result: r }
    }
    if (action === 'conflicts') {
      const r = answerProjectQuestion(this.store, spaceId, { query: '有哪些设计与实现不一致？', focusId: targetId })
      return { title: '知识冲突检查 · ' + titleName, markdown: this._qaMarkdown(r), result: r }
    }
    if (action === 'history_decisions' || action === 'rejected_schemes') {
      const q = action === 'rejected_schemes' ? '哪些方案曾经被否决？' : '当初为什么这么设计？'
      const r = answerProjectQuestion(this.store, spaceId, { query: q, focusId: targetId })
      return { title: (action === 'rejected_schemes' ? '已否决方案 · ' : '历史决策与原因 · ') + titleName, markdown: this._qaMarkdown(r), result: r }
    }
    if (action === 'related_configs') {
      const md = this._contextMarkdown(ctx, ['files', 'current_rules'], (it) => /(\.csv|\.json|\.ya?ml|\.xlsx?|\.ini|\.conf)$/i.test(String(it.path || it.title || '')) || /config|配置|字段|表/i.test(String(it.title || '') + ' ' + (it.brief || '')), '配置依据仅包含当前空间已学习文件与已生效规则；没有识别到的字段不补造。')
      return { title: '关联配置与字段依据 · ' + titleName, markdown: md, result: ctx }
    }
    if (action === 'related_code') {
      const md = this._contextMarkdown(ctx, ['files'], (it) => /\.(lua|cs)$/i.test(String(it.path || it.title || '')), '仅列出已学习到的代码入口；未建立代码调用图的区域不做确定性推断。')
      return { title: '相关代码入口 · ' + titleName, markdown: md, result: ctx }
    }
    if (action === 'current_design') {
      return { title: '现行设计 · ' + titleName, markdown: this._contextMarkdown(ctx, ['overview', 'current_rules', 'constraints'], null, '只包含当前生效规则与约束；AI 推断结构另见知识地图。'), result: ctx }
    }
    return { title: '解释系统 · ' + titleName, markdown: ctx.markdown, result: ctx }
  }

  async handle(input = {}) {
    const action = String(input.action || '')
    const store = this.store
    if (action === 'v3.status') return { status: this.status() }
    if (action === 'v3.workbench.state') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const space = store.getSpace(spaceId)
      const exported = store.exportSpaceState(spaceId)
      const entries = exported.entries
      const nodes = exported.nodes
      const relations = exported.relations
      const documents = db.listDocuments()
      const jobs = new DocumentIndexer({ store, spaceId }).listJobs()
      const models = db.listModels()
      const workStates = db.listWorkStates()
      const recallSignals = db.listRecallSignals().slice(0, 300)
      const profile = this._spaceProfile(spaceId)
      let organization = organizationOverview(store, spaceId)
      let relationsReport = db.getArtifact('relations.report', 'last')
      if (input.autoOrganize !== false) {
        if (!organization.lastRun && organization.coverage.total > 0) {
          try { buildProjectStructure(store, spaceId); organization = organizationOverview(store, spaceId) } catch {}
        }
        if (!relationsReport) {
          try { relationsReport = curateRelations(store, spaceId) } catch {}
        }
      }
      const triage = triageOverview(store, spaceId)
      const mentalChanges = listMentalChanges(store, spaceId, { limit: 80 })
      const modelVersions = {}
      for (const model of models) modelVersions[model.id] = db.listModelVersions(model.id).slice(0, 12)
      let timeline = null
      try { timeline = buildTimeline(store, spaceId, {}) } catch {}
      return {
        spaceId, space, profile, stats: db.stats(),
        state: { ...exported, entries, nodes, relations },
        documents, jobs, models, modelVersions, mentalChanges, workStates, recallSignals,
        organization, relationsReport: relationsReport || null, triage,
        learningChanges: db.getArtifact('learning.changes', 'last'),
        timeline,
        lexicon: db.listLexicon(),
        spaces: store.listSpaces().map((s) => ({ ...s, stats: store.spaceDb(s.id).stats() })),
        activeSpaceId: activeId(store)
      }
    }
    if (action === 'v3.space.profile.get') return { profile: this._spaceProfile(this._spaceId(input)) }
    if (action === 'v3.space.profile.save') return { profile: this._spaceProfile(this._spaceId(input), input.profile || input.patch || {}) }
    if (action === 'v3.entry.save') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const existing = input.id ? db.getEntry(input.id) : null
      const next = this._applyEntryInput(existing, input.entry || input, spaceId)
      db.putEntry(next)
      const wasActive = Boolean(existing && existing.status === 'active')
      const isActive = next.status === 'active'
      if (existing) {
        const contentChanged = ['title', 'brief', 'content', 'deep', 'type', 'tags', 'domains', 'status', 'protectionLevel', 'validTo', 'supersededBy'].some((key) => JSON.stringify(existing[key]) !== JSON.stringify(next[key]))
        if (wasActive || isActive) {
          let kind = ''
          if (contentChanged) kind = isActive ? 'entry_updated' : 'entry_retired'
          else if (isActive && !wasActive) kind = 'entry_added'
          else if (!isActive && wasActive) kind = 'entry_retired'
          if (kind) this._recordEntryChange(db, kind, next, { before: existing, summary: kind === 'entry_updated' ? '知识更新：' + next.title : kind === 'entry_retired' ? '知识失效/归档：' + next.title : '知识恢复为现行：' + next.title, detail: { note: input.note || '' } })
        }
      } else if (isActive) {
        this._recordEntryChange(db, 'entry_added', next, { summary: next.brief || next.title, detail: { note: input.note || '' } })
      }
      if (wasActive || isActive) this._refreshDerived(spaceId)
      return { entry: next, created: !existing }
    }
    if (action === 'v3.entry.status') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const entry = db.getEntry(input.id)
      if (!entry) throw new Error('entry not found: ' + input.id)
      const previous = entry.status
      entry.status = input.status || entry.status
      if (entry.status !== 'archived' && entry.intake) entry.intake.archiveReason = ''
      if (entry.status === 'archived' && entry.intake) entry.intake.archiveReason = 'manual-archive'
      entry.updatedAt = nowIso()
      entry.history = entry.history || []
      entry.history.unshift({ at: entry.updatedAt, note: input.note || ('状态改为 ' + entry.status) })
      db.putEntry(entry)
      if (entry.status === 'active' && previous !== 'active') this._recordEntryChange(db, 'entry_added', entry, { before: null, summary: '确认生效：' + entry.title, detail: { from: previous, note: input.note || '' } })
      else if (previous === 'active' || entry.status === 'active') this._recordEntryChange(db, entry.status === 'active' ? 'entry_updated' : 'entry_retired', entry, { summary: '状态改为 ' + entry.status, detail: { from: previous, note: input.note || '' } })
      if (previous === 'active' || entry.status === 'active') this._refreshDerived(spaceId)
      return { entry }
    }
    if (action === 'v3.entry.flag') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const entry = db.getEntry(input.id)
      if (!entry) throw new Error('entry not found: ' + input.id)
      if (input.pinned !== undefined) entry.pinned = Boolean(input.pinned)
      if (input.favorite !== undefined) entry.favorite = Boolean(input.favorite)
      entry.updatedAt = nowIso()
      db.putEntry(entry)
      return { entry }
    }
    if (action === 'v3.entry.snooze') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const entry = db.getEntry(input.id)
      if (!entry) throw new Error('entry not found: ' + input.id)
      const days = Math.max(1, Math.min(30, Number(input.days) || 3))
      entry.updatedAt = nowIso()
      entry.intake = entry.intake || { origin: 'manual', basis: 'unknown', kind: 'durable', hits: 1, sessionIds: [], suggestedAction: '', suggestionReason: '', snoozeUntil: '', archiveReason: '', legacyStatus: '', promotedAt: '' }
      entry.intake.snoozeUntil = new Date(Date.now() + days * 864e5).toISOString()
      entry.history = entry.history || []
      entry.history.unshift({ at: entry.updatedAt, note: '稍后处理 ' + days + ' 天' })
      db.putEntry(entry)
      return { entry, snoozeUntil: entry.intake.snoozeUntil }
    }
    if (action === 'v3.entry.delete') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const entry = db.getEntry(input.id)
      if (!entry) throw new Error('entry not found: ' + input.id)
      db.deleteEntry(input.id)
      this._event(db, { kind: 'entry_deleted', system: entrySystem(entry), title: entry.title, summary: '记忆被删除（历史时间轴保留删除事件）', refType: 'entry', refId: entry.id, detail: { before: this._entryBrief(entry) } })
      this._refreshDerived(spaceId, { organize: entry.status === 'active', mental: entry.status === 'active' })
      return { deleted: input.id }
    }
    if (action === 'v3.entry.bulk') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const ids = Array.isArray(input.ids) ? input.ids : []
      let affected = 0
      let touched = false
      for (const id of ids) {
        const entry = db.getEntry(id)
        if (!entry) continue
        if (input.op === 'status') {
          const previous = entry.status
          entry.status = input.value; entry.updatedAt = nowIso(); db.putEntry(entry); affected += 1
          if (previous === 'active' || entry.status === 'active') {
            touched = true
            this._recordEntryChange(db, entry.status === 'active' ? 'entry_updated' : 'entry_retired', entry, { summary: '批量状态改为 ' + entry.status, detail: { from: previous } })
          }
        }
        else if (input.op === 'favorite' || input.op === 'pin') { const field = input.op === 'favorite' ? 'favorite' : 'pinned'; entry[field] = input.value === undefined ? true : Boolean(input.value); entry.updatedAt = nowIso(); db.putEntry(entry); affected += 1 }
        else if (input.op === 'delete') { db.deleteEntry(id); affected += 1; if (entry.status === 'active') touched = true; this._event(db, { kind: 'entry_deleted', system: entrySystem(entry), title: entry.title, summary: '批量删除记忆', refType: 'entry', refId: entry.id, detail: { before: this._entryBrief(entry) } }) }
      }
      if (touched) this._refreshDerived(spaceId)
      return { affected }
    }
    if (action === 'v3.proposal.decide') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const proposal = db.listRecords('proposals').find((p) => p.id === input.proposalId || p.id === input.id)
      if (!proposal) throw new Error('proposal not found: ' + (input.proposalId || input.id))
      proposal.status = input.decision === 'accept' || input.decision === 'accepted' ? 'accepted' : 'rejected'
      proposal.decidedAt = nowIso()
      let proposalChanged = false
      if (proposal.status === 'accepted' && proposal.memoryId) {
        const entry = db.getEntry(proposal.memoryId)
        if (entry && proposal.proposedContent) {
          const before = JSON.parse(JSON.stringify(entry))
          entry.content = proposal.proposedContent
          if (proposal.title) entry.title = proposal.title
          if (proposal.proposedStatus === 'deprecated') { entry.status = 'deprecated'; entry.validTo = nowIso() }
          entry.updatedAt = nowIso()
          entry.versions = entry.versions || []
          const ver = (entry.currentVersion || entry.versions.length || 1) + 1
          entry.versions.push({ id: 'ver_' + entry.id.slice(-8) + '_' + ver, version: ver, title: entry.title, brief: entry.brief, content: entry.content, deep: entry.deep || '', changeType: 'refine', changeReason: '接受自动观察提案', createdAt: nowIso(), createdBy: 'user' })
          entry.currentVersion = ver
          entry.history = entry.history || []
          entry.history.unshift({ at: entry.updatedAt, note: '接受提案：' + (proposal.reason || '') })
          db.putEntry(entry)
          proposalChanged = true
          this._recordEntryChange(db, proposal.proposedStatus === 'deprecated' ? 'entry_retired' : 'entry_updated', entry, { before, summary: '接受提案：' + (proposal.reason || proposal.title || '').slice(0, 160), detail: { proposalId: proposal.id } })
        }
      }
      db.putRecord('proposals', proposal)
      if (proposalChanged) this._refreshDerived(spaceId)
      return { proposal }
    }
    if (action === 'v3.relation.decide') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const relation = db.listRelations().find((r) => r.id === input.relationId || r.id === input.id)
      if (!relation) throw new Error('relation not found: ' + (input.relationId || input.id))
      relation.status = input.decision === 'confirm' || input.decision === 'confirmed' ? 'confirmed' : 'rejected'
      relation.updatedAt = nowIso()
      if (relation.status === 'rejected') { relation.validTo = relation.updatedAt; relation.decidedAt = relation.updatedAt; relation.decidedEvidenceHash = this._relationEvidenceHash(relation) }
      else relation.validTo = ''
      db.putRelation(relation)
      const titles = {
        title: (relation.description || '知识关系') + '：' + (db.getEntry(relation.sourceId)?.title || db.listNodes().find((n) => n.id === relation.sourceId)?.title || relation.sourceId) + ' → ' + (db.getEntry(relation.targetId)?.title || db.listNodes().find((n) => n.id === relation.targetId)?.title || relation.targetId)
      }
      this._event(db, { kind: relation.status === 'confirmed' ? (relation.relationType === 'conflicts_with' ? 'conflict_detected' : 'relation_confirmed') : 'relation_rejected', system: '知识关系', title: titles.title, summary: relation.status === 'confirmed' ? '用户确认关系' : '用户拒绝关系，无新证据不再提示', refType: relation.relationType === 'conflicts_with' ? 'conflict' : 'relation', refId: relation.id, detail: { relationType: relation.relationType, sourceId: relation.sourceId, targetId: relation.targetId, status: relation.status, evidence: relation.evidence || relation.description || '' } })
      try { refreshMentalModels(store, spaceId) } catch {}
      return { relation }
    }
    if (action === 'v3.node.linkMemory') {
      // 只维护「记忆属于哪个知识对象」：同步写 node.relatedMemoryIds 与 entry.nodeIds。
      // 不创建对象关系、不改变任何关系状态，也不触碰 AI 建议。
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const node = db.listNodes().find((n) => n.id === input.nodeId)
      if (!node) throw new Error('node not found: ' + input.nodeId)
      const entry = db.getEntry(input.entryId)
      if (!entry) throw new Error('entry not found: ' + input.entryId)
      const linked = !(input.link === false || input.link === '0' || input.link === 0)
      const stamp = nowIso()
      const nodeIds = (Array.isArray(node.relatedMemoryIds) ? node.relatedMemoryIds : []).slice()
      const at = nodeIds.indexOf(entry.id)
      if (linked && at < 0) nodeIds.push(entry.id)
      if (!linked && at >= 0) nodeIds.splice(at, 1)
      node.relatedMemoryIds = nodeIds
      node.updatedAt = stamp
      db.putNode(node)
      const entryNodeIds = (Array.isArray(entry.nodeIds) ? entry.nodeIds : []).slice()
      const eat = entryNodeIds.indexOf(node.id)
      if (linked && eat < 0) entryNodeIds.push(node.id)
      if (!linked && eat >= 0) entryNodeIds.splice(eat, 1)
      entry.nodeIds = entryNodeIds
      entry.updatedAt = stamp
      db.putEntry(entry)
      try { refreshMentalModels(store, spaceId) } catch {}
      return { node, entry, linked }
    }
    if (action === 'v3.recall.feedback') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const signal = ['useful', 'unrelated', 'wrong', 'outdated', 'missing'].includes(input.signal) ? input.signal : 'useful'
      const id = db.recordRecallSignal(input.entryId || '', signal, { query: input.query || '', task: input.task || '', sessionId: input.sessionId || '' })
      return { signal: { id, entryId: input.entryId || '', signal } }
    }
    if (action === 'v3.work.toKnowledge') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const candidates = compressWorkState(store, spaceId, input.workId || 'work_current')
      const created = []
      for (const c of candidates) {
        const entry = this._candidateToEntry(c, spaceId)
        if (!db.getEntry(entry.id)) { db.putEntry(entry); created.push({ id: entry.id, title: entry.title }) }
      }
      return { created }
    }
    if (action === 'v3.collection.save') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const existing = input.id ? db.listRecords('collections').find((c) => c.id === input.id) : null
      const now = nowIso()
      const collection = {
        ...(existing || {}),
        id: existing ? existing.id : (input.id || ('col_' + createHash('sha1').update(spaceId + now + (input.name || '')).digest('hex').slice(0, 14))),
        name: String(input.name || (existing && existing.name) || '未命名集合').slice(0, 120),
        description: input.description !== undefined ? String(input.description) : ((existing && existing.description) || ''),
        projectId: spaceId,
        tags: Array.isArray(input.tags) ? input.tags : ((existing && existing.tags) || []),
        memberIds: Array.isArray(input.memberIds) ? Array.from(new Set(input.memberIds.map(String))) : ((existing && existing.memberIds) || []),
        color: input.color || (existing && existing.color) || 'blue',
        source: (existing && existing.source) || 'manual', status: 'confirmed', reasons: [],
        createdAt: (existing && existing.createdAt) || now, updatedAt: now
      }
      db.putRecord('collections', collection)
      try { buildProjectStructure(store, spaceId) } catch {}
      return { collection }
    }
    if (action === 'v3.collection.members') {
      const db = store.spaceDb(this._spaceId(input))
      const collection = db.listRecords('collections').find((c) => c.id === input.collectionId || c.id === input.id)
      if (!collection) throw new Error('collection not found: ' + (input.collectionId || input.id))
      const remove = new Set(Array.isArray(input.remove) ? input.remove.map(String) : [])
      const members = (collection.memberIds || []).filter((id) => !remove.has(id))
      for (const id of (Array.isArray(input.add) ? input.add : [])) if (!members.includes(String(id))) members.push(String(id))
      collection.memberIds = members
      collection.updatedAt = nowIso()
      db.putRecord('collections', collection)
      try { buildProjectStructure(store, spaceId) } catch {}
      return { collection }
    }
    if (action === 'v3.collection.delete') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const id = input.collectionId || input.id
      const deleted = db.deleteRecord('collections', id) ? id : ''
      if (deleted) { try { buildProjectStructure(store, spaceId) } catch {} }
      return { deleted }
    }
    if (action === 'v3.space.list') return { spaces: store.listSpaces().map((s) => ({ ...s, stats: store.spaceDb(s.id).stats() })), activeSpaceId: activeId(store) }
    if (action === 'v3.space.create') {
      const created = store.createSpace({ id: input.id, name: input.name, kind: input.kind || 'project', roots: input.roots || [], description: input.description || '' })
      return { ...created, spaces: store.listSpaces(), activeSpaceId: activeId(store) }
    }
    if (action === 'v3.space.update') {
      const sid = input.spaceId || input.id
      const patch = input.patch || input
      const updated = store.updateSpace(sid, patch)
      if (updated && patch.roots !== undefined) {
        const db = store.spaceDb(sid)
        const project = db.getMeta('project') || { id: sid, name: updated.name, description: updated.description, color: updated.color }
        db.putMeta('project', { ...project, roots: updated.roots })
      }
      return { space: updated, spaces: store.listSpaces(), activeSpaceId: activeId(store) }
    }
    if (action === 'v3.space.select') {
      const id = input.spaceId || input.id
      if (!store.getSpace(id)) throw new Error('space not found: ' + id)
      store.setSetting('activeSpaceId', id)
      return { activeSpaceId: id, stats: store.spaceDb(id).stats() }
    }
    if (action === 'v3.space.bind') {
      const binding = store.bindSession(input.sessionId, { spaceId: input.spaceId, cwd: input.cwd || '', mode: input.mode || 'auto' })
      return { binding }
    }
    if (action === 'v3.space.resolve') {
      return { resolved: store.resolveSpace({ explicitSpaceId: input.spaceId || '', sessionId: input.sessionId || '', cwd: input.cwd || '' }) }
    }
    if (action === 'v3.lexicon.list') return { lexicon: store.spaceDb(this._spaceId(input)).listLexicon() }
    if (action === 'v3.lexicon.add') {
      const spaceId = this._spaceId(input)
      store.spaceDb(spaceId).putLexicon(input.term, input.alias, input.weight || 1)
      return { lexicon: store.spaceDb(spaceId).listLexicon() }
    }
    if (action === 'v3.lexicon.remove') {
      const spaceId = this._spaceId(input)
      store.spaceDb(spaceId).removeLexicon(input.term, input.alias)
      return { lexicon: store.spaceDb(spaceId).listLexicon() }
    }
    if (action === 'v3.recall.search' || action === 'v3.recall.context') {
      const spaceId = this._spaceId(input)
      const result = recall(store, spaceId, {
        query: input.query || input.task || '', task: input.task || '', limit: input.limit || 6, tokenBudget: input.tokenBudget || 1200,
        level: input.level || 1, includeHistory: input.includeHistory === true, includeInactive: input.includeInactive === true,
        expandRelations: input.expandRelations !== false
      })
      if (input.record !== false && action === 'v3.recall.context') recordRecallExposure(store, spaceId, result, { task: input.task || '' })
      return action === 'v3.recall.context' ? { result, context: formatRecallContext(result) } : { result }
    }
    if (action === 'v3.recall.expand') {
      const spaceId = this._spaceId(input)
      return { result: expandRecallItems(store, spaceId, Array.isArray(input.ids) ? input.ids : [], input.level === 3 ? 3 : 2, { tokenBudget: input.tokenBudget || 1600 }) }
    }
    if (action === 'v3.passive.extract') {
      const turns = Array.isArray(input.turns) ? input.turns : [{ role: 'user', text: input.text || '' }]
      const spaceId = this._spaceId(input)
      return this._ingestPassive(spaceId, { turns, save: input.save !== false, sessionId: input.sessionId || '' })
    }
    if (action === 'v3.observe.enqueue') {
      const q = new ObservationQueue(store, this._spaceId(input))
      return { queued: q.enqueue({ sessionId: input.sessionId || '', rawText: input.text || '', payload: input.payload || {}, idempotencyKey: input.idempotencyKey || '' }) }
    }
    if (action === 'v3.observe.process') {
      const spaceId = this._spaceId(input)
      const q = new ObservationQueue(store, spaceId)
      const outcome = await q.processNext(async (item) => {
        let payload = item.payload && typeof item.payload === 'object' ? item.payload : {}
        if (!Object.keys(payload).length) { try { payload = JSON.parse(item.payload_json || '{}') } catch {} }
        const turns = Array.isArray(payload.turns) ? payload.turns : [{ role: 'user', text: item.raw_text }]
        const res = this._ingestPassive(spaceId, { turns, save: true, sessionId: item.session_id || '' })
        return { saved: res.saved.map((e) => e.id), updated: res.updated.map((e) => e.id), candidates: res.candidates.length }
      })
      return { outcome, stats: store.spaceDb(spaceId).stats() }
    }
    if (action === 'v3.observe.queue') return { items: store.spaceDb(this._spaceId(input)).listObservations({ status: input.status || undefined }) }
    if (action === 'v3.learn.preview') {
      const indexer = new DocumentIndexer({ store, spaceId: this._spaceId(input) })
      return { preview: await indexer.preview(input.root, { ...(input.options || {}), ...(input.mode ? { mode: input.mode } : {}) }) }
    }
    if (action === 'v3.learn.start') {
      const indexer = new DocumentIndexer({ store, spaceId: this._spaceId(input) })
      const job = await indexer.createJob({ root: input.root, options: { ...(input.options || {}), ...(input.mode ? { mode: input.mode } : {}) } })
      return { job }
    }
    if (action === 'v3.learn.run') {
      const spaceId = this._spaceId(input)
      const indexer = new DocumentIndexer({ store, spaceId })
      if (input.background) {
        const key = spaceId + ':' + input.jobId
        if (this._backgroundJobs.has(key)) return { job: indexer.getJob(input.jobId), background: true, alreadyRunning: true }
        this._backgroundJobs.set(key, { jobId: input.jobId, startedAt: nowIso() })
        indexer.runJob(input.jobId).then(async (job) => {
          try { this._refreshDerived(spaceId, { organize: job?.changed > 0, mental: true }); if (typeof this._onBackgroundComplete === 'function') await this._onBackgroundComplete() } catch {}
        }).catch(() => {}).finally(() => { this._backgroundJobs.delete(key) })
        return { job: indexer.getJob(input.jobId), background: true }
      }
      const job = await indexer.runJob(input.jobId)
      if (job && job.processed > 0) this._refreshDerived(spaceId)
      return { job }
    }
    if (action === 'v3.learn.detect') {
      const spaceId = this._spaceId(input)
      return { report: await detectProjectChanges(store, spaceId, input.root, { ...(input.options || {}), ...(input.mode ? { mode: input.mode } : {}) }) }
    }
    if (action === 'v3.learn.jobs') {
      const indexer = new DocumentIndexer({ store, spaceId: this._spaceId(input) })
      return { jobs: indexer.listJobs() }
    }
    if (['v3.learn.pause', 'v3.learn.resume', 'v3.learn.cancel', 'v3.learn.retry'].includes(action)) {
      const indexer = new DocumentIndexer({ store, spaceId: this._spaceId(input) })
      const verb = action.split('.')[2]
      return { job: indexer[verb](input.jobId) }
    }
    if (action === 'v3.learn.status') {
      const indexer = new DocumentIndexer({ store, spaceId: this._spaceId(input) })
      return { job: indexer.getJob(input.jobId), jobs: indexer.listJobs() }
    }
    if (action === 'v3.brain.list') {
      const spaceId = this._spaceId(input)
      ensureMentalModels(store, spaceId)
      return { spaceId, models: store.spaceDb(spaceId).listModels(), changes: listMentalChanges(store, spaceId, { limit: 80 }) }
    }
    if (action === 'v3.brain.refresh') {
      const spaceId = this._spaceId(input)
      return { spaceId, ...refreshMentalModels(store, spaceId) }
    }
    if (action === 'v3.brain.changes') {
      const spaceId = this._spaceId(input)
      return { spaceId, changes: listMentalChanges(store, spaceId, { modelId: input.modelId || '', since: input.since || '', limit: input.limit || 100 }) }
    }
    if (action === 'v3.brain.save') {
      const spaceId = this._spaceId(input)
      return { model: updateMentalModel(store, spaceId, input.modelId || input.id, input.patch || {}) }
    }
    if (action === 'v3.brain.export') {
      return { markdown: mentalModelMarkdown(store, this._spaceId(input), input.modelId || input.id) }
    }
    if (action === 'v3.work.list') return { states: listWorkStates(store, this._spaceId(input)) }
    if (action === 'v3.work.get') return { state: getWorkState(store, this._spaceId(input), input.workId || 'work_current') }
    if (action === 'v3.work.save') {
      const spaceId = this._spaceId(input)
      const db = store.spaceDb(spaceId)
      const proposed = input.state || input
      const before = proposed.id ? db.getWorkState(proposed.id) : null
      const state = saveWorkState(store, spaceId, proposed, { reason: input.reason || 'api' })
      if (state) {
        let previous = before
        if (!previous && state.id !== proposed.id) previous = db.getWorkState(state.id)
        const kind = state.status === 'done' && previous?.status !== 'done' ? 'work_completed' : previous ? 'work_updated' : 'work_created'
        this._event(db, { kind, system: state.system || '工作进度', title: state.title || '工作状态', summary: state.goal || state.stage || (kind === 'work_completed' ? '工作已完成' : '工作状态更新'), refType: 'work', refId: state.id, detail: { status: state.status, goal: state.goal || '', stage: state.stage || '', nextSteps: state.nextSteps || [], sessionIds: state.sessionIds || [] }, source: 'work' })
      }
      return { state }
    }
    if (action === 'v3.work.auto') {
      const spaceId = this._spaceId(input)
      const result = applyWorkConversation(store, spaceId, { turns: Array.isArray(input.turns) ? input.turns : [], sessionId: input.sessionId || '', query: input.query || '' })
      if (result && result.state && result.action !== 'none') {
        const db = store.spaceDb(spaceId)
        this._event(db, { kind: result.state.status === 'done' ? 'work_completed' : result.action === 'created' ? 'work_created' : 'work_updated', system: result.state.system || '工作进度', title: result.state.title || '工作状态', summary: result.reason || result.state.goal || '对话自动更新工作进度', refType: 'work', refId: result.state.id, detail: { status: result.state.status, goal: result.state.goal || '', nextSteps: result.state.nextSteps || [], reason: result.reason || '' }, source: 'work' })
      }
      return result
    }
    if (action === 'v3.work.resume') {
      const spaceId = this._spaceId(input)
      const result = resumeWork(store, spaceId, input.query || '')
      const first = result && result.candidates && result.candidates[0] && result.candidates[0].state
      return { result, ...(first ? { markdown: workResumeMarkdown(first), context: workResumeMarkdown(first) } : {}) }
    }
    if (action === 'v3.work.compress') return { candidates: compressWorkState(store, this._spaceId(input), input.workId || 'work_current') }
    if (action === 'v3.organization.overview') {
      const spaceId = this._spaceId(input)
      return { overview: organizationOverview(store, spaceId) }
    }
    if (action === 'v3.organization.build') {
      const spaceId = this._spaceId(input)
      const run = buildProjectStructure(store, spaceId)
      const overview = organizationOverview(store, spaceId)
      try { refreshMentalModels(store, spaceId) } catch {}
      return { ...run, run, overview }
    }
    if (action === 'v3.organization.action') {
      const spaceId = this._spaceId(input)
      const result = applyOrganizationAction(store, spaceId, { ...input, action: input.orgAction || input.subAction || input.op || 'build' })
      try { refreshMentalModels(store, spaceId) } catch {}
      return { ...result, overview: organizationOverview(store, spaceId) }
    }
    if (action === 'v3.organization.relation.curate') {
      return curateRelations(store, this._spaceId(input))
    }
    if (action === 'v3.organization.relation.group') {
      const spaceId = this._spaceId(input)
      const result = decideRelationGroup(store, spaceId, input)
      const report = curateRelations(store, spaceId)
      try { refreshMentalModels(store, spaceId) } catch {}
      return { ...result, report, groups: report.groups }
    }
    if (action === 'v3.organization.relation.explain') {
      return explainRelation(store, this._spaceId(input), input.relationId || input.id)
    }
    if (action === 'v3.triage.overview') {
      return { triage: triageOverview(store, this._spaceId(input)) }
    }
    if (action === 'v3.map.ask') {
      const spaceId = this._spaceId(input)
      const result = answerProjectQuestion(store, spaceId, { query: input.query || input.task || '', focusId: input.targetId || input.focusId || '' })
      return { result }
    }
    if (action === 'v3.map.timeline') {
      const spaceId = this._spaceId(input)
      const timeline = buildTimeline(store, spaceId, { from: input.from || '', to: input.to || '', range: input.range || '', now: input.now || undefined })
      return { timeline }
    }
    if (action === 'v3.map.discover') {
      const spaceId = this._spaceId(input)
      const result = discoverKnowledge(store, spaceId, { type: input.type || 'overview', fromId: input.fromId || input.from || '', toId: input.toId || input.to || '', since: input.since || '', until: input.until || '' })
      return { result }
    }
    if (action === 'v3.system.context') {
      const spaceId = this._spaceId(input)
      return getSystemContext(store, spaceId, { targetId: input.targetId || input.id, format: input.format || input.systemFormat || 'context' })
    }
    if (action === 'v3.system.action') {
      const spaceId = this._spaceId(input)
      return this._systemAction(spaceId, input.targetId || input.id, input.systemAction || input.actionName || 'explain')
    }
    if (action === 'v3.map.view') return { view: this.mapView(this._spaceId(input), input) }
    throw new Error('unknown v3 action: ' + action)
  }

  mapView(spaceId, options = {}) {
    const db = this.store.spaceDb(spaceId)
    const space = this.store.getSpace(spaceId)
    const nodes = db.listNodes()
    const entries = db.listEntries()
    const relations = db.listRelations()
    const confirmed = relations.filter((r) => r.status === 'confirmed')
    const suggested = relations.filter((r) => r.status === 'suggested')
    const systemNodes = nodes.filter((n) => ['project', 'system', 'subsystem'].includes(n.nodeType))
    const activeEntries = entries.filter((e) => e.status === 'active')
    const idSet = new Set([...systemNodes.map((n) => n.id), ...activeEntries.map((e) => e.id)])
    return {
      space: { id: space.id, name: space.name, kind: space.kind },
      generatedAt: nowIso(),
      layers: {
        panorama: {
          nodes: systemNodes.map((n) => ({ id: n.id, label: n.title, type: n.nodeType, status: n.status, memoryCount: (n.relatedMemoryIds || []).length, importance: n.importance || 0.5 })),
          edges: confirmed.filter((r) => r.sourceType === 'node' && r.targetType === 'node' && idSet.has(r.sourceId) && idSet.has(r.targetId)).map((r) => ({ id: r.id, source: r.sourceId, target: r.targetId, type: r.relationType, status: 'confirmed', description: r.description || '' }))
        },
        system: { nodes: nodes.concat(activeEntries.map((e) => ({ id: e.id, title: e.title, nodeType: e.type, status: e.status, projectId: e.projectId }))) },
        local: {
          nodes: activeEntries.map((e) => ({ id: e.id, label: e.title, type: e.type, status: e.status, protection: e.protectionLevel, updatedAt: e.updatedAt })),
          edges: confirmed.filter((r) => r.sourceType === 'memory' && r.targetType === 'memory').map((r) => ({ id: r.id, source: r.sourceId, target: r.targetId, type: r.relationType, status: 'confirmed', description: r.description || '' }))
        },
        historical: activeEntries.concat(entries.filter((e) => ['deprecated', 'archived'].includes(e.status))).map((e) => ({ id: e.id, title: e.title, status: e.status, validFrom: e.validFrom, validTo: e.validTo, supersededBy: e.supersededBy, supersedes: e.supersedes }))
      },
      counts: { nodes: nodes.length, entries: entries.length, activeEntries: activeEntries.length, relations: relations.length, confirmed: confirmed.length, suggested: suggested.length, rejected: relations.filter((r) => r.status === 'rejected').length }
    }
  }
}
