-- Every night between 03:00 and 05:00 (Dutch winter time), every 10 minutes, ask catalog-sync to fetch
-- the parts of AH's range that are more than 6 days old. Most nights it has nothing to do.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('catalog-sync', '*/10 2-3 * * *', $$
  select net.http_post(
    url := 'https://fqmgbzjtdyffhieukqhk.supabase.co/functions/v1/catalog-sync',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 150000)
$$);
