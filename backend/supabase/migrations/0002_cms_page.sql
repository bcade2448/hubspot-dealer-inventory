alter table dealers add column if not exists cms_page_id text;
alter table dealers add column if not exists page_published boolean not null default false;
