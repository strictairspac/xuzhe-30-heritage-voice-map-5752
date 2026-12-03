import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import { readState, writeState, STORAGE_KEY } from './storage'
import { buildDraft, evaluate, permissionAllows } from '../domain/analysis'
import { buildCertificate } from '../domain/draft'
import { validateFields } from './validation'
import type { Confirmation, Item, Parameters, Role, Snapshot, State } from './types'

const LOCK_NAME = STORAGE_KEY + ':mutation'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    confirmations: [],
    role: 'operator',
  }
  const observers = new Set<() => void>()
  // 同一页面内的操作也按提交顺序串行，避免快速连点造成读旧写新。
  let chain: Promise<unknown> = Promise.resolve()

  function emit() {
    for (const refresh of observers) refresh()
  }

  /**
   * 所有写操作的统一事务入口：
   * 1. 经 Web Locks 跨页面（编审页 / 录入员页）互斥，临界区 = 读最新存储 → 改 → 写；
   * 2. 页面内再用 promise 链串行；
   * 这样“撤销许可”与“签发”即使在两个页面同时提交，也不会互相覆盖，
   * 签发校验读到的一定是提交瞬间最新的许可状态。
   */
  function transact(update: (fresh: State) => State | string): Promise<string> {
    const task = chain.then(() => new Promise<string>(resolve => {
      const apply = () => {
        const fresh = readState() ?? current
        const outcome = update(fresh)
        if (typeof outcome === 'string') {
          resolve(outcome)
          return
        }
        const error = writeState(outcome)
        if (!error) {
          current = outcome
          emit()
        }
        resolve(error)
      }
      try {
        const locks = (globalThis as { navigator?: Navigator }).navigator?.locks
        if (locks && typeof locks.request === 'function') {
          locks.request(LOCK_NAME, () => { apply() })
        } else {
          apply()
        }
      } catch {
        apply()
      }
    }))
    chain = task.catch(() => undefined)
    return task
  }

  // 同一浏览器的两个页面（如编审复核页与录入员样本页）通过 storage 事件互相同步界面。
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY) return
      const incoming = readState()
      if (incoming && incoming !== current) {
        current = incoming
        emit()
      }
    })
    window.addEventListener('focus', () => {
      const incoming = readState()
      if (incoming && JSON.stringify(incoming) !== JSON.stringify(current)) {
        current = incoming
        emit()
      }
    })
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role): Promise<string> {
      return transact(fresh => ({ ...fresh, role }))
    },
    save(source: Item): Promise<string> {
      return transact(fresh => {
        if (fresh.role !== 'operator') return '当前身份仅可查看原始记录。'
        const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
        if (!item.name || !item.group) return '请填写记录名称和分组。'
        const error = validateFields(fields, item.values)
        if (error) return error
        if (!item.id) return { ...fresh, items: [...fresh.items, { ...item, id: crypto.randomUUID() }] }
        return { ...fresh, items: fresh.items.map(existing => existing.id === item.id ? item : existing) }
      })
    },
    remove(id: string): Promise<string> {
      return transact(fresh => {
        if (fresh.role !== 'operator') return '当前身份仅可查看原始记录。'
        return { ...fresh, items: fresh.items.filter(item => item.id !== id) }
      })
    },
    /** 录入员在样本页直接撤销某条录音的引用许可。 */
    revokePermission(id: string): Promise<string> {
      return transact(fresh => {
        if (fresh.role !== 'operator') return '当前身份仅可录入和修改许可。'
        const target = fresh.items.find(item => item.id === id)
        if (!target) return '这条记录已经不存在。'
        if (String(target.values.permission ?? '') === '已撤销') return ''
        return {
          ...fresh,
          items: fresh.items.map(item => item.id === id
            ? { ...item, values: { ...item.values, permission: '已撤销' } }
            : item),
        }
      })
    },
    run(parameters: Parameters, scenario: string, selected: string[]): Promise<string> {
      return transact(fresh => {
        if (fresh.role === 'reader') return '访客仅可查看已有结论。'
        const items = fresh.items.filter(item => selected.includes(item.id))
        if (!items.length) return '请至少选择一条记录。'
        const error = validateFields(controls, parameters)
        if (error) return error
        try {
          const run: Snapshot = {
            id: crypto.randomUUID(),
            at: new Date().toISOString(),
            scenario,
            parameters: { ...parameters },
            inputs: items.map(item => item.name + ' · ' + item.id),
            selectedIds: [...selected],
            draft: buildDraft(items, parameters),
            result: evaluate(items, parameters),
          }
          return { ...fresh, runs: [run, ...fresh.runs] }
        } catch {
          return '演算未完成，请检查当前输入和参数。'
        }
      })
    },
    /** 编审确认失效地名的替补：只能选演算当时勾选、距离不超限且现在仍有许可的样本。 */
    confirmSubstitute(runId: string, group: string, itemId: string): Promise<string> {
      return transact(fresh => {
        if (fresh.role !== 'reviewer') return '请切换到复核员后确认替补。'
        const run = fresh.runs.find(row => row.id === runId)
        if (!run) return '这份演算记录已经不存在。'
        const place = (run.draft ?? []).find(row => row.group === group)
        if (!place) return '该地名不在这份演算的原底稿中。'
        const trace = place.candidates.find(candidate => candidate.id === itemId)
        if (!trace || !place.selectedIds.includes(itemId)) return '替补只能来自演算当时勾选的样本。'
        if (trace.distance > place.limit + 1e-8) return '该样本超出择稿最大距离，不能作为替补。'
        const item = fresh.items.find(row => row.id === itemId)
        if (!item) return '替补录音已经不存在。'
        if (!permissionAllows(item.values.permission, place.mode)) return '该样本当前没有有效许可，不能作为替补。'
        const confirmation: Confirmation = { runId, group, itemId, at: new Date().toISOString() }
        return {
          ...fresh,
          confirmations: [
            ...fresh.confirmations.filter(row => !(row.runId === runId && row.group === group)),
            confirmation,
          ],
        }
      })
    },
    sign(runId: string, note: string): Promise<string> {
      return transact(fresh => {
        if (fresh.role !== 'reviewer') return '请切换到复核员后签发。'
        if (!note.trim()) return '请填写交接说明。'
        const run = fresh.runs.find(row => row.id === runId)
        if (!run) return '这份演算记录已经不存在。'
        if (fresh.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'
        const built = buildCertificate(
          run,
          fresh.items,
          fresh.confirmations,
          note.trim(),
          new Date().toISOString(),
          crypto.randomUUID(),
        )
        if (built.error || !built.cert) return built.error ?? '签发失败，请检查择稿单。'
        return { ...fresh, handoffs: [built.cert, ...fresh.handoffs] }
      })
    },
  }
}

export const workspace = createWorkspace()
