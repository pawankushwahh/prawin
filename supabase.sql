-- Run once in the Supabase SQL editor.
create table if not exists store (
  id int primary key,
  data jsonb not null
);
-- Only the server (service key) reads and writes this table; block the public API.
alter table store enable row level security;
