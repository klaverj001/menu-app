import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase } from './lib/supabase'
import { useHouseholdData } from './lib/data'
import type { Member } from './lib/types'
import Login, { NewPassword } from './screens/Login'
import Onboarding from './screens/Onboarding'
import MenuScreen from './screens/Menu'
import Shopping from './screens/Shopping'
import Notes from './screens/Notes'
import HouseholdScreen from './screens/Household'
import ProfileWizard from './components/ProfileWizard'
import { CartIcon, HomeIcon, MenuIcon, NoteIcon } from './components/Icons'

type Route = 'menu' | 'shopping' | 'notes' | 'household' | 'profile'
const routes: Route[] = ['menu', 'shopping', 'notes', 'household', 'profile']

function readRoute(): Route {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0]
  return (routes as string[]).includes(r) ? (r as Route) : 'menu'
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [membership, setMembership] = useState<Member[] | undefined>(undefined)
  const [route, setRoute] = useState<Route>(readRoute)
  const [recovering, setRecovering] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s)
      if (e === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    return () => { data.subscription.unsubscribe(); window.removeEventListener('hashchange', onHash) }
  }, [])

  const userId = session?.user.id
  useEffect(() => {
    if (!userId) { setMembership(undefined); return }
    supabase.from('household_members').select('*').eq('user_id', userId).then(({ data }) => setMembership((data ?? []) as Member[]))
  }, [userId])

  const householdId = membership?.[0]?.household_id ?? null
  const { data, error, reload } = useHouseholdData(householdId)

  if (!configured) return <div className="app center"><p>This build has no server settings (VITE_SUPABASE_URL).</p></div>
  if (session === undefined) return <div className="app center"><p className="muted">Loading…</p></div>
  if (!session) return <Login />
  if (recovering) return <NewPassword onDone={() => { setRecovering(false); history.replaceState(null, '', location.pathname) }} />
  if (membership === undefined) return <div className="app center"><p className="muted">Loading…</p></div>
  if (!householdId) return <Onboarding onDone={(m) => setMembership([m])} />
  if (error) return <div className="app center"><p className="error">Couldn't load: {error}</p><button className="btn" onClick={reload}>Try again</button></div>
  if (!data) return <div className="app center"><p className="muted">Loading your menu…</p></div>

  const me = data.members.find((m) => m.user_id === userId)!
  if (route === 'profile') {
    return <ProfileWizard householdId={data.household.id} myName={me.display_name} myEmail={session.user.email ?? ''}
      isOwner={me.role === 'owner'} onClose={() => { location.hash = '#/household'; reload() }} />
  }
  return (
    <>
      <main className="app">
        {route === 'menu' && <MenuScreen data={data} />}
        {route === 'shopping' && <Shopping data={data} />}
        {route === 'notes' && <Notes data={data} me={me} onChange={reload} />}
        {route === 'household' && <HouseholdScreen data={data} me={me} onChange={reload} />}
      </main>
      <nav className="tabs">
        <a href="#/menu" className={route === 'menu' ? 'active' : ''}><MenuIcon />Menu</a>
        <a href="#/shopping" className={route === 'shopping' ? 'active' : ''}><CartIcon />Groceries</a>
        <a href="#/notes" className={route === 'notes' ? 'active' : ''}><NoteIcon />Notes</a>
        <a href="#/household" className={route === 'household' ? 'active' : ''}><HomeIcon />Home</a>
      </nav>
    </>
  )
}
