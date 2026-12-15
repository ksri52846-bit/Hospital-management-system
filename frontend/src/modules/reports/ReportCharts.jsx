import { useId, useState } from 'react'
import { CalendarDays, UsersRound, Wallet } from 'lucide-react'

const metrics = {
  patients: { title: 'New registrations', Icon: UsersRound },
  appointments: { title: 'Scheduled appointments', Icon: CalendarDays },
  revenue: { title: 'Revenue collected', Icon: Wallet },
}
const colors = ['#548cff', '#2bdbc3', '#bc9aff', '#ffbd70', '#f783a5', '#68d2ff']
const format = value => typeof value === 'number' ? value.toLocaleString('en-IN') : value

function Overview({ series, fields }) {
  const fillId = useId()
  const [selected, select] = useState(fields[0])
  const field = fields.includes(selected) ? selected : fields[0]
  const values = series.map(row => Number(row[field]))
  const peakIndex = values.indexOf(Math.max(...values))
  const peak = values[peakIndex] || 1
  const points = values.map((value, i) => [
    values.length === 1 ? 300 : 10 + i * 580 / (values.length - 1), 183 - 165 * value / peak,
  ])
  return <section className="panel report-overview">
    <h2>Hospital overview</h2>
    <label>Trend<select value={field} onChange={event => select(event.target.value)}>
      {fields.map(key => <option key={key} value={key}>{metrics[key].title}</option>)}
    </select></label>
    <svg viewBox="0 0 600 200" role="img" aria-label={metrics[field].title + ' by period. Exact values in the table below.'}>
      {[18, 73, 128, 183].map(y => <path key={y} d={'M10 ' + y + ' H590'} stroke="var(--border)" />)}
      <defs><linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="#477eff" stopOpacity=".48" /><stop offset="1" stopColor="#477eff" stopOpacity="0" />
      </linearGradient></defs>
      {points.length > 1 && <polygon points={[[10, 183], ...points, [590, 183]].map(pair => pair.join(',')).join(' ')}
        fill={`url(#${fillId})`} />}
      <polyline points={points.map(pair => pair.join(',')).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinejoin="round" />
      {points.length <= 40 && points.map(([x, y], index) => <circle key={index} cx={x} cy={y} r="5" fill="var(--accent)">
        <title>{series[index].from + ' · ' + series[index][field]}</title>
      </circle>)}
    </svg>
    <div className="report-range"><span>{series[0].from}</span><span>{series.at(-1).to}</span></div>
    <p>Peak {format(series[peakIndex][field])} · Period starting {series[peakIndex].from}</p>
  </section>
}

function Departments({ rows, total }) {
  let position = 0
  const segments = rows.slice(0, 5)
  if (rows.length > 5) segments.push({ specialty: 'Other specialties',
    appointments: rows.slice(5).reduce((sum, row) => sum + row.appointments, 0) })
  const stops = segments.map(({ appointments }, index) => {
    const start = position
    position += appointments / total * 100
    return colors[index] + ' ' + start + '% ' + position + '%'
  })
  return <section className="panel report-departments">
    <h2>Appointments by specialty</h2>
    {!total ? <p>No scheduled appointments.</p> : <>
      <div className="report-ring" aria-hidden="true" style={{ background: 'conic-gradient(' + stops.join(',') + ')' }}>
        <strong>{format(total)}</strong>
      </div>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Specialty breakdown">
        <table><caption>{rows.length > 5 ? 'The final segment combines specialties after the first five.' : 'Department summary'}</caption>
          <thead><tr><th scope="col">Specialty</th><th scope="col">Count</th><th scope="col">Share</th></tr></thead>
          <tbody>{rows.map(({ specialty, appointments }, index) => <tr key={specialty}>
            <th scope="row"><span className="report-dot" style={{ background: colors[Math.min(index, 5)] }} />{specialty}</th>
            <td>{format(appointments)}</td><td>{(appointments / total * 100).toFixed(1)}%</td></tr>)}</tbody>
        </table>
      </div>
    </>}
  </section>
}

export function ReportCharts({ report: { totals, series, departments } }) {
  const fields = Object.keys(metrics).filter(field => Object.hasOwn(totals, field))
  const empty = fields.every(key => Number(totals[key]) === 0)
  return <>
    <div className="report-cards">{fields.map(key => {
      const { title, Icon } = metrics[key]
      return <section className="panel" key={key}><Icon aria-hidden="true" size={21} />
        <h2>{title}</h2><strong>{format(totals[key])}</strong></section>
    })}</div>
    {empty ? <p className="panel" role="status">No activity in your scope for this period.</p> : <>
      <div className="report-visuals">
        <Overview fields={fields} series={series} />
        {departments && <Departments rows={departments} total={totals.appointments} />}
      </div>
      <div className="panel table-scroll" tabIndex={0} role="region" aria-label="Period totals">
        <table><caption>Activity by period</caption><thead><tr><th scope="col">Period</th>
          {fields.map(field => <th key={field} scope="col">{metrics[field].title}</th>)}</tr></thead>
          <tbody>{series.map(row => <tr key={row.from}><th scope="row">{row.from}{row.from !== row.to && ' – ' + row.to}</th>
            {fields.map(field => <td key={field}>{format(row[field])}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </>}
  </>
}
