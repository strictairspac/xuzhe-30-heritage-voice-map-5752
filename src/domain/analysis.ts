import type { CandidateTrace, DraftGroup, Finding, Item, Parameters, Result } from '../core/types'
import { PERMISSION_REVOKED } from '../core/types'

function syllables(raw: string | number) {
  const parts = String(raw).trim().toLowerCase().split(/\s+/)
  return parts.length <= 40 && parts.every(part => /^[a-z]+[0-9]$/.test(part)) ? parts : null
}

export { syllables }

/** 加权编辑距离：完全相同 0；仅声调数字不同按 toneCost；其余替换/增删代价 1。 */
export function weightedDistance(left: string[], right: string[], toneCost: number) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (const [index, source] of left.entries()) {
    const current = [index + 1]
    for (const [position, target] of right.entries()) {
      const cost = source === target ? 0 : source.slice(0, -1) === target.slice(0, -1) ? toneCost : 1
      current.push(Math.min(current[position] + 1, previous[position + 1] + 1, previous[position] + cost))
    }
    previous = current
  }
  return previous[right.length]
}

/** 某用途下样本是否仍持有有效许可；“已撤销”在任何用途下都不可用。 */
export function permissionAllows(permission: unknown, mode: string) {
  const value = String(permission ?? '')
  if (value === PERMISSION_REVOKED) return false
  if (mode === '内部复听') return value === '导览可用' || value === '仅内部复听'
  return value === '导览可用'
}

export type ScoredCandidate = { item: Item; sample: string[]; distance: number }

export type GroupScore = {
  group: string
  records: Item[]
  referenceItem?: Item
  reference: string[] | null
  /** 转写格式有效的口述样本，距离按原底稿算出。 */
  candidates: ScoredCandidate[]
  /** 转写格式无效的口述样本。 */
  malformed: Item[]
  /** 按许可/用途过滤并按距离排序后的候选。 */
  allowed: ScoredCandidate[]
  best: ScoredCandidate | null
}

export function rankCandidates(candidates: ScoredCandidate[]) {
  return [...candidates].sort((a, b) => a.distance - b.distance || a.item.name.localeCompare(b.item.name, 'zh-CN'))
}

export function scoreGroup(group: string, records: Item[], parameters: Parameters): GroupScore {
  const toneCost = Number(parameters.tone)
  const mode = String(parameters.mode)
  const references = records.filter(item => item.values.source === '参考底稿')
  const referenceItem = references.length === 1 ? references[0] : undefined
  const reference = referenceItem ? syllables(referenceItem.values.phonetics) : null

  const candidates: ScoredCandidate[] = []
  const malformed: Item[] = []
  for (const item of records) {
    if (item.values.source !== '口述样本') continue
    const sample = syllables(item.values.phonetics)
    if (!sample) {
      malformed.push(item)
      continue
    }
    candidates.push({ item, sample, distance: weightedDistance(reference ?? [], sample, toneCost) })
  }

  const allowed = rankCandidates(candidates.filter(({ item }) => permissionAllows(item.values.permission, mode)))
  return { group, records, referenceItem, reference, candidates: rankCandidates(candidates), malformed, allowed, best: allowed[0] ?? null }
}

function groupItems(items: Item[]) {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const group = groups.get(item.group) ?? []
    group.push(item)
    groups.set(item.group, group)
  }
  return groups
}

function candidateTrace(score: GroupScore, candidate: ScoredCandidate, limit: number, mode: string): CandidateTrace {
  return {
    id: candidate.item.id,
    name: candidate.item.name,
    group: score.group,
    sample: candidate.sample,
    distance: candidate.distance,
    permission: String(candidate.item.values.permission ?? ''),
    note: candidate.item.note,
    withinLimit: candidate.distance <= limit + 1e-8,
    licensed: permissionAllows(candidate.item.values.permission, mode),
  }
}

/**
 * 生成演算当时的“原底稿”：每个地名的参考底稿、参数上限、当时勾选样本、
 * 候选距离与原稿入选。后续失效重算只依据这份冻结记录与当前许可状态。
 */
