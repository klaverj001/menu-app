-- Week wishes: "this week I'd like steak". A member writes a wish on a week of the menu; it is a 'wish' note
-- (from_date..to_date = that week's days whose groceries can still change, body = the wish). The watcher on
-- Jimmy's PC puts it in the menu on one of those days and redoes that delivery's shopping.
alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap', 'redo', 'wish'));

-- A wish always names its days and stays short.
alter table public.notes add constraint notes_wish_shape check (
  kind <> 'wish' or (from_date is not null and to_date is not null and from_date <= to_date and length(body) between 1 and 300));
