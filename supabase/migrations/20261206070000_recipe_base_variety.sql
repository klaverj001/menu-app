-- Recipes get a "base" (kwark, havermout, ei, salade, soep, kip, rund, vega, ...) so the swap list
-- can spread over different kinds of dishes instead of showing ten variants of one thing.
-- Base values for existing recipes were set by hand when this was applied.
alter table recipes add column if not exists base text;

create or replace function public.meal_alternatives(p_plan uuid, p_day date, p_slot text)
 returns table(slug text, title text, time_label text, photo_path text, kcal integer, protein_g integer)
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
  ), ranked as (
    select lib.*, alts.pos, le.last_day,
      -- spread the list over kinds: the 1st of every base, then the 2nd of every base, ...
      row_number() over (partition by coalesce(lib.base, lib.slug) order by le.last_day nulls first, lib.title) as nth
    from lib
    left join alts on alts.slug = lib.slug
    left join last_eaten le on le.slug = lib.slug
    where lib.slug is distinct from cur ->> 'recipe'
      and (alts.pos is not null or lib.slug not in (select near.slug from near where near.slug is not null))
  )
  select ranked.slug, ranked.title, ranked.time_label, ranked.photo_path, ranked.kcal, ranked.protein_g
  from ranked
  order by ranked.pos nulls last,
           (ranked.base is not distinct from cur_base),   -- something different from what is on the menu first
           ranked.nth, ranked.last_day nulls first, ranked.title
  limit 40;
end $function$;
