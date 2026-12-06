-- Winkelen: our own copy of a store's products, and our own basket per household. Only "Bestellen"
-- sends the basket to the store. Every store's products are their own rows (the same milk at AH and at
-- Picnic are two products), so the app just filters on the store. Albert Heijn is the first store.
create extension if not exists pg_trgm with schema extensions;

create table public.products (
  store        text not null check (store in ('ah')),     -- add a store here when it gets a catalogue
  id           text not null,                             -- the store's own product id (AH: webshopId)
  name         text not null,
  brand        text,
  unit         text,                                      -- "500 g", "6 stuks"
  price_cents  integer,                                   -- what you pay now (the Bonus price during Bonus)
  was_cents    integer,                                   -- the normal price, only while it is cheaper now
  bonus        text,                                      -- "2e halve prijs", "25% korting", ...
  unit_price   text,                                      -- "prijs per kg €4.98"
  image        text,                                      -- the store's own photo URL (we never copy photos)
  category     text,                                      -- the store's aisle: "Zuivel, eieren"
  subcategory  text,                                      -- "Kwark met smaak"
  nutriscore   text,
  orderable    boolean not null default true,
  seen_at      timestamptz not null default now(),        -- last sync that saw it; old ones are removed
  primary key (store, id)
);
create index products_name_trgm on public.products using gin (lower(name) extensions.gin_trgm_ops);
create index products_aisle on public.products (store, category, subcategory);
alter table public.products enable row level security;
create policy "signed-in people read products" on public.products for select to authenticated using (true);

-- Which parts of the store's range the weekly sync fetches (server only, no policies).
create table public.catalog_sources (
  store        text not null,
  taxonomy_id  text not null,
  label        text not null,
  synced_at    timestamptz,
  product_count integer,
  primary key (store, taxonomy_id)
);
alter table public.catalog_sources enable row level security;

-- Our own basket. The planner and the people in the household both fill it; "Bestellen" sends it.
create table public.basket_items (
  household_id uuid not null references public.households on delete cascade,
  store        text not null,
  product_id   text not null,
  count        integer not null check (count > 0 and count <= 50),
  source       text not null default 'app' check (source in ('app', 'planner')),
  added_by     uuid references auth.users on delete set null default auth.uid(),
  updated_at   timestamptz not null default now(),
  primary key (household_id, store, product_id),
  foreign key (store, product_id) references public.products (store, id) on delete cascade
);
alter table public.basket_items enable row level security;
create policy "members read the basket"   on public.basket_items for select to authenticated using (is_member(household_id));
create policy "members add to the basket" on public.basket_items for insert to authenticated with check (is_member(household_id));
create policy "members change the basket" on public.basket_items for update to authenticated using (is_member(household_id)) with check (is_member(household_id));
create policy "members empty the basket"  on public.basket_items for delete to authenticated using (is_member(household_id));
alter publication supabase_realtime add table public.basket_items;

-- Search our own catalogue: every word must appear in the name or brand; whole-word and early matches first.
-- Without words it lists an aisle (and optionally one shelf of it).
create function public.search_products(p_store text, p_q text default null, p_category text default null, p_sub text default null)
 returns setof public.products language sql stable set search_path to 'public', 'extensions' as $$
  with q as (select lower(trim(coalesce(p_q, ''))) as q)
  select p.* from products p, q
  where p.store = p_store and p.orderable
    and (p_category is null or p.category = p_category)
    and (p_sub is null or p.subcategory = p_sub)
    and (q.q <> '' or p_category is not null)
    and not exists (
      select 1 from unnest(string_to_array(q.q, ' ')) w
      where w <> '' and strpos(lower(p.name || ' ' || coalesce(p.brand, '')), w) = 0)
  order by
    case when q.q = '' then 0 when strpos(' ' || lower(p.name), ' ' || q.q) > 0 then 0 else 1 end,
    case when q.q = '' then 0 else similarity(lower(p.name), q.q) end desc,
    p.subcategory, p.name
  limit 120
$$;
grant execute on function public.search_products(text, text, text, text) to authenticated;

-- The aisles and shelves of a store, with how many products each has.
create function public.product_aisles(p_store text)
 returns table(category text, subcategory text, n bigint) language sql stable set search_path to 'public' as $$
  select category, subcategory, count(*) from products
  where store = p_store and orderable and category is not null
  group by 1, 2 order by 1, 2
$$;
grant execute on function public.product_aisles(text) to authenticated;

