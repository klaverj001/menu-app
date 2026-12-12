-- Voorraad also holds drinks and snacks (a crate of cola, chips for the weekend).
alter table public.supplies drop constraint if exists supplies_kind_check;
alter table public.supplies add constraint supplies_kind_check check (kind in ('Wassen', 'Afwas', 'Schoonmaak', 'Badkamer', 'Papier', 'Koffie en thee', 'Drinken', 'Snacks', 'Overig'));
