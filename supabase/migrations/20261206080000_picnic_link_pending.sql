-- A Picnic login that still waits for its SMS/e-mail code. Service role only (the `picnic` edge function).
create table if not exists public.picnic_pending (
  household_id uuid primary key references public.households on delete cascade,
  auth_token   text not null,
  created_at   timestamptz not null default now()
);
alter table public.picnic_pending enable row level security;   -- no policies: users get nothing
revoke all on public.picnic_pending from anon, authenticated;
