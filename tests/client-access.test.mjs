// Checks what a client login can see and change, using the live console's access rules on a local Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const file = new URL('../supabase/console-client-access.sql', import.meta.url);
// The real helper functions from the documents setup.
const helpers = fs.readFileSync(new URL('../supabase/console-documents.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  .match(/create or replace function public\.console_doc_role\(\)[\s\S]*?to anon, authenticated;/)[0];
const id = n => '00000000-0000-4000-8000-00000000000' + n;
const ADMIN = id(1), MANAGER = id(2), ONE = id(3), TWO = id(4), STRANGER = id(5), EMPLOYEE = id(6);
const C1 = id(7), C2 = id(8), DRAFT = '10000000-0000-4000-8000-000000000001', EDIT = '10000000-0000-4000-8000-000000000002', OTHER = '10000000-0000-4000-8000-000000000003';
const STAFF = "my_role() = any (array['admin'::text, 'manager'::text])";

// The policies and the two helper functions match the live database. The tables are stand-ins.
const base = stage => `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create type public.item_stage as enum ('idea','script_drafted','script_sent','script_approved','shot','editing','edit_sent','edit_approved','posted');
create table public.clients (id uuid primary key, name text, contact text, phone text, email text, service text, months int, start_date date, end_date date, end_custom boolean, status text, notes text, fee numeric, created_at timestamptz default now());
create table public.profiles (id uuid primary key, role text, client_id uuid references public.clients(id));
create table public.people (id uuid primary key, name text);
create table public.leads (id uuid primary key, name text);
create table public.content_items (id uuid primary key, client_id uuid references public.clients(id), title text, type text, stage ${stage}, rev int default 0, sent_at timestamptz, shoot_date timestamptz, views int default 0, likes int default 0, saves int default 0, note text, reminded int default 0, shifted boolean default false, planner_id uuid, shooter_id uuid, editor_id uuid);
create table public.invoices (id uuid primary key, client_id uuid, invoice_no text, amount numeric, due_date timestamptz, paid boolean, paid_on timestamptz);
create table public.activity_log (id uuid primary key, who text, text text, client_id uuid, client_visible boolean, created_at timestamptz not null);
create function public.my_client_id() returns uuid language sql stable security definer as $$ select client_id from profiles where id = auth.uid(); $$;
create function public.my_role() returns text language sql stable security definer as $$ select role from profiles where id = auth.uid(); $$;
${['clients', 'profiles', 'people', 'leads', 'content_items', 'invoices', 'activity_log'].map(t => `alter table public.${t} enable row level security;`).join('\n')}
create policy activity_select on activity_log for select using ((${STAFF}) or (client_id = my_client_id() and client_visible = true));
create policy activity_write on activity_log for insert with check (${STAFF});
create policy clients_select on clients for select using ((${STAFF}) or id = my_client_id());
create policy clients_write on clients for all using (${STAFF});
create policy content_select on content_items for select using ((${STAFF}) or client_id = my_client_id());
create policy content_update_client on content_items for update using (client_id = my_client_id());
create policy content_write_staff on content_items for all using (${STAFF});
create policy invoices_select on invoices for select using (my_role() = 'admin' or client_id = my_client_id());
create policy invoices_write on invoices for all using (my_role() = 'admin');
create policy leads_all on leads for all using (${STAFF});
create policy people_select on people for select using (${STAFF});
create policy people_write on people for all using (my_role() = 'admin');
create policy profiles_self on profiles for select using (id = auth.uid());
insert into clients (id, name, contact, phone, email, service, status, notes, fee) values
  ('${C1}', 'One', 'Asha', '111', 'one@x.com', 'Video content', 'Active', 'PRIVATE one', 111), ('${C2}', 'Two', 'Ravi', '222', 'two@x.com', 'Video content', 'Active', 'PRIVATE two', 222);
insert into profiles values ('${ADMIN}', 'admin', null), ('${MANAGER}', 'manager', null), ('${ONE}', 'client', '${C1}'), ('${TWO}', 'client', '${C2}'), ('${EMPLOYEE}', 'employee', null);
insert into content_items (id, client_id, title, type, stage) values ('${DRAFT}', '${C1}', 'Draft reel', 'Reel', 'script_sent'), ('${EDIT}', '${C1}', 'Edit reel', 'Reel', 'edit_sent'), ('${OTHER}', '${C2}', 'Other reel', 'Reel', 'script_sent');
insert into invoices (id, client_id, invoice_no, amount) values ('${id(1)}', '${C1}', 'INV-1', 10), ('${id(2)}', '${C2}', 'INV-2', 20);
insert into activity_log values ('${id(1)}', 'Team', 'shown', '${C1}', true, now()), ('${id(2)}', 'Team', 'hidden', '${C1}', false, now()), ('${id(3)}', 'Team', 'other', '${C2}', true, now());
${helpers}`;

async function setup({ fixed = true, stage = 'text' } = {}) {
  const db = new PGlite();
  await db.exec(base(stage));
  const apply = async () => (await db.exec(fs.readFileSync(file, 'utf8'))).at(-1).rows;
  const checks = fixed ? await apply() : [];
  const as = async (who, sql, params) => {
    await db.exec(`begin; select set_config('test.uid', '${who || ''}', true); set local role ${who ? 'authenticated' : 'anon'}`);
    try { const r = await db.query(sql, params); await db.exec('commit'); return { rows: r.rows, n: r.affectedRows }; }
    catch (e) { await db.exec('rollback'); return { code: e.code, message: e.message, rows: [] }; }
  };
  return {
    db, as, apply, checks,
    reply: (who, item, stage, action, note = null) => as(who, 'select public.console_client_reply($1, $2, $3, $4) as r', [item, stage, action, note]),
    home: async who => (await as(who, 'select public.console_client_home() as r')).rows[0]?.r,
    item: async i => (await db.query('select * from content_items where id = $1', [i])).rows[0],
    log: async () => (await db.query("select who, text, client_id, client_visible from activity_log where who like 'client:%'")).rows,
  };
}
// How the app used to save an approval.
const oldSave = `insert into content_items (id, client_id, title, type, stage) values ('${DRAFT}', '${C1}', 'Draft reel', 'Reel', 'script_approved') on conflict (id) do update set stage = excluded.stage`;

test('before the fix: approving fails, notes can be read, and any field can be changed', async () => {
  const t = await setup({ fixed: false });
  assert.equal((await t.as(ONE, oldSave)).code, '42501');
  assert.equal((await t.as(ONE, `insert into activity_log values (gen_random_uuid(), 'client:x', 'approved', '${C1}', true, now())`)).code, '42501');
  assert.deepEqual((await t.as(ONE, 'select notes, fee from clients')).rows, [{ notes: 'PRIVATE one', fee: '111' }]);
  assert.equal((await t.as(ONE, `update content_items set title = 'changed', views = 999 where id = '${DRAFT}'`)).n, 1);
});

test('the result check says OK, and running the SQL again is safe', async () => {
  const t = await setup();
  assert.ok(t.checks.length >= 6);
  for (const rows of [t.checks, await t.apply()]) assert.deepEqual(rows.filter(r => r.result !== 'OK'), []);
});

test('a client gets only their own dashboard, without private details', async () => {
  const t = await setup();
  for (const [who, name, items] of [[ONE, 'One', [DRAFT, EDIT]], [TWO, 'Two', [OTHER]]]) {
    const h = await t.home(who);
    assert.equal(h.client.name, name);
    assert.deepEqual(h.items.map(i => i.id).sort(), items);
    assert.deepEqual(Object.keys(h.client).sort(), ['contact', 'created_at', 'end_custom', 'end_date', 'id', 'months', 'name', 'service', 'start_date', 'status']);
    assert.ok(!/PRIVATE|fee|planner|reminded/.test(JSON.stringify(h)));
  }
});

test('clients can\'t read or change the tables directly', async () => {
  const t = await setup();
  for (const table of ['clients', 'content_items', 'leads', 'people']) {
    assert.deepEqual((await t.as(ONE, `select * from ${table}`)).rows, [], table);
    assert.ok(!(await t.as(ONE, `delete from ${table}`)).n, table);
  }
  assert.ok(!(await t.as(ONE, `update content_items set title = 'changed'`)).n);
  assert.ok(!(await t.as(ONE, `update clients set name = 'changed'`)).n);
  assert.equal((await t.as(ONE, oldSave)).code, '42501');
  assert.ok(!(await t.as(ONE, `update profiles set role = 'admin'`)).n);
  assert.equal((await t.item(DRAFT)).title, 'Draft reel');
  assert.deepEqual((await t.as(ONE, 'select invoice_no from invoices')).rows, [{ invoice_no: 'INV-1' }]);
  assert.deepEqual((await t.as(ONE, 'select text from activity_log')).rows, [{ text: 'shown' }]);
});

for (const stage of ['text', 'public.item_stage']) test(`approve and request changes save with the activity (stage type: ${stage})`, async () => {
  const t = await setup({ stage });
  assert.deepEqual((await t.reply(ONE, DRAFT, 'script_sent', 'approve')).rows[0].r, { stage: 'script_approved', rev: 0, note: null });
  assert.deepEqual((await t.reply(ONE, EDIT, 'edit_sent', 'changes', '  Shorter intro ')).rows[0].r, { stage: 'editing', rev: 1, note: 'Shorter intro' });
  const r = await t.item(EDIT);
  assert.deepEqual([r.title, r.stage, r.rev, r.note], ['Edit reel', 'editing', 1, 'Shorter intro']);
  assert.deepEqual(await t.log(), [
    { who: 'client:' + C1, text: 'approved the draft: Draft reel', client_id: C1, client_visible: true },
    { who: 'client:' + C1, text: 'requested changes on the edit: Edit reel', client_id: C1, client_visible: true }]);
  await t.db.exec(`update content_items set stage = 'edit_sent' where id = '${EDIT}'; update content_items set stage = 'script_sent' where id = '${DRAFT}'`);
  assert.equal((await t.reply(ONE, EDIT, 'edit_sent', 'approve')).rows[0].r.stage, 'edit_approved');
  assert.deepEqual((await t.reply(ONE, DRAFT, 'script_sent', 'changes', 'New hook')).rows[0].r, { stage: 'script_drafted', rev: 0, note: 'New hook' });
});

const MONTHS = fs.readFileSync(new URL('../supabase/console-months.sql', import.meta.url), 'utf8');
test('months: existing items get the right month, and running the SQL again keeps changes', async () => {
  const t = await setup();
  const add = (n, client, date, sent = null) => t.db.query('insert into content_items (id, client_id, title, stage, shoot_date, sent_at) values ($1, $2, $3, $4, $5, $6)', ['20000000-0000-4000-8000-00000000000' + n, client, 'Item ' + n, 'shot', date, sent]);
  await t.db.exec(`update clients set months = 1, start_date = '2026-11-27', end_date = '2026-12-27' where id = '${C1}'; update clients set months = 3, start_date = '2026-11-05' where id = '${C2}'`);
  await add(1, C1, '2026-11-28T18:30:00Z'); // plan starts after the 15th, so this is for December
  await add(2, C1, '2026-11-20T06:00:00Z'); // made before that plan started
  await add(3, C1, '2026-11-30T18:30:00Z'); // already 1 December in India
  await add(4, C2, '2026-11-28T06:00:00Z'); // plan starts before the 15th
  await add(5, C2, null, '2026-10-10T06:00:00Z');
  const checks = (await t.db.exec(MONTHS)).at(-1).rows;
  assert.deepEqual(checks.filter(r => r.n <= 4).map(r => r.result), ['OK', 'OK', 'OK', 'OK']);
  const got = async () => (await t.db.query("select month from content_items where title like 'Item %' order by title")).rows.map(r => r.month);
  assert.deepEqual(await got(), ['2026-12', '2026-11', '2026-12', '2026-11', '2026-10']);
  await t.db.exec("update content_items set month = '2027-01' where title = 'Item 1'; update clients set reel_plan = '{\"2026-12\": 6}', reels_per_month = 6");
  await t.db.exec(MONTHS);
  assert.equal((await got())[0], '2027-01');
  assert.deepEqual((await t.db.query('select distinct reel_plan, reels_per_month from clients')).rows, [{ reel_plan: { '2026-12': 6 }, reels_per_month: 6 }]);
});

test('months: each client gets only their own months, and only staff can change them', async () => {
  const t = await setup();
  await t.db.exec(MONTHS);
  await t.db.exec(`update clients set reels_per_month = 6, reel_plan = '{"2026-11": 4}' where id = '${C1}'`);
  const dash = async who => (await t.as(who, 'select public.console_client_dashboard() as r')).rows[0]?.r;
  const one = await dash(ONE), two = await dash(TWO);
  assert.deepEqual([one.client.name, one.client.reels_per_month, one.client.reel_plan], ['One', 6, { '2026-11': 4 }]);
  assert.deepEqual([two.client.name, two.client.reels_per_month, two.client.reel_plan], ['Two', null, {}]);
  assert.deepEqual(one.items.map(i => i.id), [DRAFT, EDIT]);
  assert.ok(one.items.every(i => /^[0-9]{4}-[0-9]{2}$/.test(i.month)));
  assert.ok(!/PRIVATE|fee|phone|email|planner/.test(JSON.stringify([one, two])));
  for (const who of [EMPLOYEE, STRANGER]) assert.deepEqual(await dash(who), { client: null, items: [] });
  assert.equal((await t.as(null, 'select public.console_client_dashboard()')).code, '42501');
  assert.ok(!(await t.as(ONE, "update content_items set month = '2030-01'")).n);
  assert.ok(!(await t.as(ONE, 'update clients set reels_per_month = 60')).n);
  assert.equal((await t.as(MANAGER, `update content_items set month = '2027-02' where id = '${DRAFT}'`)).n, 1);
  assert.equal((await dash(ONE)).items.find(i => i.id === DRAFT).month, '2027-02');
  assert.equal((await t.as(MANAGER, "update content_items set month = '2027-13'")).code, '23514');
  assert.equal((await t.as(MANAGER, 'update clients set reels_per_month = 61')).code, '23514');
  // An older copy of the app adds and saves items without a month.
  const old = `insert into content_items (id, client_id, title) values ('${id(9)}', '${C1}', 'Old app') on conflict (id) do update set title = excluded.title`;
  assert.equal((await t.as(MANAGER, old)).n, 1);
  assert.match((await t.item(id(9))).month, /^[0-9]{4}-[0-9]{2}$/);
  await t.db.exec(`update content_items set month = '2027-03' where id = '${id(9)}'`);
  await t.as(MANAGER, old);
  assert.equal((await t.item(id(9))).month, '2027-03');
  // Approving doesn't move a reel to another month.
  await t.reply(ONE, DRAFT, 'script_sent', 'approve');
  assert.equal((await t.item(DRAFT)).month, '2027-02');
  // The earlier checks still pass.
  assert.deepEqual((await t.apply()).filter(r => r.result !== 'OK'), []);
});

test('replies that aren\'t allowed change nothing', async () => {
  const t = await setup();
  for (const who of [TWO, ADMIN, MANAGER, EMPLOYEE, STRANGER, null]) assert.ok((await t.reply(who, DRAFT, 'script_sent', 'approve')).code, String(who));
  assert.ok((await t.reply(ONE, OTHER, 'script_sent', 'approve')).code);
  assert.ok((await t.reply(ONE, DRAFT, 'script_sent', 'delete')).code);
  assert.ok((await t.reply(ONE, DRAFT, null, 'approve')).code);
  assert.ok((await t.reply(ONE, DRAFT, 'script_sent', null)).code);
  assert.match((await t.reply(ONE, DRAFT, 'script_sent', 'changes', '   ')).message, /what to change/);
  assert.match((await t.reply(ONE, DRAFT, 'script_sent', 'changes', 'x'.repeat(2001))).message, /too long/);
  assert.match((await t.reply(ONE, DRAFT, 'edit_sent', 'approve')).message, /already been updated/);
  assert.equal((await t.item(DRAFT)).stage, 'script_sent');
  assert.deepEqual(await t.log(), []);
  await t.reply(ONE, DRAFT, 'script_sent', 'approve');
  assert.match((await t.reply(ONE, DRAFT, 'script_sent', 'approve')).message, /already been updated/);
  assert.equal((await t.log()).length, 1);
});

test('admins and managers still work as before, and everyone else gets nothing', async () => {
  const t = await setup();
  for (const who of [ADMIN, MANAGER]) {
    assert.equal((await t.as(who, 'select notes from clients')).rows.length, 2);
    assert.equal((await t.as(who, oldSave)).n, 1);
    assert.equal((await t.as(who, `update clients set notes = 'new' where id = '${C2}'`)).n, 1);
    assert.equal((await t.as(who, `insert into content_items (id, client_id, title) values (gen_random_uuid(), '${C2}', 'New')`)).n, 1);
  }
  for (const who of [EMPLOYEE, STRANGER]) {
    assert.deepEqual(await t.home(who), { client: null, items: [] });
    for (const table of ['clients', 'content_items', 'invoices', 'activity_log']) assert.deepEqual((await t.as(who, `select * from ${table}`)).rows, [], table);
  }
  assert.equal((await t.as(null, 'select public.console_client_home()')).code, '42501');
});

test('the result check finds open tables, views, rules, functions and linked staff', async () => {
  const t = await setup();
  await t.db.exec(`create table public.open_table (id int); create view public.open_view as select * from public.clients;
    create table public.loose (id int); alter table public.loose enable row level security; create policy loose_all on public.loose using (true);
    create function public.open_fn() returns int language sql security definer as 'select 1';
    create policy extra on public.invoices for select using (true);
    update profiles set client_id = '${C1}' where id = '${EMPLOYEE}'`);
  const bad = (await t.apply()).filter(r => r.result !== 'OK').map(r => r.result).join('\n');
  for (const name of ['open_table', 'open_view', 'loose_all', 'open_fn', 'extra', '1 to fix']) assert.ok(bad.includes(name), name + ' missing from:\n' + bad);
});

const VIDEOS = fs.readFileSync(new URL('../supabase/console-videos.sql', import.meta.url), 'utf8');
test('videos: a client sees a video only from review on, and their feedback is kept against it', async () => {
  const t = await setup();
  await t.db.exec(MONTHS);
  assert.deepEqual((await t.db.exec(VIDEOS)).at(-1).rows.map(r => r.result), ['OK', 'OK', 'OK']);
  await t.db.exec(VIDEOS);
  const dash = async who => (await t.as(who, 'select public.console_client_dashboard() as r')).rows[0]?.r;
  // Only staff can add a link, and it must be a web link.
  assert.equal((await t.as(MANAGER, `update content_items set video_link = 'https://drive.google.com/file/d/abc/view' where id in ('${DRAFT}', '${EDIT}')`)).n, 2);
  assert.ok(!(await t.as(ONE, `update content_items set video_link = 'https://x.com/y'`)).n);
  assert.equal((await t.as(MANAGER, `update content_items set video_link = 'javascript:alert(1)' where id = '${EDIT}'`)).code, '23514');
  // The draft isn't in review, so the client doesn't get its link. The edit is.
  let one = await dash(ONE);
  assert.equal(one.items.find(i => i.id === DRAFT).video_link, null);
  assert.equal(one.items.find(i => i.id === EDIT).video_link, 'https://drive.google.com/file/d/abc/view');
  assert.ok(!JSON.stringify(await dash(TWO)).includes('drive.google'));
  // Request changes: kept in the feedback, and the video goes back to editing (link hidden again).
  const r = (await t.reply(ONE, EDIT, 'edit_sent', 'changes', 'Make the logo bigger')).rows[0].r;
  assert.equal(r.stage, 'editing');
  assert.deepEqual(r.feedback.map(f => [f.action, f.text, f.round, f.kind]), [['changes', 'Make the logo bigger', 1, 'edit']]);
  one = await dash(ONE);
  assert.equal(one.items.find(i => i.id === EDIT).video_link, null);
  assert.equal(one.items.find(i => i.id === EDIT).feedback[0].text, 'Make the logo bigger');
  // Sent again and approved: both replies are kept, in order.
  await t.db.exec(`update content_items set stage = 'edit_sent' where id = '${EDIT}'`);
  const a = (await t.reply(ONE, EDIT, 'edit_sent', 'approve')).rows[0].r;
  assert.deepEqual(a.feedback.map(f => [f.action, f.round]), [['changes', 1], ['approve', 2]]);
  // Delivered: the link stays visible.
  await t.db.exec(`update content_items set stage = 'posted' where id = '${EDIT}'`);
  assert.ok((await dash(ONE)).items.find(i => i.id === EDIT).video_link);
  // The Instagram link shows to the client at any stage; only staff can set it, and it must be a web link.
  assert.equal((await t.as(MANAGER, `update content_items set post_link = 'https://www.instagram.com/reel/abc/' where id = '${DRAFT}'`)).n, 1);
  assert.equal((await dash(ONE)).items.find(i => i.id === DRAFT).post_link, 'https://www.instagram.com/reel/abc/');
  assert.ok(!(await t.as(ONE, `update content_items set post_link = 'https://x.com'`)).n);
  assert.equal((await t.as(MANAGER, `update content_items set post_link = 'http://x' where id = '${DRAFT}'`)).code, '23514');
  // A client can't write feedback directly.
  assert.ok(!(await t.as(ONE, `update content_items set feedback = '[]'`)).n);
});
