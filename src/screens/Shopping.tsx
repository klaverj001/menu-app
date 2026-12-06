import { useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery } from '../lib/types'
import { euros, fmtShort, todayISO } from '../lib/dates'
import StoreBasket from '../components/StoreBasket'
import StoreSwitch from '../components/StoreSwitch'

/** Winkelmandje: one basket per delivery at the household's store (Albert Heijn or Picnic), ordered with one
 *  button, and the store switch on top. No store chosen yet: the planner's shopping list. */
export default function Shopping({ data, isOwner, onChange }: { data: HouseholdData; isOwner: boolean; onChange: () => void }) {
  const today = todayISO()
  const upcoming = data.deliveries.filter((d) => d.delivers_on >= today && d.status !== 'skipped')
  const { store, id, picnic_linked } = data.household
  const storeSwitch = <StoreSwitch householdId={id} store={store} isOwner={isOwner} onChange={onChange} />
  if (store) return <Deliveries upcoming={upcoming} top={storeSwitch} render={(d) => <StoreBasket key={`${d.id}-${store}`} delivery={d} store={store} householdId={id} picnicLinked={picnic_linked} />} />
  const open = upcoming.find((d) => d.status !== 'ordered')
  return (
    <>
      <header className="topbar"><h1>Winkelmandje</h1></header>
      <div className="card"><p className="muted">Doen jullie boodschappen bij Albert Heijn of Picnic? {isOwner ? 'Kies de winkel, dan kun je vanuit de app bestellen.' : 'De eigenaar van het huishouden kiest de winkel.'}</p></div>
      {storeSwitch}
      <PlainList delivery={open} />
      {upcoming.filter((d) => d.status === 'ordered').map((d) => (
        <details key={d.id} className="card flush ordered">
          <summary className="list-row">
            <span className="grow"><b>Besteld</b> · bezorging {fmtShort(d.delivers_on)}<br />
              <span className="small muted">{[`${d.item_count ?? d.shopping.length} producten`, d.total_cents && euros(d.total_cents)].filter(Boolean).join(' · ')}</span></span>
          </summary>
          <ShopList delivery={d} />
        </details>
      ))}
    </>
  )
}

/** A tab per coming delivery; it opens on the one from the menu link, else the first one still to order. */
function Deliveries({ upcoming, top, render }: { upcoming: Delivery[]; top: React.ReactNode; render: (d: Delivery) => React.ReactNode }) {
  const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('d')
  const [pick, setPick] = useState<string | null>(asked)
  const current = upcoming.find((d) => d.id === pick) ?? upcoming.find((d) => d.status !== 'ordered') ?? upcoming[0]
  return (
    <>
      <header className="topbar"><h1>Winkelmandje</h1></header>
      {top}
      {upcoming.length > 1 && (
        <div className="shelves" role="tablist" aria-label="Bezorgingen">
          {upcoming.map((d) => (
            <button key={d.id} role="tab" aria-selected={d.id === current?.id} className={`chip ${d.id === current?.id ? 'on' : ''}`}
              onClick={() => setPick(d.id)}>{fmtShort(d.delivers_on)}{d.status === 'ordered' ? ' · besteld' : ''}</button>
          ))}
        </div>
      )}
      {current
        ? render(current)
        : <div className="card empty"><p className="muted">Nog geen bezorging gepland. Zodra de planner het menu maakt, staat hier het mandje voor de eerstvolgende bezorging.</p></div>}
    </>
  )
}

function PlainList({ delivery }: { delivery?: Delivery }) {
  if (!delivery) return <div className="card empty"><p className="muted">Nog geen boodschappenlijst. Die verschijnt hier zodra de planner jullie volgende boodschappen klaarzet.</p></div>
  return (
    <section className="card flush">
      <div className="list-head"><h3>Boodschappen voor {fmtShort(delivery.delivers_on)}</h3></div>
      <ShopList delivery={delivery} />
    </section>
  )
}

function ShopList({ delivery }: { delivery: Delivery }) {
  const items = [...delivery.shopping].sort((a, b) => a.item.localeCompare(b.item, 'nl'))
  return <div className="shop-list">{items.map((it) => <div key={it.item} className="shop-item"><span className="name">{it.item}</span><span className="count">{it.count > 1 ? `${it.count}×` : ''}</span></div>)}</div>
}
