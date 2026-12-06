-- Beheer in the app, for the app's admin only (Jimmy): let an email sign up, see households waiting for the
-- planner, and approve them. Everything goes through security definer functions that check app_admins;
-- the tables behind them (signup_allowlist, planner_access) stay closed to everyone else.
create table public.app_admins (
  user_id uuid primary key references auth.users on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
-- Someone may only see their own row: the app uses it to show Beheer, and learns nothing about others.
create policy "see yourself" on public.app_admins for select to authenticated using (user_id = auth.uid());
insert into public.app_admins (user_id) values ('bb9b4270-ef6d-4cb7-aed3-c2046a507532');

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where user_id = auth.uid())
$$;

-- Let this email create an account (sign-up is invite-only).
create or replace function public.admin_allow_email(p_email text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email));
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid_email'; end if;
  insert into signup_allowlist (email, note) values (e, nullif(trim(p_note), ''))
    on conflict (email) do update set note = coalesce(excluded.note, signup_allowlist.note);
end $$;

-- Take an email off the list again (a typo), as long as nobody signed up with it yet.
create or replace function public.admin_remove_email(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email));
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'email_in_use'; end if;
  delete from signup_allowlist where email = e;
end $$;

-- What Beheer shows: allowed emails (and whether they made an account) and every household with its state.
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  return jsonb_build_object(
    'allowed', coalesce((select jsonb_agg(jsonb_build_object(
        'email', a.email, 'note', a.note, 'added_at', a.added_at,
        'has_account', exists (select 1 from auth.users u where lower(u.email) = a.email)) order by a.added_at desc)
      from signup_allowlist a), '[]'::jsonb),
    'households', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'name', h.name, 'created_at', h.created_at,
        'approved', exists (select 1 from planner_access p where p.household_id = h.id),
        'profile_done', exists (select 1 from profiles pr where pr.household_id = h.id and pr.answers ? 'completed_at'),
        'members', (select coalesce(jsonb_agg(m.display_name order by m.joined_at), '[]'::jsonb) from household_members m where m.household_id = h.id))
        order by h.created_at desc)
      from households h), '[]'::jsonb));
end $$;

-- Let the planner plan for a household, and invite the people its owner listed with an email in the profile.
create or replace function public.admin_approve(p_household uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid; v_owner_email text; v_person jsonb; e text; invited text[] := '{}';
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  select m.user_id, lower(u.email) into v_owner, v_owner_email
    from household_members m join auth.users u on u.id = m.user_id
   where m.household_id = p_household and m.role = 'owner' limit 1;
  if v_owner is null then raise exception 'not_found'; end if;
  insert into planner_access (household_id, note) values (p_household, 'approved in the app') on conflict do nothing;
  for v_person in select * from jsonb_array_elements(coalesce((select answers->'people' from profiles where household_id = p_household), '[]'::jsonb)) loop
    e := lower(trim(v_person->>'email'));
    if e is null or e = '' or e = v_owner_email or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then continue; end if;
    insert into signup_allowlist (email, note) values (e, 'invited by email') on conflict do nothing;
    if not exists (select 1 from invites where household_id = p_household and email = e and used_by is null and expires_at > now()) then
      insert into invites (household_id, created_by, email, display_name, expires_at)
        values (p_household, v_owner, e, nullif(trim(v_person->>'name'), ''), now() + interval '60 days');
    end if;
    -- Already has an account: join right away.
    insert into household_members (household_id, user_id, display_name)
      select p_household, u.id, coalesce(nullif(trim(v_person->>'name'), ''), split_part(e, '@', 1)) from auth.users u where lower(u.email) = e
      on conflict do nothing;
    invited := invited || e;
  end loop;
  return jsonb_build_object('invited', to_jsonb(invited));
end $$;

revoke all on function public.is_admin(), public.admin_allow_email(text, text), public.admin_remove_email(text),
  public.admin_overview(), public.admin_approve(uuid) from public, anon;
grant execute on function public.is_admin(), public.admin_allow_email(text, text), public.admin_remove_email(text),
  public.admin_overview(), public.admin_approve(uuid) to authenticated;
