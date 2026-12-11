-- The household's own walking route through its store: the order of the shopping list's sections (lib/aisles.ts).
-- null = the default order. Any member may change it (it is their shared shop), only through set_aisle_order.
alter table public.households add column aisle_order text[];

create or replace function public.set_aisle_order(p_household uuid, p_order text[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  if p_order is not null and (cardinality(p_order) > 30 or exists (select 1 from unnest(p_order) a where length(a) > 60)) then
    raise exception 'bad order';
  end if;
  update households set aisle_order = p_order where id = p_household;
end $$;
revoke all on function public.set_aisle_order(uuid, text[]) from public, anon;
grant execute on function public.set_aisle_order(uuid, text[]) to authenticated;
