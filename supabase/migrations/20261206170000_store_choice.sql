-- Each household picks where it shops: Albert Heijn (our own basket, sent to AH with AH's public
-- "add to basket" link, in the household's own AH account) or Picnic (the linked Picnic basket).
-- Without a choice the app shows the plain shopping list.
alter table households add column if not exists store text check (store in ('ah', 'picnic'));
update households set store = 'picnic' where picnic_linked and store is null;

-- The AH account link through a login relay is gone: AH's bot shield blocks it, and the public link
-- needs no account link at all.
select cron.unschedule('ah-refresh') where exists (select 1 from cron.job where jobname = 'ah-refresh');
drop table if exists store_links;
drop table if exists link_starts;
alter table households drop column if exists ah_linked;
