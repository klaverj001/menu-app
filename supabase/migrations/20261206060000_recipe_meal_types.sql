-- More choice when swapping: every recipe says which meals it fits (recipes.meals),
-- so the swap sheet can offer the household's whole library for that meal.

alter table public.recipes add column if not exists meals text[] not null default '{}';

-- Tag the existing library from where each dish appeared on a menu.
update public.recipes r set meals = coalesce((
  select array_agg(distinct s order by s) from plan_days d join plans p on p.id = d.plan_id,
    unnest(array['breakfast', 'lunch', 'dinner']) s
  where to_jsonb(d) -> s ->> 'recipe' = r.slug and (r.household_id is null or p.household_id = r.household_id)), '{}');

-- Up to 40 alternatives: the planner's picks for this meal (meal.alts) first, then the rest of the
-- library for this meal, least recently eaten first. Dinners eaten within 6 days are left out.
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
  with lib as (
    select distinct on (r.slug) r.* from recipes r
    where (r.household_id = hh or r.household_id is null) and p_slot = any(r.meals)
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
  )
  select lib.slug, lib.title, lib.time_label, lib.photo_path, lib.kcal, lib.protein_g
  from lib
  left join alts on alts.slug = lib.slug
  left join last_eaten le on le.slug = lib.slug
  where lib.slug is distinct from cur ->> 'recipe'
    and (alts.pos is not null or lib.slug not in (select near.slug from near where near.slug is not null))
  order by alts.pos nulls last, le.last_day nulls first, lib.title
  limit 40;
end $$;
