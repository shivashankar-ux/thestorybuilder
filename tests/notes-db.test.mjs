// Runs the real notes SQL on a local Postgres, then checks that notes are private to their owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = name => fs.readFileSync(new URL('../supabase/' + name, import.meta.url), 'utf8');
const WHO = ['admin', 'manager', 'employee', 'client', 'manager2'];
const uid = who => '00000000-0000-0000-0000-00000000000' + (WHO.indexOf(who) + 1);
const C1 = '10000000-0000-0000-0000-000000000001';

const SUPABASE = `
create role anon; create role authenticated; create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table auth.users (id uuid primary key);
create table public.clients (id uuid primary key, name text);
insert into public.clients values ('${C1}', 'One');
create table public.invoices (id uuid primary key default gen_random_uuid(), client_id uuid references public.clients(id) on delete cascade,
  invoice_no text, amount numeric, due_date timestamptz, paid boolean default false, paid_on timestamptz, created_at timestamptz not null default now());
create table public.profiles (id uuid primary key, role text, client_id uuid);
alter table public.profiles enable row level security;
create policy "own" on public.profiles for select to authenticated using (id = auth.uid());
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated;
create policy "too broad" on storage.objects for all to public using (true) with check (true);
insert into storage.objects (bucket_id, name) values ('other', 'x.png');
${WHO.map(w => `insert into auth.users values ('${uid(w)}'); insert into public.profiles values ('${uid(w)}', '${w.replace(/\d/, '')}', ${w === 'client' ? `'${C1}'` : 'null'});`).join('\n')}`;

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE);
  await db.exec(sql('console-documents.sql'));
  const checks = (await db.exec(sql('console-notes.sql'))).at(-1).rows;
  assert.deepEqual(checks.map(r => r.result), ['OK', 'OK', 'OK', 'OK'], JSON.stringify(checks));
  return db;
}
async function as(db, who, query, params) {
  await db.exec(`begin; select set_config('test.uid', '${who === 'anon' ? '' : uid(who)}', true); set local role ${who === 'anon' ? 'anon' : 'authenticated'};`);
  try {
    const r = await db.query(query, params);
    await db.exec('commit');
    return { rows: r.rows, n: r.affectedRows || r.rows.length };
  } catch (e) {
    await db.exec('rollback');
    return { error: e.message, rows: [], n: 0 };
  }
}

test('each person sees and changes only their own notes', async () => {
  const db = await setup();
  const add = (who, text, extra = '') => as(db, who, `insert into public.console_notes (text${extra ? ', ' + extra.split('=')[0] : ''}) values ('${text}'${extra ? ", '" + extra.split('=')[1] + "'" : ''}) returning id, owner_id, day, color`);
  const a = await add('admin', 'Call Icons');
  assert.equal(a.rows[0].owner_id, uid('admin'));
  assert.equal(a.rows[0].color, 'yellow');
  const m = await add('manager', 'Vision shoot moved');
  assert.ok(m.rows[0]);
  for (const who of ['manager', 'manager2', 'employee', 'client', 'anon']) {
    assert.deepEqual((await as(db, who, `select text from public.console_notes where owner_id = '${uid('admin')}'`)).rows, [], who + ' can\'t read the admin\'s notes');
    assert.equal((await as(db, who, `update public.console_notes set text = 'x' where id = '${a.rows[0].id}'`)).n, 0, who);
    assert.equal((await as(db, who, `delete from public.console_notes where id = '${a.rows[0].id}'`)).n, 0, who);
  }
  assert.deepEqual((await as(db, 'admin', 'select text from public.console_notes')).rows, [{ text: 'Call Icons' }], 'the admin can\'t see the manager\'s notes either');
  assert.deepEqual((await as(db, 'manager', 'select text from public.console_notes')).rows, [{ text: 'Vision shoot moved' }]);
  // Only admins and managers can write notes, and nobody can write a note as someone else.
  for (const who of ['employee', 'client', 'anon']) assert.ok((await add(who, 'x')).error, who);
  assert.ok((await as(db, 'manager', `insert into public.console_notes (owner_id, text) values ('${uid('admin')}', 'sneaky')`)).error);
  assert.ok((await as(db, 'manager', `update public.console_notes set owner_id = '${uid('admin')}'`)).error);
  // A picture must be in the owner's own folder.
  assert.ok((await add('manager', 'pic', `image_path=${uid('admin')}/a.webp`)).error);
  assert.ok(!(await add('manager', 'pic', `image_path=${uid('manager')}/a.webp`)).error);
  // Edits keep the time they were made, and bad values are refused.
  const u = await as(db, 'admin', `update public.console_notes set text = 'Call Icons at 4', checks = '[{"t":"script","done":true}]' where id = '${a.rows[0].id}' returning updated_at`);
  assert.equal(u.n, 1);
  assert.ok((await add('admin', 'x', 'color=gold')).error);
  assert.ok((await as(db, 'admin', `insert into public.console_notes (text) values (repeat('x', 5001))`)).error);
});

test('note photos are private to their owner, and other buckets are not affected', async () => {
  const db = await setup();
  const put = (who, name) => as(db, who, `insert into storage.objects (bucket_id, name) values ('console-notes', '${name}')`);
  assert.ok(!(await put('manager', uid('manager') + '/n1.webp')).error);
  assert.ok((await put('manager', uid('admin') + '/n1.webp')).error, 'not in someone else\'s folder');
  assert.ok((await put('employee', uid('employee') + '/n1.webp')).error, 'only admins and managers');
  assert.equal((await as(db, 'admin', `select name from storage.objects where bucket_id = 'console-notes'`)).n, 0, 'the admin can\'t see the manager\'s photo');
  assert.equal((await as(db, 'manager', `select name from storage.objects where bucket_id = 'console-notes'`)).n, 1);
  assert.equal((await as(db, 'anon', `select name from storage.objects where bucket_id = 'other'`)).n, 1, 'other buckets still work');
});

test('Telegram links for logins can only be read by the server, and the SQL can run again', async () => {
  const db = await setup();
  for (const who of ['admin', 'manager', 'anon']) assert.ok((await as(db, who, 'select * from public.console_login_telegram')).error, who);
  const again = (await db.exec(sql('console-notes.sql'))).at(-1).rows;
  assert.deepEqual(again.map(r => r.result), ['OK', 'OK', 'OK', 'OK']);
  const cols = (await db.query(`select column_name from information_schema.columns where table_name = 'clients' and column_name = 'visit_reasons'`)).rows;
  assert.equal(cols.length, 1);
});
