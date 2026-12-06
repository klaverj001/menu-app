// The Albert Heijn basket of one delivery: what the planner picked for the meals that delivery covers.
// Take off what you still have at home, then Bestellen puts the rest in your own AH basket; extras,
// the delivery slot and paying happen at AH. Afterwards "Ik heb besteld" marks the delivery ordered.
import { useCallback, useEffect, useState } from 'react'
import type { Delivery } from '../lib/types'
import { euros, fmtLong, fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import {
  AH_APP, AH_LOGIN, STORE_NAME, activeDeal, ahBasketLink, ahReady, ahSearch, basketCount, basketTotal, loadDeliveryItems,
  markOrdered, priceToday, setAhReady, setItemCount, type DeliveryLine,
} from '../lib/shop'
import { CloseIcon, PlusIcon } from './Icons'
import { Sheet, Toast, type ToastMsg } from './ui'

export default function AhBasket({ delivery }: { delivery: Delivery }) {
  const [lines, setLines] = useState<DeliveryLine[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<'guide' | 'confirm' | null>(null)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const id = delivery.id
  const day = delivery.delivers_on
  const ordered = delivery.status === 'ordered'

  const load = useCallback(() => { loadDeliveryItems(id).then((l) => { setLines(l); setError(null) }).catch((e) => setError(friendly(e))) }, [id])
  useEffect(() => {
    load()
    const ch = supabase.channel(`delivery-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_items', filter: `delivery_id=eq.${id}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [id, load])

  async function change(l: DeliveryLine, count: number) {
    if (!lines) return
    const before = lines
    setLines(lines.map((x) => (x.product.id === l.product.id ? { ...x, count } : x)))
    try { await setItemCount(id, l.product.id, count) } catch (e) { setLines(before); setToast({ text: friendly(e) }) }
  }

  async function setOrdered(on: boolean) {
    setStep(null)
    try {
      await markOrdered(id, on)
      if (on) setToast({ text: `Besteld voor ${fmtLong(day)}`, undo: () => { setOrdered(false) } })
    } catch (e) { setToast({ text: friendly(e) }) }
  }

  function order() {
    if (!ahReady()) { setStep('guide'); return }
    window.open(ahBasketLink(lines ?? []), '_blank', 'noopener')
    setStep('confirm')
  }

  const head = (
    <div className="delivery-head">
      <h2>Bezorging {fmtLong(day)}</h2>
      {delivery.covers_from && delivery.covers_to && (
        <p className="small muted">Voor de maaltijden van {fmtShort(delivery.covers_from)} t/m {fmtShort(delivery.covers_to)}</p>
      )}
    </div>
  )

  if (error) return <>{head}<div className="card"><p className="error" role="alert">{error}</p><button className="btn small" onClick={load}>Opnieuw</button></div></>
  if (!lines) return <>{head}<div className="skel" style={{ height: 320 }} /></>

  const kept = lines.filter((l) => l.count > 0)
  const removed = lines.filter((l) => l.count === 0)
  const covered = new Set(lines.map((l) => (l.for_item ?? '').toLowerCase()))
  const missing = delivery.shopping.filter((s) => !covered.has(s.item.toLowerCase()))

  if (!lines.length) {
    return (
      <>{head}
        <div className="card empty"><p className="muted">De planner heeft de boodschappen voor deze bezorging nog niet bij {STORE_NAME} klaargezet. Dat gebeurt samen met het menu; je krijgt dan een melding.</p></div>
        {delivery.shopping.length > 0 && <MissingList items={delivery.shopping.map((s) => s.item)} title="Boodschappenlijst" />}
      </>
    )
  }

  return (
    <>
      {head}
      {ordered && (
        <div className="card ordered-note">
          <b>Besteld bij {STORE_NAME}</b>
          <p className="small muted">Klopt dat niet? Dan kun je het nog terugzetten.</p>
          <button className="btn ghost small" onClick={() => setOrdered(false)}>Nog niet besteld</button>
        </div>
      )}
      <section className="card flush">
        <div className="list-head"><h3>{basketCount(kept)} producten</h3><span className="small muted">Haal weg wat je nog in huis hebt</span></div>
        <div className="basket">
          {kept.map((l) => <ProductRow key={l.product.id} l={l} day={day} locked={ordered} onChange={(n) => change(l, n)} />)}
        </div>
      </section>
      {removed.length > 0 && (
        <section className="card flush">
          <div className="list-head"><h3>Van de lijst gehaald</h3></div>
          {removed.map((l) => (
            <div key={l.product.id} className="list-row">
              <span className="grow">{l.product.name}</span>
              {!ordered && <button className="btn ghost small" onClick={() => change(l, l.planned)}>Terugzetten</button>}
            </div>
          ))}
        </section>
      )}
      {missing.length > 0 && <MissingList items={missing.map((s) => s.item)} title={`Niet gevonden bij ${STORE_NAME}`} />}

      {!ordered && kept.length > 0 && (
        <div className="order-bar">
          <button className="btn order block" onClick={order}>Bestellen bij {STORE_NAME} · {euros(basketTotal(kept, day))}</button>
        </div>
      )}

      {step === 'guide' && (
        <Sheet label={`Bestellen bij ${STORE_NAME}`} onClose={() => setStep(null)}>
          <AhFirstTime onDone={() => { setAhReady(true); setStep(null); order() }} />
        </Sheet>
      )}
      {step === 'confirm' && (
        <Sheet label="Besteld?" onClose={() => setStep(null)}>
          <h2>Staat alles bij {STORE_NAME}?</h2>
          <p className="muted">De producten staan nu in je AH-mandje. Voeg daar toe wat je nog extra wilt, kies een bezorgmoment voor {fmtLong(day)} en bestel.</p>
          <button className="btn order block" onClick={() => setOrdered(true)}>Ik heb besteld</button>
          <button className="btn ghost block" onClick={() => window.open(ahBasketLink(kept), '_blank', 'noopener')}>AH opnieuw openen</button>
          <button className="btn ghost block" onClick={() => { setAhReady(false); setStep('guide') }}>Het lukte niet</button>
        </Sheet>
      )}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

function ProductRow({ l, day, locked, onChange }: { l: DeliveryLine; day: string; locked: boolean; onChange: (n: number) => void }) {
  const p = l.product
  const deal = activeDeal(p, day)
  const forOther = l.for_item && !p.name.toLowerCase().includes(l.for_item.toLowerCase())
  return (
    <div className="basket-row">
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
      <span className="info">
        <span className="name">{p.name}</span>
        <span className="small muted">
          {p.unit}{p.unit && ' · '}
          {deal?.was != null && <><s>{euros(deal.was)}</s> </>}
          <b className={deal ? 'deal' : ''}>{euros(priceToday(p, day))}</b>
          {forOther && <> · voor {l.for_item}</>}
        </span>
        {deal && <span className="pill order bonus">Bonus · {deal.text}</span>}
      </span>
      {locked
        ? <span className="n small muted">{l.count}×</span>
        : <span className="stepper">
            <button aria-label={l.count > 1 ? `Eén ${p.name} minder` : `${p.name} van de lijst`} onClick={() => onChange(l.count - 1)}>{l.count > 1 ? '−' : <CloseIcon />}</button>
            <span className="n">{l.count}</span>
            <button aria-label={`Eén ${p.name} meer`} disabled={l.count >= l.planned * 3} onClick={() => onChange(l.count + 1)}><PlusIcon /></button>
          </span>}
    </div>
  )
}

function MissingList({ items, title }: { items: string[]; title: string }) {
  return (
    <section className="card flush">
      <div className="list-head"><h3>{title}</h3><span className="small muted">Zoek deze zelf bij AH</span></div>
      {items.map((item) => (
        <div key={item} className="list-row">
          <span className="grow">{item}</span>
          <a className="btn ghost small" href={ahSearch(item)} target="_blank" rel="noopener">Zoek bij AH</a>
        </div>
      ))}
    </section>
  )
}

/** The first time on this phone: an AH account and being logged in are needed, the AH app is not. */
function AhFirstTime({ onDone }: { onDone: () => void }) {
  return (
    <div className="ah-guide">
      <h2>Zo bestel je bij {STORE_NAME}</h2>
      <ol>
        <li><b>Een gratis AH-account.</b> Nog geen account? Op de inlogpagina van AH kun je er een maken.
          <a className="btn ghost small" href={AH_LOGIN} target="_blank" rel="noopener">Inloggen of account maken</a></li>
        <li><b>Ingelogd op deze telefoon.</b> Log in op ah.nl in je browser, of in de AH-app. Dan komen de producten in jouw mandje.</li>
        <li><b>De AH-app is handig, maar niet nodig.</b> Bestellen kan ook gewoon op de website.
          <a className="btn ghost small" href={AH_APP} target="_blank" rel="noopener">AH-app downloaden</a></li>
      </ol>
      <button className="btn order block" onClick={onDone}>Ik ben ingelogd, verder naar AH</button>
    </div>
  )
}
