-- Every delivery gets a basket per store, so switching store under Huishouden swaps the basket at once.
-- Picnic products the planner uses (its catalog.json) live in `products` too, with store 'picnic'.
alter table public.products drop constraint products_store_check;
alter table public.products add constraint products_store_check check (store in ('ah', 'picnic'));
alter table public.delivery_items drop constraint delivery_items_store_check;
alter table public.delivery_items add constraint delivery_items_store_check check (store in ('ah', 'picnic'));
alter table public.delivery_items drop constraint delivery_items_pkey;
alter table public.delivery_items add primary key (delivery_id, store, product_id);

-- Per store basket totals {ah: {items, total}, picnic: {items, total}}, set by the planner (engine fill-delivery).
alter table public.deliveries add column if not exists totals jsonb not null default '{}'::jsonb;
