-- Swapping remembers the dish that was first on the menu (also after several swaps), and the
-- "Verander" list shows that one first, marked, so going back is always one tap.
create or replace function public.swap_meal(p_plan uuid, p_day date, p_slot text, p_recipe text)
 returns integer language plpgsql security definer set search_path to 'public'
as $function$
declare
  hh uuid;
  old jsonb;
  rec recipes;
  d date;
  last_day date := p_day;
  meal jsonb;
  original text;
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

  original := coalesce(old ->> 'swapped_from', old ->> 'recipe');
  meal := jsonb_strip_nulls(jsonb_build_object('title', rec.title, 'recipe', rec.slug, 'time', rec.time_label,
                                               'swapped_from', nullif(original, rec.slug)));   -- back to the original: no marker
  execute format('update plan_days set %I = $1 where plan_id = $2 and day = $3', p_slot) using meal, p_plan, p_day;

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
  update plans set notes = notes where id = p_plan;
  return (last_day - p_day) + 1;
end $function$;

drop function if exists public.meal_alternatives(uuid, date, text);
create function public.meal_alternatives(p_plan uuid, p_day date, p_slot text)
 returns table(slug text, title text, time_label text, photo_path text, kcal integer, protein_g integer, tools text[], original boolean)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  hh uuid;
  cur jsonb;
  cur_base text;
begin
  if p_slot not in ('breakfast', 'lunch', 'dinner') then raise exception 'bad_slot'; end if;
  select p.household_id into hh from plans p where p.id = p_plan;
  if hh is null or not is_member(hh) then raise exception 'not_allowed'; end if;
  select to_jsonb(d) -> p_slot into cur from plan_days d where d.plan_id = p_plan and d.day = p_day;
  select r.base into cur_base from recipes r where r.slug = cur ->> 'recipe' and (r.household_id = hh or r.household_id is null)
    order by r.household_id nulls last limit 1;

  return query
  with lib as (
    select distinct on (r.slug) r.* from recipes r
    where (r.household_id = hh or r.household_id is null)
      and (p_slot = any(r.meals) or r.slug = cur ->> 'swapped_from')
    order by r.slug, r.household_id nulls last
  ), last_eaten as (
    select to_jsonb(d) -> p_slot ->> 'recipe' as slug, max(d.day) as last_day
    from plan_days d join plans p on p.id = d.plan_id
    where p.household_id = hh group by 1
  ), near as (
    select distinct to_jsonb(d) -> 'dinner' ->> 'recipe' as slug
    from plan_days d join plans p on p.id = d.plan_id
    where p_slot = 'dinner' and p.household_id = hh and d.day between p_day - 6 and p_day + 6
  ), alts as (
    select a.value as slug, a.ordinality as pos from jsonb_array_elements_text(coalesce(cur -> 'alts', '[]')) with ordinality a
  ), ranked as (
    select lib.*, alts.pos, le.last_day, (lib.slug = cur ->> 'swapped_from') as is_original,
      -- spread the list over kinds: the 1st of every base, then the 2nd of every base, ...
      row_number() over (partition by coalesce(lib.base, lib.slug) order by le.last_day nulls first, lib.title) as nth
    from lib
    left join alts on alts.slug = lib.slug
    left join last_eaten le on le.slug = lib.slug
    where lib.slug is distinct from cur ->> 'recipe'
      and (alts.pos is not null or lib.slug = cur ->> 'swapped_from'
           or lib.slug not in (select near.slug from near where near.slug is not null))
  )
  select ranked.slug, ranked.title, ranked.time_label, ranked.photo_path, ranked.kcal, ranked.protein_g, ranked.tools, ranked.is_original
  from ranked
  order by ranked.is_original desc,                      -- the dish that was first on the menu, always on top
           ranked.pos nulls last,
           (ranked.base is not distinct from cur_base),  -- something different from what is on the menu first
           ranked.nth, ranked.last_day nulls first, ranked.title
  limit 40;
end $function$;
grant execute on function public.meal_alternatives(uuid, date, text) to authenticated;
