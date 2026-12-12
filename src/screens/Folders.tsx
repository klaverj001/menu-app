// Folders and offers: this week's offers at the household's shops that fit what it uses (its lists and Voorraad),
// and each shop's own folder (opens the shop's website). Opened from the Winkelmandje and the Monday notification.
import { useCallback, useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import { euros, fmtShort, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { SHOPS, loadDeals, shopName, type Deal } from '../lib/compare'
import ShopPicker from '../components/ShopPicker'
import { Toast, type ToastMsg } from '../components/ui'

export default function Folders({ data, onChange }: { data: HouseholdData; onChange: () => void }) {
  const hh = data.household.id
  const shops = data.household.shops ?? []
  const today = todayISO()
  const [deals, setDeals] = useState<Deal[] | null>(null)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const load = useCallback(() => { loadDeals(hh).then(setDeals).catch((e) => setToast({ text: friendly(e) })) }, [hh])
  useEffect(() => {
    load()
    const ch = supabase.channel(`deals-${hh}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_deals', filter: `household_id=eq.${hh}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [hh, load])

  const now = (deals ?? []).filter((d) => d.offer.valid_to >= today).sort((a, b) => a.item.localeCompare(b.item) || a.offer.chain.localeCompare(b.offer.chain))
  const byItem = [...new Set(now.map((d) => d.item))].map((item) => ({ item, deals: now.filter((d) => d.item === item) }))

  // Ordering at AH or Picnic: only that store's prices count, so comparing shops is for doing the shopping yourself.
  if (data.household.store) return (
    <>
      <header className="topbar"><h1>{'Folders & aanbiedingen'}</h1><a className="btn ghost small" href="#/shopping">Terug</a></header>
      <p className="muted">Jullie bestellen bij {data.household.store === 'ah' ? 'Albert Heijn' : 'Picnic'}, dus dan tellen alleen hun prijzen. Winkels vergelijken werkt als je zelf boodschappen doet (Huishouden, Boodschappen: Zelf naar de winkel).</p>
    </>
  )
  return (
    <>
      <header className="topbar">
        <h1>Folders &amp; aanbiedingen</h1>
        <a className="btn ghost small" href="#/shopping">Terug</a>
      </header>
      <section className="card stack" style={{ gap: 8 }}>
        <b>Jullie winkels</b>
        <ShopPicker householdId={hh} shops={data.household.shops} onChange={onChange} onError={(text) => setToast({ text })} />
      </section>

      {shops.length > 0 && (
        <section className="folder-tiles" aria-label="Folders">
          {SHOPS.filter((s) => shops.includes(s.id)).map((s) => (
            <a key={s.id} className={`card folder-tile shop-${s.id}`} href={s.folder} target="_blank" rel="noopener noreferrer">
              <b>{s.name}</b><span className="small muted">Folder bekijken</span>
            </a>
          ))}
        </section>
      )}

      {shops.length > 0 && (
        <section className="card flush">
          <div className="list-head"><h3>Deze week voor jullie</h3></div>
          {!deals && <div className="skel" style={{ height: 160, margin: 16 }} />}
          {deals && !byItem.length && <p className="muted" style={{ padding: '0 16px 16px' }}>Nu niets in de aanbieding van wat jullie gebruiken.</p>}
          {byItem.map(({ item, deals: ds }) => (
            <div key={item} className="deal-group">
              <div className="small muted deal-for">Voor: {item}</div>
              {ds.map(({ offer: o }) => (
                <a key={o.id} className="list-row deal-row" href={o.link ?? undefined} target="_blank" rel="noopener noreferrer">
                  {o.image ? <img src={o.image} alt="" loading="lazy" /> : <span className="noimg" />}
                  <span className="grow"><b className="small">{o.brand && !o.title.startsWith(o.brand) ? `${o.brand} ` : ''}{o.title}</b><br />
                    <span className="small muted">{shopName(o.chain)}{o.deal ? ` · ${o.deal}` : ''}{o.detail ? ` · ${o.detail}` : ''} · t/m {fmtShort(o.valid_to)}</span></span>
                  {o.price_cents != null && <span className="price"><b>{euros(o.price_cents)}</b>{o.was_cents ? <><br /><s className="small muted">{euros(o.was_cents)}</s></> : null}</span>}
                </a>
              ))}
            </div>
          ))}
        </section>
      )}
      {shops.length > 0 && (
        <p className="small muted">Aanbiedingen van AH, Dekamarkt en Aldi komen van hun eigen websites, die van Vomar leest de planner uit de folder. Lidl staat er alleen met zijn folder bij. De app kijkt naar woorden, dus soms zit er iets tussen dat net anders is.</p>
      )}
      {!shops.length && <p className="muted">Kies hierboven waar jullie boodschappen doen.</p>}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}
