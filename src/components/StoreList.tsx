// "Zelf naar de winkel": the delivery's shopping list to tick off in the store. Tap a product and it turns green,
// as if it went into your cart; every phone of the household sees the ticks (deliveries is live). "Klaar" folds the
// list into a done card. "Kopieer lijst" puts what is still open on the clipboard or in the share sheet.
// The list is in walking order (lib/aisles): groente en fruit first, diepvries last, unless the household set its
// own route through its store ("Route aanpassen"; households.aisle_order, shared by everyone in the household).
// "Niet verkrijgbaar?": the line shows the planner's alternative (`alt`) and that is what you tick off; when there is
// none, or the store doesn't have that either, the planner is asked for something else (a 'missing' note).
// With shops chosen (Huishouden), each line shows its cheapest shop and this week's offers for it, and "Per winkel"
// groups the list by that shop (lib/compare, filled by the engine; no AI).
import { useEffect, useRef, useState } from 'react'
import type { Delivery, ShoppingItem } from '../lib/types'
import { euros, fmtLong, fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { askAlternative, listText, markOrdered, setChecked, setMissing, useSecondAlt } from '../lib/shop'
import { AISLES, byAisle, routeOrder, useCategories, type Aisle } from '../lib/aisles'
import { supabase } from '../lib/supabase'
import { SHOPS, loadCompare, loadDeals, shopName, type Deal, type PriceRow } from '../lib/compare'
import { CheckIcon, SwapIcon } from './Icons'
import { Sheet, Toast, type ToastMsg } from './ui'

type Props = { delivery: Delivery; householdId: string; aisleOrder: string[] | null; shops: string[]; onChange: () => void; asked: string[] }

export default function StoreList({ delivery, householdId, aisleOrder, shops, onChange, asked }: Props) {
  // Where each line is cheapest, and offers for it, at the household's shops.
  const [prices, setPrices] = useState<PriceRow[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const shopKey = shops.join(',')
  useEffect(() => {
    if (!shopKey) { setPrices([]); setDeals([]); return }
    const load = () => {
      loadCompare(householdId).then((r) => setPrices(r.filter((x) => x.delivery_id === delivery.id))).catch(() => {})
      loadDeals(householdId).then(setDeals).catch(() => {})
    }
    load()
    const ch = supabase.channel(`list-prices-${delivery.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'price_compare', filter: `household_id=eq.${householdId}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [householdId, delivery.id, shopKey])
  const cheapest = (item: string) => prices.filter((p) => p.item === item && shops.includes(p.chain)).sort((a, b) => a.cost_cents - b.cost_cents)[0]
  const dealsFor = (item: string) => deals.filter((d) => d.item === item && shops.includes(d.offer.chain) && d.offer.valid_to >= delivery.delivers_on && d.offer.valid_from <= delivery.delivers_on)
  const perShopKey = `per-shop-${householdId}`
  const [perShop, setPerShop] = useState(() => localStorage.getItem(perShopKey) === '1')
  const togglePerShop = () => { const v = !perShop; setPerShop(v); localStorage.setItem(perShopKey, v ? '1' : '0') }
  // The "Niet verkrijgbaar" sheet: which line, and whether it shows the first or the second alternative.
  const [noStock, setNoStock] = useState<{ it: ShoppingItem; second: boolean } | null>(null)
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
  // count 0 = only for dinners nobody is home for ("Niet thuis eten"): off the list until they are home.
  const open = delivery.shopping.filter((i) => i.count > 0).map((i) => ({ ...i, checked: mine[i.item] ?? !!i.checked }))
  // "Per winkel": one block per shop (its own aisles inside), in the order of the shops; lines no shop has go last.
  const shopOf = (it: ShoppingItem) => cheapest(it.item)?.chain ?? ''
  const groups = perShop && prices.length
    ? [...SHOPS.map((s) => s.id as string), ''].flatMap((c) => {
        const mineHere = open.filter((it) => shopOf(it) === c)
        if (!mineHere.length) return []
        return [{ aisle: (c ? shopName(c) : 'Overal te krijgen') as Aisle, items: byAisle(mineHere, cats, route).flatMap((g) => g.items) }]
      })
    : byAisle(open, cats, route)
  const items = groups.flatMap((g) => g.items)
  const done = items.filter((i) => i.checked).length
  const finished = delivery.status === 'ordered'

  async function tick(item: string, checked: boolean) {
    setMine((m) => ({ ...m, [item]: checked }))
    try { await setChecked(delivery.id, item, checked) }
    catch (e) { setMine((m) => { const n = { ...m }; delete n[item]; return n }); setToast({ text: friendly(e) }) }
  }

  async function takeAlt(it: ShoppingItem, second: boolean) {
    setNoStock(null)
    try { await (second ? useSecondAlt(delivery.id, it.item) : setMissing(delivery.id, it.item, true)); onChange() }
    catch (e) { setToast({ text: friendly(e) }) }
  }
  async function ask(it: ShoppingItem) {
    setNoStock(null)
    try {
      if (!it.missing) await setMissing(delivery.id, it.item, true)
      await askAlternative(householdId, delivery.delivers_on, it.item)
      setToast({ text: 'Gevraagd. De planner zoekt iets anders, meestal binnen een paar minuten.' })
      onChange()
    } catch (e) { setToast({ text: friendly(e) }) }
  }
  async function haveIt(it: ShoppingItem) {
    setNoStock(null)
    try { await setMissing(delivery.id, it.item, false); onChange() } catch (e) { setToast({ text: friendly(e) }) }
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
      <section className="card flush shop-card">
        <div className="shop-top">
          <div className="shop-progress">
            <b>{done} van {items.length}</b> <span className="muted">in je mandje</span>
            <div className="bar" aria-hidden><div style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} /></div>
          </div>
          <div className="shop-actions">
            {prices.length > 0 && <button className={`chip ${perShop ? 'on' : ''}`} aria-pressed={perShop} onClick={togglePerShop}>Per winkel</button>}
            <button className="chip" onClick={() => setEditing(true)}>Route</button>
            <button className="chip" onClick={copy}>Kopieer lijst</button>
          </div>
        </div>
        <div className="tick-list">
          {groups.map((g) => {
            // In the store you walk the aisle: what is still to get first, what is in the cart sinks to the bottom.
            const left = g.items.filter((i) => !i.checked)
            const rows = [...left, ...g.items.filter((i) => i.checked)]
            return (
              <div key={g.aisle} className={`aisle${left.length ? '' : ' aisle-done'}`}>
                <h4 className="aisle-name">
                  <span>{g.aisle}</span>
                  <span className="aisle-count">{left.length ? `${g.items.length - left.length}/${g.items.length}` : <CheckIcon />}</span>
                </h4>
                {rows.map((it) => (
                  <div key={it.item} className={`shop-row${it.checked ? ' done' : ''}`}>
                    <label className="shop-item">
                      <input type="checkbox" checked={it.checked} onChange={(e) => tick(it.item, e.target.checked)} />
                      <span className="name">
                        {it.count > 1 && <span className="qty">{it.count}×</span>}
                        {it.missing ? <>
                          <s className="was">{it.item}</s>
                          {asked.includes(it.item) ? <span className="alt wait">De planner zoekt iets anders…</span>
                            : it.alt ? <span className="alt">{it.alt}</span> : null}
                        </> : it.item}
                        {it.extra_for && <span className="small muted"> · extra voor {fmtShort(it.extra_for)}</span>}
                        {(() => {
                          const c = cheapest(it.item)
                          const ds = dealsFor(it.item)
                          if (!c && !ds.length) return null
                          return (
                            <span className="shop-hint small">
                              {c && !perShop && <span className="muted">{shopName(c.chain)} {euros(c.cost_cents)}</span>}
                              {c && perShop && <span className="muted">{euros(c.cost_cents)}</span>}
                              {ds.slice(0, 2).map((d) => <span key={d.offer.id} className="deal-tag">{shopName(d.offer.chain)}: {d.offer.deal ?? 'aanbieding'}{d.offer.price_cents != null ? ` ${euros(d.offer.price_cents)}` : ''}</span>)}
                            </span>
                          )
                        })()}
                      </span>
                    </label>
                    {!it.checked && (
                      <button className="no-stock" aria-label={`${it.item} niet verkrijgbaar`} onClick={() => setNoStock({ it, second: false })}><SwapIcon /></button>
                    )}
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      </section>
      <div className="order-bar">
        <button className="btn order block" onClick={() => finish(true)}>Klaar met boodschappen</button>
      </div>
      {noStock && (() => {
        const { it, second } = noStock
        const waiting = asked.includes(it.item)
        // What to offer now: before marking, the first alternative; after "ook niet verkrijgbaar", the second one.
        // A line already marked missing shows its current alternative, and offers the second one if it is still there.
        const offer = !it.missing ? (second ? it.alt2 : it.alt) : (second ? it.alt2 : undefined)
        const notEither = () => (offer === it.alt && it.alt2 && !second) || (it.missing && it.alt2 && !second)
          ? setNoStock({ it, second: true }) : ask(it)
        return (
          <Sheet label="Niet verkrijgbaar" onClose={() => setNoStock(null)}>
            <div className="body top stack" style={{ gap: 12 }}>
              <h2>{it.missing && !second ? it.item : `${it.missing || second ? it.alt : it.item} niet verkrijgbaar?`}</h2>
              {offer ? (
                <>
                  <p className="muted">Neem dan dit, dat past ook in het recept:</p>
                  <p className="alt-big">{offer}</p>
                  <button className="btn block" onClick={() => takeAlt(it, second)}>Dat neem ik</button>
                  <button className="btn ghost block" onClick={notEither}>Dat is ook niet verkrijgbaar</button>
                </>
              ) : it.missing && !second ? (
                <>
                  {it.alt && !waiting && <p className="muted">In plaats daarvan: <b>{it.alt}</b></p>}
                  {it.alt && !waiting && <button className="btn ghost block" onClick={notEither}>{it.alt} is ook niet verkrijgbaar</button>}
                  <button className="btn ghost block" onClick={() => haveIt(it)}>Toch gevonden</button>
                </>
              ) : (
                <>
                  <p className="muted">De planner zoekt iets anders dat in het recept past, meestal binnen een paar minuten. Je krijgt een melding en het staat dan hier op de lijst.</p>
                  <button className="btn block" onClick={() => ask(it)}>Vraag de planner</button>
                </>
              )}
              <button className="btn ghost block" onClick={() => setNoStock(null)}>Annuleren</button>
            </div>
          </Sheet>
        )
      })()}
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
