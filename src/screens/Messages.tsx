// Meldingen: every notification the app sent, newest first, to read back after it is gone from the phone.
// Tapping one goes to the screen it was about. New ones keep a green mark until you leave this screen.
// Each one can be cleared out (×), or all at once; that is per person, the others keep theirs.
import { useEffect, useState } from 'react'
import type { Message } from '../lib/messages'
import { addDays, fmtShort, todayISO, toISO } from '../lib/dates'

/** "Vandaag 14:02", "Gisteren 09:10" or "vr 12 dec. 18:30". */
function when(iso: string) {
  const d = new Date(iso)
  const day = toISO(d)
  const time = d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  const t = todayISO()
  return `${day === t ? 'Vandaag' : day === addDays(t, -1) ? 'Gisteren' : fmtShort(day)} ${time}`
}

type Props = { messages: Message[]; seenAt: number; markSeen: () => void; clear: (ids: string[]) => Promise<unknown> }

export default function MessagesScreen({ messages, seenAt, markSeen, clear }: Props) {
  // Which ones were new when the screen opened: they stay marked while it is open, but count as read at once.
  const [newSince] = useState(seenAt)
  useEffect(() => { markSeen() }, [messages, markSeen])

  return (
    <>
      <header className="topbar">
        <h1>Meldingen</h1>
        {messages.length > 1 && <button className="btn ghost small" onClick={() => clear(messages.map((m) => m.id))}>Alles wissen</button>}
      </header>
      {messages.length === 0 && (
        <div className="card empty">
          <h2>Nog geen meldingen</h2>
          <p className="muted">Wat de app je stuurt, zoals een nieuw menu of een mandje dat klaarstaat, vind je hier terug.</p>
        </div>
      )}
      <ul className="inbox">
        {messages.map((m) => (
          <li key={m.id}>
            <a href={m.url ? m.url.replace(/^#?/, '#') : '#/menu'} className={Date.parse(m.created_at) > newSince ? 'new' : ''}>
              <span className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                <b>{m.title}</b><span className="small muted">{when(m.created_at)}</span>
              </span>
              <span className="small">{m.body}</span>
            </a>
            <button className="clear" aria-label={`${m.title} wissen`} onClick={() => clear([m.id])}>×</button>
          </li>
        ))}
      </ul>
    </>
  )
}
