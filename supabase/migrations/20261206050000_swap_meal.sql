-- Swap a dish on the menu: the app offers a few alternatives, the member picks one.
-- The plan changes right away; a 'swap' note tells the planner to fix the groceries.

alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap'));

-- Up to 4 alternatives for one meal: dishes this household has had in that slot
-- (or the planner's own suggestions in meal.alts), not eaten within 6 days of that day.
create or replace function public.meal_alternatives(p_plan uuid, p_day date, p_slot text)
returns table (slug text, title text, time_label text, photo_path text, kcal int, protein_g int)
language plpgsql stable security definer set search_path = public as $$
declare
  hh uuid;
  cur jsonb;
begin
  if p_slot not in ('breakfast', 'lunch', 'dinner') then raise exception 'bad_slot'; end if;
  select p.household_id into hh from plans p where p.id = p_plan;
  if hh is null or not is_member(hh) then raise exception 'not_allowed'; end if;
  select to_jsonb(d) -> p_slot into cur from plan_days d where d.plan_id = p_plan and d.day = p_day;

  return query
  with used as (   -- every dish this household had in this slot, with when it was last on the menu
    select to_jsonb(d) -> p_slot ->> 'recipe' as slug, max(d.day) as last_day
    from plan_days d join plans p on p.id = d.plan_id
    where p.household_id = hh and to_jsonb(d) -> p_slot ->> 'recipe' is not null
    group by 1
  ), near as (     -- dishes on the menu close to this day
    select distinct to_jsonb(d) -> s ->> 'recipe' as slug
    from plan_days d join plans p on p.id = d.plan_id, unnest(array['breakfast', 'lunch', 'dinner']) s
    where p.household_id = hh and d.day between p_day - 6 and p_day + 6
  ), alts as (
    select a.value as slug, a.ordinality as pos from jsonb_array_elements_text(coalesce(cur -> 'alts', '[]')) with ordinality a
  ), pick as (
    select coalesce(alts.slug, used.slug) as slug, alts.pos, used.last_day
    from used full join alts on alts.slug = used.slug
  )
  select r.slug, r.title, r.time_label, r.photo_path, r.kcal, r.protein_g
  from pick
  join lateral (select * from recipes r where r.slug = pick.slug and (r.household_id = hh or r.household_id is null)
                order by r.household_id nulls last limit 1) r on true
  where pick.slug is distinct from cur ->> 'recipe'
    and (pick.pos is not null or pick.slug not in (select near.slug from near where near.slug is not null))
  order by pick.pos nulls last, pick.last_day nulls first, r.title
  limit 4;
end $$;

-- Put the chosen dish on the menu. A cooked dish's leftover nights that follow change with it.
create or replace function public.swap_meal(p_plan uuid, p_day date, p_slot text, p_recipe text)
returns int
language plpgsql security definer set search_path = public as $$
declare
  hh uuid;
  old jsonb;
  rec recipes;
  d date;
  last_day date := p_day;
  meal jsonb;
begin
  if p_slot not in ('breakfast', 'lunch', 'dinner') then raise exception 'bad_slot'; end if;
  select p.household_id into hh from plans p where p.id = p_plan;
  if hh is null or not is_member(hh) then raise exception 'not_allowed'; end if;
  if p_day < (now() at time zone 'Europe/Amsterdam')::date then raise exception 'day_passed'; end if;
  if exists (select 1 from deliveries x where x.household_id = hh and x.status = 'ordered'
             and p_day between coalesce(x.covers_from, x.delivers_on) and coalesce(x.covers_to, x.delivers_on)) then
    raise exception 'already_ordered';
  end if;
  select r.* into rec from recipes r where r.slug = p_recipe and (r.household_id = hh or r.household_id is null)
    order by r.household_id nulls last limit 1;
  if rec.slug is null then raise exception 'unknown_recipe'; end if;
  select to_jsonb(x) -> p_slot into old from plan_days x where x.plan_id = p_plan and x.day = p_day;
  if old is null then raise exception 'no_meal'; end if;

  meal := jsonb_strip_nulls(jsonb_build_object('title', rec.title, 'recipe', rec.slug, 'time', rec.time_label,
                                               'swapped_from', old ->> 'recipe'));
  execute format('update plan_days set %I = $1 where plan_id = $2 and day = $3', p_slot) using meal, p_plan, p_day;

  -- Leftover nights of the old dish right after this day now eat the new one.
  if coalesce((old ->> 'again')::boolean, false) = false then
    d := p_day + 1;
    loop
      select to_jsonb(x) -> p_slot into meal from plan_days x where x.plan_id = p_plan and x.day = d;
      exit when meal is null or coalesce((meal ->> 'again')::boolean, false) = false or meal ->> 'recipe' is distinct from old ->> 'recipe';
      execute format('update plan_days set %I = $1 where plan_id = $2 and day = $3', p_slot)
        using jsonb_build_object('title', rec.title, 'recipe', rec.slug, 'again', true), p_plan, d;
      last_day := d;
      d := d + 1;
    end loop;
  end if;

  insert into notes (household_id, author, kind, from_date, to_date, body)
  values (hh, auth.uid(), 'swap', p_day, last_day,
          format('Swapped %s: %s -> %s', p_slot, coalesce(old ->> 'title', '?'), rec.title));
  update plans set notes = notes where id = p_plan;   -- touch the plan so open apps reload (realtime)
  return (last_day - p_day) + 1;
end $$;

revoke all on function public.meal_alternatives(uuid, date, text), public.swap_meal(uuid, date, text, text) from public, anon;
grant execute on function public.meal_alternatives(uuid, date, text), public.swap_meal(uuid, date, text, text) to authenticated;
