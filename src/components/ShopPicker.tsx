// Which shops the household visits: the comparison and the offers only look at these.
import { useState } from 'react'
import { SHOPS, setShops, type ShopId } from '../lib/compare'
import { friendly } from '../lib/errors'

export default function ShopPicker({ householdId, shops, onChange, onError }: { householdId: string; shops: string[] | null
  onChange: () => void; onError: (text: string) => void }) {
  const [on, setOn] = useState<string[]>(shops ?? [])
  async function toggle(id: ShopId) {
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id]
    setOn(next)
    try { await setShops(householdId, next as ShopId[]); onChange() } catch (e) { setOn(on); onError(friendly(e)) }
  }
  return (
    <div className="chips" role="group" aria-label="Jullie winkels">
      {SHOPS.map((s) => (
        <button key={s.id} className={`chip ${on.includes(s.id) ? 'on' : ''}`} aria-pressed={on.includes(s.id)} onClick={() => toggle(s.id)}>{s.name}</button>
      ))}
    </div>
  )
}
