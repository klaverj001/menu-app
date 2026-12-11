-- Per phone: no notifications between 23:00 and 07:00. What comes in at night is held and sent at 07:00
-- (one notification, or "N nieuwe meldingen"); the Meldingen tab shows it right away either way.
alter table public.push_subscriptions add column quiet_night boolean not null default true;
alter table public.push_subscriptions add column held int not null default 0;
alter table public.push_subscriptions add column held_payload text;
