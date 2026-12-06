-- Menu app: households, their profile, plans, deliveries, notes and push subscriptions.
-- Users only ever see their own household(s). The engine on Jimmy's PC writes plans,
-- recipes and deliveries with the service role, which bypasses these policies.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- households
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 80),
  timezone    text not null default 'Europe/Amsterdam',
  -- {"days": ["sun","wed"], "window": "late_morning"}; null = no Picnic, shopping list only
  deliveries  jsonb,
  picnic_linked boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.household_members (
  household_id uuid not null references public.households on delete cascade,
  user_id      uuid not null references auth.users on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  display_name text not null check (length(display_name) between 1 and 40),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index on public.household_members (user_id);

create table public.invites (
  code         text primary key default encode(gen_random_bytes(6), 'hex'),
  household_id uuid not null references public.households on delete cascade,
  created_by   uuid not null references auth.users on delete cascade,
  expires_at   timestamptz not null default now() + interval '14 days',
  used_by      uuid references auth.users,
  used_at      timestamptz
);

-- Membership check used by every policy. security definer so it can read
-- household_members without recursing into that table's own policy.
create or replace function public.is_member(h uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members where household_id = h and user_id = auth.uid());
$$;

create or replace function public.is_owner(h uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from household_members where household_id = h and user_id = auth.uid() and role = 'owner');
$$;

-- ---------------------------------------------------------------- profile
-- One profile per household: what the planner reads. `answers` comes from the
-- questionnaire in the app; `profile_md` is the planner's working profile
-- (written by the engine from the answers, readable and editable by members).
create table public.profiles (
  household_id uuid primary key references public.households on delete cascade,
  answers      jsonb not null default '{}',
  profile_md   text not null default '',
  updated_at   timestamptz not null default now(),
  updated_by   uuid references auth.users
);

-- ---------------------------------------------------------------- recipes
-- household_id null = shared library every household may reuse.
create table public.recipes (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid references public.households on delete cascade,
  slug         text not null,
  title        text not null,
  time_label   text,                      -- "5 min + 30 min oven"
  serves       text,
  ingredients  jsonb not null default '[]',
  steps        jsonb not null default '[]',
  kcal         int,                       -- per portion, rough
  protein_g    int,
  photo_path   text,                      -- path in the "photos" storage bucket
  created_at   timestamptz not null default now(),
  unique nulls not distinct (household_id, slug)
);

-- ---------------------------------------------------------------- plans
create table public.plans (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  period_label text not null,             -- "27 Dec – 30 Jan"
  starts_on    date not null,
  ends_on      date not null,
  status       text not null default 'review' check (status in ('draft', 'review', 'active', 'archived')),
  notes        text,                      -- planner notes: deals, theme per week
  created_at   timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index on public.plans (household_id, starts_on desc);

-- One row per day. Each meal: {"title": "...", "recipe": "<slug>", "time": "25 min", "again": true}
create table public.plan_days (
  plan_id   uuid not null references public.plans on delete cascade,
  day       date not null,
  week_name text,                         -- "Week 1"
  theme     text,
  breakfast jsonb,
  lunch     jsonb,
  dinner    jsonb,
  away      boolean not null default false,
  primary key (plan_id, day)
);

-- ---------------------------------------------------------------- deliveries
create table public.deliveries (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  plan_id      uuid references public.plans on delete set null,
  delivers_on  date not null,
  covers_from  date,
  covers_to    date,
  slot_hint    text,                      -- "10:00–12:30"
  cutoff_at    timestamptz,
  status       text not null default 'planned'
               check (status in ('planned', 'filled', 'needs_order', 'ordered', 'fill_blocked', 'skipped')),
  item_count   int,
  total_cents  int,
  shopping     jsonb not null default '[]',  -- [{item, count, price_cents, checked}]
  updated_at   timestamptz not null default now(),
  unique (household_id, delivers_on)
);

-- What the app shows in the banner; written by the engine.
create table public.household_status (
  household_id uuid primary key references public.households on delete cascade,
  state        text not null default 'idle',   -- idle | review | needs_order | ordered | problem
  headline     text not null default '',
  detail       text not null default '',
  delivery_id  uuid references public.deliveries on delete set null,
  updated_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- notes
create table public.notes (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  author       uuid not null default auth.uid() references auth.users on delete cascade,
  kind         text not null default 'note' check (kind in ('note', 'away')),
  from_date    date,
  to_date      date,
  body         text not null default '' check (length(body) <= 2000),
  status       text not null default 'open' check (status in ('open', 'done')),
  reply        text,
  created_at   timestamptz not null default now(),
  handled_at   timestamptz
);
create index on public.notes (household_id, status);

-- ---------------------------------------------------------------- push
create table public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  user_agent   text,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- Picnic (engine only)
-- Never readable by users: only the service role (engine, edge functions) touches it.
create table public.picnic_links (
  household_id uuid primary key references public.households on delete cascade,
  auth_token   text not null,
  linked_by    uuid references auth.users,
  linked_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS
alter table public.households         enable row level security;
alter table public.household_members  enable row level security;
alter table public.invites            enable row level security;
alter table public.profiles           enable row level security;
alter table public.recipes            enable row level security;
alter table public.plans              enable row level security;
alter table public.plan_days          enable row level security;
alter table public.deliveries         enable row level security;
alter table public.household_status   enable row level security;
alter table public.notes              enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.picnic_links       enable row level security;   -- no policies: users get nothing

create policy "members read household" on public.households for select using (is_member(id));
create policy "owners rename household" on public.households for update using (is_owner(id)) with check (is_owner(id));

create policy "members read members" on public.household_members for select using (is_member(household_id));
create policy "set own display name" on public.household_members for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "owners remove members" on public.household_members for delete using (is_owner(household_id) or user_id = auth.uid());

create policy "owners see invites" on public.invites for select using (is_owner(household_id));

create policy "members read profile" on public.profiles for select using (is_member(household_id));
create policy "members edit profile" on public.profiles for update
  using (is_member(household_id)) with check (is_member(household_id));

create policy "read own and shared recipes" on public.recipes for select
  using (household_id is null and auth.role() = 'authenticated' or is_member(household_id));

create policy "members read plans" on public.plans for select using (is_member(household_id));
create policy "members read plan days" on public.plan_days for select
  using (exists (select 1 from plans p where p.id = plan_id and is_member(p.household_id)));

create policy "members read deliveries" on public.deliveries for select using (is_member(household_id));
create policy "members read status" on public.household_status for select using (is_member(household_id));

create policy "members read notes" on public.notes for select using (is_member(household_id));
create policy "members add notes" on public.notes for insert
  with check (is_member(household_id) and author = auth.uid() and status = 'open' and reply is null);
create policy "authors withdraw open notes" on public.notes for delete
  using (author = auth.uid() and status = 'open');

create policy "own push subscriptions" on public.push_subscriptions for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_member(household_id));

-- ---------------------------------------------------------------- RPCs
-- Create a household and make the caller its owner (plus an empty profile and status).
create or replace function public.create_household(p_name text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into households (name) values (p_name) returning id into h;
  insert into household_members (household_id, user_id, role, display_name) values (h, auth.uid(), 'owner', p_display_name);
  insert into profiles (household_id) values (h);
  insert into household_status (household_id, state, headline)
    values (h, 'idle', 'Fill in your profile and Claude makes your first menu');
  return h;
end $$;

-- Owners create an invite code for their household.
create or replace function public.create_invite(p_household uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not is_owner(p_household) then raise exception 'only the owner can invite'; end if;
  insert into invites (household_id, created_by) values (p_household, auth.uid()) returning code into c;
  return c;
end $$;

-- Join with an invite code (single use, not expired).
create or replace function public.join_household(p_code text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update invites set used_by = auth.uid(), used_at = now()
   where code = p_code and used_by is null and expires_at > now()
   returning household_id into h;
  if h is null then raise exception 'invite not valid'; end if;
  insert into household_members (household_id, user_id, display_name)
    values (h, auth.uid(), p_display_name) on conflict do nothing;
  return h;
end $$;

revoke all on function public.create_household(text, text) from public, anon;
revoke all on function public.create_invite(uuid)           from public, anon;
revoke all on function public.join_household(text, text)    from public, anon;
grant execute on function public.create_household(text, text) to authenticated;
grant execute on function public.create_invite(uuid)           to authenticated;
grant execute on function public.join_household(text, text)    to authenticated;

-- ---------------------------------------------------------------- photos bucket
insert into storage.buckets (id, name, public) values ('photos', 'photos', true)
  on conflict (id) do nothing;
