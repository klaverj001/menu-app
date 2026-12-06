-- Keep Picnic calm, per household: its own device id (not one shared device for every account), a pause after
-- Picnic blocked it (every request during a block makes it longer), and one Bestellen at a time.
alter table public.picnic_links
  add column if not exists device_id    text,          -- null = the old shared device id (links made before this)
  add column if not exists paused_until timestamptz,   -- no Picnic calls before this (set after a 403)
  add column if not exists busy_since   timestamptz;   -- a Bestellen is running (lock; stale after 3 minutes)
alter table public.picnic_pending
  add column if not exists device_id text;
