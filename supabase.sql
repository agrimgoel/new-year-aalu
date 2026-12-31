create table settings (
  id int primary key check (id = 1),
  data jsonb not null default '{}'
);
create table photos (
  id bigint generated always as identity primary key,
  path text not null,
  url text not null,
  caption text default '',
  created_at timestamptz default now()
);
-- Locked to the public; only your server (secret key) can use the tables
alter table settings enable row level security;
alter table photos enable row level security;
insert into storage.buckets (id, name, public)
values ('love', 'love', true) on conflict do nothing;
