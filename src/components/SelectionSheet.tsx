import { useState } from 'react'
import type { CertificatePlace, Confirmation, Handoff, Item, Role, Snapshot } from '../core/types'
import { PERMISSION_REVOKED } from '../core/types'
import { draftForRun, resolvePlace, type PlaceView } from '../domain/draft'
import { permissionAllows } from '../domain/analysis'
import { Button, StatusPill } from '../library'

type SheetProps = {
  run: Snapshot
  items: Item[]
  confirmations: Confirmation[]
  role: Role
  signed?: Handoff
  onConfirm: (group: string, itemId: string) => Promise<string>
}

function permissionTag(item: Item | null | undefined, mode: string) {
  if (!item) return { text: '记录缺失', tone: 'warn' as const }
  const permission = String(item.values.permission ?? '')
  if (permission === PERMISSION_REVOKED) return { text: '许可已撤销', tone: 'warn' as const }
  if (!permissionAllows(permission, mode)) return { text: permission || '无许可', tone: 'warn' as const }
  return { text: permission, tone: 'good' as const }
}

function CandidateRows({ view, items }: { view: PlaceView; items: Item[] }) {
  const { place } = view
  return <ul className="trace-list" data-testid={`candidates-${place.group}`}>
    {place.candidates.map(trace => {
      const current = items.find(item => item.id === trace.id)
      const tag = permissionTag(current, place.mode)
      const eligible = view.pool.some(candidate => candidate.id === trace.id)
      return <li key={trace.id} className={'trace-row' + (eligible ? ' is-eligible' : '')}>
        <span className="trace-name" title={trace.note}>{trace.name}
          <small>{trace.sample.join(' ')}</small>
        </span>
        <output className={trace.withinLimit ? 'distance-ok' : 'distance-over'}>{trace.distance.toFixed(2)}</output>
        <span className="trace-perm"><StatusPill tone={tag.tone}>{tag.text}</StatusPill></span>
        <span className={'trace-verdict ' + (eligible ? 'verdict-ok' : 'verdict-no')}>
          {eligible ? '可作替补' : !current ? '记录已删除' : trace.withinLimit ? '当前无许可' : '超距离上限'}
        </span>
      </li>
    })}
  </ul>
}

function PlaceCard({ view, role, items, onConfirm }: { view: PlaceView; role: Role; items: Item[]; onConfirm: SheetProps['onConfirm'] }) {
  const { place } = view
  const [error, setError] = useState('')
  const [recalcMessage, setRecalcMessage] = useState('')
  const reviewer = role === 'reviewer'

  const pill = view.resolution === 'original'
    ? { tone: 'good' as const, text: '沿用原稿' }
    : view.resolution === 'confirmed'
      ? { tone: 'good' as const, text: '替补已确认' }
      : view.resolution === 'needs-confirm'
        ? { tone: 'warn' as const, text: '替补待确认' }
        : { tone: 'warn' as const, text: '待补听' }

  function recalc() {
    const count = view.pool.length
    setRecalcMessage(`已按原底稿「${place.referenceName || place.group}」与距离上限 ${place.limit.toFixed(2)} 重算${place.group}：仅纳入演算当时勾选且仍有许可的样本，合格替补 ${count} 条。`)
  }

  return <article className={'place-card place-' + view.resolution} data-testid={'place-row-' + place.group}>
    <header className="place-head">
      <div><h3>{place.group}</h3>
        <p className="place-reference">原底稿：{place.referenceName || '（缺底稿）'}{place.referenceText && <code> {place.referenceText}</code>}
          <span className="place-params"> · 距离上限 {place.limit.toFixed(2)} · 变调代价 {place.toneCost} · {place.mode}</span>
        </p>
      </div>
      <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
    </header>

    <div className="place-pick">
      <span className="pick-label">原稿入选</span>
      {view.original ? <span className="pick-value">
        <strong>{view.original.name}</strong>
        <code>{view.original.sample.join(' ')}</code>
        <small>距离 {view.original.distance.toFixed(2)} · {view.original.note || '无复听备注'}</small>
        {view.originalState !== 'ok' && <StatusPill tone="warn">{permissionTag(view.originalItem, place.mode).text}</StatusPill>}
      </span> : <span className="pick-value pick-empty">原稿在上限内无入选样本（{place.status}）</span>}
    </div>

    {view.resolution !== 'original' && <>
      <div className="recalc-bar">
        <Button className="small-button" testId={'recompute-' + place.group} onClick={recalc}>按原底稿重算</Button>
        <span className="recalc-hint">重算只用演算当时勾选、且现在仍有许可的样本。</span>
      </div>
      {recalcMessage && <p className="recalc-message" role="status">{recalcMessage}</p>}
      <CandidateRows view={view} items={items} />
      {view.resolution === 'needs-confirm' && view.substitute && <div className="confirm-row">
        <p className="confirm-reason">{view.reason}</p>
        <Button primary className="small-button" testId={'confirm-substitute-' + place.group}
          disabled={!reviewer}
          onClick={async () => setError(await onConfirm(place.group, view.substitute!.id))}>确认替补「{view.substitute.name}」</Button>
        {!reviewer && <small className="role-hint">请切换到复核员后确认替补。</small>}
      </div>}
      {view.resolution === 'confirmed' && <p className="confirmed-line">
        已确认替补：<strong>{view.effective?.name}</strong>（距离 {view.effective?.distance.toFixed(2)}）
        {view.confirmation?.at && <small> · {new Date(view.confirmation.at).toLocaleString('zh-CN')}</small>}
      </p>}
      {view.resolution === 'pending' && <p className="pending-reason" data-testid={'pending-reason-' + place.group}>{view.reason}</p>}
      {error && <p className="feedback" role="alert">{error}</p>}
    </>}
  </article>
}

