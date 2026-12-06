-- "Ander menu": a household that doesn't like its menu asks the planner for a new one, at most 3 times per menu.
-- It covers the days from tomorrow whose groceries aren't ordered yet, to the end of the menu. It is a 'redo' note
-- (body = what they didn't like); the watcher on Jimmy's PC makes the new menu and redoes those days' shopping.
-- The count is per menu period (notes keep from_date), so it survives the planner re-importing the plan.
alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('note', 'away', 'swap', 'redo'));

-- Only through request_new_menu, which counts.
drop policy "members add notes" on public.notes;
create policy "members add notes" on public.notes for insert
  with check (is_member(household_id) and author = auth.uid() and status = 'open' and reply is null and kind <> 'redo');

create or replace function public.new_menu_state(p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p plans; v_from date; used int; busy boolean;
  tomorrow date := (now() at time zone 'Europe/Amsterdam')::date + 1;
begin
  select * into p from plans where id = p_plan;
  if p.id is null or not is_member(p.household_id) then raise exception 'not_allowed'; end if;
  select min(d.day) into v_from from plan_days d
   where d.plan_id = p_plan and d.day >= tomorrow
     and not exists (select 1 from deliveries x where x.household_id = p.household_id and x.status = 'ordered'
                       and x.covers_from <= d.day and x.covers_to >= d.day);
  select count(*) into used from notes n where n.household_id = p.household_id and n.kind = 'redo'
     and n.from_date between p.starts_on and p.ends_on;
  busy := exists (select 1 from notes n where n.household_id = p.household_id and n.kind = 'redo' and n.status = 'open');
  return jsonb_build_object('from', v_from, 'to', p.ends_on, 'used', used, 'left', greatest(0, 3 - used), 'busy', busy);
end $$;

create or replace function public.request_new_menu(p_plan uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s jsonb; hh uuid; id uuid;
begin
  s := new_menu_state(p_plan);
  if (s->>'busy')::boolean then raise exception 'new_menu_busy'; end if;
  if (s->>'left')::int = 0 then raise exception 'new_menu_limit'; end if;
  if s->>'from' is null then raise exception 'new_menu_nothing'; end if;
  select household_id into hh from plans where plans.id = p_plan;
  insert into notes (household_id, author, kind, from_date, to_date, body)
    values (hh, auth.uid(), 'redo', (s->>'from')::date, (s->>'to')::date, left(coalesce(trim(p_reason), ''), 500))
    returning notes.id into id;
  return s || jsonb_build_object('note', id, 'used', (s->>'used')::int + 1, 'left', (s->>'left')::int - 1, 'busy', true);
end $$;

revoke all on function public.new_menu_state(uuid), public.request_new_menu(uuid, text) from public, anon;
grant execute on function public.new_menu_state(uuid), public.request_new_menu(uuid, text) to authenticated;
