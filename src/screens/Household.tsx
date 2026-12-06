import { useEffect, useState } from 'react'
import type { HouseholdData } from '../lib/data'
import type { Member } from '../lib/types'
import { supabase } from '../lib/supabase'
import { disablePush, enablePush, pushState, type PushState } from '../lib/push'
import ProfileCard from '../components/ProfileCard'

export default function HouseholdScreen({ data, me, onChange }: { data: HouseholdData; me: Member; onChange: () => void }) {
  return (
    <>
      <header className="topbar"><h1>Home</h1><span className="sub">{data.household.name}</span></header>
      <Notifications householdId={data.household.id} />
      <ProfileCard householdId={data.household.id} />
      <People data={data} me={me} onChange={onChange} />
      <section className="card">
        <h2>Groceries</h2>
        <p className="small muted">
          {data.household.picnic_linked
            ? 'Linked to Picnic: Claude fills your Picnic cart; you choose the slot and tap order in the Picnic app.'
            : 'Not linked to Picnic: you get a shopping list in the Groceries tab.'}
        </p>
      </section>
      <button className="btn ghost" onClick={() => supabase.auth.signOut()}>Log out</button>
    </>
  )
}

function Notifications({ householdId }: { householdId: string }) {
  const [state, setState] = useState<PushState | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { pushState().then(setState) }, [])

  async function toggle() {
    setError(null)
    try { setState(state === 'on' ? await disablePush() : await enablePush(householdId)) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <section className="card">
      <div className="spread">
        <h2>Notifications</h2>
        {state === 'on' && <span className="badge">On</span>}
      </div>
      {state === 'needs-install' && <p className="small">On iPhone, notifications only work from the home screen: in Safari tap <b>Share</b> → <b>Add to Home Screen</b>, then open Hello Klaver from there.</p>}
      {state === 'unsupported' && <p className="small muted">This browser can't show notifications.</p>}
      {state === 'denied' && <p className="small">Notifications are blocked for Hello Klaver. Allow them in your phone's settings for this app.</p>}
      {(state === 'off' || state === 'on') && (
        <>
          <p className="small muted">When to order, new menus, and replies to your notes. Each phone turns this on once.</p>
          <button className={`btn ${state === 'on' ? 'ghost' : ''}`} onClick={toggle}>{state === 'on' ? 'Turn off on this phone' : 'Turn on notifications'}</button>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  )
}

function People({ data, me, onChange }: { data: HouseholdData; me: Member; onChange: () => void }) {
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const link = code ? `${location.origin}${import.meta.env.BASE_URL}#/?invite=${code}` : ''

  async function invite() {
    setError(null)
    const { data: c, error } = await supabase.rpc('create_invite', { p_household: data.household.id })
    if (error) setError(error.message)
    else setCode(c as string)
  }

  async function share() {
    const text = `Join our household in Hello Klaver: open ${link} and use invite code ${code}`
    if (navigator.share) await navigator.share({ title: 'Hello Klaver invite', text }).catch(() => {})
    else await navigator.clipboard.writeText(text)
  }

  async function remove(m: Member) {
    if (!confirm(`Remove ${m.display_name} from ${data.household.name}?`)) return
    await supabase.from('household_members').delete().match({ household_id: m.household_id, user_id: m.user_id })
    onChange()
  }

  return (
    <section className="card">
      <h2>People</h2>
      {data.members.map((m) => (
        <div key={m.user_id} className="spread">
          <span>{m.display_name}{m.user_id === me.user_id ? ' (you)' : ''}{m.role === 'owner' ? ' · owner' : ''}</span>
          {me.role === 'owner' && m.user_id !== me.user_id && <button className="btn ghost small" onClick={() => remove(m)}>Remove</button>}
        </div>
      ))}
      {me.role === 'owner' && (
        code ? (
          <div className="stack">
            <p className="small">Invite code (valid 14 days, one person): <b style={{ fontSize: '1.1rem', letterSpacing: '0.05em' }}>{code}</b></p>
            <button className="btn secondary" onClick={share}>Share invite</button>
          </div>
        ) : <button className="btn secondary" onClick={invite}>Invite someone to this household</button>
      )}
      <p className="small muted">Family with their own kitchen? They start their own household with this app and get their own menu.</p>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
