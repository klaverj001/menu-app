-- The original dish is always the first tile, also before anything was changed (then it is also the current one).
drop function if exists public.meal_alternatives(uuid, date, text);
create function public.meal_alternatives(p_plan uuid, p_day date, p_slot text)
 returns table(slug text, title text, time_label text, photo_path text, kcal integer, protein_g integer, tools text[], original boolean, chosen boolean)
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
      and (p_slot = any(r.meals) or r.slug = coalesce(cur ->> 'swapped_from', cur ->> 'recipe'))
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
    select lib.*, alts.pos, le.last_day, coalesce(lib.slug = coalesce(cur ->> 'swapped_from', cur ->> 'recipe'), false) as is_original,
      coalesce(lib.slug = cur ->> 'recipe', false) as is_current,
      -- spread the list over kinds: the 1st of every base, then the 2nd of every base, ...
      row_number() over (partition by coalesce(lib.base, lib.slug) order by le.last_day nulls first, lib.title) as nth
    from lib
    left join alts on alts.slug = lib.slug
    left join last_eaten le on le.slug = lib.slug
    -- the current dish only shows when it is the original (as the marked first tile); otherwise it is left out
    where (lib.slug is distinct from cur ->> 'recipe' or cur ->> 'swapped_from' is null)
      and (alts.pos is not null or lib.slug = coalesce(cur ->> 'swapped_from', cur ->> 'recipe')
           or lib.slug not in (select near.slug from near where near.slug is not null))
  )
  select ranked.slug, ranked.title, ranked.time_label, ranked.photo_path, ranked.kcal, ranked.protein_g, ranked.tools, ranked.is_original, ranked.is_current
  from ranked
  order by ranked.is_original desc,                      -- the dish that was first on the menu, always on top
           ranked.pos nulls last,
           (ranked.base is not distinct from cur_base),  -- something different from what is on the menu first
           ranked.nth, ranked.last_day nulls first, ranked.title
  limit 40;
end $function$;
grant execute on function public.meal_alternatives(uuid, date, text) to authenticated;
