-- "Toch thuis": undo a day away the planner already took off the menu (a 'home' note: from_date = to_date = that day).
alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap', 'redo', 'wish', 'no_receive', 'missing', 'home'));
-- Anyone in the household may withdraw an open "niet thuis" / "toch thuis" note, not only who wrote it.
create policy "members withdraw open day notes" on public.notes for delete
  using (is_member(household_id) and status = 'open' and kind in ('away', 'no_receive', 'home'));
