import { useCallback, useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Member } from '../lib/types'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { disablePush, enablePush, pushState, type PushState, quietNight, setQuietNight } from '../lib/push'
import ProfileCard from '../components/ProfileCard'
import { useStoreChoice } from '../components/useStoreChoice'
import Admin from '../components/Admin'
import ShopPicker from '../components/ShopPicker'
import { picnic } from '../lib/picnic'
import { PlusIcon } from '../components/Icons'
import { Field, Sheet, Toast, type ToastMsg } from '../components/ui'

export const initials = (name: string) => name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

export default function HouseholdScreen({ data, me, onChange }: { data: HouseholdData; me: Member; onChange: () => void }) {
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  return (
    <>
      <header className="topbar"><h1>Huishouden</h1><span className="sub">{data.household.name}</span></header>
      <People data={data} me={me} onChange={onChange} toast={setToast} />
      <ProfileCard householdId={data.household.id} userId={me.user_id} isOwner={me.role === 'owner'} />
      <Notifications householdId={data.household.id} />
      <Groceries data={data} isOwner={me.role === 'owner'} onChange={onChange} toast={setToast} />
      <Admin toast={setToast} />
      <Account toast={setToast} />
      <p className="small muted" style={{ textAlign: 'center' }}>Versie {__BUILD__}</p>
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

/** Your own login: the e-mail address you sign in with (change it yourself), and signing out.
 *  Supabase sends a confirmation link to the new address (with "secure email change" also one to the old address);
 *  the address only changes once that is clicked, and the link opens the app again. */
function Account({ toast }: { toast: (t: ToastMsg) => void }) {
  const [email, setEmail] = useState<string | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [next, setNext] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const show = () => supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? null); setPending(data.user?.new_email ?? null)
    })
    show()
    const { data } = supabase.auth.onAuthStateChange((e) => { if (e === 'USER_UPDATED' || e === 'SIGNED_IN') show() })
    return () => data.subscription.unsubscribe()
  }, [])

  async function change(e: React.FormEvent) {
    e.preventDefault()
    const addr = next.trim().toLowerCase()
    if (!addr || addr === email) return
    setBusy(true); setError(null)
    const { error } = await supabase.auth.updateUser({ email: addr }, { emailRedirectTo: `${location.origin}${import.meta.env.BASE_URL}` })
    setBusy(false)
    if (error) {
      setError(friendly(error, {
        already: 'Dit e-mailadres hoort al bij een ander account.',
        exists: 'Dit e-mailadres hoort al bij een ander account.',
        invalid: 'Dit e-mailadres klopt niet helemaal.',
        rate: 'Er zijn net te veel mails verstuurd. Probeer het over een uur nog eens.',
      }))
      return
    }
    setPending(addr); setEditing(false); setNext('')
    toast({ text: 'Kijk in je mail om het te bevestigen' })
  }

  return (
    <section className="card stack">
      <h2>Je account</h2>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
        <span className="grow" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <span className="small muted">Je logt in met</span><br />{email ?? '…'}
        </span>
        <button className="btn ghost small" onClick={() => { setEditing(true); setError(null) }}>Wijzigen</button>
      </div>
      {pending && pending !== email && (
        <p className="small muted" style={{ margin: 0 }}>Wacht op bevestiging: <b>{pending}</b>. Klik op de link in de mail die naar dat adres is gestuurd.
          Kreeg je ook een mail op je oude adres? Klik die link dan ook.</p>
      )}
      <button className="btn danger-text block" onClick={() => supabase.auth.signOut()}>Uitloggen</button>
      {editing && (
        <Sheet label="E-mailadres wijzigen" onClose={() => setEditing(false)}>
          <form className="body top stack" style={{ gap: 12 }} onSubmit={change}>
            <h2>Ander e-mailadres</h2>
            <p className="muted">Je krijgt een mail op het nieuwe adres. Pas als je op de link daarin klikt, log je voortaan met dat adres in. Je wachtwoord blijft hetzelfde.</p>
            <Field label="Nieuw e-mailadres">
              <input type="email" required autoComplete="email" inputMode="email" enterKeyHint="send" value={next}
                onChange={(e) => setNext(e.target.value)} autoFocus />
            </Field>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn block" type="submit" disabled={busy || !next.trim()}>{busy ? 'Even geduld…' : 'Stuur bevestigingsmail'}</button>
            <button className="btn ghost block" type="button" onClick={() => setEditing(false)}>Toch niet</button>
          </form>
        </Sheet>
      )}
    </section>
  )
}

