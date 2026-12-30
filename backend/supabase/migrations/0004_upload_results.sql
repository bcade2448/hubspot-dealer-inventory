-- Photos uploaded through the iframe uploader. The modal cannot postMessage back into the
-- settings extension, so results are parked here under the ticket and collected on close.
create table if not exists upload_results (
  ticket     text primary key,
  portal_id  bigint references dealers(portal_id),
  urls       jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table upload_results enable row level security;
-- no policies => service-role only, same as every other table here
