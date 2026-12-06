// Where the household shops, right where the basket is (the same choice as under Huishouden; owner only):
// Albert Heijn or Picnic (order from the app), or "Zelf naar de winkel" (a list to tick off in the store).
import { useState } from 'react'
import { friendly } from '../lib/errors'
import { STORE_NAME, setStore, type Store } from '../lib/shop'
import { Toast, type ToastMsg } from './ui'

type Props = { householdId: string; store: Store | null; isOwner: boolean; onChange: () => void }
const CHOICES: { id: Store | null; label: string }[] = [
  { id: 'ah', label: STORE_NAME.ah }, { id: 'picnic', label: STORE_NAME.picnic }, { id: null, label: 'Zelf naar de winkel' },
]

export default function StoreSwitch({ householdId, store, isOwner, onChange }: Props) {
  const [toast, setToast] = useState<ToastMsg | null>(null)
  async function choose(s: Store | null) {
    if (s === store) return
    try { await setStore(householdId, s); onChange() } catch (e) { setToast({ text: friendly(e) }) }
  }
  if (!isOwner) return <p className="small muted store-note">{store ? `Jullie bestellen bij ${STORE_NAME[store]}.` : 'Jullie doen zelf de boodschappen in de winkel.'}</p>
  return (
    <>
      <div className="store-choice tight" role="radiogroup" aria-label="Winkel">
        {CHOICES.map((c) => (
          <button key={c.label} role="radio" aria-checked={store === c.id} className={store === c.id ? 'on' : ''} onClick={() => choose(c.id)}>{c.label}</button>
        ))}
      </div>
      <Toast msg={toast} onDone={() => setToast(null)} />
    </>
  )
}
