import { useCallback, useEffect, useRef, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import { euros, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { AH_APP, AH_LOGIN, STORE_NAME, activeDeal, ahBasketLink, ahReady, clearBasket, setAhReady, basketCount, basketTotal, priceToday, loadAisles, loadBasket, searchProducts, setCount, type Aisle, type BasketLine, type StoreProduct } from '../lib/shop'
import { BackIcon, ChevronIcon, CloseIcon, PlusIcon } from '../components/Icons'
import { Sheet, Toast, type ToastMsg } from '../components/ui'

/** Winkelen: search and browse our own copy of the store's range, and fill our own basket. */
export default function Winkelen({ data }: { data: HouseholdData }) {
  const hh = data.household.id
  const [basket, setBasket] = useState<BasketLine[]>([])
  const [term, setTerm] = useState('')
  const [aisle, setAisle] = useState<Aisle | null>(null)
  const [shelf, setShelf] = useState<string | null>(null)
  const [showBasket, setShowBasket] = useState(false)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const reload = useCallback(() => { loadBasket(hh).then(setBasket).catch((e) => setToast({ text: friendly(e) })) }, [hh])
  useEffect(() => {
    reload()
    const channel = supabase.channel(`basket-${hh}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'basket_items', filter: `household_id=eq.${hh}` }, reload)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [hh, reload])

  /** Change the count right away on screen, then save it; on failure show the saved basket again. */
  async function change(p: StoreProduct, count: number) {
    const before = basket
    setBasket((b) => {
      const rest = b.filter((l) => l.product.id !== p.id)
      const line = b.find((l) => l.product.id === p.id)
      return count > 0 ? (line ? b.map((l) => (l.product.id === p.id ? { ...l, count } : l)) : [...rest, { product: p, count, source: 'app' }]) : rest
    })
    try { await setCount(hh, p.id, count) } catch (e) { setBasket(before); setToast({ text: friendly(e) }) }
  }

  /** After the products are in the AH basket, our own basket starts empty again. */
  async function sent() {
    const before = basket
    setBasket([]); setShowBasket(false)
    try { await clearBasket(hh); setToast({ text: 'Mandje leeggemaakt. Kies bij AH een bezorgmoment en bestel.' }) }
    catch (e) { setBasket(before); setToast({ text: friendly(e) }) }
  }
  const countOf = (id: string) => basket.find((l) => l.product.id === id)?.count ?? 0
  const row = (p: StoreProduct) => <ProductRow key={p.id} p={p} count={countOf(p.id)} onChange={(n) => change(p, n)} />

  const searching = term.trim().length >= 2
  return (
    <>
      <header className="topbar">
        {aisle && !searching
          ? <button className="icon-btn" aria-label="Terug naar alle afdelingen" onClick={() => { setAisle(null); setShelf(null) }}><BackIcon /></button>
          : null}
        <div className="grow"><h1>{aisle && !searching ? aisle.name : 'Winkelen'}</h1>{!aisle && <span className="sub">{STORE_NAME}</span>}</div>
      </header>
      <form className="search-bar page" role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur() }}>
        <input type="search" enterKeyHint="search" placeholder={`Zoeken bij ${STORE_NAME}`} value={term}
          onChange={(e) => setTerm(e.target.value)} aria-label={`Zoeken bij ${STORE_NAME}`} />
        {term && <button type="button" className="icon-btn" aria-label="Zoeken wissen" onClick={() => setTerm('')}><CloseIcon /></button>}
      </form>

      {searching ? <Results key={term} load={() => searchProducts(term.trim())} row={row} empty="Niets gevonden. Probeer een ander woord." />
        : aisle ? <AisleView aisle={aisle} shelf={shelf} onShelf={setShelf} row={row} />
        : <Aisles onOpen={(a) => { setAisle(a); setShelf(null); window.scrollTo(0, 0) }} />}

      {basket.length > 0 && (
        <div className="order-bar">
          <button className="btn block" onClick={() => setShowBasket(true)}>
            Bekijk mandje · {basketCount(basket)} {basketCount(basket) === 1 ? 'product' : 'producten'} · {euros(basketTotal(basket, todayISO()))}
          </button>
        </div>
      )}
      {showBasket && <BasketSheet lines={basket} onChange={change} onClose={() => setShowBasket(false)} onSent={sent} />}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

/** Loads once and shows the products, with a friendly line while loading, on errors and when empty. */
function Results({ load, row, empty }: { load: () => Promise<StoreProduct[]>; row: (p: StoreProduct) => React.ReactNode; empty: string }) {
  const [items, setItems] = useState<StoreProduct[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadRef = useRef(load)
  useEffect(() => {
    let live = true
    const t = setTimeout(() => loadRef.current().then((r) => live && setItems(r)).catch((e) => live && setError(friendly(e))), 250)
    return () => { live = false; clearTimeout(t) }
  }, [])
  if (error) return <div className="card"><p className="error" role="alert">{error}</p></div>
  if (!items) return <p className="small muted" style={{ margin: '4px 4px 12px' }}>Zoeken…</p>
  if (!items.length) return <div className="card empty"><p className="muted">{empty}</p></div>
  return <section className="card flush"><div className="basket">{items.map(row)}</div></section>
}

function Aisles({ onOpen }: { onOpen: (a: Aisle) => void }) {
  const [aisles, setAisles] = useState<Aisle[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { loadAisles().then(setAisles).catch((e) => setError(friendly(e))) }, [])
  if (error) return <div className="card"><p className="error" role="alert">{error}</p></div>
  if (!aisles) return <div className="skel" style={{ height: 320 }} />
  return (
    <section className="card flush">
      {aisles.map((a) => (
        <button key={a.name} className="list-row aisle" onClick={() => onOpen(a)}>
          <span className="grow">{a.name}</span>
          <span className="small muted">{a.n}</span>
          <ChevronIcon />
        </button>
      ))}
    </section>
  )
}

function AisleView({ aisle, shelf, onShelf, row }: { aisle: Aisle; shelf: string | null; onShelf: (s: string | null) => void; row: (p: StoreProduct) => React.ReactNode }) {
  const shelves = [...aisle.shelves].sort((a, b) => a.name.localeCompare(b.name, 'nl'))
  const current = shelf ?? shelves[0]?.name ?? null
  return (
    <>
      <div className="shelves" role="tablist" aria-label="Schappen">
        {shelves.map((s) => (
          <button key={s.name} role="tab" aria-selected={s.name === current} className={`chip ${s.name === current ? 'on' : ''}`} onClick={() => onShelf(s.name)}>{s.name}</button>
        ))}
      </div>
      <Results key={`${aisle.name}/${current}`} load={() => searchProducts('', aisle.name, current ?? undefined)} row={row} empty="Hier staat nu niets." />
    </>
  )
}

function ProductRow({ p, count, onChange }: { p: StoreProduct; count: number; onChange: (n: number) => void }) {
  const deal = activeDeal(p, todayISO())
  return (
    <div className="basket-row">
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
      <span className="info">
        <span className="name">{p.name}</span>
        <span className="small muted">
          {p.unit}{p.unit && ' · '}
          {deal?.was != null && <><s>{euros(deal.was)}</s> </>}
          <b className={deal ? 'deal' : ''}>{euros(priceToday(p, todayISO()))}</b>
        </span>
        {deal && <span className="pill order bonus">Bonus · {deal.text}</span>}
      </span>
      {count > 0
        ? <span className="stepper">
            <button aria-label={count > 1 ? `Eén ${p.name} minder` : `${p.name} uit het mandje`} onClick={() => onChange(count - 1)}>{count > 1 ? '−' : <CloseIcon />}</button>
            <span className="n">{count}</span>
            <button aria-label={`Eén ${p.name} meer`} onClick={() => onChange(count + 1)}>+</button>
          </span>
        : <button className="add" aria-label={`${p.name} in het mandje`} onClick={() => onChange(1)}><PlusIcon /></button>}
    </div>
  )
}

function BasketSheet({ lines, onChange, onClose, onSent }: {
  lines: BasketLine[]; onChange: (p: StoreProduct, n: number) => void; onClose: () => void; onSent: () => void
}) {
  const [opened, setOpened] = useState(false)
  const [ready, setReady] = useState(ahReady)
  return (
    <Sheet label="Mandje" onClose={onClose}>
      <h2>Mandje</h2>
      <p className="small muted">{basketCount(lines)} producten · {euros(basketTotal(lines, todayISO()))}</p>
      <div className="basket">
        {lines.map((l) => <ProductRow key={l.product.id} p={l.product} count={l.count} onChange={(n) => onChange(l.product, n)} />)}
      </div>
      {!ready
        ? <AhFirstTime onDone={() => { setAhReady(true); setReady(true) }} />
        : !opened
        ? <>
          <a className="btn order block" href={ahBasketLink(lines)} target="_blank" rel="noopener" onClick={() => setOpened(true)}>Bestellen bij {STORE_NAME}</a>
          <p className="small muted" style={{ textAlign: 'center' }}>Dit zet alles in je eigen AH-mandje. Bezorgmoment kiezen en bestellen doe je bij AH.{' '}
            <button className="linklike" onClick={() => { setAhReady(false); setReady(false) }}>Hoe werkt het?</button></p>
        </>
        : <>
          <button className="btn order block" onClick={onSent}>Alles staat bij AH, mandje leegmaken</button>
          <button className="btn ghost block" onClick={() => setOpened(false)}>Nog niet, terug</button>
        </>}
    </Sheet>
  )
}

/** The first time on this phone: an AH account and being logged in are needed, the AH app is not. */
function AhFirstTime({ onDone }: { onDone: () => void }) {
  return (
    <div className="ah-guide">
      <h3>Zo bestel je bij {STORE_NAME}</h3>
      <ol>
        <li><b>Een gratis AH-account.</b> Nog geen account? Op de inlogpagina van AH kun je er een maken.
          <a className="btn ghost small" href={AH_LOGIN} target="_blank" rel="noopener">Inloggen of account maken</a></li>
        <li><b>Ingelogd op deze telefoon.</b> Log in op ah.nl in je browser, of in de AH-app. Dan komen de producten in jouw mandje.</li>
        <li><b>De AH-app is handig, maar niet nodig.</b> Bestellen kan ook gewoon op de website.
          <a className="btn ghost small" href={AH_APP} target="_blank" rel="noopener">AH-app downloaden</a></li>
      </ol>
      <button className="btn order block" onClick={onDone}>Ik ben ingelogd bij AH</button>
    </div>
  )
}
