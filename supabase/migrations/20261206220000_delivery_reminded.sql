-- The engine's order reminder goes out once per delivery (the app check runs every 10 minutes).
alter table public.deliveries add column if not exists reminded_at timestamptz;
