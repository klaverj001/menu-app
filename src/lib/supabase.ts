import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const configured = Boolean(url && anonKey)

// implicit flow: email links (confirm, password reset) work in whatever browser opens them.
// The anon key is public by design; every table is protected by row-level security.
export const supabase = createClient(url ?? 'http://localhost:54321', anonKey ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' },
})

export function photoUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return supabase.storage.from('photos').getPublicUrl(path).data.publicUrl
}
