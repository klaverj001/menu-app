// "Zelf naar de winkel": the delivery's shopping list to tick off in the store. Tap a product and it turns green,
// as if it went into your cart; every phone of the household sees the ticks (deliveries is live). "Klaar" folds the
// list into a done card. "Kopieer lijst" puts what is still open on the clipboard or in the share sheet.
// The list is in walking order (lib/aisles): groente en fruit first, diepvries last, unless the household set its
// own route through its store ("Route aanpassen"; households.aisle_order, shared by everyone in the household).
import { useEffect, useRef, useState } from 'react'
import type { Delivery } from '../lib/types'
import { fmtLong, fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { listText, markOrdered, setChecked } from '../lib/shop'
import { AISLES, byAisle, routeOrder, useCategories, type Aisle } from '../lib/aisles'
import { supabase } from '../lib/supabase'
import { CheckIcon } from './Icons'
import { Sheet, Toast, type ToastMsg } from './ui'

type Props = { delivery: Delivery; householdId: string; aisleOrder: string[] | null; onChange: () => void }

export default function StoreList({ delivery, householdId, aisleOrder, onChange }: Props) {
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const [route, setRoute] = useState<Aisle[]>(() => routeOrder(aisleOrder))
  const [editing, setEditing] = useState(false)
  // A saved order from the server (another phone, or our own save coming back) replaces the shown one,
  // except while the route sheet is open: then the taps on this phone win.
  const editingRef = useRef(false)
  editingRef.current = editing
  useEffect(() => { if (!editingRef.current) setRoute(routeOrder(aisleOrder)) }, [aisleOrder])
  // Ticks show at once; the database (and the other phones) follow. A server update clears the local ones.
  const [mine, setMine] = useState<Record<string, boolean>>({})
  useEffect(() => setMine({}), [delivery.shopping])
  const cats = useCategories(delivery.id)
  const groups = byAisle(delivery.shopping.map((i) => ({ ...i, checked: mine[i.item] ?? !!i.checked })), cats, route)
  const items = groups.flatMap((g) => g.items)
  const done = items.filter((i) => i.checked).length
  const finished = delivery.status === 'ordered'

  async function tick(item: string, checked: boolean) {
    setMine((m) => ({ ...m, [item]: checked }))
    try { await setChecked(delivery.id, item, checked) }
    catch (e) { setMine((m) => { const n = { ...m }; delete n[item]; return n }); setToast({ text: friendly(e) }) }
  }

  async function finish(isDone: boolean) {
    const left = items.length - done
    if (isDone && left && !confirm(`Nog ${left} ${left === 1 ? 'product' : 'producten'} niet afgevinkt. Toch klaar?`)) return
    try { await markOrdered(delivery.id, isDone) } catch (e) { setToast({ text: friendly(e) }) }
  }

  function move(i: number, by: -1 | 1) {
    const next = [...route]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setRoute(next)
  }
  /** Close the route sheet and save once (null = back to the default order). The other phones get it on their next load. */
  async function closeRoute(next: Aisle[] | null = route) {
    setEditing(false)
    const same = next ? next.join('|') === routeOrder(aisleOrder).join('|') : !aisleOrder
    if (same) return
    setRoute(next ?? [...AISLES])
    const { error } = await supabase.rpc('set_aisle_order', { p_household: householdId, p_order: next })
    if (error) setToast({ text: friendly(error) })
    onChange()
  }

  async function copy() {
    const text = listText(items)
    if (!text) { setToast({ text: 'Alles is al afgevinkt' }); return }
    try {
      if (navigator.share) await navigator.share({ title: `Boodschappen ${fmtShort(delivery.delivers_on)}`, text })
      else { await navigator.clipboard.writeText(text); setToast({ text: 'Lijst gekopieerd' }) }
    } catch { /* share sheet closed */ }
  }

  const head = (
    <div className="delivery-head">
      <h2>Boodschappen voor {fmtLong(delivery.delivers_on)}</h2>
      {delivery.covers_from && delivery.covers_to && (
        <p className="small muted">Voor de maaltijden van {fmtShort(delivery.covers_from)} t/m {fmtShort(delivery.covers_to)}</p>
      )}
    </div>
  )

  if (finished) return (
    <>
      {head}
      <section className="card done-card">
        <span className="done-check"><CheckIcon /></span>
        <h3>Boodschappen gedaan</h3>
        <p className="small muted">{done} van {items.length} producten in je mandje</p>
        <button className="btn ghost small" onClick={() => finish(false)}>Toch nog niet klaar</button>
      </section>
      <Toast msg={toast} onDone={() => setToast(null)} />
    </>
  )

  return (
    <>
      {head}
      <section className="card flush">
        <div className="list-head tick-head">
          <h3>{done} van {items.length} in je mandje</h3>
          <span className="row" style={{ gap: 4 }}>
            <button className="btn ghost small" onClick={() => setEditing(true)}>Route</button>
            <button className="btn ghost small" onClick={copy}>Kopieer lijst</button>
          </span>
        </div>
        <div className="progress-row" aria-hidden><div className="bar"><div style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} /></div></div>
        <div className="shop-list tick-list">
          {groups.map((g) => (
            <div key={g.aisle} className="aisle">
              <h4 className="aisle-name">{g.aisle}</h4>
              {g.items.map((it) => (
                <label key={it.item} className={`shop-item${it.checked ? ' done' : ''}`}>
                  <input type="checkbox" checked={it.checked} onChange={(e) => tick(it.item, e.target.checked)} />
                  <span className="name">{it.item}</span>
                  <span className="count">{it.count > 1 ? `${it.count}×` : ''}</span>
                </label>
              ))}
            </div>
          ))}
        </div>
      </section>
      <div className="order-bar">
        <button className="btn order block" onClick={() => finish(true)}>Klaar met boodschappen</button>
      </div>
      {editing && (
        <Sheet label="Route door de winkel" onClose={() => closeRoute()}>
          <div className="body top stack" style={{ gap: 12 }}>
            <h2>Jouw route door de winkel</h2>
            <p className="muted">Zet de afdelingen in de volgorde waarin je door je winkel loopt. De lijst volgt die volgorde, ook voor de anderen in je huishouden en voor de volgende keren.</p>
            <ol className="route-list">
              {route.map((a, i) => (
                <li key={a}>
                  <span className="grow">{a}</span>
                  <button className="icon-btn flat" aria-label={`${a} eerder`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button className="icon-btn flat" aria-label={`${a} later`} disabled={i === route.length - 1} onClick={() => move(i, 1)}>↓</button>
                </li>
              ))}
            </ol>
            <button className="btn block" onClick={() => closeRoute()}>Klaar</button>
            {aisleOrder && <button className="btn ghost block" onClick={() => closeRoute(null)}>Terug naar de standaard volgorde</button>}
          </div>
        </Sheet>
      )}
      <Toast msg={toast} onDone={() => setToast(null)} />
    </>
  )
}
