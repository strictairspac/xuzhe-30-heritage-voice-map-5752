import { useState } from 'react'
import { Link } from 'react-router-dom'
import { meta } from '../core/workspace'
import { controls, scenarios } from '../domain/controls'
import { draftForRun, resolvePlace } from '../domain/draft'
import { useWorkspace, workspace } from '../store'
import { Button } from '../library'
import FieldInput from '../components/FieldInput'
import ResultPanel from '../components/ResultPanel'
import ScenarioPicker from '../components/ScenarioPicker'
import SectionHead from '../components/SectionHead'

export default function Workbench() {
  const { items, role, runs, confirmations } = useWorkspace()
  const [scenarioIndex, setScenario] = useState(0)
  const [values, setValues] = useState({ ...scenarios[0].values })
  const [excluded, setExcluded] = useState<string[]>([])
  const [error, setError] = useState('')
  const run = runs[0]
  const revokedPicks = run
    ? draftForRun(run, items)
      .map(place => resolvePlace(place, items, confirmations.find(c => c.runId === run.id && c.group === place.group)))
      .filter(view => view.originalState === 'revoked')
      .map(view => view.original?.name ?? view.place.pickName)
    : []
  function choose(index: number) {
    setScenario(index)
    setValues({ ...scenarios[index].values })
    setError('')
  }
  function toggle(id: string) {
    setExcluded(excluded.includes(id) ? excluded.filter(value => value !== id) : [...excluded, id])
  }
  return <main>
    <SectionHead title={meta.modules[2]} hint="选择方案与输入记录，生成可以复核的结果。演算快照保存当时的勾选与参数。" />
    {revokedPicks.length > 0 && <div className="notice-banner banner-blocked" role="alert" data-testid="revoked-warning">
      <strong>最新演算的入选录音许可已撤销：{revokedPicks.join('、')}。</strong>
      <p>请到{meta.modules[3]}按原底稿和距离上限重算该地名，确认替补后再签发。<Link className="app-link" to="/handoff">前往{meta.modules[3]} →</Link></p>
    </div>}
    <div className="work-grid">
      <form className="panel" noValidate onSubmit={async event => {
        event.preventDefault()
        setError(await workspace.run(values, scenarios[scenarioIndex].name, items.filter(item => !excluded.includes(item.id)).map(item => item.id)))
      }}>
        <h2>演算方案</h2><ScenarioPicker active={scenarioIndex} onChoose={choose} />
        <div className="form-grid compact">
          {controls.map(field => <FieldInput key={field.key} field={field} value={values[field.key] ?? ''}
            onValue={value => setValues({ ...values, [field.key]: value })} />)}
        </div>
        <fieldset className="checklist"><legend>输入记录</legend>
          {items.map(item => <label key={item.id}><input type="checkbox" checked={!excluded.includes(item.id)} onChange={() => toggle(item.id)} />{item.name}
            {String(item.values.permission) === '已撤销' && <small className="revoked-flag">（许可已撤销）</small>}</label>)}
        </fieldset>
        <div className="actions"><Button primary type="submit" disabled={role === 'reader'} testId="run-button">{meta.action}</Button>
          {run && <Link className="app-link" to="/handoff">转到{meta.modules[3]}</Link>}
        </div>
        {error && <p className="feedback" role="alert">{error}</p>}
      </form>
      {run ? <ResultPanel result={run.result} /> : <section className="panel"><h2>等待演算</h2><p>{meta.method}</p></section>}
    </div>
  </main>
}
