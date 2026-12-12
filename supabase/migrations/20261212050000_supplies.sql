-- Huishouden & drogisterij ("Voorraad"): what a household uses that isn't a meal (wasmiddel, vaatwastabletten,
-- shampoo, wc-papier, koffie...). Each product has a rhythm; when it is due it goes on the first delivery still to
-- order whose period it would run out in, as a normal line of the list and the AH basket (supply = its id).
-- "Op!" makes it due today. Ordering the delivery starts its next round. No planner, no AI.
create table public.supplies (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name         text not null check (length(name) between 1 and 80),
  kind         text not null default 'Overig' check (kind in ('Wassen', 'Afwas', 'Schoonmaak', 'Badkamer', 'Papier', 'Koffie en thee', 'Overig')),
  owner        uuid references auth.users on delete set null,   -- null = for everyone; else whose it is (shampoo)
  ah_id        text,                                            -- the AH product (products.id, store 'ah')
  count        int  not null default 1 check (count between 1 and 10),
  every_days   int  not null default 28 check (every_days between 7 and 365),
  next_due     date not null default current_date,
  prev_due     date,                                            -- to undo "besteld"
  bought_on    uuid references public.deliveries on delete set null,   -- the last delivery it was ordered with
  on_delivery  uuid references public.deliveries on delete set null,
  created_at   timestamptz not null default now()
);
create index on public.supplies (household_id);
alter table public.supplies enable row level security;
create policy "members read supplies" on public.supplies for select using (is_member(household_id));
create policy "members add supplies" on public.supplies for insert with check (is_member(household_id));
create policy "members change supplies" on public.supplies for update using (is_member(household_id)) with check (is_member(household_id));
create policy "members remove supplies" on public.supplies for delete using (is_member(household_id));
alter publication supabase_realtime add table public.supplies;

alter table public.delivery_items add column if not exists supply_id uuid references public.supplies on delete set null;

