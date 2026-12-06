-- The app listens for changes to these tables.
alter publication supabase_realtime add table public.household_status, public.notes, public.deliveries, public.plans;
-- Engine-only tables: not even a grant for app users (row-level security already blocks them).
revoke all on public.picnic_links, public.planner_access from anon, authenticated;
