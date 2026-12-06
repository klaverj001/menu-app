import type { HouseholdData } from '../lib/data'
import { euros, fmtDateTime } from '../lib/dates'

const PICNIC_URL = 'https://picnic.app/nl/'

export default function StatusBanner({ data }: { data: HouseholdData }) {
  const s = data.status
  if (!s || !s.headline) return null
  const delivery = data.deliveries.find((d) => d.id === s.delivery_id)
  return (
    <section className={`banner ${s.state}`}>
      <div className="headline">{s.headline}</div>
      {s.detail && <p>{s.detail}</p>}
      {delivery && s.state === 'needs_order' && (
        <p className="small muted">
          {delivery.item_count} items{delivery.total_cents ? `, ${euros(delivery.total_cents)}` : ''}
          {delivery.slot_hint ? ` · pick ${delivery.slot_hint}` : ''}
          {delivery.cutoff_at ? ` · order before ${fmtDateTime(delivery.cutoff_at)}` : ''}
        </p>
      )}
      {s.state === 'needs_order' && data.household.picnic_linked && (
        <div className="row">
          <a className="btn accent" href={PICNIC_URL}>Open Picnic</a>
          <a className="btn ghost" href="#/shopping">What's in the cart</a>
        </div>
      )}
    </section>
  )
}
