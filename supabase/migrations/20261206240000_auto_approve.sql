-- Households are approved for the planner as soon as they are made: only people on the signup allowlist can make
-- an account, and putting them on it is the approval. The approval logic moves into approve_household (internal,
-- no grant); admin_approve stays for households from before this change.
create or replace function public.approve_household(p_household uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid; v_owner_email text; v_person jsonb; e text; invited text[] := '{}';
begin
  insert into planner_access (household_id, note) values (p_household, 'approved automatically') on conflict do nothing;
  select m.user_id, lower(u.email) into v_owner, v_owner_email
    from household_members m join auth.users u on u.id = m.user_id
   where m.household_id = p_household and m.role = 'owner' limit 1;
  if v_owner is null then return invited; end if;
  -- People the profile already names with an email (the wizard couldn't invite them before approval).
  for v_person in select * from jsonb_array_elements(coalesce((select answers->'people' from profiles where household_id = p_household), '[]'::jsonb)) loop
    e := lower(trim(v_person->>'email'));
    if e is null or e = '' or e = v_owner_email or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then continue; end if;
    insert into signup_allowlist (email, note) values (e, 'invited by email') on conflict do nothing;
    if not exists (select 1 from invites where household_id = p_household and email = e and used_by is null and expires_at > now()) then
      insert into invites (household_id, created_by, email, display_name, expires_at)
        values (p_household, v_owner, e, nullif(trim(v_person->>'name'), ''), now() + interval '60 days');
    end if;
    insert into household_members (household_id, user_id, display_name)
      select p_household, u.id, coalesce(nullif(trim(v_person->>'name'), ''), split_part(e, '@', 1)) from auth.users u where lower(u.email) = e
      on conflict do nothing;
    invited := invited || e;
  end loop;
  return invited;
end $$;
revoke all on function public.approve_household(uuid) from public, anon, authenticated;

create or replace function public.admin_approve(p_household uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not_allowed'; end if;
  if not exists (select 1 from households where id = p_household) then raise exception 'not_found'; end if;
  return jsonb_build_object('invited', to_jsonb(approve_household(p_household)));
end $$;

create or replace function public.auto_approve_household() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into planner_access (household_id, note) values (new.id, 'approved automatically') on conflict do nothing;
  return new;
end $$;
revoke all on function public.auto_approve_household() from public, anon, authenticated;
drop trigger if exists households_auto_approve on public.households;
create trigger households_auto_approve after insert on public.households
  for each row execute function public.auto_approve_household();

-- Everyone already waiting.
select public.approve_household(h.id) from public.households h
 where not exists (select 1 from public.planner_access p where p.household_id = h.id);
