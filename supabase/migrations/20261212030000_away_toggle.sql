-- "Niet thuis eten" as a switch, without the planner. The planner plans a dinner for every day and tags each
-- shopping line with the dinners it is for: `full` = the count with everyone home, `days` = {"2026-12-19": 1, ...}
-- the part of it for that day's dinner. Being away hides that dinner and takes its part off the list (and, in
-- proportion, off both store baskets); being home again puts it back. Ordered deliveries never change.

-- planned 0 = everything on this line was for dinners nobody is home for (hidden, comes back when they are).
alter table public.delivery_items drop constraint if exists delivery_items_planned_check;
alter table public.delivery_items add constraint delivery_items_planned_check check (planned between 0 and 50);
-- What the planner chose with everyone home; planned follows it minus the days away.
alter table public.delivery_items add column if not exists full_count int check (full_count between 0 and 50);

-- Brings a delivery's list and baskets in line with the household's days away (idempotent).
create or replace function public.apply_away(p_delivery uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  d record;
  away text[];
  shop jsonb;
  t record;
  deltas jsonb;
  v_totals jsonb;
begin
  select * into d from deliveries where id = p_delivery;
  if d is null or d.status in ('ordered', 'skipped') or d.covers_from is null then return; end if;
  select coalesce(array_agg(distinct pd.day::text), '{}') into away
    from plan_days pd join plans p on p.id = pd.plan_id
   where p.household_id = d.household_id and p.status <> 'archived' and pd.away
     and pd.day between d.covers_from and d.covers_to;

  -- The list: count = full minus the parts for days away (lines without `days` are not for one dinner and stay).
  select coalesce(jsonb_agg(case when l ? 'days' then
           l || jsonb_build_object('full', coalesce((l->>'full')::int, (l->>'count')::int),
                                   'count', greatest(coalesce((l->>'full')::int, (l->>'count')::int)
                                     - coalesce((select sum(v::numeric) from jsonb_each_text(l->'days') e(k, v) where k = any(away)), 0), 0)::int)
         else l end order by n), '[]'::jsonb)
    into shop from jsonb_array_elements(d.shopping) with ordinality x(l, n);
  update deliveries set shopping = shop,
         item_count = (select count(*) from jsonb_array_elements(shop) l where (l->>'count')::int > 0),
         updated_at = now()
   where id = p_delivery;

  -- The baskets: each product follows the share of its list line(s) still needed, rounded up. A count the household
  -- changed keeps its difference; a product they took off (count 0) stays off.
  with lines as (
      select l->>'item' item, (l->>'count')::numeric c, coalesce((l->>'full')::numeric, (l->>'count')::numeric) f
        from jsonb_array_elements(shop) l),
    want as (
      select di.store, di.product_id, di.count, di.planned, coalesce(di.full_count, di.planned) fc,
             (select case when sum(f) > 0 then sum(c) / sum(f) end from lines
               where lines.item = any(string_to_array(di.for_item, ' | '))) ratio
        from delivery_items di where di.delivery_id = p_delivery),
    calc as (
      select *, case when ratio is null then planned else least(ceil(fc * ratio), 50)::int end np from want),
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

  -- The totals shown on the delivery move by what changed (at normal prices; the next fill recounts with deals).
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
revoke all on function public.apply_away(uuid) from public, anon, authenticated;
grant execute on function public.apply_away(uuid) to service_role;

-- The switch in the menu: anyone in the household, today or later.
create or replace function public.set_day_away(p_household uuid, p_day date, p_away boolean)
returns void language plpgsql security definer set search_path = public as $$
declare d record;
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  if p_day < (now() at time zone 'Europe/Amsterdam')::date then raise exception 'that day has passed'; end if;
  update plan_days pd set away = p_away
    from plans p
   where p.id = pd.plan_id and p.household_id = p_household and p.status <> 'archived' and pd.day = p_day;
  for d in select id from deliveries
            where household_id = p_household and status not in ('ordered', 'skipped')
              and covers_from <= p_day and covers_to >= p_day
  loop
    perform apply_away(d.id);
  end loop;
end $$;
revoke all on function public.set_day_away(uuid, date, boolean) from public, anon;
grant execute on function public.set_day_away(uuid, date, boolean) to authenticated;
