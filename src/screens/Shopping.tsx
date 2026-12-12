import { useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Delivery } from '../lib/types'
import { fmtShort, todayISO } from '../lib/dates'
import StoreBasket from '../components/StoreBasket'
import StoreList from '../components/StoreList'
import StoreSwitch from '../components/StoreSwitch'
import { ChevronIcon } from '../components/Icons'

/** Winkelmandje, per delivery: at Albert Heijn or Picnic a basket that is ordered with one button; "Zelf naar de
 *  winkel" a shopping list to tick off in the store. The store switch sits on top. */
export default function Shopping({ data, isOwner, onChange }: { data: HouseholdData; isOwner: boolean; onChange: () => void }) {
  const today = todayISO()
  const upcoming = data.deliveries.filter((d) => d.delivers_on >= today && d.status !== 'skipped')
  const { store, id, picnic_linked } = data.household
  return (
    <Deliveries upcoming={upcoming} doneLabel={store ? 'besteld' : 'gedaan'}
      working={!!data.status && data.status.state === 'planning' && Date.now() - Date.parse(data.status.updated_at) < 3600_000}
      top={<>
        <StoreSwitch householdId={id} store={store} picnicLinked={picnic_linked} isOwner={isOwner} onChange={onChange} />
        <a className="card list-row supplies-link" href="#/supplies">
          <span className="grow"><b>Huishouden &amp; drogisterij</b><br /><span className="small muted">Wasmiddel, shampoo, drinken, snacks: komt vanzelf mee als het bijna op is</span></span>
          <ChevronIcon />
        </a>
        {!store && <div className="shop-links">
          <a className="card list-row supplies-link" href="#/compare">
            <span className="grow"><b>Waar is het goedkoopst?</b><br /><span className="small muted">Jullie lijst vergeleken per winkel</span></span>
            <ChevronIcon />
          </a>
          <a className="card list-row supplies-link" href="#/folders">
            <span className="grow"><b>Folders &amp; aanbiedingen</b><br /><span className="small muted">Wat jullie gebruiken in de aanbieding</span></span>
            <ChevronIcon />
          </a>
        </div>}
      </>}
      render={(d) => store
        ? <StoreBasket key={`${d.id}-${store}`} delivery={d} store={store} householdId={id} picnicLinked={picnic_linked} />
        : <StoreList key={d.id} delivery={d} householdId={id} aisleOrder={data.household.aisle_order} shops={data.household.shops ?? []} onChange={onChange}
          asked={data.notes.filter((n) => n.kind === 'missing' && n.status === 'open' && n.from_date === d.delivers_on).map((n) => n.body)} />} />
  )
}

/** A tab per coming delivery; it opens on the one from the menu link, else the first one still to do. */
function Deliveries({ upcoming, top, doneLabel, working, render }: { upcoming: Delivery[]; top: React.ReactNode; doneLabel: string; working: boolean; render: (d: Delivery) => React.ReactNode }) {
  const asked = new URLSearchParams(location.hash.split('?')[1] ?? '').get('d')
  const [pick, setPick] = useState<string | null>(asked)
  const current = upcoming.find((d) => d.id === pick) ?? upcoming.find((d) => d.status !== 'ordered') ?? upcoming[0]
  return (
    <>
      <header className="topbar"><h1>Winkelmandje</h1></header>
      {top}
      {upcoming.length > 1 && !working && (
        <div className="shelves" role="tablist" aria-label="Boodschappendagen">
          {upcoming.map((d) => (
            <button key={d.id} role="tab" aria-selected={d.id === current?.id} className={`chip ${d.id === current?.id ? 'on' : ''}`}
              onClick={() => setPick(d.id)}>{fmtShort(d.delivers_on)}{d.status === 'ordered' ? ` · ${doneLabel}` : ''}</button>
          ))}
        </div>
      )}
      {current && !working
        ? render(current)
        : working
          ? <div className="card empty" role="status"><span className="spinner" aria-hidden="true" /><h2>De planner zet je boodschappen klaar</h2>
              <p className="muted">Per boodschappendag een mandje. Je krijgt een melding zodra het klaar is.</p></div>
          : <div className="card empty"><p className="muted">Nog geen boodschappen gepland. Zodra de planner het menu maakt, staan ze hier per boodschappendag klaar.</p></div>}
    </>
  )
}
