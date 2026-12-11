-- "Zelf naar de winkel": a product the store doesn't have. The planner gives every line of a self-shopping list an
-- alternative (`alt`); marking a line missing shows it. Without one (or when that's not there either) the app asks
-- the planner: a 'missing' note (from_date = the delivery's day, body = the item as on the list).
create or replace function public.set_shopping_missing(p_delivery uuid, p_item text, p_missing boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from deliveries d where d.id = p_delivery and is_member(d.household_id)) then
    raise exception 'not allowed';
  end if;
  update deliveries d
     set shopping = (select coalesce(jsonb_agg(case when e->>'item' = p_item then e || jsonb_build_object('missing', p_missing) else e end order by n), '[]'::jsonb)
                       from jsonb_array_elements(d.shopping) with ordinality as t(e, n)),
         updated_at = now()
   where d.id = p_delivery;
end $$;
revoke all on function public.set_shopping_missing(uuid, text, boolean) from public;
grant execute on function public.set_shopping_missing(uuid, text, boolean) to authenticated;

alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap', 'redo', 'wish', 'no_receive', 'missing'));
