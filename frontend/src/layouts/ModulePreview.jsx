import { useState } from 'react'
import { previews } from './previewData.js'
import { schedulingActions } from '../modules/scheduling/actions.js'

const clinicalGuidance = {
  'medical-records': 'The assigned doctor can open an encounter from an eligible appointment.',
  'lab-orders': 'The assigned doctor can order a test from the encounter.',
  prescriptions: 'The treating doctor can create a prescription draft from an eligible encounter.',
}

export function ModulePreview({ item }) {
  const [search, setSearch] = useState('')
  const [columns, ...rows] = previews[item.preview]
  const action = schedulingActions.find(action => action.resource === item.preview)
  const query = search.trim().toLowerCase()
  const matches = rows.filter(row => row.some(value => value.toLowerCase().includes(query)))

  return <section className="panel module-preview">
    <h1>{item.label}</h1>
    <p><strong>Read-only preview</strong> · These examples are fictional. No live hospital records are shown.</p>
    {action && <p>{action.guidance}</p>}
    {clinicalGuidance[item.preview] && <p>{clinicalGuidance[item.preview]}</p>}
    <label>Search examples
      <input type="search" value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    <p role="status">{matches.length ? matches.length + ' of ' + rows.length + ' examples' : 'No matching examples.'}</p>
    <div className="table-scroll" tabIndex={0} role="region" aria-label={item.label + ' examples'}>
      <table>
        <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
        <tbody>{matches.map(row => <tr key={row[0]}>
          {row.map((value, index) => <td key={columns[index]}>{value}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </section>
}
