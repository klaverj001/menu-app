-- What the app itself put in the household's Picnic cart (product id -> count). A later Bestellen takes out what is
-- no longer needed (a smaller list after a move, "Ander menu" or a swap) without touching what the household added
-- in the Picnic app. Ordering empties the Picnic cart, so marking a delivery ordered clears it.
alter table public.picnic_links add column sent jsonb;

create or replace function public.set_delivery_ordered(p_delivery uuid, p_ordered boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare hh uuid;
begin
  select d.household_id into hh from deliveries d where d.id = p_delivery and is_member(d.household_id);
  if hh is null then raise exception 'not allowed'; end if;
  update deliveries set status = case when p_ordered then 'ordered' else 'filled' end, updated_at = now()
   where id = p_delivery and status in ('planned', 'filled', 'needs_order', 'ordered');
  if p_ordered then update picnic_links set sent = null where household_id = hh; end if;
end $$;
revoke all on function public.set_delivery_ordered(uuid, boolean) from public;
grant execute on function public.set_delivery_ordered(uuid, boolean) to authenticated;
