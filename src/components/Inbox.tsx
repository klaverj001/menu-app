// The bell at the top of every screen: the notifications the app sent this household (messages, kept 30 days by
// the engine), with a red number for the ones this phone hasn't seen yet. Opening the list counts as reading them.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { addDays, fmtShort, todayISO, toISO } from '../lib/dates'
import { BellIcon } from './Icons'
import { Sheet } from './ui'

type Message = { id: string; title: string; body: string; url: string | null; created_at: string }

/** "Vandaag 14:02", "Gisteren 09:10" or "vr 12 dec. 18:30". */
function when(iso: string) {
  const d = new Date(iso)
  const day = toISO(d)
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  const t = todayISO()
  return `${day === t ? 'Vandaag' : day === addDays(t, -1) ? 'Gisteren' : fmtShort(day)} ${time}`
}

export default function Inbox({ householdId }: { householdId: string }) {
  const key = `messages-seen-${householdId}`
  const [messages, setMessages] = useState<Message[]>([])
  const [seen, setSeen] = useState(() => localStorage.getItem(key) ?? '')
  const [open, setOpen] = useState(false)

  const load = useCallback(() => {
    supabase.from('messages').select('id, title, body, url, created_at').eq('household_id', householdId)
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => { if (data) setMessages(data as Message[]) })
  }, [householdId])

  useEffect(() => {
    load()
    const channel = supabase.channel(`messages-${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `household_id=eq.${householdId}` }, load)
      .subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { supabase.removeChannel(channel); document.removeEventListener('visibilitychange', onVisible) }
  }, [householdId, load])

  const unread = messages.filter((m) => Date.parse(m.created_at) > (Date.parse(seen) || 0)).length

  function show() {
    setOpen(true)
    const now = new Date().toISOString()
    localStorage.setItem(key, now)
    setSeen(now)
  }
  function go(m: Message) {
    setOpen(false)
    if (m.url) location.hash = m.url.replace(/^#?/, '#')
  }

  return (
    <>
      <button className="icon-btn bell" onClick={show} aria-label={unread ? `Meldingen, ${unread} nieuw` : 'Meldingen'}>
        <BellIcon />
        {unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <Sheet label="Meldingen" onClose={() => setOpen(false)}>
          <div className="body top stack" style={{ gap: 8 }}>
            <h2>Meldingen</h2>
            {messages.length === 0 && <p className="muted">Nog geen meldingen. Wat de app je stuurt, vind je hier terug.</p>}
            <ul className="inbox">
              {messages.map((m) => (
                <li key={m.id}>
                  <button onClick={() => go(m)}>
                    <span className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                      <b>{m.title}</b><span className="small muted">{when(m.created_at)}</span>
                    </span>
                    <span className="small">{m.body}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Sheet>
      )}
    </>
  )
}
