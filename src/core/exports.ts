import type { Handoff, Item, Snapshot } from './types'
import { meta } from './workspace'
import { evaluateCertificateExport } from '../domain/draft'

/**
 * 导出签发凭证 JSON。含已撤销生效录音的凭证停止导出，返回错误文案；
 * 成功时触发下载并返回空字符串。凭证内始终保留演算原底稿供回看。
 */
export function exportHandoff(run: Snapshot, handoff?: Handoff, items: Item[] = []): string {
  const gate = handoff ? evaluateCertificateExport(run, handoff, items) : null
  if (gate && !gate.allowed) return gate.reason

  const text = JSON.stringify({
    workspace: meta.title,
    exportedAt: new Date().toISOString(),
    run,
    handoff: handoff ?? null,
    exportGate: gate ? { allowed: gate.allowed, retainedRevoked: gate.retainedRevoked } : null,
  }, null, 2)
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const anchor = Object.assign(document.createElement('a'), {
    href: url,
    download: meta.slug + '-' + run.id.slice(0, 8) + '.json',
  })
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return ''
}
