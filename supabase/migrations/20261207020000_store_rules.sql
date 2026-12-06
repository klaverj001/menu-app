-- One truth for where a household shops: households.store.
--  * Picnic only once Picnic is linked (the app links first, then switches). Unlinking Picnic while it is the store
--    switches the household to "Zelf naar de winkel" (store null): without a link there is no Picnic basket.
--  * The profile's answers.store follows it, so the planner never sees an old choice there.
create or replace function public.households_store_rules() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.store = 'picnic' and not coalesce(new.picnic_linked, false) then
    if tg_op = 'UPDATE' and old.store = 'picnic' and old.picnic_linked then
      new.store := null;              -- Picnic was unlinked
    else
      raise exception 'picnic_not_linked';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists households_store_rules on public.households;
create trigger households_store_rules before insert or update of store, picnic_linked on public.households
  for each row execute function public.households_store_rules();

create or replace function public.households_store_to_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set answers = answers || jsonb_build_object('store', coalesce(new.store, 'self'), 'picnic', new.store = 'picnic')
   where household_id = new.id and answers is not null;
  return null;
end $$;
drop trigger if exists households_store_to_profile on public.households;
create trigger households_store_to_profile after update of store on public.households
  for each row when (old.store is distinct from new.store) execute function public.households_store_to_profile();

revoke all on function public.households_store_rules(), public.households_store_to_profile() from public, anon, authenticated;

-- Bring the answers in line once.
update profiles p set answers = p.answers || jsonb_build_object('store', coalesce(h.store, 'self'), 'picnic', h.store = 'picnic')
  from households h where h.id = p.household_id and p.answers is not null;
