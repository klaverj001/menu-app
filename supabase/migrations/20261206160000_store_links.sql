-- A household's link to a store account (AH for now). The key lives here, server only: no policies,
-- so phones never see it. households.ah_linked tells the app whether a link exists.
create table public.store_links (
  household_id  uuid not null references public.households on delete cascade,
  store         text not null check (store in ('ah')),
  access_token  text not null,
  refresh_token text not null,
  expires_at    timestamptz not null,
  linked_by     uuid references auth.users on delete set null,
  linked_at     timestamptz not null default now(),
  primary key (household_id, store)
);
alter table public.store_links enable row level security;

-- One-time links that start a login on the AH login relay (valid 15 minutes, used once). Server only.
create table public.link_starts (
  sid          text primary key,
  household_id uuid not null references public.households on delete cascade,
  store        text not null check (store in ('ah')),
  user_id      uuid not null references auth.users on delete cascade,
  created_at   timestamptz not null default now()
);
alter table public.link_starts enable row level security;

alter table public.households add column ah_linked boolean not null default false;

-- Every night, renew AH keys that run out within two days, so a link keeps working when nobody orders.
select cron.schedule('ah-refresh', '17 1 * * *', $$
  select net.http_post(
    url := 'https://fqmgbzjtdyffhieukqhk.supabase.co/functions/v1/ah',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "refresh_all"}'::jsonb,
    timeout_milliseconds := 60000)
$$);
