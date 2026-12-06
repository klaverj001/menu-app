-- "Zelf naar de winkel": tick products off the shopping list in the store. One product at a time, in the database,
-- so two phones in the same store see each other's ticks (deliveries is in the realtime publication).
create or replace function public.set_shopping_checked(p_delivery uuid, p_item text, p_checked boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from deliveries d where d.id = p_delivery and is_member(d.household_id)) then
    raise exception 'not allowed';
  end if;
  update deliveries d
     set shopping = (select coalesce(jsonb_agg(case when e->>'item' = p_item then e || jsonb_build_object('checked', p_checked) else e end order by n), '[]'::jsonb)
                       from jsonb_array_elements(d.shopping) with ordinality as t(e, n)),
         updated_at = now()
   where d.id = p_delivery;
end $$;
revoke all on function public.set_shopping_checked(uuid, text, boolean) from public;
grant execute on function public.set_shopping_checked(uuid, text, boolean) to authenticated;
