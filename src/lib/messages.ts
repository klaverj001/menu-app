// The notifications the app sent this household (messages, written by the engine with every push, kept 30 days),
// and how many this phone hasn't seen: the red number on the Meldingen tab.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Message = { id: string; title: string; body: string; url: string | null; created_at: string }

export function useMessages(householdId: string | null) {
  const key = `messages-seen-${householdId}`
  const [messages, setMessages] = useState<Message[]>([])
  const [seen, setSeen] = useState(() => localStorage.getItem(key) ?? '')

  const load = useCallback(() => {
    if (!householdId) return
    supabase.from('messages').select('id, title, body, url, created_at').eq('household_id', householdId)
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => { if (data) setMessages(data as Message[]) })
  }, [householdId])

  useEffect(() => {
    if (!householdId) return
    load()
    const channel = supabase.channel(`messages-${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `household_id=eq.${householdId}` }, load)
      .subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { supabase.removeChannel(channel); document.removeEventListener('visibilitychange', onVisible) }
  }, [householdId, load])

  const seenAt = Date.parse(seen) || 0
  const unread = messages.filter((m) => Date.parse(m.created_at) > seenAt).length
  /** Everything up to now counts as read (the Meldingen screen calls this while it is open). */
  const markSeen = useCallback(() => {
    const now = new Date().toISOString()
    localStorage.setItem(key, now)
    setSeen(now)
  }, [key])

  return { messages, unread, seenAt, markSeen }
}
