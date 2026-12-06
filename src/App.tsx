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
import { BagIcon, ChatIcon, MenuIcon, PeopleIcon } from './components/Icons'

type Route = 'menu' | 'shopping' | 'notes' | 'household' | 'profile' | 'welcome'
const routes: Route[] = ['menu', 'shopping', 'notes', 'household', 'profile', 'welcome']

function readRoute(): Route {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0]
  return (routes as string[]).includes(r) ? (r as Route) : 'menu'
}
const hashParam = (k: string) => new URLSearchParams(location.hash.split('?')[1] ?? '').get(k)

const TABS = [
  { route: 'menu', label: 'Menu', Icon: MenuIcon },
  { route: 'shopping', label: 'Winkelmandje', Icon: BagIcon },
  { route: 'notes', label: 'Wensen', Icon: ChatIcon },
  { route: 'household', label: 'Huishouden', Icon: PeopleIcon },
] as const

/** Phones push fixed bars up above the keyboard. While someone types, the tab bar and other bottom bars
 *  hide (body.kb-open); scrolling while a search field has focus closes the keyboard, like shop apps do. */
function keyboardAware() {
  const typing = (el: EventTarget | null) =>
    el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'range'].includes(el.type))
  const onFocus = (e: FocusEvent) => { if (typing(e.target)) document.body.classList.add('kb-open') }
  // Also check again on any tap, page change or keyboard resize: iOS Safari sends no focusout when a focused
  // field disappears (a sheet closing), which would otherwise leave the tab bar hidden for good.
  const settle = () => { if (!typing(document.activeElement)) document.body.classList.remove('kb-open') }
  const onBlur = () => setTimeout(settle, 50)
  const onScroll = (e: TouchEvent) => {
    const el = document.activeElement
    if (el instanceof HTMLInputElement && el.type === 'search' && !el.contains(e.target as Node)) el.blur()
  }
  const vv = window.visualViewport
  document.addEventListener('focusin', onFocus)
  document.addEventListener('focusout', onBlur)
  document.addEventListener('touchmove', onScroll, { passive: true })
  document.addEventListener('touchstart', settle, { passive: true })
  document.addEventListener('visibilitychange', settle)
  window.addEventListener('hashchange', settle)
  vv?.addEventListener('resize', settle)
  return () => {
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('focusout', onBlur)
    document.removeEventListener('touchmove', onScroll)
    document.removeEventListener('touchstart', settle)
    document.removeEventListener('visibilitychange', settle)
    window.removeEventListener('hashchange', settle)
    vv?.removeEventListener('resize', settle)
  }
}

function Loading() {
  return (
    <main className="app" aria-busy="true">
      <div className="skel" style={{ height: 34, width: 120 }} />
      <div className="skel" style={{ aspectRatio: '16 / 12' }} />
      <div className="halves"><div className="skel" style={{ aspectRatio: '4 / 4' }} /><div className="skel" style={{ aspectRatio: '4 / 4' }} /></div>
    </main>
  )
}

function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <main className="app bare">
      <div className="center">
        <div className="card" style={{ maxWidth: 360, justifyItems: 'center' }}>
          <h2>Dat lukte even niet</h2>
          <p className="muted">{text}</p>
          {onRetry && <button className="btn block" onClick={onRetry}>Opnieuw proberen</button>}
        </div>
      </div>
    </main>
  )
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

  useEffect(() => keyboardAware(), [])

  const userId = session?.user.id
  useEffect(() => {
    if (!userId) { setMembership(undefined); return }
    supabase.from('household_members').select('*').eq('user_id', userId).then(({ data }) => setMembership((data ?? []) as Member[]))
  }, [userId])

  const householdId = membership?.[0]?.household_id ?? null
  const { data, error, reload } = useHouseholdData(householdId)

  if (!configured) return <Problem text="Er ging iets mis met deze versie van de app. Probeer het later nog eens." />
  if (session === undefined) return <Loading />
  if (!session) return <Login />
  if (recovering) return <NewPassword onDone={() => { setRecovering(false); history.replaceState(null, '', location.pathname) }} />
  if (membership === undefined) return <Loading />
  if (!householdId) return <Onboarding onDone={(m) => setMembership([m])} />
  if (error) return <Problem text="Check je internet en probeer het opnieuw." onRetry={reload} />
  if (!data) return <Loading />

  const me = data.members.find((m) => m.user_id === userId)!
  const owner = data.members.find((m) => m.role === 'owner')
  const welcomeKey = `welcomed-${userId}`

  // First login of someone who was invited: a short welcome that leads to their own taste picks.
  if (me.role !== 'owner' && !localStorage.getItem(welcomeKey) && route !== 'profile') {
    const seen = () => localStorage.setItem(welcomeKey, '1')
    return (
      <main className="app bare">
        <div className="center">
          <div className="stack" style={{ maxWidth: 380, gap: 16, justifyItems: 'center' }}>
            <img className="logo" src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" />
            <h1>Welkom {me.display_name}!</h1>
            <p className="muted">{owner ? `${owner.display_name} heeft je toegevoegd aan ${data.household.name}.` : `Je hoort nu bij ${data.household.name}.`} Vertel de planner wat jij lekker vindt, dan houdt hij er rekening mee.</p>
            <a className="btn block" href="#/profile?step=4" onClick={seen}>Kies wat je lekker vindt</a>
            <a className="btn ghost" href="#/menu" onClick={() => { seen(); setRoute('menu') }}>Later</a>
          </div>
        </div>
      </main>
    )
  }

  if (route === 'profile') {
    return <ProfileWizard householdId={data.household.id} myName={me.display_name} myEmail={session.user.email ?? ''}
      isOwner={me.role === 'owner'} startStep={Number(hashParam('step') ?? 0) || 0}
      onClose={() => { location.hash = '#/household'; reload() }} />
  }
  return (
    <>
      <main className="app">
        {(route === 'menu' || route === 'welcome') && <MenuScreen data={data} isOwner={me.role === 'owner'} />}
        {route === 'shopping' && <Shopping data={data} isOwner={me.role === 'owner'} onChange={reload} />}
        {route === 'notes' && <Notes data={data} me={me} onChange={reload} />}
        {route === 'household' && <HouseholdScreen data={data} me={me} onChange={reload} />}
      </main>
      <nav className="tabs" aria-label="Hoofdmenu" style={{ gridTemplateColumns: `repeat(${TABS.length}, 1fr)` }}>
        {TABS.map(({ route: r, label, Icon }) => {
          const active = route === r || (r === 'menu' && route === 'welcome')
          return (
            <a key={r} href={`#/${r}`} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}>
              <span className="pillbg"><Icon active={active} /></span>{label}
            </a>
          )
        })}
      </nav>
    </>
  )
}
