import { meta } from './workspace'
import type { State } from './types'

export const STORAGE_KEY = meta.slug + ':workspace:v1'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    return {
      items: data.items,
      runs: data.runs,
      handoffs: Array.isArray(data.handoffs) ? data.handoffs : [],
      confirmations: Array.isArray(data.confirmations) ? data.confirmations : [],
      role: data.role,
    } as State
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}
