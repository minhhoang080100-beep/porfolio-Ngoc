// Only for a fresh in-memory PGlite instance. Auth, Storage and grants are mock fixtures.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const migration = readFileSync(join(__dirname, '../migrations/20261228000000_portfolio_owner.sql'), 'utf8');
const owner = '10000000-0000-4000-8000-000000000001';
const guest = '20000000-0000-4000-8000-000000000002';
const login = 'admin@portfolio-ngoc.vercel.app';
const samples = { settings: 'value', experience_items: 'company', skill_items: 'title_en', album_items: 'url' };

const schema = `
create role anon;
create role authenticated;
create schema auth;
create schema storage;
create table auth.users (
    id uuid primary key, email text, encrypted_password text, email_confirmed_at timestamptz, deleted_at timestamptz,
    is_anonymous boolean default false, banned_until timestamptz
);
insert into auth.users (id, email, encrypted_password, email_confirmed_at)
    values ('${guest}', 'visitor@example.invalid', 'fixture', now()), ('${owner}', '${login}', 'fixture', now());
create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.settings (id bigserial primary key, key text unique, value text);
insert into public.settings (key, value) values ('cv_url', 'first'), ('unrelated', 'private');
create table public.experience_items (
    id bigint generated always as identity primary key, company text, year text, role_vi text, role_en text, sort_order int
);
create table public.skill_items (
    id serial primary key, title_en text, icon_class text, desc_vi text, desc_en text, sort_order int
);
create table public.album_items (
    id bigint generated always as identity primary key, type text, url text, file_path text, sort_order int,
    category text, experience_id bigint references public.experience_items on delete cascade
);
insert into public.experience_items (company, sort_order) values ('first', 3);
insert into public.skill_items (title_en) values ('first');
insert into public.album_items (type,url,experience_id) values ('image','first',1);
create table storage.buckets (id text primary key, name text not null, public boolean);
insert into storage.buckets values ('media', 'media', true), ('other', 'other', false);
create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
insert into storage.objects values ('media', 'cv.pdf'), ('other', 'other.pdf');
grant usage on schema storage to anon, authenticated;
${[...Object.keys(samples), 'storage.buckets', 'storage.objects'].map(table => `
    grant select, insert, update, delete on ${table} to anon, authenticated;
    alter table ${table} enable row level security;
    create policy legacy_write on ${table} for all to public using (true) with check (true);
`).join('')}
`;

module.exports = { schema, owner, guest, login, migration, samples };
