// Beheer: only for the app's admin (app_admins). Let someone sign up with their own new household, and approve
// households for the planner. The database checks the admin on every call; this screen only hides itself.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { Field, type ToastMsg } from './ui'

type Allowed = { email: string; note: string | null; added_at: string; has_account: boolean }
type House = { id: string; name: string; created_at: string; approved: boolean; profile_done: boolean; members: string[] }
type Overview = { allowed: Allowed[]; households: House[] }

const ERRORS = { invalid_email: 'Dit e-mailadres klopt niet helemaal.', email_in_use: 'Er is al een account met dit adres.' }

/** The message for someone who starts their own household. */
async function shareStart(email: string): Promise<'shared' | 'copied'> {
  const app = `${location.origin}${import.meta.env.BASE_URL}`
  const text = `Hoi! Open ${app}, zet Hello Klaver op je beginscherm en maak een account met ${email} en een zelfgekozen wachtwoord. Kies daarna "Zelf een huishouden starten" en vul jullie profiel in.`
  if (navigator.share) { await navigator.share({ title: 'Hello Klaver', text }).catch(() => {}); return 'shared' }
  await navigator.clipboard.writeText(text)
  return 'copied'
}

export default function Admin({ toast }: { toast: (t: ToastMsg) => void }) {
  const [isAdmin, setIsAdmin] = useState(false)
  const [data, setData] = useState<Overview | null>(null)
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const { data, error } = await supabase.rpc('admin_overview')
    if (error) { toast({ text: friendly(error) }); return }
    setData(data as Overview)
  }
  useEffect(() => {
    supabase.from('app_admins').select('user_id').maybeSingle().then(({ data }) => {
      if (data) { setIsAdmin(true); load() }
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!isAdmin) return null

  async function allow(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const address = email.trim().toLowerCase()
    const { error } = await supabase.rpc('admin_allow_email', { p_email: address, p_note: note.trim() || null })
    setBusy(false)
    if (error) { setError(friendly(error, ERRORS)); return }
    setEmail(''); setNote('')
    await load()
    toast({ text: `${address} kan nu een account maken` })
    try { if (await shareStart(address) === 'copied') toast({ text: 'Uitnodiging gekopieerd' }) } catch { /* nothing to share with */ }
  }

  async function remove(a: Allowed) {
    if (!confirm(`${a.email} van de lijst halen?`)) return
    const { error } = await supabase.rpc('admin_remove_email', { p_email: a.email })
    if (error) { toast({ text: friendly(error, ERRORS) }); return }
    load()
  }

  async function approve(h: House) {
    if (!confirm(`${h.name} goedkeuren? De planner gaat dan menu's maken voor ${h.members.join(', ') || 'dit huishouden'}.`)) return
    const { data: res, error } = await supabase.rpc('admin_approve', { p_household: h.id })
    if (error) { toast({ text: friendly(error) }); return }
    const invited = (res as { invited: string[] }).invited
    toast({ text: invited.length ? `${h.name} goedgekeurd, uitgenodigd: ${invited.join(', ')}` : `${h.name} goedgekeurd` })
    load()
  }

  const waiting = data?.households.filter((h) => !h.approved) ?? []
  const approved = data?.households.filter((h) => h.approved) ?? []

  return (
    <section className="card flush">
      <div className="list-head"><h3>Beheer</h3></div>
      <p className="small muted" style={{ padding: '0 16px' }}>Alleen jij ziet dit. Laat iemand toe, dan kan die een account maken en een eigen huishouden starten.</p>
      <form className="stack" style={{ gap: 12, padding: '8px 16px 16px' }} onSubmit={allow}>
        <Field label="E-mailadres"><input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Wie is het? (alleen voor jou)"><input type="text" maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {error && <p className="error">{error}</p>}
        <button className="btn block" disabled={busy || !email.trim()}>{busy ? 'Even geduld…' : 'Toelaten'}</button>
      </form>

      <div className="list-head"><h3>Wacht op goedkeuring</h3></div>
      {waiting.length === 0 && <p className="small muted" style={{ padding: '0 16px 12px' }}>Niemand.</p>}
      <div className="list">
        {waiting.map((h) => (
          <div key={h.id} className="list-row">
            <span className="grow">{h.name}<br /><span className="small muted">{h.members.join(', ')} · {h.profile_done ? 'profiel ingevuld' : 'profiel nog niet af'}</span></span>
            <button className="btn small" onClick={() => approve(h)}>Goedkeuren</button>
          </div>
        ))}
      </div>

      {approved.length > 0 && <>
        <div className="list-head"><h3>Goedgekeurd</h3></div>
        <div className="list">
          {approved.map((h) => (
            <div key={h.id} className="list-row"><span className="grow">{h.name}<br /><span className="small muted">{h.members.join(', ')}</span></span></div>
          ))}
        </div>
      </>}

      <div className="list-head"><h3>Toegelaten adressen</h3></div>
      <div className="list">
        {data?.allowed.map((a) => (
          <div key={a.email} className="list-row">
            <span className="grow" style={{ overflowWrap: 'anywhere' }}>{a.email}<br /><span className="small muted">{[a.note, a.has_account ? 'heeft een account' : 'nog geen account'].filter(Boolean).join(' · ')}</span></span>
            {!a.has_account && <button className="btn ghost small" style={{ color: 'var(--danger)' }} onClick={() => remove(a)}>Weghalen</button>}
          </div>
        ))}
      </div>
      <div style={{ height: 8 }} />
    </section>
  )
}