function CertificatePlaceCard({ place, items }: { place: CertificatePlace; items: Item[] }) {
  const draftItem = place.draftPickId ? items.find(item => item.id === place.draftPickId) : undefined
  const effectiveItem = place.effectivePickId ? items.find(item => item.id === place.effectivePickId) : undefined
  const draftTag = permissionTag(draftItem, place.mode)
  const effectiveTag = permissionTag(effectiveItem, place.mode)
  const pill = place.resolution === 'original'
    ? { tone: 'good' as const, text: '沿用原稿' }
    : place.resolution === 'substitute'
      ? { tone: 'good' as const, text: '替补已确认' }
      : { tone: 'warn' as const, text: '待补听' }
  return <article className={'place-card cert-place cert-' + place.resolution} data-testid={'cert-place-' + place.group}>
    <header className="place-head">
      <div><h3>{place.group}</h3>
        <p className="place-reference">原底稿：{place.referenceName || '（缺底稿）'}{place.referenceText && <code> {place.referenceText}</code>}
          <span className="place-params"> · 距离上限 {place.limit.toFixed(2)}</span>
        </p>
      </div>
      <StatusPill tone={pill.tone}>{pill.text}</StatusPill>
    </header>
    <div className="cert-draft-row">
      <span className="pick-label">保留原稿供回看</span>
      <span className="pick-value">
        {place.draftPickName ? <><strong>{place.draftPickName}</strong>{place.draftDistance !== null && <small>原稿距离 {place.draftDistance.toFixed(2)}</small>}
          {draftTag.tone === 'warn' && <StatusPill tone="warn">{draftTag.text}</StatusPill>}</> : <span className="pick-empty">原稿无入选</span>}
      </span>
    </div>
    <div className="cert-effective-row">
      <span className="pick-label">凭证生效录音</span>
      <span className="pick-value">
        {place.effectivePickName ? <><strong>{place.effectivePickName}</strong>{place.distance !== null && <small>距离 {place.distance.toFixed(2)}</small>}
          {effectiveTag.tone === 'warn' && <StatusPill tone="warn">{effectiveTag.text}</StatusPill>}</>
          : <span className="pick-empty">待补听，本地名不交付配音录音</span>}
      </span>
    </div>
    {place.resolution === 'substitute' && place.substituteName && <p className="confirmed-line">替补：{place.substituteName}{place.confirmedAt && <small> · 确认于 {new Date(place.confirmedAt).toLocaleString('zh-CN')}</small>}</p>}
    {place.resolution === 'pending' && place.pendingReason && <p className="pending-reason">{place.pendingReason}</p>}
  </article>
}

export default function SelectionSheet({ run, items, confirmations, role, signed, onConfirm }: SheetProps) {
  const draft = draftForRun(run, items)

  if (signed) {
    const places = signed.places?.length ? signed.places : null
    return <section className="panel selection-sheet" data-testid="certificate-sheet">
      <div className="sheet-title"><h2>签发择稿单 · 原稿回看</h2><StatusPill tone="good">凭证已签发</StatusPill></div>
      <p className="sheet-rule">凭证按签发时的择稿单快照保存，原稿不随后续许可改动；若生效录音被撤销，凭证停止导出。</p>
      {places ? <div className="place-list">{places.map(place => <CertificatePlaceCard key={place.group} place={place} items={items} />)}</div>
        : <p className="empty">这份凭证生成于旧版流程，仅保留演算结论，请查看下方异读比对结果。</p>}
    </section>
  }

  const views = draft.map(place => resolvePlace(place, items, confirmations.find(c => c.runId === run.id && c.group === place.group)))
  const invalidCount = views.filter(view => view.resolution !== 'original').length
  const pendingCount = views.filter(view => view.resolution === 'pending').length
  const needConfirmCount = views.filter(view => view.resolution === 'needs-confirm').length

  return <section className="panel selection-sheet" data-testid="selection-sheet">
    <div className="sheet-title"><h2>择稿单复核</h2>
      <StatusPill tone={needConfirmCount || pendingCount ? 'warn' : 'good'}>
        {needConfirmCount ? needConfirmCount + ' 组替补待确认' : pendingCount ? pendingCount + ' 组待补听' : '全部沿用原稿'}
      </StatusPill>
    </div>
    <p className="sheet-rule">编审逐地名复核：原入选录音仍有许可则沿用原稿；入选失效后按原底稿与距离上限重算，候选只用演算当时勾选且仍有许可的样本。替补须先确认再签发，缺替补记为待补听。</p>
    <div className="place-list">
      {views.map(view => <PlaceCard key={view.place.group} view={view} role={role} items={items} onConfirm={onConfirm} />)}
    </div>
    <p className="sheet-summary" data-testid="sheet-summary">
      共 {views.length} 个地名 · {views.length - invalidCount} 组沿用原稿 · {needConfirmCount} 组待确认替补 · {pendingCount} 组待补听
    </p>
  </section>
}
