-- "Ander menu" timing: a new menu only changes days whose groceries can still change.
-- The first day is the covers_from of the first shopping day that is not done/ordered and still far enough away:
--   ordering online (store set): delivery at least 2 days away, so there is a full day to order and pick a slot;
--   shopping yourself (no store): from tomorrow's shopping day on.
-- Days before it (bought earlier, or not covered by any shopping day) stay as they are.
create or replace function public.new_menu_state(p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p plans; h households; v_from date; used int; busy boolean;
  today date := (now() at time zone 'Europe/Amsterdam')::date;
begin
  select * into p from plans where id = p_plan;
  if p.id is null or not is_member(p.household_id) then raise exception 'not_allowed'; end if;
  select * into h from households where id = p.household_id;
  select min(coalesce(x.covers_from, x.delivers_on)) into v_from from deliveries x
   where x.household_id = p.household_id and x.status not in ('ordered', 'skipped')
     and x.delivers_on >= today + case when h.store is null then 1 else 2 end
     and coalesce(x.covers_from, x.delivers_on) <= p.ends_on;
  if v_from is not null then v_from := greatest(v_from, p.starts_on); end if;
  select count(*) into used from notes n where n.household_id = p.household_id and n.kind = 'redo'
     and n.from_date between p.starts_on and p.ends_on;
  busy := exists (select 1 from notes n where n.household_id = p.household_id and n.kind = 'redo' and n.status = 'open');
  return jsonb_build_object('from', v_from, 'to', p.ends_on, 'used', used, 'left', greatest(0, 3 - used), 'busy', busy);
end $$;
