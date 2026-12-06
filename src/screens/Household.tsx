import { useCallback, useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Member } from '../lib/types'
import { supabase } from '../lib/supabase'
import { friendly } from '../lib/errors'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'
import ProfileCard from '../components/ProfileCard'
import PicnicLink from '../components/PicnicLink'
import { picnic } from '../lib/picnic'
import { ah } from '../lib/shop'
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
      <ProfileCard householdId={data.household.id} />
      <Notifications householdId={data.household.id} />
      <AlbertHeijn data={data} onChange={onChange} toast={setToast} />
      <Groceries data={data} onChange={onChange} toast={setToast} />
      <section className="card flush">
        <button className="btn danger-text block" onClick={() => supabase.auth.signOut()}>Uitloggen</button>
      </section>
      <Toast msg={toast} onDone={clearToast} />
    </>
  )
}

function AlbertHeijn({ data, onChange, toast }: { data: HouseholdData; onChange: () => void; toast: (t: ToastMsg) => void }) {
  const [busy, setBusy] = useState(false)
  const linked = data.household.ah_linked
  // Back from the AH login page: #/household?ah=ok or ?ah=fout.
  useEffect(() => {
    const r = new URLSearchParams(location.hash.split('?')[1] ?? '').get('ah')
    if (!r) return
    history.replaceState(null, '', '#/household')
    onChange()
    toast({ text: r === 'ok' ? 'Albert Heijn is gekoppeld' : 'Koppelen met Albert Heijn lukte niet. Probeer het opnieuw.' })
  }, [onChange, toast])
  async function link() {
    setBusy(true)
    try { await ah.link(data.household.id) } catch (e) { toast({ text: friendly(e) }); setBusy(false) }
  }
  async function unlink() {
    if (!confirm('Albert Heijn ontkoppelen? Dan kun je het mandje niet meer naar je AH-app sturen.')) return
    try { await ah.unlink(data.household.id); onChange(); toast({ text: 'Albert Heijn ontkoppeld' }) } catch (e) { toast({ text: friendly(e) }) }
  }
  return (
    <section className="card flush">
      <div className="list-head"><h3>Albert Heijn</h3></div>
      <div className="list-row">
        <span className="grow">{linked ? 'Albert Heijn is gekoppeld' : 'Albert Heijn is niet gekoppeld'}<br />
          <span className="small muted">{linked
            ? 'Het mandje onder Winkelen zet je met één tik op je lijst in de AH-app. Bestellen doe je daar zelf.'
            : 'Je logt in op de echte inlogpagina van AH. Je wachtwoord gaat alleen door naar AH en wordt nergens bewaard; wij bewaren alleen een sleutel om je lijst te vullen.'}</span></span>
      </div>
      <div style={{ padding: '0 16px 16px' }}>
        {linked
          ? <button className="btn ghost small" onClick={unlink}>Ontkoppelen</button>
          : <button className="btn small" disabled={busy} onClick={link}>{busy ? 'Even geduld…' : 'Albert Heijn koppelen'}</button>}
      </div>
    </section>
  )
}

function Groceries({ data, onChange, toast }: { data: HouseholdData; onChange: () => void; toast: (t: ToastMsg) => void }) {
  const [linking, setLinking] = useState(false)
  const linked = data.household.picnic_linked
  async function unlink() {
    if (!confirm('Picnic ontkoppelen? De planner vult jullie mandje dan niet meer.')) return
    try { await picnic.unlink(data.household.id); onChange(); toast({ text: 'Picnic ontkoppeld' }) } catch (e) { toast({ text: friendly(e) }) }
  }
  return (
    <section className="card flush">
      <div className="list-head"><h3>Boodschappen</h3></div>
      <div className="list-row">
        <span className="grow">{linked ? 'Picnic is gekoppeld' : 'Picnic is niet gekoppeld'}<br />
          <span className="small muted">{linked
            ? 'De planner vult jullie Picnic-mandje. Aanpassen en bestellen doe je onder Winkelmandje.'
            : 'Koppel je Picnic-account, dan vult de planner jullie mandje. Zonder Picnic krijg je een boodschappenlijst.'}</span></span>
      </div>
      <div style={{ padding: '0 16px 16px' }}>
        {linked
          ? <button className="btn ghost small" onClick={unlink}>Ontkoppelen</button>
          : <button className="btn small" onClick={() => setLinking(true)}>Picnic koppelen</button>}
      </div>
      {linking && <PicnicLink householdId={data.household.id} onClose={() => setLinking(false)}
        onLinked={() => { setLinking(false); onChange(); toast({ text: 'Picnic is gekoppeld' }) }} />}
    </section>
  )
}

function Notifications({ householdId }: { householdId: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { pushState().then(setState) }, [])

  async function toggle() {
    setError(null)
    try { setState(state === 'on' ? await disablePush() : await enablePush(householdId)) }
    catch (e) { setError(friendly(e)) }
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
