// "Waar is het goedkoopst?": one list priced at each of the household's shops (normal prices from an open price
// file, refreshed daily by the engine), the best two shops together, and per line where it is cheapest.
// Opened from the Winkelmandje. Aldi publishes no normal prices, so it only shows up in the offers (Folders).
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import { euros, fmtShort, todayISO } from '../lib/dates'
import { friendly } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { loadCompare, shopName, summarize, type PriceRow, type ShopId } from '../lib/compare'
import ShopPicker from '../components/ShopPicker'
import { Toast, type ToastMsg } from '../components/ui'

export default function Compare({ data, onChange }: { data: HouseholdData; onChange: () => void }) {
  const hh = data.household.id
  const shops = (data.household.shops ?? []) as ShopId[]
  const today = todayISO()
  const open = data.deliveries.filter((d) => d.delivers_on >= today && !['ordered', 'skipped'].includes(d.status))
  const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('d')
  const [pick, setPick] = useState(asked && open.some((d) => d.id === asked) ? asked : open[0]?.id ?? null)
  const [rows, setRows] = useState<PriceRow[] | null>(null)
  const [openItem, setOpenItem] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const load = useCallback(() => { loadCompare(hh).then(setRows).catch((e) => setToast({ text: friendly(e) })) }, [hh])
  useEffect(() => {
    load()
    const ch = supabase.channel(`compare-${hh}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'price_compare', filter: `household_id=eq.${hh}` }, load).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [hh, load])

  const mine = useMemo(() => (rows ?? []).filter((r) => r.delivery_id === pick), [rows, pick])
  const s = useMemo(() => summarize(mine, shops), [mine, shops])
  const delivery = open.find((d) => d.id === pick)
  const lines = delivery ? delivery.shopping.filter((l) => l.count > 0) : []
  const nowhere = lines.filter((l) => !s.items.some((i) => i.item === l.item))
  // The engine compares within a minute after a change; until then the shops just chosen have no rows yet.
  const waiting = open.length > 0 && shops.some((c) => c !== 'aldi' && !(rows ?? []).some((r) => r.chain === c))

  // Ordering at AH or Picnic: only that store's prices count, so comparing shops is for doing the shopping yourself.
  if (data.household.store) return (
    <>
      <header className="topbar"><h1>{'Waar is het goedkoopst?'}</h1><a className="btn ghost small" href="#/shopping">Terug</a></header>
      <p className="muted">Jullie bestellen bij {data.household.store === 'ah' ? 'Albert Heijn' : 'Picnic'}, dus dan tellen alleen hun prijzen. Winkels vergelijken werkt als je zelf boodschappen doet (Huishouden, Boodschappen: Zelf naar de winkel).</p>
    </>
  )
  return (
    <>
      <header className="topbar">
        <h1>Waar is het goedkoopst?</h1>
        <a className="btn ghost small" href="#/shopping">Terug</a>
      </header>
      <section className="card stack" style={{ gap: 8 }}>
        <b>Jullie winkels</b>
        <ShopPicker householdId={hh} shops={data.household.shops} onChange={onChange} onError={(text) => setToast({ text })} />
        {shops.includes('aldi') && <p className="small muted">Aldi zet geen gewone prijzen online. Aldi staat wel bij de aanbiedingen.</p>}
      </section>

      {!shops.length && <p className="muted">Kies hierboven waar jullie boodschappen doen, dan vergelijkt de app jullie lijst.</p>}
      {shops.length > 0 && open.length > 1 && (
        <div className="chips" role="group" aria-label="Welke lijst">
          {open.map((d) => <button key={d.id} className={`chip ${pick === d.id ? 'on' : ''}`} onClick={() => setPick(d.id)}>Lijst {fmtShort(d.delivers_on)}</button>)}
        </div>
      )}
      {shops.length > 0 && !open.length && <p className="muted">Er staat nu geen boodschappenlijst open.</p>}
      {shops.length > 0 && rows && waiting && <p className="small muted">De vergelijking wordt bijgewerkt, dat duurt hooguit een minuut.</p>}
      {shops.length > 0 && !rows && <div className="skel" style={{ height: 240 }} />}

      {shops.length > 0 && rows && delivery && s.shops.length > 0 && (
        <>
          <section className="card stack" style={{ gap: 10 }}>
            <b>De hele lijst per winkel</b>
            <p className="small muted">Over de {s.shared.length} producten die overal te krijgen zijn, met gewone prijzen (zonder aanbiedingen).</p>
            {s.shops.map((c, i) => (
              <div key={c} className="row" style={{ justifyContent: 'space-between' }}>
                <span>{i === 0 ? <b>{shopName(c)}</b> : shopName(c)}</span>
                <span>{i === 0 ? <b>{euros(s.totals[c])}</b> : <>{euros(s.totals[c])} <span className="small muted">+{euros(s.totals[c] - s.totals[s.shops[0]])}</span></>}</span>
              </div>
            ))}
            {s.split && (
              <div className="banner" role="status">
                <span className="headline">{shopName(s.split.a)} + {shopName(s.split.b)}: {euros(s.split.save)} goedkoper</span>
                <p>Haal elk product waar het het goedkoopst is van die twee: {euros(s.split.total)} in plaats van {euros(s.totals[s.split.vs])} bij alleen {shopName(s.split.vs)}.</p>
              </div>
            )}
          </section>

          <section className="card flush">
            <div className="list-head"><h3>Per product</h3><span className="small muted">Tik voor alle winkels</span></div>
            {s.items.map(({ item, rows: rs }) => {
              const best = rs[0]
              const isOpen = openItem === item
              return (
                <div key={item} className="compare-row">
                  <button className="list-row" onClick={() => setOpenItem(isOpen ? null : item)} aria-expanded={isOpen}>
                    <span className="grow"><b className="small">{item}</b><br />
                      <span className="small muted">{shopName(best.chain)}: {best.packs > 1 ? `${best.packs}× ` : ''}{best.product}</span></span>
                    <span className="price"><b>{euros(best.cost_cents)}</b><br /><span className="small muted">{shopName(best.chain)}</span></span>
                  </button>
                  {isOpen && (
                    <div className="compare-all">
                      {rs.map((r) => (
                        <a key={r.chain} className="row" href={r.link ?? undefined} target="_blank" rel="noopener noreferrer">
                          <span className="grow small"><b>{shopName(r.chain)}</b> · {r.packs > 1 ? `${r.packs}× ` : ''}{r.product}{r.size ? ` (${r.size})` : ''}</span>
                          <span className="small">{euros(r.cost_cents)}</span>
                        </a>
                      ))}
                      {shops.filter((c) => c !== 'aldi' && !rs.some((r) => r.chain === c)).length > 0 &&
                        <p className="small muted">Niet gevonden bij {shops.filter((c) => c !== 'aldi' && !rs.some((r) => r.chain === c)).map(shopName).join(', ')}.</p>}
                    </div>
                  )}
                </div>
              )
            })}
          </section>
          {nowhere.length > 0 && <p className="small muted">Nergens gevonden: {nowhere.map((l) => l.item).join(', ')}.</p>}
          <p className="small muted">De app zoekt per product het meest vergelijkbare artikel; soms is dat net iets anders. Prijzen van Lidl komen via boodschaapje.nl, en Vomar heeft maar een deel van zijn producten online. Bron: Checkjebon (open data), elke dag bijgewerkt.</p>
        </>
      )}
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}
