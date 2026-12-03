import type {
  CertificatePlace,
  Confirmation,
  DraftGroup,
  Handoff,
  Item,
  Snapshot,
} from '../core/types'
import { PERMISSION_REVOKED } from '../core/types'
import { buildDraft, permissionAllows } from './analysis'

export type OriginalState = 'ok' | 'revoked' | 'unlicensed' | 'missing' | 'none'

export type PlaceResolutionView = 'original' | 'needs-confirm' | 'confirmed' | 'pending'

export type PlaceView = {
  place: DraftGroup
  /** 原稿入选候选（来自冻结底稿）。 */
  original: CandidateLike | null
  originalItem: Item | null
  originalState: OriginalState
  /** 按原底稿、原距离上限重算得到的合格替补池（仅当时勾选且现在仍有许可），按距离排序。 */
  pool: CandidateLike[]
  substitute: CandidateLike | null
  confirmation: Confirmation | null
  resolution: PlaceResolutionView
  effective: CandidateLike | null
  reason: string
}

/** 与 CandidateTrace 同形的最小结构，便于组件和纯函数共用。 */
export type CandidateLike = {
  id: string
  name: string
  group: string
  sample: string[]
  distance: number
  permission: string
  note: string
  withinLimit: boolean
  licensed: boolean
}

const EPS = 1e-8

export function rankPool(pool: CandidateLike[]) {
  return [...pool].sort((a, b) => a.distance - b.distance || a.name.localeCompare(b.name, 'zh-CN'))
}

/** 旧快照没有底稿时，按保存的参数与输入 id 重建一份等价原底稿。 */
export function draftForRun(run: Snapshot, items: Item[]): DraftGroup[] {
  if (run.draft && run.draft.length) return run.draft
  const ids = run.selectedIds?.length
    ? run.selectedIds
    : run.inputs.map(text => text.slice(text.lastIndexOf(' · ') + 3))
  const runItems = items.filter(item => ids.includes(item.id))
  return buildDraft(runItems, run.parameters)
}

function originalStateOf(place: DraftGroup, items: Item[]): { state: OriginalState; item: Item | null } {
  if (!place.pickId) return { state: 'none', item: null }
  const item = items.find(candidate => candidate.id === place.pickId) ?? null
  if (!item) return { state: 'missing', item }
  if (String(item.values.permission ?? '') === PERMISSION_REVOKED) return { state: 'revoked', item }
  if (!permissionAllows(item.values.permission, place.mode)) return { state: 'unlicensed', item }
  return { state: 'ok', item }
}

/**
 * 解析单个地名在签发前的处置：
 * - 原稿入选仍有许可 → 沿用原稿；
 * - 失效后按原底稿与距离上限重算，候选只来自演算当时勾选、且当前仍有许可的样本；
 * - 有合格替补但编审未确认 → needs-confirm（必须先确认替补）；
 * - 已确认且替补仍有效 → confirmed；
 * - 没有合格替补 → pending（待补听）。
 */
export function resolvePlace(place: DraftGroup, items: Item[], confirmation?: Confirmation): PlaceView {
  const original = place.candidates.find(candidate => candidate.id === place.pickId) ?? null
  const { state: originalState, item: originalItem } = originalStateOf(place, items)

  const pool = rankPool(
    place.candidates
      .filter(candidate => place.selectedIds.includes(candidate.id))
      .map(candidate => ({ candidate, current: items.find(item => item.id === candidate.id) ?? null }))
      .filter(({ candidate, current }) => Boolean(current) && permissionAllows(current!.values.permission, place.mode))
      .map(({ candidate }) => candidate)
      .filter(candidate => candidate.distance <= place.limit + EPS),
  )
  const substitute = pool[0] ?? null
  const confirmationForPlace = confirmation && confirmation.group === place.group ? confirmation : null

  if (originalState === 'ok' && original) {
    return {
      place, original, originalItem, originalState, pool, substitute: null,
      confirmation: null, resolution: 'original', effective: original, reason: '',
    }
  }

  const confirmedTrace = confirmationForPlace
    ? pool.find(candidate => candidate.id === confirmationForPlace.itemId) ?? null
    : null

  if (confirmedTrace && confirmationForPlace) {
    return {
      place, original, originalItem, originalState, pool, substitute,
      confirmation: confirmationForPlace, resolution: 'confirmed', effective: confirmedTrace,
      reason: `已确认替补「${confirmedTrace.name}」，距离 ${confirmedTrace.distance.toFixed(2)}。`,
    }
  }

  if (substitute) {
    const stateText = originalState === 'revoked'
      ? '原入选录音的许可已撤销'
      : originalState === 'missing'
        ? '原入选录音已从记录中删除'
        : originalState === 'unlicensed'
          ? '原入选录音的许可状态已变更'
          : '原稿当时没有合格入选'
    return {
      place, original, originalItem, originalState, pool, substitute,
      confirmation: confirmationForPlace, resolution: 'needs-confirm', effective: null,
      reason: `${stateText}；按原底稿与最大距离 ${place.limit.toFixed(2)} 重算，找到替补「${substitute.name}」（距离 ${substitute.distance.toFixed(2)}），请先确认替补再签发。`,
    }
  }

  const reason = originalState === 'none'
    ? `原稿在最大距离 ${place.limit.toFixed(2)} 内本就没有可择稿样本，按原参数重算仍无“当时勾选且仍有许可”的替补，标记待补听。`
    : `原入选录音已失效；当时勾选且仍有许可的样本中，没有距离不超过 ${place.limit.toFixed(2)} 的替补，标记待补听。`
  return {
    place, original, originalItem, originalState, pool, substitute,
    confirmation: confirmationForPlace, resolution: 'pending', effective: null, reason,
  }
}

