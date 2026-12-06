// Albert Heijn or Picnic, right where the basket is (the same choice as under Huishouden; owner only).
import { useState } from 'react'
import { friendly } from '../lib/errors'
import { STORE_NAME, setStore, type Store } from '../lib/shop'
import { Toast, type ToastMsg } from './ui'

type Props = { householdId: string; store: Store | null; isOwner: boolean; onChange: () => void }

export default function StoreSwitch({ householdId, store, isOwner, onChange }: Props) {
  const [toast, setToast] = useState<ToastMsg | null>(null)
  async function choose(s: Store) {
    if (s === store) return
    try { await setStore(householdId, s); onChange() } catch (e) { setToast({ text: friendly(e) }) }
  }
  if (!isOwner) return store ? <p className="small muted store-note">Jullie bestellen bij {STORE_NAME[store]}.</p> : null
  return (
    <>
      <div className="store-choice tight" role="radiogroup" aria-label="Winkel">
        {(['ah', 'picnic'] as const).map((s) => (
          <button key={s} role="radio" aria-checked={store === s} className={store === s ? 'on' : ''} onClick={() => choose(s)}>{STORE_NAME[s]}</button>
        ))}
      </div>
      <Toast msg={toast} onDone={() => setToast(null)} />
    </>
  )
}
