-- Households Claude plans for. Only the engine (service role) reads or writes this table:
-- no policies, so a sign-up alone never gets Claude's time.
create table public.planner_access (
  household_id uuid primary key references public.households on delete cascade,
  approved_at timestamptz not null default now(),
  note text
);
alter table public.planner_access enable row level security;