export type CertificateBuild = { cert?: Handoff; error?: string }

/**
 * 签发事务的纯核心：基于存储中最新的记录与确认，逐地名定稿凭证，
 * 并在提交瞬间再次校验所有生效录音的许可——撤销与签发竞争时，
 * 已撤销的录音不可能进入凭证。
 */
export function buildCertificate(
  run: Snapshot,
  items: Item[],
  confirmations: Confirmation[],
  note: string,
  at: string,
  id: string,
): CertificateBuild {
  const places: CertificatePlace[] = []
  for (const place of draftForRun(run, items)) {
    const confirmation = confirmations.find(c => c.runId === run.id && c.group === place.group)
    const view = resolvePlace(place, items, confirmation)

    if (view.resolution === 'needs-confirm' && view.substitute) {
      return { error: `「${place.group}」需要先确认替补：重算推荐「${view.substitute.name}」（距离 ${view.substitute.distance.toFixed(2)}）。请在择稿单确认替补后再签发。` }
    }

    const resolution: CertificatePlace['resolution'] =
      view.resolution === 'confirmed' ? 'substitute' : view.resolution === 'pending' ? 'pending' : 'original'

    places.push({
      group: place.group,
      referenceId: place.referenceId,
      referenceName: place.referenceName,
      referenceText: place.referenceText,
      toneCost: place.toneCost,
      limit: place.limit,
      mode: place.mode,
      selectedIds: [...place.selectedIds],
      draftPickId: place.pickId,
      draftPickName: place.pickName,
      draftDistance: place.pickDistance,
      resolution,
      effectivePickId: view.effective?.id ?? null,
      effectivePickName: view.effective?.name ?? '',
      distance: view.effective?.distance ?? null,
      substituteId: view.resolution === 'confirmed' ? view.effective?.id ?? null : view.substitute?.id ?? null,
      substituteName: view.resolution === 'confirmed' ? view.effective?.name ?? '' : view.substitute?.name ?? '',
      confirmedAt: view.confirmation?.at,
      pendingReason: view.resolution === 'pending' ? view.reason : undefined,
      alternatives: view.pool,
    })
  }

  // 提交瞬间的最终许可校验（防止跨页面“撤销 + 签发”竞争）。
  for (const entry of places) {
    if (!entry.effectivePickId) continue
    const item = items.find(candidate => candidate.id === entry.effectivePickId)
    if (!item || String(item.values.permission ?? '') === PERMISSION_REVOKED || !permissionAllows(item.values.permission, entry.mode)) {
      return { error: `签发被阻止：录音「${entry.effectivePickName || entry.effectivePickId}」在提交时许可已撤销，已撤销的录音不能签发。请重算并确认替补，或等待补听。` }
    }
  }

  return { cert: { id, runId: run.id, at, note, places } }
}

export type ExportGate = {
  allowed: boolean
  reason: string
  /** 凭证实际交付的生效录音中已撤销/缺失的 id。 */
  blockedIds: string[]
  blockedNames: string[]
  /** 保留的原稿中已撤销的录音（被替补取代时仅作回看提示，不阻止导出）。 */
  retainedRevoked: { id: string; name: string; group: string }[]
}

/** 凭证导出闸门：含已撤销生效录音的凭证停止导出；原稿快照始终保留在 JSON 中供回看。 */
export function evaluateCertificateExport(run: Snapshot, handoff: Handoff | undefined, items: Item[]): ExportGate {
  const effectiveIds = new Set<string>()
  const draftIds = new Set<string>()
  if (handoff?.places?.length) {
    for (const place of handoff.places) {
      if (place.effectivePickId) effectiveIds.add(place.effectivePickId)
      if (place.draftPickId) draftIds.add(place.draftPickId)
    }
  } else {
    for (const place of run.draft ?? []) {
      if (place.pickId) {
        effectiveIds.add(place.pickId)
        draftIds.add(place.pickId)
      }
    }
  }

  const byId = new Map(items.map(item => [item.id, item]))
  const blockedIds: string[] = []
  const blockedNames: string[] = []
  for (const id of effectiveIds) {
    const item = byId.get(id)
    if (!item || String(item.values.permission ?? '') === PERMISSION_REVOKED) {
      blockedIds.push(id)
      blockedNames.push(item?.name ?? id)
    }
  }

  const retainedRevoked: ExportGate['retainedRevoked'] = []
  for (const id of draftIds) {
    const item = byId.get(id)
    if (item && String(item.values.permission ?? '') === PERMISSION_REVOKED) {
      retainedRevoked.push({ id, name: item.name, group: item.group })
    }
  }

  if (blockedIds.length) {
    return {
      allowed: false,
      reason: `凭证含已撤销录音（${blockedNames.join('、')}），按规则停止导出；原稿仍保留在凭证页供回看。`,
      blockedIds,
      blockedNames,
      retainedRevoked,
    }
  }
  return { allowed: true, reason: '', blockedIds, blockedNames, retainedRevoked }
}
