-- Days away, two fixes: a share of a line may be a fraction (one jar of herbs for two dinners: 0.5 each; the line
-- drops only when both are away: count = full minus the parts away, rounded up), and the baskets follow their list
-- lines exactly (fc * needed / full; dividing first rounded 2/3 * 3 up to 3).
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
                                   'count', greatest(ceil(coalesce((l->>'full')::int, (l->>'count')::int)
                                     - coalesce((select sum(v::numeric) from jsonb_each_text(l->'days') e(k, v) where k = any(away)), 0)), 0)::int)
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
             (select case when sum(f) > 0 then array[sum(c), sum(f)] end from lines
               where lines.item = any(string_to_array(di.for_item, ' | '))) ratio
        from delivery_items di where di.delivery_id = p_delivery),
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
