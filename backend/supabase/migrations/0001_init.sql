create table if not exists dealers (
  portal_id        bigint primary key,
  access_token     text not null,
  refresh_token    text not null,
  token_expires_at timestamptz not null,
  feed_url         text,
  feed_format      text not null default 'csv',
  hubdb_table_id   text,
  algolia_index    text,
  status           text not null default 'installing',
  installed_at     timestamptz not null default now(),
  last_sync_at     timestamptz
);
create table if not exists sync_runs (
  id          uuid primary key default gen_random_uuid(),
  portal_id   bigint references dealers(portal_id),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  counts      jsonb,
  error       text
);
alter table dealers enable row level security;
alter table sync_runs enable row level security;
-- no policies => service-role only (anon/auth blocked)
