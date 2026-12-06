-- One basket per delivery. The planner fills it with store products for the meals that delivery covers
-- (engine: fill-delivery); members can lower or remove lines for things they still have at home, and
-- mark the delivery ordered after "Bestellen". The free-shopping basket of the Winkelen tab is gone.
create table public.delivery_items (
  delivery_id uuid not null references public.deliveries on delete cascade,
  store       text not null default 'ah' check (store in ('ah')),
  product_id  text not null,
  count       int  not null check (count between 0 and 50),   -- 0 = taken off the list (kept, so it can come back)
  planned     int  not null check (planned between 1 and 50),  -- what the planner chose
  for_item    text,                                            -- the shopping-list line it is for
  primary key (delivery_id, product_id),
  foreign key (store, product_id) references public.products (store, id) on delete cascade
);
create index delivery_items_product on public.delivery_items (store, product_id);
alter table public.delivery_items enable row level security;

create policy "members read delivery items" on public.delivery_items for select
  using (exists (select 1 from deliveries d where d.id = delivery_id and is_member(d.household_id)));
-- Members only change how many; lines come from the planner.
create policy "members change delivery item counts" on public.delivery_items for update
  using (exists (select 1 from deliveries d where d.id = delivery_id and is_member(d.household_id) and d.status <> 'ordered'))
  with check (count <= planned * 3);
revoke update on public.delivery_items from authenticated;
grant update (count) on public.delivery_items to authenticated;
alter publication supabase_realtime add table public.delivery_items;

-- After Bestellen at the store: mark it ordered (or back, if that was a mistake).
create or replace function public.set_delivery_ordered(p_delivery uuid, p_ordered boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from deliveries d where d.id = p_delivery and is_member(d.household_id)) then
    raise exception 'not allowed';
  end if;
  update deliveries set status = case when p_ordered then 'ordered' else 'filled' end, updated_at = now()
   where id = p_delivery and status in ('planned', 'filled', 'needs_order', 'ordered');
end $$;
revoke all on function public.set_delivery_ordered(uuid, boolean) from public;
grant execute on function public.set_delivery_ordered(uuid, boolean) to authenticated;

drop table if exists public.basket_items;
