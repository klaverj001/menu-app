-- Invite-only sign-up: an account can only be created for an email on this list.
-- Only the engine (service role) manages it: `allow-email` / `allowed` in engine/cli.ts.
create table public.signup_allowlist (
  email    text primary key check (email = lower(email)),
  note     text,
  added_at timestamptz not null default now()
);
alter table public.signup_allowlist enable row level security;
revoke all on public.signup_allowlist from anon, authenticated;

create or replace function public.enforce_signup_allowlist()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.signup_allowlist where email = lower(new.email)) then
    raise exception 'signup_not_allowed';
  end if;
  return new;
end $$;
revoke all on function public.enforce_signup_allowlist() from public, anon, authenticated;

create trigger enforce_signup_allowlist before insert on auth.users
  for each row execute function public.enforce_signup_allowlist();
-- (The household's own addresses are inserted with `allow-email`, not in this file.)
