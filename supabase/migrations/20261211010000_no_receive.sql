-- "Niet thuis om de bezorging aan te nemen": a separate note from "niet thuis eten" (away). On that day nobody can
-- take a delivery in, so the planner moves that day's delivery to the first day they are home. Always one day.
alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap', 'redo', 'wish', 'no_receive'));
alter table public.notes add constraint notes_no_receive_shape check (kind <> 'no_receive' or (from_date is not null and to_date = from_date));
