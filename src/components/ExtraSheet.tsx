// "Iets extra?" for one day: guests for dinner (more portions, instantly), a different dinner for them (the planner),
// and drinks and snacks for that day (they come with the last delivery still to order that arrives by then).
import { useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { PlanDay } from '../lib/types'
import { euros, fmtLong, fmtShort, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { addExtra, askDinner, deliveryBy, extrasAfter, setExtraCount, setGuests } from '../lib/extras'
import { loadProducts, loadSupplies, searchProducts, type Supply, type SupplyProduct } from '../lib/supplies'
import { Sheet } from './ui'

type Props = { data: HouseholdData; day: PlanDay; ordered: boolean; onClose: () => void; toast: (text: string) => void; onChange: () => void }

export default function ExtraSheet({ data, day, ordered, onClose, toast, onChange }: Props) {
  const hh = data.household.id
  const today = todayISO()
  const [guests, setG] = useState(day.guests)
  const [wish, setWish] = useState('')
  const [q, setQ] = useState('')
  const [found, setFound] = useState<SupplyProduct[] | null>(null)
  const [mine, setMine] = useState<{ s: Supply; p?: SupplyProduct }[]>([])
  const [prods, setProds] = useState<Map<string, SupplyProduct>>(new Map())
  const extras = data.extras.filter((x) => x.once_for === day.day)
  const by = deliveryBy(data.deliveries, day.day, today)
  const late = extras.filter((x) => !x.on_delivery)
  const lateTo = late.length && late.every((x) => x.once_after) ? data.deliveries.find((d) => d.id === late[0].on_delivery) : undefined

  // Quick picks: the household's own drinks and snacks.
  useEffect(() => {
    loadSupplies(hh).then(async (l) => {
      const pick = l.filter((s) => s.kind === 'Drinken' || s.kind === 'Snacks')
      const ps = await loadProducts(pick.map((s) => s.ah_id).filter(Boolean) as string[])
      setMine(pick.map((s) => ({ s, p: s.ah_id ? ps.get(s.ah_id) : undefined })))
    }).catch(() => {})
  }, [hh])
  useEffect(() => {
    loadProducts(extras.map((x) => x.ah_id).filter(Boolean) as string[]).then(setProds).catch(() => {})
  }, [data.extras]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return }
    const t = setTimeout(() => { searchProducts(q).then(setFound).catch(() => setFound([])) }, 300)
    return () => clearTimeout(t)
  }, [q])

  async function saveGuests(n: number) {
    setG(n)
    try { await setGuests(hh, day.day, n); onChange() } catch (e) { toast(friendly(e)); setG(day.guests) }
  }
  async function add(p: SupplyProduct | { name: string }) {
    const have = extras.find((x) => ('id' in p && p.id ? x.ah_id === p.id : x.name === p.name))
    try {
      if (have) await setExtraCount(hh, have.id, have.count + 1)
      else await addExtra(hh, day.day, p, 1, false)
      setQ(''); onChange()
    } catch (e) { toast(friendly(e)) }
  }
  async function count(x: Supply, n: number) {
    try { await setExtraCount(hh, x.id, n); onChange() } catch (e) { toast(friendly(e)) }
  }
  async function sendWish() {
    try { await askDinner(hh, day.day, guests, wish.trim()); setWish(''); toast('Gevraagd. De planner zet een ander avondeten op deze dag, meestal binnen een paar minuten.') }
    catch (e) { toast(friendly(e)) }
  }

  const size = data.people
  return (
    <Sheet label={`Iets extra op ${fmtLong(day.day)}`} onClose={onClose}>
      <div className="body top stack" style={{ gap: 16 }}>
        <h2>Iets extra op {fmtLong(day.day)}?</h2>

        {day.dinner && !day.away && (
          <section className="stack" style={{ gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span><b>Eten er gasten mee?</b><br /><span className="small muted">{guests
                ? `Het avondeten wordt voor ${size + guests} personen`
                : 'Dan komt er meer van het avondeten op de lijst'}</span></span>
              <span className="stepper">
                <button aria-label="Een gast minder" disabled={guests <= 0} onClick={() => saveGuests(guests - 1)}>−</button>
                <span className="n">{guests}</span>
                <button aria-label="Een gast meer" disabled={guests >= 30} onClick={() => saveGuests(guests + 1)}>+</button>
              </span>
            </div>
            {ordered && guests > 0 && <p className="small muted">De boodschappen voor die dag zijn al besteld. Wat je erbij moet kopen staat bij die dag in het menu.</p>}
            {!ordered && (
              <div className="card wish-box stack" style={{ gap: 6 }}>
                <label htmlFor="guest-wish"><b>Liever iets anders voor de visite?</b><br /><span className="small muted">Bijv. "iets feestelijks", "gourmetten" of "lasagne". De planner zet het op deze dag, met de boodschappen erbij.</span></label>
                <div className="row">
                  <input id="guest-wish" type="text" className="grow" maxLength={200} value={wish} onChange={(e) => setWish(e.target.value)} />
                  <button className="btn small" disabled={!wish.trim()} onClick={sendWish}>Vraag</button>
                </div>
              </div>
            )}
          </section>
        )}

        <section className="stack" style={{ gap: 8 }}>
          <b>Drinken en snacks</b>
          <p className="small muted">{by
            ? `Komt mee met de bezorging van ${fmtShort(by.delivers_on)}.`
            : 'Er komt vóór die dag geen bezorging meer die nog open staat.'}</p>
          {extras.length > 0 && (
            <div className="card flush">
              {extras.map((x) => {
                const p = x.ah_id ? prods.get(x.ah_id) : undefined
                return (
                  <div key={x.id} className="list-row">
                    <span className="grow"><b className="small">{x.name}</b>{p && <><br /><span className="small muted">{p.unit} · {euros(p.price_cents)}</span></>}</span>
                    <span className="stepper">
                      <button aria-label={`Eén ${x.name} minder`} onClick={() => count(x, x.count - 1)}>−</button>
                      <span className="n">{x.count}</span>
                      <button aria-label={`Eén ${x.name} meer`} disabled={x.count >= 50} onClick={() => count(x, x.count + 1)}>+</button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
          {late.length > 0 && !lateTo && (
            <div className="banner" role="status">
              <span className="headline">Niet op tijd met een bezorging</span>
              <p>Haal {late.map((x) => x.name).join(', ')} zelf, of laat het meekomen met de eerste bezorging daarna.</p>
              <button className="btn small" onClick={() => extrasAfter(hh, late.map((x) => x.id)).then(onChange).catch((e) => toast(friendly(e)))}>Met de eerste bezorging erna</button>
            </div>
          )}
          {mine.length > 0 && (
            <div className="chips">
              {mine.map(({ s, p }) => <button key={s.id} className="chip" onClick={() => add(p ?? { name: s.name })}>+ {s.name}</button>)}
            </div>
          )}
          <input type="text" enterKeyHint="search" placeholder="Zoek bij AH, bijv. bitterballen of rode wijn" value={q} onChange={(e) => setQ(e.target.value)} />
          {found && (found.length ? (
            <div className="pick-list">
              {found.map((p) => (
                <button key={p.id} className="pick-row" onClick={() => add(p)}>
                  {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
                  <span className="grow"><b className="small">{p.name}</b><br /><span className="small muted">{p.unit} · {euros(p.price_cents)}{p.bonus && (!p.bonus_until || p.bonus_until >= today) ? ` · Bonus: ${p.bonus}` : ''}</span></span>
                </button>
              ))}
            </div>
          ) : <p className="small muted">Niets gevonden. Probeer een ander woord.</p>)}
        </section>

        <button className="btn block" onClick={onClose}>Klaar</button>
      </div>
    </Sheet>
  )
}
