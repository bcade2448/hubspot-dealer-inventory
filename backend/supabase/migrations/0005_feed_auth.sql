-- Optional HTTP Basic credentials for a protected dealer feed. Stored as an AES-256-GCM
-- blob using the same key as the OAuth tokens — never in plaintext, never in the feed URL.
alter table dealers add column if not exists feed_auth text;