-- Puts every due supply on the right delivery (and off the ones it no longer belongs on). Idempotent.
create or replace function public.sync_supplies(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s record;
  target uuid;
  today date := (now() at time zone 'Europe/Amsterdam')::date;
begin
  if auth.role() <> 'service_role' and not is_member(p_household) then raise exception 'not allowed'; end if;
  for s in select * from supplies where household_id = p_household loop
    -- Already on an ordered delivery: bought, leave it.
    if s.on_delivery is not null and exists (select 1 from deliveries where id = s.on_delivery and status = 'ordered') then continue; end if;
    select id into target from deliveries
     where household_id = p_household and status not in ('ordered', 'skipped') and delivers_on >= today
       and coalesce(covers_to, delivers_on) >= s.next_due
     order by delivers_on limit 1;
    if s.on_delivery is not distinct from target
       and (target is null or exists (select 1 from deliveries d, jsonb_array_elements(d.shopping) l
                                        where d.id = target and l->>'supply' = s.id::text)) then
      -- Same place: keep name, count and product in step.
      if target is not null then
        update deliveries d set shopping = (select jsonb_agg(case when l->>'supply' = s.id::text
                 then l || jsonb_build_object('item', s.name, 'count', s.count) else l end order by n)
                 from jsonb_array_elements(d.shopping) with ordinality x(l, n))
         where d.id = target;
        perform supply_basket(s.id, target);
      end if;
      continue;
    end if;
    if s.on_delivery is not null then perform supply_off(s.id, s.on_delivery); end if;
    if target is not null then
      update deliveries set shopping = shopping || jsonb_build_array(jsonb_build_object(
               'item', s.name, 'count', s.count, 'checked', false, 'supply', s.id)), updated_at = now()
       where id = target;
      perform supply_basket(s.id, target);
    end if;
    update supplies set on_delivery = target where id = s.id;
  end loop;
end $$;

-- Takes a supply off a delivery (its list line and basket row), totals follow.
create or replace function public.supply_off(p_supply uuid, p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  update deliveries d set shopping = coalesce((select jsonb_agg(l order by n) from jsonb_array_elements(d.shopping) with ordinality x(l, n)
           where coalesce(l->>'supply', '') <> p_supply::text), '[]'::jsonb), updated_at = now()
   where d.id = p_delivery and d.status <> 'ordered';
  for r in delete from delivery_items di where di.delivery_id = p_delivery and di.supply_id = p_supply
           returning di.store, di.product_id, di.count loop
    perform supply_totals(p_delivery, r.store, r.product_id, -r.count);
  end loop;
end $$;

-- The supply's AH basket row on a delivery: added, or its product/count brought in step.
create or replace function public.supply_basket(p_supply uuid, p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s record; old record;
begin
  select * into s from supplies where id = p_supply;
  select * into old from delivery_items where delivery_id = p_delivery and supply_id = p_supply and store = 'ah';
  if old.product_id is not null and (s.ah_id is null or old.product_id <> s.ah_id) then
    delete from delivery_items where delivery_id = p_delivery and supply_id = p_supply and store = 'ah';
    perform supply_totals(p_delivery, 'ah', old.product_id, -old.count);
    old := null;
  end if;
  if s.ah_id is null or not exists (select 1 from products where store = 'ah' and id = s.ah_id) then return; end if;
  if old.product_id is null then
    -- The planner may have put the same product in for a meal: then that row buys it, plus this count.
    if exists (select 1 from delivery_items where delivery_id = p_delivery and store = 'ah' and product_id = s.ah_id) then return; end if;
    insert into delivery_items (delivery_id, store, product_id, count, planned, full_count, for_item, supply_id)
    values (p_delivery, 'ah', s.ah_id, s.count, s.count, s.count, s.name, s.id);
    perform supply_totals(p_delivery, 'ah', s.ah_id, s.count);
  elsif old.planned <> s.count or old.for_item <> s.name then
    update delivery_items set planned = s.count, full_count = s.count, for_item = s.name,
           count = case when old.count = 0 then 0 else s.count end
     where delivery_id = p_delivery and supply_id = p_supply and store = 'ah';
    perform supply_totals(p_delivery, 'ah', s.ah_id, case when old.count = 0 then 0 else s.count - old.count end);
  end if;
end $$;

create or replace function public.supply_totals(p_delivery uuid, p_store text, p_product text, p_n int)
returns void language plpgsql security definer set search_path = public as $$
declare price int;
begin
  if p_n = 0 then return; end if;
  select coalesce(price_cents, 0) into price from products where store = p_store and id = p_product;
  update deliveries set totals = jsonb_set(coalesce(totals, '{}'::jsonb), array[p_store], jsonb_build_object(
           'items', greatest(coalesce((totals->p_store->>'items')::int, 0) + p_n, 0),
           'total', greatest(coalesce((totals->p_store->>'total')::int, 0) + p_n * coalesce(price, 0), 0)))
   where id = p_delivery;
end $$;

-- "Op!": it is due now (goes on the first delivery still to order).
create or replace function public.supply_out(p_supply uuid)
returns void language plpgsql security definer set search_path = public as $$
declare hh uuid;
begin
  select household_id into hh from supplies where id = p_supply and is_member(household_id);
  if hh is null then raise exception 'not allowed'; end if;
  update supplies set next_due = (now() at time zone 'Europe/Amsterdam')::date where id = p_supply;
  perform sync_supplies(hh);
end $$;

-- Ordered (or "Klaar met boodschappen"): bought supplies start their next round from the delivery day; one taken off
-- the basket wasn't needed yet and goes on the next delivery. Undoing "besteld" puts them back.
create or replace function public.supplies_on_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record; v_store text; bought boolean;
begin
  select h.store into v_store from households h where h.id = new.household_id;
  if new.status = 'ordered' and old.status <> 'ordered' then
    for s in select * from supplies where on_delivery = new.id loop
      bought := case when v_store = 'ah' then exists (select 1 from delivery_items di where di.delivery_id = new.id and di.supply_id = s.id and di.store = 'ah' and di.count > 0)
                     else exists (select 1 from jsonb_array_elements(new.shopping) l where l->>'supply' = s.id::text and (l->>'count')::int > 0) end;
      update supplies set prev_due = next_due, bought_on = new.id, on_delivery = null,
             next_due = case when bought then new.delivers_on + every_days else coalesce(new.covers_to, new.delivers_on) + 1 end
       where id = s.id;
    end loop;
    perform sync_supplies(new.household_id);
  elsif old.status = 'ordered' and new.status <> 'ordered' then
    for s in select * from supplies where bought_on = new.id and prev_due is not null loop
      if s.on_delivery is not null and s.on_delivery <> new.id then perform supply_off(s.id, s.on_delivery); end if;
      update supplies set next_due = prev_due, prev_due = null, bought_on = null, on_delivery = new.id where id = s.id;
    end loop;
  end if;
  return null;
end $$;
-- Removing a supply takes it off the delivery still to order it was on.
create or replace function public.supply_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.on_delivery is not null then perform supply_off(old.id, old.on_delivery); end if;
  return old;
end $$;
create trigger supply_removed before delete on public.supplies for each row execute function public.supply_removed();

create trigger supplies_on_order after update of status on public.deliveries
  for each row execute function public.supplies_on_order();

revoke all on function public.sync_supplies(uuid) from public, anon;
grant execute on function public.sync_supplies(uuid) to authenticated, service_role;
revoke all on function public.supply_out(uuid) from public, anon;
grant execute on function public.supply_out(uuid) to authenticated;
revoke all on function public.supply_off(uuid, uuid) from public, anon, authenticated;
revoke all on function public.supply_basket(uuid, uuid) from public, anon, authenticated;
revoke all on function public.supply_totals(uuid, text, text, int) from public, anon, authenticated;
revoke all on function public.supplies_on_order() from public, anon, authenticated;
revoke all on function public.supply_removed() from public, anon, authenticated;
