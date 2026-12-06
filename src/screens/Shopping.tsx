import { useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery } from '../lib/types'
import { euros, fmtDateTime, fmtShort, todayISO } from '../lib/dates'

const statusLabel: Record<Delivery['status'], string> = {
  planned: 'Planned',
  filled: 'In the Picnic cart',
  needs_order: 'Ready to order',
  ordered: 'Ordered',
  fill_blocked: 'Picnic busy, retrying',
  skipped: 'Skipped',
}

export default function Shopping({ data }: { data: HouseholdData }) {
  const today = todayISO()
  const upcoming = data.deliveries.filter((d) => d.delivers_on >= today && d.status !== 'skipped')
  return (
    <>
      <header className="topbar"><h1>Groceries</h1></header>
      {upcoming.length === 0 && (
        <div className="card"><p className="muted">No shopping list yet. It appears here when Claude has planned your next groceries.</p></div>
      )}
      {upcoming.map((d) => <DeliveryCard key={d.id} d={d} picnic={data.household.picnic_linked} />)}
    </>
  )
}

function DeliveryCard({ d, picnic }: { d: Delivery; picnic: boolean }) {
  // Ticks are per phone (handy in the shop), not shared.
  const key = `ticks-${d.id}`
  const [ticks, setTicks] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem(key) ?? '{}'))
  useEffect(() => { localStorage.setItem(key, JSON.stringify(ticks)) }, [key, ticks])

  const items = [...d.shopping].sort((a, b) => a.item.localeCompare(b.item))
  return (
    <section className="card">
      <div className="spread">
        <h2>{picnic ? 'Delivery' : 'Shop for'} {fmtShort(d.delivers_on)}</h2>
        <span className={`badge ${d.status === 'needs_order' ? 'accent' : ''}`}>{statusLabel[d.status]}</span>
      </div>
      <p className="small muted">
        {d.covers_from && d.covers_to ? `For ${fmtShort(d.covers_from)} – ${fmtShort(d.covers_to)}. ` : ''}
        {d.item_count ?? items.length} items{d.total_cents ? ` · ${euros(d.total_cents)}` : ''}
        {picnic && d.slot_hint ? ` · slot ${d.slot_hint}` : ''}
        {picnic && d.cutoff_at && d.status !== 'ordered' ? ` · order before ${fmtDateTime(d.cutoff_at)}` : ''}
      </p>
      <div>
        {items.map((it) => (
          <label key={it.item} className={`shop-item ${ticks[it.item] ? 'done' : ''}`}>
            <input type="checkbox" checked={!!ticks[it.item]} onChange={(e) => setTicks({ ...ticks, [it.item]: e.target.checked })} />
            <span className="name">{it.item}</span>
            <span className="muted">{it.count > 1 ? `×${it.count}` : ''}</span>
          </label>
        ))}
      </div>
    </section>
  )
}
