-- Every notification the app sends is also kept here, so people can read them back in the app (the bell at the
-- top). Written only by the engine (service role) when it pushes; members of the household can read them.
-- The engine keeps 30 days.
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  title        text not null,
  body         text not null,
  url          text,
  created_at   timestamptz not null default now()
);
create index on public.messages (household_id, created_at desc);
alter table public.messages enable row level security;
create policy "members read messages" on public.messages for select using (is_member(household_id));
alter publication supabase_realtime add table public.messages;
