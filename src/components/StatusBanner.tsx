import type { HouseholdData } from '../lib/data'
import { euros, fmtDateTime } from '../lib/dates'

const PICNIC_URL = 'https://picnic.app/nl/'

// Only things you need to act on get a banner; everything else stays quiet.
const ACT = ['needs_order', 'problem', 'fill_blocked']

/** What needs doing now (from the planner), shown on top of the menu. */
export default function StatusBanner({ data }: { data: HouseholdData }) {
  const s = data.status
  if (!s || !s.headline || !ACT.includes(s.state)) return null
  const delivery = data.deliveries.find((d) => d.id === s.delivery_id)
  const order = s.state === 'needs_order'
  return (
    <section className={`banner ${s.state}`}>
      <div className="headline">{s.headline}</div>
      {s.detail && <p className="clamp2">{s.detail}</p>}
      {delivery && order && (
        <p>
          {[delivery.item_count && `${delivery.item_count} producten`, delivery.total_cents && euros(delivery.total_cents),
            delivery.slot_hint && `kies ${delivery.slot_hint}`].filter(Boolean).join(' · ')}
          {delivery.cutoff_at && <><br /><b style={{ color: 'var(--order-ink)' }}>Bestel vóór {fmtDateTime(delivery.cutoff_at)}</b></>}
        </p>
      )}
      {order && data.household.picnic_linked && (
        <div className="row">
          <a className="btn order small" href={PICNIC_URL}>Open Picnic</a>
          <a className="btn ghost small" href="#/shopping">Wat zit erin?</a>
        </div>
      )}
    </section>
  )
}
