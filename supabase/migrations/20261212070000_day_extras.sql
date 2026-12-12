-- "Iets extra?" on a day: guests for dinner (that dinner's groceries scale with them, no planner) and one-off drinks
-- and snacks for that day (a supply with once_for: it goes on the last delivery still to order that arrives on or
-- before that day; once_after = the first one after it is fine too). A different dinner for the guests is a 'wish'
-- note for the planner.

alter table public.plan_days add column if not exists guests int not null default 0 check (guests between 0 and 30);

alter table public.supplies add column if not exists once_for date;
alter table public.supplies add column if not exists once_after boolean not null default false;
alter table public.supplies add column if not exists done boolean not null default false;
alter table public.supplies drop constraint if exists supplies_count_check;
alter table public.supplies add constraint supplies_count_check check (count between 1 and 50);

-- How many people a household is: people without an account in the profile, plus every account that isn't one of
-- them (a shared account like "Cor en Carla" is the people it names). Same rule as the app (lib/data.ts).
create or replace function public.household_size(p_household uuid)
returns int language sql stable security definer set search_path = public as $$
  select greatest(coalesce((
    select coalesce(jsonb_array_length(p.answers->'people'), 0)
         + (select count(*) from household_members m where m.household_id = p_household
             and not exists (select 1 from jsonb_array_elements(coalesce(p.answers->'people', '[]'::jsonb)) x
                              where length(trim(coalesce(x->>'name', ''))) > 0
                                and position(lower(trim(x->>'name')) in lower(m.display_name)) > 0))
      from profiles p where p.household_id = p_household), 0)::int,
    (select count(*) from household_members m where m.household_id = p_household)::int, 1)
$$;

-- Days away take a dinner's part off; guests add to it (part x guests / household size). Idempotent.
create or replace function public.apply_away(p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  d record;
  away text[];
  guests jsonb;
  size numeric;
  shop jsonb;
  t record;
  deltas jsonb;
  v_totals jsonb;
begin
  select * into d from deliveries where id = p_delivery;
  if d is null or d.status in ('ordered', 'skipped') or d.covers_from is null then return; end if;
  select coalesce(array_agg(distinct pd.day::text) filter (where pd.away), '{}'),
         coalesce(jsonb_object_agg(pd.day::text, pd.guests) filter (where pd.guests > 0 and not pd.away), '{}'::jsonb)
    into away, guests
    from plan_days pd join plans p on p.id = pd.plan_id
   where p.household_id = d.household_id and p.status <> 'archived'
     and pd.day between d.covers_from and d.covers_to;
  size := household_size(d.household_id);

  select coalesce(jsonb_agg(case when l ? 'days' then
           l || jsonb_build_object('full', coalesce((l->>'full')::int, (l->>'count')::int),
                                   'count', least(greatest(ceil(coalesce((l->>'full')::int, (l->>'count')::int)
                                     - coalesce((select sum(v::numeric) from jsonb_each_text(l->'days') e(k, v) where k = any(away)), 0)
                                     + coalesce((select sum(v::numeric * (guests->>k)::numeric / size) from jsonb_each_text(l->'days') e(k, v) where guests ? k), 0)
                                     - 0.000001), 0), 99)::int)
         else l end order by n), '[]'::jsonb)
    into shop from jsonb_array_elements(d.shopping) with ordinality x(l, n);
  update deliveries set shopping = shop,
         item_count = (select count(*) from jsonb_array_elements(shop) l where (l->>'count')::int > 0),
         updated_at = now()
   where id = p_delivery;

  with lines as (
      select l->>'item' item, (l->>'count')::numeric c, coalesce((l->>'full')::numeric, (l->>'count')::numeric) f
        from jsonb_array_elements(shop) l),
    want as (
      select di.store, di.product_id, di.count, di.planned, coalesce(di.full_count, di.planned) fc,
             (select case when sum(f) > 0 then array[sum(c), sum(f)] end from lines
               where lines.item = any(string_to_array(di.for_item, ' | '))) ratio
        from delivery_items di where di.delivery_id = p_delivery and di.supply_id is null),
    calc as (
      select *, case when ratio is null then planned else least(ceil(fc * ratio[1] / ratio[2]), 50)::int end np from want),
    upd as (
      update delivery_items di
         set full_count = calc.fc, planned = calc.np,
             count = case when calc.np = 0 then 0
                          when calc.planned = 0 then calc.np
                          when calc.count = 0 then 0
                          else least(greatest(calc.count + calc.np - calc.planned, 1), 50) end
        from calc
       where di.delivery_id = p_delivery and di.store = calc.store and di.product_id = calc.product_id
         and (di.planned <> calc.np or di.full_count is null)
      returning di.store, di.product_id, di.count new_c, calc.count old_c)
  select coalesce(jsonb_agg(jsonb_build_object('store', s.store, 'dn', s.dn, 'dt', s.dt)), '[]'::jsonb) into deltas
    from (select u.store, sum(u.new_c - u.old_c)::int dn, sum((u.new_c - u.old_c) * coalesce(p.price_cents, 0))::int dt
            from upd u left join products p on p.store = u.store and p.id = u.product_id
           group by u.store) s;

  v_totals := coalesce(d.totals, '{}'::jsonb);
  for t in select e->>'store' store, (e->>'dn')::int dn, (e->>'dt')::int dt from jsonb_array_elements(deltas) e loop
    if v_totals ? t.store then
      v_totals := jsonb_set(v_totals, array[t.store], jsonb_build_object(
        'items', greatest((v_totals->t.store->>'items')::int + t.dn, 0),
        'total', greatest((v_totals->t.store->>'total')::int + t.dt, 0)));
    end if;
  end loop;
  update deliveries set totals = v_totals where id = p_delivery;
end $$;

-- Guests for dinner on a day: anyone in the household, today or later.
create or replace function public.set_day_guests(p_household uuid, p_day date, p_guests int)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  if p_day < (now() at time zone 'Europe/Amsterdam')::date then raise exception 'that day has passed'; end if;
  update plan_days pd set guests = greatest(least(p_guests, 30), 0)
    from plans p
   where p.id = pd.plan_id and p.household_id = p_household and p.status <> 'archived' and pd.day = p_day;
  for d in select id from deliveries
            where household_id = p_household and status not in ('ordered', 'skipped')
              and covers_from <= p_day and covers_to >= p_day
  loop
    perform apply_away(d.id);
  end loop;
end $$;
revoke all on function public.set_day_guests(uuid, date, int) from public, anon;
grant execute on function public.set_day_guests(uuid, date, int) to authenticated;
revoke all on function public.household_size(uuid) from public, anon;
grant execute on function public.household_size(uuid) to authenticated, service_role;

-- Supplies: one-off extras for a day go on the last delivery still to order that arrives by then (or, if allowed,
-- the first one after); done ones stay where they were bought.
create or replace function public.sync_supplies(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s record;
  target uuid;
  today date := (now() at time zone 'Europe/Amsterdam')::date;
begin
  if auth.role() <> 'service_role' and not is_member(p_household) then raise exception 'not allowed'; end if;
  for s in select * from supplies where household_id = p_household and not done loop
    if s.on_delivery is not null and exists (select 1 from deliveries where id = s.on_delivery and status = 'ordered') then continue; end if;
    target := null;
    if s.once_for is not null then
      select id into target from deliveries
       where household_id = p_household and status not in ('ordered', 'skipped') and delivers_on >= today
         and delivers_on <= s.once_for
       order by delivers_on desc limit 1;
      if target is null and s.once_after then
        select id into target from deliveries
         where household_id = p_household and status not in ('ordered', 'skipped') and delivers_on >= today
         order by delivers_on limit 1;
      end if;
    else
      select id into target from deliveries
       where household_id = p_household and status not in ('ordered', 'skipped') and delivers_on >= today
         and coalesce(covers_to, delivers_on) >= s.next_due
       order by delivers_on limit 1;
    end if;
    if s.on_delivery is not distinct from target
       and (target is null or exists (select 1 from deliveries d, jsonb_array_elements(d.shopping) l
                                        where d.id = target and l->>'supply' = s.id::text)) then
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
               'item', s.name, 'count', s.count, 'checked', false, 'supply', s.id)
               || case when s.once_for is not null then jsonb_build_object('extra_for', s.once_for) else '{}'::jsonb end), updated_at = now()
       where id = target;
      perform supply_basket(s.id, target);
    end if;
    update supplies set on_delivery = target where id = s.id;
  end loop;
end $$;

create or replace function public.supplies_on_order() returns trigger
language plpgsql security definer set search_path = public as $$
declare s record; v_store text; bought boolean;
begin
  select h.store into v_store from households h where h.id = new.household_id;
  if new.status = 'ordered' and old.status <> 'ordered' then
    for s in select * from supplies where on_delivery = new.id loop
      if s.once_for is not null then
        -- A one-off for a day: done, bought or not.
        update supplies set done = true, bought_on = new.id, on_delivery = null where id = s.id;
        continue;
      end if;
      bought := case when v_store = 'ah' then exists (select 1 from delivery_items di where di.delivery_id = new.id and di.supply_id = s.id and di.store = 'ah' and di.count > 0)
                     else exists (select 1 from jsonb_array_elements(new.shopping) l where l->>'supply' = s.id::text and (l->>'count')::int > 0) end;
      update supplies set prev_due = next_due, bought_on = new.id, on_delivery = null,
             next_due = case when bought then new.delivers_on + every_days else coalesce(new.covers_to, new.delivers_on) + 1 end
       where id = s.id;
    end loop;
    perform sync_supplies(new.household_id);
  elsif old.status = 'ordered' and new.status <> 'ordered' then
    for s in select * from supplies where bought_on = new.id and (prev_due is not null or done) loop
      if s.on_delivery is not null and s.on_delivery <> new.id then perform supply_off(s.id, s.on_delivery); end if;
      update supplies set next_due = coalesce(prev_due, next_due), prev_due = null, bought_on = null, done = false, on_delivery = new.id where id = s.id;
    end loop;
  end if;
  return null;
end $$;
