// The basket of one delivery at the household's store: what the planner picked for the meals that delivery
// covers. Take off what you still have at home, then Bestellen puts the rest in the store's own basket;
// extras, the delivery slot and paying happen in the store's app. Afterwards "Ik heb besteld" marks the
// delivery ordered. The app can't see the store account, so it asks: from Bestellen until that answer (also
// after closing the app) a question stays on top, and coming back from the store's app opens it. Once ordered,
// the list folds away into a done card.
// Albert Heijn: AH's public "add to basket" link, for whoever is logged in at AH on this phone (the app can't
// see that, so a short guide asks first). Picnic: through the linked Picnic account, so Bestellen stays
// blocked until Picnic is linked under Huishouden.
import { useCallback, useEffect, useState } from 'react'
import type { Delivery } from '../lib/types'
import { euros, fmtLong, fmtShort } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { PICNIC_APP, PICNIC_ERRORS, picnic } from '../lib/picnic'
import {
  AH_APP, AH_BASKET, AH_LOGIN, STORE_NAME, activeDeal, ahBasketLink, ahAlreadySent, ahReady, ahSearch, ahStillToAdd, ahTooMuch, basketCount, basketTotal,
  loadDeliveryItems, markOrdered, priceToday, setAhReady, setAhSent, setItemCount, type DeliveryLine, type Store,
} from '../lib/shop'
import { CheckIcon, CloseIcon, PlusIcon } from './Icons'
import { Sheet, Toast, type ToastMsg } from './ui'

type Props = { delivery: Delivery; store: Store; householdId: string; picnicLinked: boolean }

