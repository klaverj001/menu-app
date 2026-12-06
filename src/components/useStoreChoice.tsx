// Switching the household's store, the same everywhere (Winkelmandje, Huishouden, profile wizard). Picnic needs a
// linked Picnic account: picking it first opens the link sheet, and only once linked does the store switch (the
// database refuses Picnic without a link, too).
import { useState } from 'react'
import { friendly } from '../lib/errors'
import { setStore, type Store } from '../lib/shop'
import PicnicLink from './PicnicLink'

type Opts = { householdId: string; store: Store | null; picnicLinked: boolean; onChanged: (s: Store | null) => void; onError: (text: string) => void }

export function useStoreChoice({ householdId, store, picnicLinked, onChanged, onError }: Opts) {
  const [linking, setLinking] = useState(false)
  async function apply(s: Store | null) {
    try { await setStore(householdId, s); onChanged(s) } catch (e) { onError(friendly(e, { picnic_not_linked: 'Koppel eerst je Picnic-account.' })) }
  }
  function choose(s: Store | null) {
    if (s === store) return
    if (s === 'picnic' && !picnicLinked) { setLinking(true); return }
    apply(s)
  }
  const linkSheet = linking
    ? <PicnicLink householdId={householdId} onClose={() => setLinking(false)} onLinked={() => { setLinking(false); apply('picnic') }} />
    : null
  return { choose, linkSheet }
}
