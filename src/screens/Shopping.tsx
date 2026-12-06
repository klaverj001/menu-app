import { useCallback, useEffect, useRef, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery } from '../lib/types'
import { euros, fmtDateTime, fmtShort, fmtWd, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { PICNIC_APP, PICNIC_ERRORS, cachedBasket, picnic, saveBasket, type Basket, type Line, type Product } from '../lib/picnic'
import { CloseIcon, PlusIcon } from '../components/Icons'
import { Toast, type ToastMsg } from '../components/ui'
import AhBasket from '../components/AhBasket'

/** Winkelmandje: one basket per delivery. Albert Heijn: the products the planner picked, ordered with one
 *  button. Picnic: the real Picnic basket. No store: the planner's shopping list. */
export default function Shopping({ data }: { data: HouseholdData }) {
  const today = todayISO()
  const upcoming = data.deliveries.filter((d) => d.delivers_on >= today && d.status !== 'skipped')
  const open = upcoming.find((d) => d.status !== 'ordered')
  const ordered = upcoming.filter((d) => d.status === 'ordered')
  const store = data.household.store
  if (store === 'ah') return <AhDeliveries upcoming={upcoming} />
  return (
    <>
      <header className="topbar"><h1>Winkelmandje</h1></header>
      {store === 'picnic' && data.household.picnic_linked
        ? <PicnicBasket householdId={data.household.id} delivery={open} />
        : <PlainList delivery={open} hint={<StoreHint store={store} />} />}
      {ordered.map((d) => (
        <details key={d.id} className="card flush ordered">
          <summary className="list-row">
            <span className="grow"><b>Besteld</b> · bezorging {fmtShort(d.delivers_on)}<br />
              <span className="small muted">{[`${d.item_count ?? d.shopping.length} producten`, d.total_cents && euros(d.total_cents)].filter(Boolean).join(' · ')}</span></span>
          </summary>
          <div className="shop-list">{d.shopping.map((it) => <div key={it.item} className="shop-item"><span className="name">{it.item}</span><span className="count">{it.count > 1 ? `${it.count}×` : ''}</span></div>)}</div>
        </details>
      ))}
    </>
  )
}

/** Albert Heijn: a tab per coming delivery; it opens on the one from the menu link, else the first one still to order. */
function AhDeliveries({ upcoming }: { upcoming: Delivery[] }) {
  const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('d')
  const [pick, setPick] = useState<string | null>(asked)
  const current = upcoming.find((d) => d.id === pick) ?? upcoming.find((d) => d.status !== 'ordered') ?? upcoming[0]
  return (
    <>
      <header className="topbar"><h1>Winkelmandje</h1></header>
      {upcoming.length > 1 && (
        <div className="shelves" role="tablist" aria-label="Bezorgingen">
          {upcoming.map((d) => (
            <button key={d.id} role="tab" aria-selected={d.id === current?.id} className={`chip ${d.id === current?.id ? 'on' : ''}`}
              onClick={() => setPick(d.id)}>{fmtWd(d.delivers_on)} {fmtShort(d.delivers_on)}{d.status === 'ordered' ? ' · besteld' : ''}</button>
          ))}
        </div>
      )}
      {current
        ? <AhBasket key={current.id} delivery={current} />
        : <div className="card empty"><p className="muted">Nog geen bezorging gepland. Zodra de planner het menu maakt, staat hier het mandje voor de eerstvolgende bezorging.</p></div>}
    </>
  )
}

function PicnicBasket({ householdId, delivery }: { householdId: string; delivery?: Delivery }) {
  const cached = cachedBasket(householdId)
  const [basket, setBasketState] = useState<Basket | null>(cached?.basket ?? null)
  const [seenAt, setSeenAt] = useState<number | null>(cached?.at ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const setBasket = useCallback((b: Basket) => { setBasketState(b); setSeenAt(Date.now()); saveBasket(householdId, b) }, [householdId])

  const load = useCallback(() => {
    picnic.basket(householdId).then((b) => { setBasket(b); setError(null) }).catch((e) => setError(friendly(e, PICNIC_ERRORS)))
  }, [householdId, setBasket])
  // Ask Picnic at most every 2 minutes; otherwise the saved basket is fresh enough.
  useEffect(() => { if (!cached || Date.now() - cached.at > 2 * 60_000) load() }, [load])   // eslint-disable-line react-hooks/exhaustive-deps

  // Taps on − and + are gathered for a moment and sent as one change per product.
  const pending = useRef(new Map<string, number>())
  const timer = useRef<number | undefined>(undefined)
  function bump(l: Line, delta: number) {
    if (!basket) return
    const lines = basket.lines.map((x) => (x.id === l.id ? { ...x, count: x.count + delta } : x)).filter((x) => x.count > 0)
    setBasketState({ ...basket, lines, total_count: basket.total_count + delta })
    pending.current.set(l.id, (pending.current.get(l.id) ?? 0) + delta)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(flush, 900)
  }
  async function flush() {
    const changes = [...pending.current.entries()].filter(([, d]) => d !== 0)
    pending.current.clear()
    let last: Basket | null = null
    try {
      for (const [id, d] of changes) last = d > 0 ? await picnic.add(householdId, id, d) : await picnic.remove(householdId, id, -d)
      if (last) setBasket(last)
    } catch (e) { setToast({ text: friendly(e, PICNIC_ERRORS) }); load() }
  }

  async function change(p: Product, delta: number) {
    setBusy(p.id)
    try {
      const next = delta > 0 ? await picnic.add(householdId, p.id, delta) : await picnic.remove(householdId, p.id, -delta)
      setBasket(next)
      return true
    } catch (e) { setToast({ text: friendly(e, PICNIC_ERRORS) }); return false }
    finally { setBusy(null) }
  }
  async function removeLine(l: Line) {
    if (await change(l, -l.count)) setToast({ text: `${l.name} verwijderd`, undo: () => { change(l, l.count) } })
  }
  async function add(p: Product) {
    if (await change(p, 1)) setToast({ text: `${p.name} toegevoegd` })
  }
  const stale = error && basket && seenAt

  return (
    <>
      <Search householdId={householdId} onAdd={add} busy={busy} />
      {delivery && delivery.cutoff_at && (
        <p className="basket-due">Voor de bezorging van {fmtShort(delivery.delivers_on)} · bestel vóór {fmtDateTime(delivery.cutoff_at)}{delivery.slot_hint ? ` · kies ${delivery.slot_hint}` : ''}</p>
      )}
      {error && <div className="card"><p className="error" role="alert">{error}</p>{stale && <p className="small muted">Je ziet het mandje van {new Date(seenAt!).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}.</p>}</div>}
      {!basket && !error && <div className="card"><p className="muted">Mandje ophalen bij Picnic…</p></div>}
      {basket && basket.lines.length === 0 && <div className="card empty"><p className="muted">Je Picnic-mandje is leeg. De planner vult het voor de volgende bezorging.</p></div>}
      {basket && basket.lines.length > 0 && (
        <section className="card flush">
          <div className="basket">
            {basket.lines.map((l) => (
              <div key={l.id} className={`basket-row ${busy === l.id ? 'busy' : ''}`}>
                {l.image ? <img src={l.image} alt="" loading="lazy" /> : <span className="noimg" />}
                <span className="info">
                  <span className="name">{l.name}</span>
                  <span className="small muted">{[l.unit, l.price != null && euros(l.price)].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="stepper">
                  <button aria-label={l.count > 1 ? `Eén ${l.name} minder` : `${l.name} verwijderen`} disabled={!!busy}
                    onClick={() => (l.count > 1 ? bump(l, -1) : removeLine(l))}>{l.count > 1 ? '−' : <CloseIcon />}</button>
                  <span className="n">{l.count}</span>
                  <button aria-label={`Eén ${l.name} meer`} disabled={!!busy} onClick={() => bump(l, 1)}>+</button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {basket && basket.lines.length > 0 && (
        <div className="order-bar">
          <a className="btn order block" href={PICNIC_APP}>Bestellen in Picnic{basket.total_cents != null ? ` · ${euros(basket.total_cents)}` : ''}</a>
          <p className="small muted">Je kiest het tijdvak en bestelt in de Picnic-app. {basket.total_count} producten.</p>
        </div>
      )}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

function Search({ householdId, onAdd, busy }: { householdId: string; onAdd: (p: Product) => void; busy: string | null }) {
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<Product[] | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | string>('idle')
  const asked = useRef('')

  async function go(e: React.FormEvent) {
    e.preventDefault()
    const q = term.trim()
    if (!q) return
    asked.current = q
    setState('loading')
    try {
      const items = await picnic.search(householdId, q)
      if (asked.current === q) { setResults(items); setState('idle') }
    } catch (err) { setState(friendly(err, PICNIC_ERRORS)) }
  }
  const close = () => { setTerm(''); setResults(null); setState('idle') }

  return (
    <section className="search">
      <form onSubmit={go} className="search-bar" role="search">
        <input type="search" enterKeyHint="search" placeholder="Iets anders zoeken bij Picnic" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Zoeken bij Picnic" />
        {(results || term) && <button type="button" className="icon-btn" aria-label="Zoeken sluiten" onClick={close}><CloseIcon /></button>}
      </form>
      {state === 'loading' && <p className="small muted">Zoeken…</p>}
      {state !== 'idle' && state !== 'loading' && <p className="error" role="alert">{state}</p>}
      {results && (
        <div className="card flush">
          {results.length === 0 && <p className="muted" style={{ padding: 16 }}>Niets gevonden. Probeer een ander woord.</p>}
          <div className="basket">
            {results.map((p) => (
              <div key={p.id} className={`basket-row ${busy === p.id ? 'busy' : ''}`}>
                {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
                <span className="info">
                  <span className="name">{p.name}</span>
                  <span className="small muted">{[p.unit, p.price != null && euros(p.price)].filter(Boolean).join(' · ')}</span>
                </span>
                <button className="add" aria-label={`${p.name} toevoegen`} disabled={!!busy} onClick={() => onAdd(p)}><PlusIcon /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

/** Households without Picnic: just the list of what to buy, and a way to link Picnic. */
/** What to do with the list, depending on where the household shops. */
function StoreHint({ store }: { store: 'ah' | 'picnic' | null }) {
  if (store === 'picnic') return <div className="card"><p className="muted">Koppel je Picnic-account, dan staat hier je echte Picnic-mandje.</p><a className="btn small" href="#/household">Picnic koppelen</a></div>
  return <div className="card"><p className="muted">Doen jullie boodschappen bij Albert Heijn of Picnic? Kies het onder Huishouden, dan kun je vanuit de app bestellen.</p><a className="btn small" href="#/household">Winkel kiezen</a></div>
}

function PlainList({ delivery, hint: link }: { delivery?: Delivery; hint: React.ReactNode }) {
  if (!delivery) return <>{link}<div className="card empty"><p className="muted">Nog geen boodschappenlijst. Die verschijnt hier zodra de planner jullie volgende boodschappen klaarzet.</p></div></>
  const items = [...delivery.shopping].sort((a, b) => a.item.localeCompare(b.item, 'nl'))
  return (
    <>{link}
    <section className="card flush">
      <div className="list-head"><h3>Boodschappen voor {fmtShort(delivery.delivers_on)}</h3></div>
      <div className="shop-list">{items.map((it) => <div key={it.item} className="shop-item"><span className="name">{it.item}</span><span className="count">{it.count > 1 ? `${it.count}×` : ''}</span></div>)}</div>
    </section>
    </>
  )
}