export default function StoreBasket({ delivery, store, householdId, picnicLinked }: Props) {
  const [lines, setLines] = useState<DeliveryLine[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<'guide' | 'again' | 'confirm' | null>(null)
  const [sending, setSending] = useState(false)
  const [tooMany, setTooMany] = useState<string[]>([])
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const id = delivery.id
  const day = delivery.delivers_on
  const ordered = delivery.status === 'ordered'
  const name = STORE_NAME[store]
  // One-off drinks and snacks for a day ("Iets extra?" in the menu): their own heading per day.
  const extraFor = new Map(delivery.shopping.filter((l) => l.supply && l.extra_for).map((l) => [l.supply!, l.extra_for!]))
  // Bestellen went out on this phone and nobody said yet whether the order went through.
  const sentKey = `sent-${id}-${store}`
  const [sent, setSentState] = useState(() => localStorage.getItem(sentKey) === '1')
  const setSent = useCallback((on: boolean) => {
    if (on) localStorage.setItem(sentKey, '1'); else localStorage.removeItem(sentKey)
    setSentState(on)
  }, [sentKey])
  const asking = sent && !ordered
  useEffect(() => {
    if (!asking) return
    const back = () => { if (document.visibilityState === 'visible') setStep('confirm') }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [asking])

  const load = useCallback(() => {
    loadDeliveryItems(id, store).then((l) => { setLines(l); setError(null) }).catch((e) => setError(friendly(e)))
  }, [id, store])
  useEffect(() => {
    load()
    const ch = supabase.channel(`delivery-${id}-${store}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_items', filter: `delivery_id=eq.${id}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [id, store, load])

  async function change(l: DeliveryLine, count: number) {
    if (!lines) return
    const before = lines
    setLines(lines.map((x) => (x.product.id === l.product.id ? { ...x, count } : x)))
    try { await setItemCount(id, store, l.product.id, count) } catch (e) { setLines(before); setToast({ text: friendly(e) }) }
  }

  async function setOrdered(on: boolean) {
    setStep(null)
    setSent(false)
    try {
      await markOrdered(id, on)
      if (on && store === 'ah') setAhSent(householdId, null)   // ordered: the AH basket is empty again
      if (on) setToast({ text: `Besteld voor ${fmtLong(day)}`, undo: () => { setOrdered(false) } })
    } catch (e) { setToast({ text: friendly(e) }) }
  }

  /** Picnic: the server puts the basket in the Picnic cart. (AH goes through the links below.) */
  async function sendToPicnic() {
    setSending(true)
    try {
      const r = await picnic.send(householdId, id)
      if (r.removed) setToast({ text: `${r.removed} ${r.removed === 1 ? 'product' : 'producten'} uit je Picnic-mandje gehaald die niet meer nodig zijn` })
      setSent(true); setStep('confirm')
    }
    catch (e) { setToast({ text: friendly(e, PICNIC_ERRORS) }) }
    finally { setSending(false) }
  }

  /** AH: the tapped link itself goes to AH. These are real links, not window.open: the AH app claims them
   *  (ah.nl/mijnlijst/add-multiple is in AH's universal-link list), and a direct tap lets iOS open the app
   *  without leaving an empty browser layer behind. This only does the bookkeeping for the tap.
   *  'all': the whole list was sent; 'new': what was new or more; 'open': nothing, just the basket. */
  function sentToAh(mode: 'new' | 'all' | 'open') {
    const list = lines ?? []
    // More in the AH basket than this list needs (a smaller list, or a product taken off): out in the AH app.
    // 'all' = the basket was emptied first, so nothing extra is in it.
    setTooMany(mode === 'all' ? [] : ahTooMuch(householdId, list))
    if (mode !== 'open') setAhSent(householdId, list)
    setSent(true)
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

  if (!lines.length) {
    return (
      <>{head}
        <div className="card empty"><p className="muted">De planner zoekt de {name}-producten voor deze bezorging. Meestal staat je mandje binnen een paar minuten klaar; je krijgt dan een melding.</p></div>
      </>
    )
  }

  // planned 0 = only for dinners nobody is home for ("Niet thuis eten"): not shown, back when they are home.
  const kept = lines.filter((l) => l.count > 0)
  const removed = lines.filter((l) => l.count === 0 && l.planned > 0)
  const covered = new Set(lines.flatMap((l) => (l.for_item ?? '').split(' | ').map((x) => x.toLowerCase())))
  const missing = delivery.shopping.filter((s) => s.count > 0 && !covered.has(s.item.toLowerCase()))
  const blocked = store === 'picnic' && !picnicLinked
  // AH's link can only add: the whole list, or only what is new since this phone last sent it.
  const newToAh = ahStillToAdd(householdId, lines)
  const allLink = ahBasketLink(ahStillToAdd(householdId, lines, true))
  const extraInAh = ahTooMuch(householdId, lines)
  const newLink = newToAh.length ? ahBasketLink(newToAh) : AH_BASKET
  const sentBefore = Object.keys(ahAlreadySent(householdId)).length > 0
  const label = sending ? `Mandje naar ${name}…` : `Bestellen bij ${name} · ${euros(basketTotal(kept, day))}`

  if (ordered) {
    return (
      <>{head}
        <div className="card done-card">
          <span className="done-check"><CheckIcon /></span>
          <h3>Besteld bij {name}</h3>
          <p className="small muted">{basketCount(kept)} producten · {euros(basketTotal(kept, day))} · bezorging {fmtShort(day)}</p>
          <button className="btn ghost small" onClick={() => setOrdered(false)}>Toch niet besteld</button>
        </div>
        <details className="card flush ordered">
          <summary className="list-row"><span className="grow"><b>Wat je bestelde</b></span><span className="small muted">Tik om te zien</span></summary>
          <div className="basket">{kept.map((l) => <ProductRow key={l.product.id} l={l} day={day} />)}</div>
        </details>
      </>
    )
  }

  return (
    <>
      {head}
      {asking && (
        <div className="card ask-ordered">
          <b>Heb je besteld bij {name}?</b>
          <p className="small muted">Dan halen we dit mandje hier weg.</p>
          <div className="row">
            <button className="btn order small" onClick={() => setOrdered(true)}>Ja, besteld</button>
            <button className="btn ghost small" onClick={() => setSent(false)}>Nog niet</button>
          </div>
        </div>
      )}
      <section className="card flush">
        <div className="list-head"><h3>{basketCount(kept)} producten</h3><span className="small muted">Haal weg wat je nog in huis hebt</span></div>
        <div className="basket">
          {kept.filter((l) => !l.supply_id).map((l) => <ProductRow key={l.product.id} l={l} day={day} onChange={(n) => change(l, n)} />)}
        </div>
      </section>
      {kept.some((l) => l.supply_id && !extraFor.has(l.supply_id)) && (
        <section className="card flush">
          <div className="list-head"><h3>Huishouden &amp; drogisterij</h3><a className="small" href="#/supplies">Aanpassen</a></div>
          <div className="basket">
            {kept.filter((l) => l.supply_id && !extraFor.has(l.supply_id)).map((l) => <ProductRow key={l.product.id} l={l} day={day} onChange={(n) => change(l, n)} />)}
          </div>
        </section>
      )}
      {[...new Set(extraFor.values())].sort().map((date) => kept.some((l) => l.supply_id && extraFor.get(l.supply_id) === date) && (
        <section key={date} className="card flush">
          <div className="list-head"><h3>Extra voor {fmtShort(date)}</h3><a className="small" href={`#/menu`}>Aanpassen</a></div>
          <div className="basket">
            {kept.filter((l) => l.supply_id && extraFor.get(l.supply_id) === date).map((l) => <ProductRow key={l.product.id} l={l} day={day} onChange={(n) => change(l, n)} />)}
          </div>
        </section>
      ))}
      {removed.length > 0 && (
        <section className="card flush">
          <div className="list-head"><h3>Van de lijst gehaald</h3></div>
          {removed.map((l) => (
            <div key={l.product.id} className="list-row">
              <span className="grow">{l.product.name}</span>
              <button className="btn ghost small" onClick={() => change(l, l.planned)}>Terugzetten</button>
            </div>
          ))}
        </section>
      )}
      {missing.length > 0 && <MissingList store={store} items={missing.map((s) => s.item)} />}

      {kept.length > 0 && (
        <div className="order-bar">
          {blocked
            ? <>
                <a className="btn order block" href="#/household">Koppel eerst Picnic om te bestellen</a>
                <p className="small muted">Daarna zet Bestellen dit mandje in je Picnic-app.</p>
              </>
            : store === 'picnic'
              ? <button className="btn order block" disabled={sending} onClick={sendToPicnic}>{label}</button>
              // AH: first time on this phone the guide, sent before a question (we can't see the AH basket),
              // otherwise straight to AH.
              : !ahReady() || sentBefore
                ? <button className="btn order block" onClick={() => setStep(ahReady() ? 'again' : 'guide')}>{label}</button>
                : <a className="btn order block" href={allLink} onClick={() => sentToAh('all')}>{label}</a>}
        </div>
      )}

      {step === 'guide' && (
        <Sheet label={`Bestellen bij ${name}`} onClose={() => setStep(null)}>
          <AhFirstTime link={allLink} onGo={() => { setAhReady(true); sentToAh('all') }} />
        </Sheet>
      )}
      {step === 'again' && (
        <Sheet label="Opnieuw naar AH" onClose={() => setStep(null)}>
          <div className="body top">
            <h2>Je stuurde dit mandje al naar AH</h2>
            <p className="muted">De app kan je AH-mandje niet zien. Wat staat er nu in?</p>
            {extraInAh.length > 0 && <p className="small">Niet meer nodig sinds je het stuurde. Haal dit uit je AH-mandje: {extraInAh.join(', ')}.</p>}
            {(newToAh.length > 0 || extraInAh.length > 0) && <a className="btn order block" href={newLink} onClick={() => sentToAh('new')}>{newToAh.length ? 'Alleen wat er bij kwam' : 'AH-mandje openen om dit weg te halen'}</a>}
            <a className="btn block" href={allLink} onClick={() => sentToAh('all')}>Alles opnieuw toevoegen</a>
            <p className="small muted">Kies dit als je je AH-mandje hebt leeggemaakt of er dingen uit hebt gehaald.</p>
            <a className="btn ghost block" href={AH_BASKET} onClick={() => sentToAh('open')}>Alleen AH-mandje openen</a>
          </div>
        </Sheet>
      )}
      {step === 'confirm' && (
        <Sheet label="Besteld?" onClose={() => setStep(null)}>
          <div className="body top">
            <h2>Staat alles bij {name}?</h2>
            {store === 'ah'
              ? <>
                  <p className="muted">De producten staan nu in je AH-mandje. Voeg daar toe wat je nog extra wilt, kies een bezorgmoment voor {fmtLong(day)} en bestel.</p>
                  {tooMany.length > 0 && <p className="small">Niet meer nodig: haal dit uit je AH-mandje: {tooMany.join(', ')}.</p>}
                  <p className="small muted">Zie je een wit scherm als je terugkomt? Dat is je iPhone-browser die de link opende. Tik op het kruisje linksboven.</p>
                </>
              : <p className="muted">De producten staan nu in je Picnic-mandje. Open de Picnic-app, voeg toe wat je nog extra wilt, kies een bezorgmoment voor {fmtLong(day)} en bestel.</p>}
            {store === 'picnic' && <a className="btn block" href={PICNIC_APP}>Open de Picnic-app</a>}
            <button className="btn order block" onClick={() => setOrdered(true)}>Ik heb besteld</button>
            {store === 'ah' && <>
              <a className="btn ghost block" href={AH_BASKET}>AH-mandje openen</a>
              <button className="btn ghost block" onClick={() => { setAhSent(householdId, null); setAhReady(false); setStep('guide') }}>Het lukte niet</button>
            </>}
          </div>
        </Sheet>
      )}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

/** One product; without onChange it is read-only (an ordered basket). */
function ProductRow({ l, day, onChange }: { l: DeliveryLine; day: string; onChange?: (n: number) => void }) {
  const p = l.product
  const deal = activeDeal(p, day)
  return (
    <div className="basket-row">
      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" />}
      <span className="info">
        <span className="name">{p.name}</span>
        <span className="small muted">
          {p.unit}{p.unit && ' · '}
          {deal?.was != null && <><s>{euros(deal.was)}</s> </>}
          <b className={deal ? 'deal' : ''}>{euros(priceToday(p, day))}</b>
        </span>
        {deal && <span className="pill order bonus">Bonus · {deal.text}</span>}
      </span>
      {!onChange
        ? <span className="n small muted">{l.count}×</span>
        : <span className="stepper">
            <button aria-label={l.count > 1 ? `Eén ${p.name} minder` : `${p.name} van de lijst`} onClick={() => onChange(l.count - 1)}>{l.count > 1 ? '−' : <CloseIcon />}</button>
            <span className="n">{l.count}</span>
            <button aria-label={`Eén ${p.name} meer`} disabled={l.count >= l.planned * 3} onClick={() => onChange(l.count + 1)}><PlusIcon /></button>
          </span>}
    </div>
  )
}

/** Lines the planner found no product for at this store: add these yourself in the store's app. */
function MissingList({ store, items }: { store: Store; items: string[] }) {
  const name = STORE_NAME[store]
  return (
    <section className="card flush">
      <div className="list-head"><h3>Zelf toevoegen bij {name}</h3><span className="small muted">Hier vond de planner geen goed {name}-product voor</span></div>
      {items.map((item) => (
        <div key={item} className="list-row">
          <span className="grow">{item}</span>
          {store === 'ah' && <a className="btn ghost small" href={ahSearch(item)} target="_blank" rel="noopener">Zoek bij AH</a>}
        </div>
      ))}
    </section>
  )
}

/** The first time on this phone: an AH account and being logged in are needed, the AH app is not. */
function AhFirstTime({ link, onGo }: { link: string; onGo: () => void }) {
  return (
    <div className="body top">
      <h2>Bestellen bij Albert Heijn</h2>
      <p className="muted">De producten gaan naar je eigen AH-mandje. Zo werkt het:</p>
      <ol className="steps">
        <li><div><b>Log in bij AH</b> op deze telefoon, in de AH-app of op ah.nl. Nog geen account? Die maak je daar gratis aan.
          <a className="btn ghost small" href={AH_LOGIN} target="_blank" rel="noopener">Inloggen bij AH</a></div></li>
        <li><div><b>De AH-app hoeft niet.</b> Bestellen kan ook op de website.
          <a className="btn ghost small" href={AH_APP} target="_blank" rel="noopener">AH-app downloaden</a></div></li>
        <li><div><b>Tik op verder.</b> Je mandje opent bij AH. Kies daar een bezorgmoment en bestel.</div></li>
      </ol>
      <a className="btn order block" href={link} onClick={onGo}>Ik ben ingelogd, verder naar AH</a>
    </div>
  )
}
