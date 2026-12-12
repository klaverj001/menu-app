-- Comparing shops: which shops a household visits, this week's offers per shop (read by the engine from the shops'
-- own pages, or by the planner from a folder), and per open list where each item is cheapest. The engine (service
-- role) writes offers and comparisons; members read them and choose their shops.

alter table public.households add column if not exists shops text[];
alter table public.households drop constraint if exists households_shops_check;
alter table public.households add constraint households_shops_check
  check (shops is null or shops <@ array['ah', 'dekamarkt', 'vomar', 'aldi', 'lidl']);
alter table public.households add column if not exists deals_week text;   -- ISO week the deals notification went out

create or replace function public.set_shops(p_household uuid, p_shops text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  update households set shops = (select array_agg(distinct s order by s) from unnest(p_shops) s) where id = p_household;
end $$;
revoke all on function public.set_shops(uuid, text[]) from public, anon;
grant execute on function public.set_shops(uuid, text[]) to authenticated;

create table if not exists public.store_offers (
  id uuid primary key default gen_random_uuid(),
  chain text not null check (chain in ('ah', 'dekamarkt', 'vomar', 'aldi', 'lidl')),
  title text not null,
  brand text,
  detail text,                -- size, "alle soorten", conditions
  deal text,                  -- "1+1 gratis", "60% korting", "OP=OP"
  price_cents int,            -- the offer price (for the example product when a range)
  was_cents int,
  valid_from date not null,
  valid_to date not null,
  link text,
  image text,
  source text not null,       -- 'page' (read by the engine) or the folder it was read from
  created_at timestamptz not null default now()
);
create index if not exists store_offers_valid on public.store_offers (valid_to, chain);
alter table public.store_offers enable row level security;
drop policy if exists "offers readable" on public.store_offers;
create policy "offers readable" on public.store_offers for select to authenticated using (true);

-- Per open list line and shop: the best match at that shop and what the line would cost there.
create table if not exists public.price_compare (
  delivery_id uuid not null references public.deliveries(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  item text not null,
  chain text not null,
  product text not null,
  size text,
  link text,
  packs int not null,
  cost_cents int not null,
  computed_at timestamptz not null default now(),
  primary key (delivery_id, item, chain)
);
alter table public.price_compare enable row level security;
drop policy if exists "compare for members" on public.price_compare;
create policy "compare for members" on public.price_compare for select to authenticated using (is_member(household_id));

-- This week's offers that match something the household uses (its lists, Voorraad, extras).
create table if not exists public.household_deals (
  household_id uuid not null references public.households(id) on delete cascade,
  offer_id uuid not null references public.store_offers(id) on delete cascade,
  item text not null,
  primary key (household_id, offer_id)
);
alter table public.household_deals enable row level security;
drop policy if exists "deals for members" on public.household_deals;
create policy "deals for members" on public.household_deals for select to authenticated using (is_member(household_id));
