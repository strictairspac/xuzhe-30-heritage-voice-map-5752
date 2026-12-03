import { useState } from 'react'
import { meta } from '../core/workspace'
import { groupNames, matchingRecords } from '../core/records'
import { emptyRecord } from '../core/validation'
import type { Item } from '../core/types'
import { fields } from '../domain/records'
import { Button } from '../library'
import { useWorkspace, workspace } from '../store'
import SectionHead from '../components/SectionHead'
import RecordTable from '../components/RecordTable'
import RecordEditor from '../components/RecordEditor'

export default function Records() {
  const { items, role } = useWorkspace()
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const [edited, setEdited] = useState<Item>()
  const [actionError, setActionError] = useState('')
  const editable = role === 'operator'
  const visible = matchingRecords(items, query, group)

  async function revoke(item: Item) {
    const error = await workspace.revokePermission(item.id)
    setActionError(error)
  }

  return <main>
    <SectionHead title={meta.modules[1]} hint="筛选本批资料。演算可直接引用这里的记录；录入员可在此撤销引用许可。">
      {editable && <Button primary onClick={() => setEdited(emptyRecord(fields))}>新增记录</Button>}
    </SectionHead>
    <section className="panel">
      <div className="filters">
        <label className="field"><span>搜索记录</span><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="名称、分组、备注或字段值" /></label>
        <label className="field"><span>分组</span><select value={group} onChange={event => setGroup(event.target.value)}><option value="">全部分组</option>
          {groupNames(items).map(name => <option key={name}>{name}</option>)}</select></label>
        <small>{visible.length} / {items.length} 条</small>
      </div>
      <RecordTable items={visible} fields={fields} editable={editable} onEdit={setEdited} onRevoke={revoke} />
      {actionError && <p className="feedback" role="alert">{actionError}</p>}
      {!editable && <p className="page-note">当前身份为{role === 'reviewer' ? '复核员' : '访客'}，记录与许可仅可查看；切换到录入员后可修改许可。</p>}
    </section>
    {edited && editable && <RecordEditor source={edited} onSave={workspace.save} onRemove={workspace.remove} onClose={() => setEdited(undefined)} />}
  </main>
}
