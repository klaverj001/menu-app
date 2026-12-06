import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import type { Member } from '../lib/types'
import { Field } from '../components/ui'

/**
 * Logged in but in no household. Usually that means the invite did not match this email,
 * so explain that first; starting your own household is the second option.
 */
export default function Onboarding({ onDone }: { onDone: (m: Member) => void }) {
  const [email, setEmail] = useState('')
  const [starting, setStarting] = useState(false)
  const [name, setName] = useState('')
  const [household, setHousehold] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? '')) }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const res = await supabase.rpc('create_household', { p_name: household.trim(), p_display_name: name.trim() })
    if (res.error) { setBusy(false); setError(friendly(res.error)); return }
    const { data } = await supabase.from('household_members').select('*').eq('household_id', res.data as string)
    const { data: user } = await supabase.auth.getUser()
    location.hash = '#/profile'
    onDone(((data ?? []) as Member[]).find((m) => m.user_id === user.user?.id)!)
  }

  return (
    <main className="app bare">
      <div className="stack" style={{ gap: 16, paddingTop: 24 }}>
        <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
        <h1>Welkom!</h1>
        {!starting ? (
          <>
            <p className="muted">We vinden geen huishouden voor {email || 'dit e-mailadres'}. Kreeg je een uitnodiging? Vraag dan om een nieuwe, op precies dit e-mailadres.</p>
            <button className="btn secondary" onClick={() => supabase.auth.signOut()}>Inloggen met een ander e-mailadres</button>
            <button className="btn ghost" onClick={() => setStarting(true)}>Zelf een huishouden starten</button>
          </>
        ) : (
          <form className="card" onSubmit={submit}>
            <p className="muted">Hoe heet je, en hoe noemen we jullie huishouden?</p>
            <Field label="Je naam"><input type="text" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Naam huishouden" help="Bijv. jullie achternaam"><input type="text" required maxLength={80} value={household} onChange={(e) => setHousehold(e.target.value)} /></Field>
            <button className="btn" disabled={busy}>{busy ? 'Even geduld…' : 'Huishouden maken'}</button>
            {error && <p className="error" role="alert">{error}</p>}
            <p className="small muted">Daarna een paar korte vragen. Daar maakt de planner jullie eerste menu van, met de boodschappen klaar in je mandje bij Albert Heijn of Picnic.</p>
          </form>
        )}
      </div>
    </main>
  )
}