export function buildDraft(items: Item[], parameters: Parameters): DraftGroup[] {
  const limit = Number(parameters.limit)
  const mode = String(parameters.mode)
  const draft: DraftGroup[] = []
  for (const [group, records] of groupItems(items)) {
    const score = scoreGroup(group, records, parameters)
    const traces = score.candidates.map(candidate => candidateTrace(score, candidate, limit, mode))
    const chosen = score.best && score.best.distance <= limit + 1e-8 ? score.best : null
    const status: DraftGroup['status'] = !score.reference
      ? '缺底稿'
      : !score.best
        ? '缺样本'
        : chosen
          ? '可择稿'
          : '超限'
    draft.push({
      group,
      referenceId: score.referenceItem?.id ?? '',
      referenceName: score.referenceItem?.name ?? '',
      referenceText: score.reference ? score.reference.join(' ') : '',
      toneCost: Number(parameters.tone),
      limit,
      mode,
      selectedIds: records.map(record => record.id),
      candidates: traces,
      pickId: chosen?.item.id ?? null,
      pickName: chosen?.item.name ?? '',
      pickDistance: chosen ? chosen.distance : null,
      status,
    })
  }
  return draft
}

export function evaluate(items: Item[], parameters: Parameters): Result {
  const toneCost = Number(parameters.tone)
  const limit = Number(parameters.limit)
  const groups = groupItems(items)
  const owners = new Map<string, Set<string>>()
  for (const item of items) {
    const phonetics = syllables(item.values.phonetics)
    const alias = String(item.values.alias).trim().normalize('NFKC').toLowerCase()
    const terms = [...(phonetics ? ['读音 ' + phonetics.join(' ')] : []), ...(alias === '无' ? [] : ['别称 ' + alias])]
    for (const term of terms) {
      const existing = owners.get(term) ?? new Set<string>()
      existing.add(item.group)
      owners.set(term, existing)
    }
  }

  const findings: Finding[] = []
  const marks: Result['plot']['marks'] = []
  let ready = 0
  for (const [group, records] of groups) {
    const score = scoreGroup(group, records, parameters)
    for (const item of score.malformed) {
      findings.push({ id: item.id, title: item.name, detail: '音节用空格分开，每节以声调数字结尾。', value: '转写格式', tone: 'warn' })
    }
    if (!score.reference) {
      findings.push({ id: group, title: group, detail: '每组需一条有效参考底稿，音节示例 tong4 mei5。', value: '缺底稿', tone: 'warn' })
      continue
    }

    const best = score.best
    if (best) marks.push({ label: group, value: best.distance, limit })
    if (!best || best.distance > limit + 1e-8) {
      findings.push({ id: group, title: group, detail: best ? best.item.name + ' · ' + best.item.note : '当前用途下没有可用的口述录音。', value: best ? best.distance.toFixed(2) + ' · 超限' : '缺样本', tone: 'warn' })
      continue
    }
    ready++
    findings.push({ id: group, title: group, detail: best.item.name + ' · ' + best.sample.join(' ') + ' · ' + best.item.note, value: best.distance.toFixed(2) + ' · 可择稿', tone: 'good' })
  }

  const conflicts = [...owners].filter(([, candidates]) => candidates.size > 1)
  for (const [term, candidates] of conflicts) {
    findings.push({ id: 'collision:' + term, title: term, detail: [...candidates].join('、') + '共享此写法，请在导览中同时读出地名和位置。', value: '核对指代', tone: 'warn' })
  }
  const shortage = groups.size - ready
  return {
    headline: shortage ? shortage + ' 组需补听' : ready ? ready + ' 组已有可择稿样本' : '等待选择地名样本',
    summary: '距离从每组参考底稿算起。不同基础音节和增删音节的代价均为 1。别称冲突单独列出。',
    metrics: [
      { label: '可择稿地名', value: ready + ' / ' + groups.size, detail: String(parameters.mode) },
      { label: '跨组冲突', value: String(conflicts.length), detail: '相同读音或别称' },
      { label: '最大容许差异', value: limit.toFixed(2), detail: '同音节变调代价 ' + toneCost },
    ],
    findings,
    plot: { title: '各地名的最小可用转写距离', unit: '加权差异', variant: 'range', marks },
  }
}
