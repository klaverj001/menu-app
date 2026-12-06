-- The last day a Bonus offer counts (AH Bonus weeks run Monday to Sunday); the app hides it after that.
alter table public.products add column bonus_until date;
