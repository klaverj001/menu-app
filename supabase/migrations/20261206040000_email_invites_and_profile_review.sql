-- Invite by email (from the profile wizard): the owner of an approved household enters a person's
-- email; that email may then sign up, and lands in the household automatically on first login.
alter table public.invites add column email text check (email = lower(email));
alter table public.invites add column display_name text check (length(display_name) between 1 and 40);
create index on public.invites (email) where used_by is null;

create or replace function public.invite_by_email(p_household uuid, p_email text, p_name text)
returns text language plpgsql security definer set search_path = public as $$
declare c text; e text := lower(trim(p_email));
begin
  if not is_owner(p_household) then raise exception 'only the owner can invite'; end if;
  if not exists (select 1 from planner_access where household_id = p_household) then
    raise exception 'household_not_approved';
  end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email'; end if;
  -- already a member of this household? nothing to do
  if exists (select 1 from household_members m join auth.users u on u.id = m.user_id
             where m.household_id = p_household and lower(u.email) = e) then
    return null;
  end if;
  insert into signup_allowlist (email, note) values (e, 'invited by email') on conflict do nothing;
  select code into c from invites where household_id = p_household and email = e and used_by is null and expires_at > now();
  if c is null then
    insert into invites (household_id, created_by, email, display_name, expires_at)
      values (p_household, auth.uid(), e, nullif(trim(p_name), ''), now() + interval '60 days')
      returning code into c;
  end if;
  -- someone who already has an account joins right away
  insert into household_members (household_id, user_id, display_name)
    select p_household, u.id, coalesce(nullif(trim(p_name), ''), split_part(e, '@', 1))
      from auth.users u where lower(u.email) = e
    on conflict do nothing;
  return c;
end $$;
revoke all on function public.invite_by_email(uuid, text, text) from public, anon;
grant execute on function public.invite_by_email(uuid, text, text) to authenticated;

create or replace function public.join_invited_household()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into household_members (household_id, user_id, display_name)
    select i.household_id, new.id, coalesce(i.display_name, split_part(new.email, '@', 1))
      from invites i where i.email = lower(new.email) and i.used_by is null and i.expires_at > now()
    on conflict do nothing;
  update invites set used_by = new.id, used_at = now()
   where email = lower(new.email) and used_by is null and expires_at > now();
  return new;
end $$;
revoke all on function public.join_invited_household() from public, anon, authenticated;
create trigger join_invited_household after insert on auth.users
  for each row execute function public.join_invited_household();

-- The planner's side of the profile: what it understood, and follow-up questions.
-- updated_at > reviewed_at means the planner still has to read the latest answers.
alter table public.profiles add column reviewed_at timestamptz;
alter table public.profiles add column questions jsonb not null default '[]';  -- [{"q": "...", "a": "..."}]

-- An account that used an invite can still be deleted.
alter table public.invites drop constraint invites_used_by_fkey,
  add constraint invites_used_by_fkey foreign key (used_by) references auth.users on delete set null;
