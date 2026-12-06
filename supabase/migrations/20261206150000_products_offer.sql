-- Every deal on a product, for the planner: the weekly Bonus and AH's standing online package deals
-- (volume voordeel, pakketkorting). {kind: 'bonus'|'online', code, text, buy, free, pct, price, until}
alter table public.products add column offer jsonb;
