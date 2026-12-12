-- "Niet verkrijgbaar" twice: the line's second alternative (alt2) becomes the one to take, instantly, without the
-- planner. Only when there is no second one does the app ask the planner.
create or replace function public.use_second_alt(p_delivery uuid, p_item text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from deliveries d where d.id = p_delivery and is_member(d.household_id)) then
    raise exception 'not allowed';
  end if;
  update deliveries d
     set shopping = (select coalesce(jsonb_agg(case when e->>'item' = p_item and e ? 'alt2'
                       then (e - 'alt2') || jsonb_build_object('alt', e->'alt2', 'missing', true, 'first_alt', e->'alt') else e end order by n), '[]'::jsonb)
                       from jsonb_array_elements(d.shopping) with ordinality as t(e, n)),
         updated_at = now()
   where d.id = p_delivery;
end $$;
revoke all on function public.use_second_alt(uuid, text) from public;
grant execute on function public.use_second_alt(uuid, text) to authenticated;