insert into public.catalog_sources (store, taxonomy_id, label) values
  ('ah', '6401', 'Groente, aardappelen'),
  ('ah', '20885', 'Fruit, verse sappen'),
  ('ah', '1301', 'Maaltijden, salades'),
  ('ah', '9344', 'Vlees'),
  ('ah', '1651', 'Vis'),
  ('ah', '20128', 'Vegetarisch, vegan en plantaardig'),
  ('ah', '5481', 'Vleeswaren'),
  ('ah', '1192', 'Kaas'),
  ('ah', '1730', 'Zuivel, eieren'),
  ('ah', '1355', 'Bakkerij'),
  ('ah', '4246', 'Glutenvrij'),
  ('ah', '20824', 'Borrel, chips, snacks'),
  ('ah', '1796', 'Pasta, rijst, wereldkeuken'),
  ('ah', '6409', 'Soepen, sauzen, kruiden, olie'),
  ('ah', '20129', 'Koek, snoep, chocolade'),
  ('ah', '6405', 'Ontbijtgranen, beleg'),
  ('ah', '2457', 'Tussendoortjes'),
  ('ah', '5881', 'Diepvries'),
  ('ah', '1043', 'Koffie, thee'),
  ('ah', '6406', 'Bier, wijn, aperitieven'),
  ('ah', '6408', 'Bakkerij (extra)'),
  ('ah', '6404', 'Salades en borrel'),
  ('ah', '11717', 'Gezondheid en sport'),
  ('ah', '1165', 'Huishouden'),
  ('ah', '1045', 'Drogisterij'),
  ('ah', '1057', 'Koken, tafelen, vrije tijd'),
  ('ah', '21048', 'Alcoholvrij, alcoholarm dranken'),
  ('ah', '10206', 'Aziatische keuken'),
  ('ah', '1974', 'Babyvoeding'),
  ('ah', '19259', 'Bad en douche'),
  ('ah', '10299', 'Bakproducten'),
  ('ah', '1753', 'Bier'),
  ('ah', '4508', 'Borrelhapjes'),
  ('ah', '997', 'Chips'),
  ('ah', '998', 'Chocolade'),
  ('ah', '6421', 'Deodorant'),
  ('ah', '11523', 'Gezichtsverzorging'),
  ('ah', '2723', 'Groenteconserven'),
  ('ah', '1958', 'Haarverzorging'),
  ('ah', '2761', 'Hartig beleg'),
  ('ah', '2017', 'Honden'),
  ('ah', '1171', 'IJs'),
  ('ah', '1951', 'Intieme hygiëne'),
  ('ah', '2235', 'Italiaanse keuken'),
  ('ah', '18539', 'Kaas voor borrel'),
  ('ah', '18541', 'Kaas voor maaltijden'),
  ('ah', '2023', 'Katten'),
  ('ah', '44990', 'Kerst koken, tafelen, versiering'),
  ('ah', '1226', 'Kip en gevogelte'),
  ('ah', '1246', 'Koek'),
  ('ah', '4215', 'Koffiecups'),
  ('ah', '12044', 'Koken'),
  ('ah', '20447', 'Kruiden, specerijen, garnering'),
  ('ah', '21106', 'Kruiden- en specerijenmixen'),
  ('ah', '11540', 'Lichaamsverzorging'),
  ('ah', '19250', 'Luiers en verschonen'),
  ('ah', '2229', 'Maaltijdpakketten, maaltijdmixen'),
  ('ah', '18401', 'Mixdranken, seltzers, aperitieven'),
  ('ah', '1948', 'Mondhygiëne'),
  ('ah', '5864', 'Nat kattenvoer'),
  ('ah', '1352', 'Noten'),
  ('ah', '1019', 'Ontbijtgranen'),
  ('ah', '8444', 'Plakken kaas'),
  ('ah', '5282', 'Plantaardige alternatieven'),
  ('ah', '8729', 'Repen en tabletten'),
  ('ah', '1462', 'Rode wijn'),
  ('ah', '10480', 'Sauzen'),
  ('ah', '44559', 'Schoonmaken'),
  ('ah', '4862', 'Shampoo'),
  ('ah', '3963', 'Smeersels en dips'),
  ('ah', '1839', 'Snoep'),
  ('ah', '1561', 'Soepen'),
  ('ah', '2139', 'Speciaalbier'),
  ('ah', '10866', 'Sportvoeding'),
  ('ah', '6852', 'Stevige rode wijn'),
  ('ah', '19909', 'Streeckgenoten vleeswaren'),
  ('ah', '12045', 'Tafelen'),
  ('ah', '11842', 'Tandpasta'),
  ('ah', '2322', 'Toetjes'),
  ('ah', '20914', 'Tonic, ginger, bitter, crafts en speciaal fris'),
  ('ah', '19914', 'Vleeswaren vers'),
  ('ah', '1677', 'Vruchtensappen en fruitdrank'),
  ('ah', '44492', 'Warme borrelhapjes'),
  ('ah', '6582', 'Wasmiddel'),
  ('ah', '1681', 'Wassen en drogen'),
  ('ah', '1701', 'Witte wijn'),
  ('ah', '20395', 'Witte wijn fris en droog'),
  ('ah', '3228', 'Wonen, slapen'),
  ('ah', '1253', 'Woonaccessoires'),
  ('ah', '20878', 'Yoghurt en skyr'),
  ('ah', '10887', 'Zacht snoep'),
  ('ah', '2361', 'Zelfzorg'),
  ('ah', '962', 'Zoet beleg'),
  ('ah', '20915', 'Energy drink, sportdranken'),
  ('ah', '4124', 'Ice tea'),
  ('ah', '5586', 'Cola'),
  ('ah', '20869', 'Craft en speciaal fris'),
  ('ah', '19628', 'Water'),
  ('ah', '5624', 'Koolzuurvrij water'),
  ('ah', '2120', 'Thee'),
  ('ah', '11349', 'Koffiebonen'),
  ('ah', '2765', 'Koffiemelk'),
  ('ah', '1975', 'Baby en kind verzorging')
on conflict do nothing;