const STORES = [
  { id: 'ah', label: 'Albert Heijn', text: 'Per bezorging staat er een mandje met AH-producten voor je klaar, met de Bonus al meegerekend. Met Bestellen gaat alles in één keer naar je eigen AH-mandje. Je hebt alleen een gratis AH-account nodig.' },
  { id: 'picnic', label: 'Picnic', text: 'Per bezorging staat er een mandje met Picnic-producten voor je klaar. Met Bestellen gaat alles in één keer naar je Picnic-app.' },
  { id: null, label: 'Zelf naar de winkel', text: 'Je krijgt per boodschappendag een lijst in het Winkelmandje, om in de winkel af te vinken.' },
] as const

function Groceries({ data, isOwner, onChange, toast }: { data: HouseholdData; isOwner: boolean; onChange: () => void; toast: (t: ToastMsg) => void }) {
  const store = data.household.store
  const linked = data.household.picnic_linked
  const { choose, linkSheet } = useStoreChoice({ householdId: data.household.id, store, picnicLinked: linked, onError: (text) => toast({ text }),
    onChanged: (s) => { onChange(); toast({ text: s ? `Jullie doen boodschappen bij ${s === 'ah' ? 'Albert Heijn' : 'Picnic'}` : 'Jullie doen zelf de boodschappen' }) } })
  async function unlink() {
    if (!confirm('Picnic ontkoppelen? Dan doen jullie voortaan zelf de boodschappen, tot je een andere winkel kiest.')) return
    try { await picnic.unlink(data.household.id); onChange(); toast({ text: 'Picnic ontkoppeld' }) } catch (e) { toast({ text: friendly(e) }) }
  }
  return (
    <section className="card flush">
      <div className="list-head"><h3>Boodschappen</h3></div>
      <div className="list-row"><span className="grow">Waar doen jullie boodschappen?{!isOwner && <><br /><span className="small muted">Alleen de eigenaar kan dit veranderen.</span></>}</span></div>
      <div className="store-choice" role="radiogroup" aria-label="Winkel">
        {STORES.map((s) => (
          <button key={s.label} role="radio" aria-checked={store === s.id} className={store === s.id ? 'on' : ''} disabled={!isOwner} onClick={() => choose(s.id)}>{s.label}</button>
        ))}
      </div>
      <p className="small muted" style={{ padding: '0 16px' }}>{STORES.find((s) => s.id === store)?.text}</p>
      {store === 'picnic' && linked && (
        <div className="list-row">
          <span className="grow">Picnic is gekoppeld</span>
          <button className="btn ghost small" onClick={unlink}>Ontkoppelen</button>
        </div>
      )}
      {linkSheet}
      {!store && <>
        <div className="list-row"><span className="grow">In welke winkels doen jullie boodschappen?<br /><span className="small muted">Voor het vergelijken van prijzen en de aanbiedingen</span></span></div>
        <div style={{ padding: '0 16px 8px' }}>
          <ShopPicker householdId={data.household.id} shops={data.household.shops} onChange={onChange} onError={(text) => toast({ text })} />
        </div>
      </>}
      <div style={{ height: 8 }} />
    </section>
  )
}

