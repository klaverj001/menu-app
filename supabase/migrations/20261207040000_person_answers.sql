-- Everyone in a household answers their own part of the profile on their own phone (their goal, what they don't
-- eat, breakfast and lunch, their taste picks); the owner answers the household part once (who else eats along
-- without an account, cooking, dinner styles, store, deliveries). The planner merges them into one menu.
--
-- Each person's part is its own row, written only by that person (save_my_answers), so two phones can no longer
-- overwrite each other's answers. The first menu waits until the household part and every member's part are done,
-- and nobody invited is still to join, unless the owner chose "maak het menu nu" (profiles.answers.start_now).
create table public.person_answers (
  household_id uuid not null,
  user_id      uuid not null,
  answers      jsonb not null default '{}' check (jsonb_typeof(answers) = 'object' and length(answers::text) < 30000),
  completed_at timestamptz,
  updated_at   timestamptz not null default now(),   -- moves only when the person taps Klaar: what the planner reacts to
  primary key (household_id, user_id),
  foreign key (household_id, user_id) references public.household_members on delete cascade
);
alter table public.person_answers enable row level security;
create policy "members read person answers" on public.person_answers for select using (is_member(household_id));
-- No insert/update policy: writes go through save_my_answers, always for the caller's own row.

create or replace function public.save_my_answers(p_household uuid, p_answers jsonb, p_final boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  insert into person_answers (household_id, user_id, answers, completed_at, updated_at)
    values (p_household, auth.uid(), p_answers, case when p_final then now() end, now())
  on conflict (household_id, user_id) do update set
    answers = excluded.answers,
    completed_at = case when p_final then now() else person_answers.completed_at end,
    updated_at = case when p_final then now() else person_answers.updated_at end;
end $$;
revoke all on function public.save_my_answers(uuid, jsonb, boolean) from public, anon;
grant execute on function public.save_my_answers(uuid, jsonb, boolean) to authenticated;

-- Where a household's profile stands: one answer for the app (who is done, who we wait for) and the planner
-- (ready for the first menu, and when anything last changed).
create or replace function public.profile_progress_of(h uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with p as (select answers, updated_at from profiles where household_id = h),
  people as (
    select m.display_name as name, m.user_id, m.role, pa.completed_at is not null as done, false as invited
      from household_members m left join person_answers pa on pa.household_id = m.household_id and pa.user_id = m.user_id
     where m.household_id = h
    union all
    select coalesce(i.display_name, split_part(i.email, '@', 1)), null, 'member', false, true
      from invites i
     where i.household_id = h and i.email is not null and i.used_by is null and i.expires_at > now()
       and not exists (select 1 from household_members m join auth.users u on u.id = m.user_id
                        where m.household_id = h and lower(u.email) = i.email)
  ),
  st as (
    select (p.answers ->> 'completed_at') is not null as household_done,
           (p.answers ->> 'start_now') is not null as start_now,
           greatest(p.updated_at, (select max(updated_at) from person_answers where household_id = h and completed_at is not null)) as changed_at
      from p
  )
  select jsonb_build_object(
    'household_done', st.household_done,
    'start_now', st.start_now,
    'people', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'user_id', user_id, 'role', role, 'done', done, 'invited', invited)
                                        order by role desc, name) from people), '[]'),
    'ready', st.household_done and (st.start_now or not exists (select 1 from people where not done)),
    'changed_at', st.changed_at)
  from st
$$;
revoke all on function public.profile_progress_of(uuid) from public, anon, authenticated;
grant execute on function public.profile_progress_of(uuid) to service_role;

create or replace function public.profile_progress(p_household uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_member(p_household) then raise exception 'not allowed'; end if;
  return profile_progress_of(p_household);
end $$;
revoke all on function public.profile_progress(uuid) from public, anon;
grant execute on function public.profile_progress(uuid) to authenticated;
