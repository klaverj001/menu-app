import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Delivery, Household, Member, Note, Plan, PlanDay, Recipe, Status } from './types'
import { addDays, todayISO } from './dates'

export type HouseholdData = {
  household: Household
  members: Member[]
  status: Status | null
  plans: Plan[]
  days: PlanDay[]
  recipes: Map<string, Recipe>
  deliveries: Delivery[]
  notes: Note[]
}

/** Everything the app shows for one household, kept fresh with realtime updates. */
export function useHouseholdData(householdId: string | null) {
  const [data, setData] = useState<HouseholdData | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!householdId) return
    const since = addDays(todayISO(), -7)
    const [h, m, s, p, d, n] = await Promise.all([
      supabase.from('households').select('*').eq('id', householdId).single(),
      supabase.from('household_members').select('*').eq('household_id', householdId),
      supabase.from('household_status').select('*').eq('household_id', householdId).maybeSingle(),
      supabase.from('plans').select('*').eq('household_id', householdId).neq('status', 'archived').gte('ends_on', since).order('starts_on'),
      supabase.from('deliveries').select('*').eq('household_id', householdId).gte('delivers_on', since).order('delivers_on'),
      supabase.from('notes').select('*').eq('household_id', householdId).order('created_at', { ascending: false }).limit(50),
    ])
    const firstError = [h, m, s, p, d, n].find((r) => r.error)?.error
    if (firstError) { setError(firstError.message); return }
    const plans = (p.data ?? []) as Plan[]
    let days: PlanDay[] = []
    if (plans.length) {
      const r = await supabase.from('plan_days').select('*').in('plan_id', plans.map((x) => x.id)).gte('day', since).order('day')
      if (r.error) { setError(r.error.message); return }
      days = r.data as PlanDay[]
    }
    const slugs = [...new Set(days.flatMap((x) => [x.breakfast, x.lunch, x.dinner]).map((meal) => meal?.recipe).filter(Boolean) as string[])]
    const recipes = new Map<string, Recipe>()
    if (slugs.length) {
      const r = await supabase.from('recipes').select('*').in('slug', slugs)
      if (r.error) { setError(r.error.message); return }
      // The household's own recipe wins over the shared library version.
      for (const rec of (r.data as Recipe[]).sort((a, b) => Number(!!a.household_id) - Number(!!b.household_id))) recipes.set(rec.slug, rec)
    }
    setError(null)
    setData({
      household: h.data as Household,
      members: (m.data ?? []) as Member[],
      status: (s.data ?? null) as Status | null,
      plans,
      days,
      recipes,
      deliveries: (d.data ?? []) as Delivery[],
      notes: (n.data ?? []) as Note[],
    })
  }, [householdId])

  useEffect(() => {
    if (!householdId) return
    load()
    const filter = `household_id=eq.${householdId}`
    const channel = supabase
      .channel(`household-${householdId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_status', filter }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deliveries', filter }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plans', filter }, load)
      .subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      supabase.removeChannel(channel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [householdId, load])

  return { data, error, reload: load }
}
