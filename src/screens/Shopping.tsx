import { useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery, ShoppingItem } from '../lib/types'
import { euros, fmtDateTime, fmtShort, todayISO } from '../lib/dates'

const statusLabel: Record<Delivery['status'], string> = {
  planned: 'Gepland',
  filled: 'In je Picnic-mandje',
  needs_order: 'Klaar om te bestellen',
  ordered: 'Besteld',
  fill_blocked: 'Even geduld',
  skipped: 'Overgeslagen',
}

export default function Shopping({ data }: { data: HouseholdData }) {
  const today = todayISO()
  const upcoming = data.deliveries.filter((d) => d.delivers_on >= today && d.status !== 'skipped')
  return (
    <>
      <header className="topbar"><h1>Boodschappen</h1></header>
      {upcoming.length === 0 && (
        <div className="card empty">
          <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
          <p className="muted">Nog geen boodschappenlijst. Die verschijnt hier zodra de planner jullie volgende boodschappen klaarzet.</p>
        </div>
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

  const items = [...d.shopping].sort((a, b) => a.item.localeCompare(b.item, 'nl'))
  const todo = items.filter((it) => !ticks[it.item])
  const done = items.filter((it) => ticks[it.item])
  const toggle = (it: ShoppingItem, on: boolean) => setTicks({ ...ticks, [it.item]: on })
  const row = (it: ShoppingItem) => (
    <label key={it.item} className={`shop-item ${ticks[it.item] ? 'done' : ''}`}>
      <input type="checkbox" checked={!!ticks[it.item]} onChange={(e) => toggle(it, e.target.checked)} />
      <span className="name">{it.item}</span>
      <span className="count">{it.count > 1 ? `${it.count}×` : ''}</span>
    </label>
  )

  return (
    <section className="card flush">
      <div className="delivery-head">
        <h3>{picnic ? 'Bezorging' : 'Boodschappen voor'} {fmtShort(d.delivers_on)}</h3>
        <span><span className={`pill ${d.status === 'needs_order' ? 'order' : ''}`}>{d.status === 'fill_blocked' ? 'Even geduld: Picnic is druk' : statusLabel[d.status]}</span></span>
        <p className="small muted">
          {[d.covers_from && d.covers_to && `Voor ${fmtShort(d.covers_from)} – ${fmtShort(d.covers_to)}`,
            `${d.item_count ?? items.length} producten`, d.total_cents && euros(d.total_cents)].filter(Boolean).join(' · ')}
        </p>
        {picnic && d.cutoff_at && d.status !== 'ordered' && (
          <p className="due">Bestel vóór {fmtDateTime(d.cutoff_at)}{d.slot_hint ? ` · kies ${d.slot_hint}` : ''}</p>
        )}
      </div>
      {items.length > 0 && (
        <div className="progress-row">
          <div className="bar"><div style={{ width: `${(done.length / items.length) * 100}%` }} /></div>
          <span>{done.length} van {items.length}</span>
        </div>
      )}
      <div className="shop-list">{todo.map(row)}</div>
      {done.length > 0 && (
        <details className="done-group">
          <summary>Afgevinkt ({done.length})</summary>
          <div className="shop-list">{done.map(row)}</div>
          <div style={{ padding: '0 16px 12px' }}>
            <button className="btn ghost small" onClick={() => setTicks({})}>Alles weer aanzetten</button>
          </div>
        </details>
      )}
    </section>
  )
}
