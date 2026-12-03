export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'

/** 许可状态：导览可用 / 仅内部复听 / 已撤销 */
export const PERMISSION_GUIDE = '导览可用'
export const PERMISSION_INTERNAL = '仅内部复听'
export const PERMISSION_REVOKED = '已撤销'

/** 演算当时某个地名下的候选样本（距离按原底稿与原参数算好并冻结）。 */
export type CandidateTrace = {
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

export type DraftStatus = '可择稿' | '缺样本' | '超限' | '缺底稿'

/** 一份演算为每个地名保存的“原底稿”择稿记录。 */
export type DraftGroup = {
  group: string
  referenceId: string
  referenceName: string
  referenceText: string
  toneCost: number
  limit: number
  mode: string
  /** 演算当时勾选且属于该地名的全部记录 id。 */
  selectedIds: string[]
  candidates: CandidateTrace[]
  /** 原稿入选录音（距离在上限内且当时有许可）；无合格者为 null。 */
  pickId: string | null
  pickName: string
  pickDistance: number | null
  status: DraftStatus
}

export type Snapshot = {
  id: string
  at: string
  scenario: string
  parameters: Parameters
  inputs: string[]
  /** 演算提交时勾选的全部记录 id（“当时勾选”的凭据）。 */
  selectedIds: string[]
  /** 原底稿择稿明细，旧快照可能缺失，读取时按参数与输入重建。 */
  draft?: DraftGroup[]
  result: Result
}

/** 编审对失效地名替补的显式确认，按 演算 + 地名 唯一。 */
export type Confirmation = { runId: string; group: string; itemId: string; at: string }

export type PlaceResolution = 'original' | 'substitute' | 'pending'

/** 签发凭证中每个地名的定稿快照：既保留原稿，也记录最终生效选择。 */
export type CertificatePlace = {
  group: string
  referenceId: string
  referenceName: string
  referenceText: string
  toneCost: number
  limit: number
  mode: string
  selectedIds: string[]
  /** 原稿入选（回看用，永不随许可变化改写）。 */
  draftPickId: string | null
  draftPickName: string
  draftDistance: number | null
  /** 签发时的处置：沿用原稿 / 替补已确认 / 待补听。 */
  resolution: PlaceResolution
  /** 凭证实际交付配音的录音；待补听时为 null。 */
  effectivePickId: string | null
  effectivePickName: string
  distance: number | null
  substituteId: string | null
  substituteName: string
  confirmedAt?: string
  pendingReason?: string
  /** 重算时参与排序的候选池快照。 */
  alternatives: CandidateTrace[]
}

export type Handoff = {
  id: string
  runId: string
  at: string
  note: string
  /** 签发时的择稿单快照；旧版凭证可能没有，界面回退到演算结果。 */
  places?: CertificatePlace[]
}

export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  confirmations: Confirmation[]
  role: Role
}