function Notifications({ householdId }: { householdId: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [quiet, setQuiet] = useState<boolean | null>(null)
  useEffect(() => { pushState().then(setState) }, [])
  useEffect(() => { if (state === 'on') quietNight().then(setQuiet).catch(() => {}); else setQuiet(null) }, [state])

  async function toggle() {
    setError(null)
    try { setState(state === 'on' ? await disablePush() : await enablePush(householdId)) }
    catch (e) { setError(friendly(e)) }
  }
  async function toggleQuiet() {
    setError(null)
    const next = !quiet
    setQuiet(next)
    try { await setQuietNight(next) } catch (e) { setQuiet(!next); setError(friendly(e)) }
  }

  return (
    <section className="card flush">
      <div className="list-head"><h3>Meldingen</h3></div>
      {(state === 'off' || state === 'on') && (
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span className="grow">Meldingen op deze telefoon</span>
          <input type="checkbox" className="switch" role="switch" checked={state === 'on'} onChange={toggle} />
        </label>
      )}
      {state === 'on' && quiet !== null && (
        <label className="list-row" style={{ cursor: 'pointer' }}>
          <span className="grow">Stil 's nachts<br /><span className="small muted">Tussen 23:00 en 07:00 niets; wat dan binnenkomt krijg je om 07:00.</span></span>
          <input type="checkbox" className="switch" role="switch" checked={quiet} onChange={toggleQuiet} />
        </label>
      )}
      <p className="small muted" style={{ padding: '4px 16px 16px' }}>
        {state === 'needs-install' && <>Op iPhone werken meldingen alleen vanaf je beginscherm: tik in Safari op <b>Deel</b> en dan <b>Zet op beginscherm</b>.</>}
        {state === 'unsupported' && 'Deze browser kan geen meldingen tonen.'}
        {state === 'denied' && 'Meldingen staan uit voor Hello Klaver. Zet ze aan in de instellingen van je telefoon.'}
        {(state === 'off' || state === 'on') && 'Een seintje als je moet bestellen, bij een nieuw menu en bij een antwoord.'}
      </p>
      {error && <p className="error" style={{ padding: '0 16px 16px' }}>{error}</p>}
    </section>
  )
}

function People({ data, me, onChange, toast }: { data: HouseholdData; me: Member; onChange: () => void; toast: (t: ToastMsg) => void }) {
  const [inviting, setInviting] = useState(false)
  const owner = me.role === 'owner'

  async function remove(m: Member) {
    if (!confirm(`${m.display_name} uit ${data.household.name} halen?`)) return
    const { error } = await supabase.from('household_members').delete().match({ household_id: m.household_id, user_id: m.user_id })
    if (error) toast({ text: friendly(error) })
    onChange()
  }

  return (
    <section className="card flush">
      <div className="list-head"><h3>Wie eet mee</h3></div>
      <div className="list">
        {data.members.map((m) => (
          <div key={m.user_id} className="list-row">
            <span className="avatar lg">{initials(m.display_name)}</span>
            <span className="grow">{m.display_name}{m.user_id === me.user_id ? ' (jij)' : ''}</span>
            {owner && m.user_id !== me.user_id && <button className="btn ghost small" style={{ color: 'var(--danger)' }} onClick={() => remove(m)}>Verwijderen</button>}
          </div>
        ))}
        {owner && (
          <button className="list-row" style={{ color: 'var(--green-700)', fontWeight: 600 }} onClick={() => setInviting(true)}>
            <span className="avatar lg"><PlusIcon /></span><span className="grow">Iemand uitnodigen</span>
          </button>
        )}
      </div>
      {inviting && <InviteSheet householdId={data.household.id} onClose={() => setInviting(false)} toast={toast} />}
    </section>
  )
}

/** The invite message people get (WhatsApp, mail…). */
export async function shareInvite(name: string, email: string): Promise<'shared' | 'copied'> {
  const app = `${location.origin}${import.meta.env.BASE_URL}`
  const text = `Hoi ${name}! Doe je mee met ons weekmenu? Open ${app}, zet Hello Klaver op je beginscherm en log in met ${email} en een zelfgekozen wachtwoord.`
  if (navigator.share) { await navigator.share({ title: 'Hello Klaver', text }).catch(() => {}); return 'shared' }
  await navigator.clipboard.writeText(text)
  return 'copied'
}

function InviteSheet({ householdId, onClose, toast }: { householdId: string; onClose: () => void; toast: (t: ToastMsg) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function invite(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.rpc('invite_by_email', { p_household: householdId, p_email: email.trim(), p_name: name.trim() })
    setBusy(false)
    if (error) { setError(friendly(error, { household_not_approved: 'Jullie huishouden wacht nog op goedkeuring. Probeer het later nog eens.', invalid_email: 'Dit e-mailadres klopt niet helemaal.' })); return }
    setSent(true)
  }

  return (
    <Sheet label="Iemand uitnodigen" onClose={onClose}>
      <div className="body top">
        <h2>Iemand uitnodigen</h2>
        {!sent ? (
          <form className="stack" style={{ gap: 16 }} onSubmit={invite}>
            <Field label="Naam"><input type="text" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="E-mailadres" help="Met dit adres kan diegene inloggen en zit meteen in jullie huishouden.">
              <input type="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <button className="btn" disabled={busy}>{busy ? 'Even geduld…' : 'Uitnodigen'}</button>
            {error && <p className="error" role="alert">{error}</p>}
          </form>
        ) : (
          <div className="stack" style={{ gap: 16 }}>
            <p>{name} kan nu inloggen met {email}. Stuur de link, dan weet {name} waar het is:</p>
            <button className="btn" onClick={async () => { if ((await shareInvite(name, email)) === 'copied') toast({ text: 'Gekopieerd, plak het in WhatsApp of je mail' }) }}>Uitnodiging delen</button>
            <button className="btn ghost" onClick={onClose}>Klaar</button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
