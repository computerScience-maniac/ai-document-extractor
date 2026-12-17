-- AI Document Extractor: per-visitor rate limiting.
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again: every statement checks whether the object already exists.
--
-- It only creates its own table and function (both prefixed "extractor_"),
-- so it can share a Supabase project with other apps without touching their data.

-- Counts requests per visitor in fixed time windows.
-- Visitors are identified by a keyed hash of their IP address, never the address itself.
create table if not exists public.extractor_rate_limits (
  key          text not null,               -- e.g. "extract-day:<hash>"
  window_start timestamptz not null,
  count        integer not null default 0,
  primary key (key, window_start)
);

-- Row Level Security with no policies: the public "anon" key can read or write
-- nothing. Only the server, using the secret service-role key, has access.
alter table public.extractor_rate_limits enable row level security;

-- Lets the cleanup below find old windows without reading the whole table.
create index if not exists extractor_rate_limits_window_start_idx
  on public.extractor_rate_limits (window_start);

-- Adds one request to the visitor's current window and returns the new count.
-- One atomic statement, so simultaneous requests are all counted.
--
-- It also deletes windows older than two days, so the table never grows,
-- without a cron job. The cleanup runs on the writes that open a new daily
-- window (the first document of a visitor's day, and the site's first of the
-- day): at least once a day whenever the site is used, never on every request,
-- and the index above keeps it cheap.
create or replace function public.hit_extractor_rate_limit(p_key text, p_window_seconds integer)
returns integer
language plpgsql
set search_path = public
as $$
declare
  current_window timestamptz :=
    to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  new_count integer;
begin
  insert into extractor_rate_limits (key, window_start, count)
  values (p_key, current_window, 1)
  on conflict (key, window_start) do update set count = extractor_rate_limits.count + 1
  returning count into new_count;

  if new_count = 1 and p_window_seconds >= 86400 then
    delete from extractor_rate_limits where window_start < now() - interval '2 days';
  end if;

  return new_count;
end;
$$;

-- Only the server (service role) may call it.
revoke execute on function public.hit_extractor_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.hit_extractor_rate_limit(text, integer) to service_role;
