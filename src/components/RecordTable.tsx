import type { Field, Item } from '../core/types'
import { Button, StatusPill } from '../library'

type Props = {
  items: Item[]
  fields: Field[]
  editable: boolean
  onEdit: (item: Item) => void
  onRevoke?: (item: Item) => void
}

export default function RecordTable({ items, fields, editable, onEdit, onRevoke }: Props) {
  if (!items.length) return <div className="empty">没有符合条件的记录。请调整搜索或分组。</div>
  return <div className="table-scroll"><table aria-label="业务记录">
    <thead><tr><th scope="col">记录名称</th><th scope="col">分组</th>
      {fields.map(field => <th scope="col" key={field.key}>{field.label} {field.unit && <small>{field.unit}</small>}</th>)}
      <th scope="col">备注</th>{editable && <th scope="col">操作</th>}
    </tr></thead>
    <tbody>{items.map(item => {
      const revoked = String(item.values.permission ?? '') === '已撤销'
      return <tr key={item.id} className={revoked ? 'row-revoked' : undefined}><th scope="row">{item.name}</th><td>{item.group}</td>
        {fields.map(field => <td key={field.key}>{field.key === 'permission' && revoked
          ? <StatusPill tone="warn">已撤销</StatusPill>
          : String(item.values[field.key] ?? '—')}</td>)}<td>{item.note || '—'}</td>
        {editable && <td className="row-actions">
          <Button className="small-button" onClick={() => onEdit(item)} aria-label={'编辑 ' + item.name}>编辑</Button>
          {revoked
            ? <Button className="small-button" disabled testId={'revoke-permission-' + item.id} aria-label={'许可已撤销 ' + item.name}>已撤销</Button>
            : <Button className="small-button revoke-button" testId={'revoke-permission-' + item.id}
                aria-label={'撤销许可 ' + item.name}
                onClick={() => onRevoke?.(item)}>撤销许可</Button>}
        </td>}
      </tr>
    })}</tbody>
  </table></div>
}
