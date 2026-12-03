import { useState } from 'react'
import { Link } from 'react-router-dom'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { evaluateCertificateExport } from '../domain/draft'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ResultPanel from '../components/ResultPanel'
import SectionHead from '../components/SectionHead'
import SelectionSheet from '../components/SelectionSheet'

export default function Handoff() {
  const { runs, role, handoffs, items, confirmations } = useWorkspace()
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const run = runs.find(row => row.id === selected) ?? runs[0]
  const signed = handoffs.find(handoff => handoff.runId === run?.id)
  const gate = run ? evaluateCertificateExport(run, signed, items) : null

  function chooseRun(id: string) {
    setSelected(id)
    setNote('')
    setError('')
    setExportError('')
  }

  async function sign() {
    if (!run) return
    setError(await workspace.sign(run.id, note))
  }

  function confirmSubstitute(group: string, itemId: string) {
    if (!run) return Promise.resolve('')
    return workspace.confirmSubstitute(run.id, group, itemId).then(message => {
      setError(message)
      return message
    })
  }

  function exportCert() {
    if (!run || !signed) return
    setExportError(exportHandoff(run, signed, items))
  }

  return <main>
    <SectionHead title={meta.modules[3]} hint="编审复核择稿单：处理许可失效与替补确认，签发并导出交接凭证。" />
    {run ? <div className="work-grid handoff-grid">
      <div className="result-stack">
        <section className="panel"><h2>演算历史</h2><div className="run-list">{runs.map(row => <button key={row.id}
          className="run-choice" aria-pressed={run.id === row.id} onClick={() => chooseRun(row.id)}>
          <strong>{row.scenario}</strong><small>{rowTime(row.at)} · {row.inputs.length} 条输入</small>
        </button>)}</div></section>
        <section className="panel" data-testid="certificate-panel">
          <div className="actions"><h2>交接凭证</h2><StatusPill tone={signed ? 'good' : 'neutral'}>{signed ? '已签发' : '待签发'}</StatusPill></div>
          {signed ? <div className="cert-signed">
            <p className="signed-note">{signed.note}<br /><small>{rowTime(signed.at)} · 凭证号 {signed.id.slice(0, 8)}</small></p>
            {gate && !gate.allowed && <div className="notice-banner banner-blocked" role="alert" data-testid="export-blocked">
              <strong>含撤销录音的凭证停止导出。</strong>
              <p>{gate.reason}</p>
            </div>}
            {gate?.allowed && gate.retainedRevoked.length > 0 && <div className="notice-banner banner-warn" data-testid="retained-revoked-notice">
              原稿中 {gate.retainedRevoked.map(item => item.name).join('、')} 的许可已撤销；该原稿仅保留供回看，凭证生效录音不受影响。
            </div>}
            <div className="actions action-row">
              <Button primary testId="export-button" onClick={exportCert}
                disabled={role === 'reader' || !gate?.allowed}>导出凭证</Button>
              <Link className="app-link" to="/records">前往样本页核对许可 →</Link>
            </div>
            {exportError && <p className="feedback" role="alert">{exportError}</p>}
            {role === 'reader' && <p>访客无权导出签发凭证。</p>}
          </div> : <>
            <label className="field"><span>交接说明</span><textarea rows={3} disabled={role !== 'reviewer'} value={note} onChange={event => setNote(event.target.value)} placeholder="填写取稿交接说明，例如各地名采用的口径与复听安排。" /></label>
            <div className="actions action-row">
              <Button primary testId="sign-button" disabled={role !== 'reviewer'} onClick={sign}>{meta.handoff}</Button>
              <Button testId="export-button" disabled>导出凭证</Button>
            </div>
            {error && <p className="feedback" role="alert" data-testid="sign-error">{error}</p>}
            {!error && role !== 'reviewer' && <p>请切换到复核员后签发；替补确认也需要复核员身份。</p>}
          </>}
        </section>
      </div>
      <div className="result-stack">
        <SelectionSheet run={run} items={items} confirmations={confirmations} role={role} signed={signed} onConfirm={confirmSubstitute} />
        <ResultPanel result={run.result} />
      </div>
    </div> : <section className="empty">暂无结果。<Link className="app-link" to="/workbench">前往{meta.modules[2]}</Link></section>}
  </main>
}
