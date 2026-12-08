-- Clearing a notification out of Meldingen: per person (the other members still see it), and only your own.
create table public.messages_cleared (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  message_id uuid not null references public.messages on delete cascade,
  primary key (user_id, message_id)
);
alter table public.messages_cleared enable row level security;
create policy "read own cleared" on public.messages_cleared for select using (user_id = auth.uid());
create policy "clear own" on public.messages_cleared for insert with check (
  user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and is_member(m.household_id)));
create index on public.messages_cleared (message_id);
