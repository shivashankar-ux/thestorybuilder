// Runs the real login code with the real SQL on a local Postgres.
// Only Supabase's account service and the sending of emails are stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import handler, { schemas, runAdmin, requestLink, emailHtml } from '../api/console-invite.js';

const SQL = fs.readFileSync(new URL('../supabase/console-client-logins.sql', import.meta.url), 'utf8');
const C1 = '10000000-0000-4000-8000-000000000001', C2 = '10000000-0000-4000-8000-000000000002';
const uid = n => '00000000-0000-4000-8000-00000000000' + n;
const ADMIN = uid(1), MANAGER = uid(2), OLD = uid(3);

const supabase = (onDelete = 'set null') => `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, last_sign_in_at timestamptz);
create type public.user_role as enum ('admin', 'manager', 'employee', 'client');
create table public.clients (id uuid primary key, name text);
insert into public.clients values ('${C1}', 'One'), ('${C2}', 'Two');
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, email text, role public.user_role, client_id uuid references public.clients(id) on delete ${onDelete});
alter table public.profiles enable row level security;
create policy "own" on public.profiles for select to authenticated using (id = auth.uid());
${['content_items', 'invoices', 'activity_log'].map(t => `create table public.${t} (id uuid primary key, client_id uuid); alter table public.${t} enable row level security;`).join('\n')}
alter table public.clients enable row level security;
create policy "own client" on public.clients for select to authenticated using (id = (select p.client_id from public.profiles p where p.id = auth.uid()));
insert into auth.users (id, email, last_sign_in_at) values ('${ADMIN}', 'admin@x.com', now()), ('${MANAGER}', 'manager@x.com', now()), ('${OLD}', 'Old.Client@x.com', now());
insert into public.profiles values ('${ADMIN}', 'admin@x.com', 'admin', null), ('${MANAGER}', 'manager@x.com', 'manager', null), ('${OLD}', 'old.client@x.com', 'client', '${C1}');`;

// Turns the server's Supabase calls into SQL and runs them as the service role.
function client(db) {
  const run = async (sql, params) => {
    await db.exec('begin; set local role service_role');
    try { const r = await db.query(sql, params); await db.exec('commit'); return { data: r.rows, error: null }; }
    catch (e) { await db.exec('rollback'); return { data: null, error: { code: e.code, message: e.message } }; }
  };
  const from = table => {
    const q = { op: 'select', cols: '*', where: [], params: [], returning: false };
    const add = v => '$' + q.params.push(v);
    const exec = () => {
      const where = () => (q.where.length ? ' where ' + q.where.map(f => f()).join(' and ') : ''), ret = () => (q.returning ? ' returning ' + q.cols : '');
      if (q.op === 'select') return run(`select ${q.cols} from public.${table}${where()} limit ${q.lim || 1000}`, q.params);
      if (q.op === 'delete') return run(`delete from public.${table}${where()}${ret()}`, q.params);
      const keys = Object.keys(q.row);
      if (q.op === 'update') { const set = keys.map(k => k + ' = ' + add(q.row[k])).join(); return run(`update public.${table} set ${set}${where()}${ret()}`, q.params); }
      const values = keys.map(k => add(q.row[k])).join();
      const conflict = q.op === 'upsert' ? ` on conflict (id) do update set ${keys.map(k => `${k} = excluded.${k}`).join()}` : '';
      return run(`insert into public.${table} (${keys}) values (${values})${conflict}${ret()}`, q.params);
    };
    const api = {
      select: cols => { q.cols = cols; q.returning = true; return api; },
      limit: n => { q.lim = n; return api; },
      eq: (k, v) => { q.where.push(() => `${k} = ${add(v)}`); return api; },
      or: s => { const m = /^last_sent_at\.is\.null,last_sent_at\.lt\.(.+)$/.exec(s); assert.ok(m, s); q.where.push(() => `(last_sent_at is null or last_sent_at < ${add(m[1])})`); return api; },
      then: (a, b) => exec().then(a, b),
    };
    for (const op of ['insert', 'update', 'upsert', 'delete']) api[op] = row => { Object.assign(q, { op, row }); return api; };
    return api;
  };
  const user = async email => (await db.query('select id, email from auth.users where lower(email) = $1', [email])).rows[0];
  return {
    from,
    auth: { admin: {
      async generateLink({ type, email }) {
        let u = await user(email);
        if (type === 'recovery' && !u) return { data: null, error: { code: 'user_not_found', status: 404, message: 'User with this email not found' } };
        if (type === 'invite' && u) return { data: null, error: { code: 'email_exists', status: 422, message: 'already been registered' } };
        if (!u) u = (await db.query('insert into auth.users (email) values ($1) returning id, email', [email])).rows[0];
        return { data: { user: u, properties: { action_link: `https://link/${type}/${u.id}` } }, error: null };
      },
      async deleteUser(id) { await db.query('delete from auth.users where id = $1', [id]); return { error: null }; },
    } },
  };
}
async function setup(onDelete) {
  const db = new PGlite();
  await db.exec(supabase(onDelete));
  const checks = (await db.exec(SQL)).at(-1).rows;
  assert.deepEqual(checks.filter(r => r.n <= 4).map(r => r.result), ['OK', 'OK', 'OK', 'OK'], JSON.stringify(checks));
  const sb = client(db), sent = [];
  let mailWorks = true;
  const deliver = async (to, m) => { if (mailWorks) sent.push({ to, ...m }); return mailWorks; };
  return {
    db, sb, sent, checks, mail: v => { mailWorks = v; },
    admin: body => runAdmin(sb, schemas.parse(body), deliver),
    request: email => requestLink(sb, schemas.parse({ action: 'request', email }).email, deliver),
    profile: async email => (await db.query('select p.*, p.role::text as role from public.profiles p join auth.users u on u.id = p.id where lower(u.email) = $1', [email])).rows[0],
    account: async email => (await db.query('select * from auth.users where lower(email) = $1', [email])).rows[0],
    rows: async sql => (await db.query(sql)).rows,
  };
}
async function as(db, who, sql) {
  await db.exec(`begin; select set_config('test.uid', '${who || ''}', true); set local role ${who ? 'authenticated' : 'anon'}`);
  try { const r = await db.query(sql); await db.exec('commit'); return { rows: r.rows }; }
  catch (e) { await db.exec('rollback'); return { code: e.code, rows: [] }; }
}
const add = (email, clientId) => ({ action: 'login_add', email, clientId });

test('logins that already exist are kept, and running the SQL again changes nothing', async () => {
  const t = await setup();
  const before = await t.rows('select email, client_id, user_id from public.client_logins');
  assert.deepEqual(before, [{ email: 'old.client@x.com', client_id: C1, user_id: OLD }]);
  await t.db.exec(SQL);
  assert.deepEqual(await t.rows('select email, client_id, user_id from public.client_logins'), before);
  assert.ok(t.checks.some(r => r.n === 5 && r.item.includes('own client')));
});

test('an added email gets a link, and sees only the chosen client', async () => {
  const t = await setup();
  const r = await t.admin(add('  New@X.com ', C2));
  assert.equal(r.emailed, true);
  assert.equal(r.link, undefined);
  assert.equal(t.sent[0].to, 'new@x.com');
  assert.match(t.sent[0].intro, /Two/);
  const p = await t.profile('new@x.com');
  assert.deepEqual([p.role, p.client_id], ['client', C2]);
  assert.deepEqual((await as(t.db, p.id, 'select name from public.clients')).rows, [{ name: 'Two' }]);
});

test('an email that is not on the list gets no account and no link', async () => {
  const t = await setup();
  await t.request('stranger@x.com');
  await t.request('admin@x.com');
  assert.equal(t.sent.length, 0);
  assert.equal(await t.account('stranger@x.com'), undefined);
});

test('a listed client can ask for a link, but only once every 5 minutes', async () => {
  const t = await setup();
  await t.request('OLD.client@x.com');
  await t.request('old.client@x.com');
  await Promise.all([t.request('old.client@x.com')]);
  assert.equal(t.sent.length, 1);
  await t.db.exec("update public.client_logins set last_sent_at = now() - interval '6 minutes'");
  await t.request('old.client@x.com');
  assert.equal(t.sent.length, 2);
  assert.equal((await t.profile('old.client@x.com')).id, OLD);
});

test('one email cannot be linked to two clients, and adding it again just sends a new link', async () => {
  const t = await setup();
  await t.admin(add('a@x.com', C1));
  await assert.rejects(t.admin(add('a@x.com', C2)), /already linked to another client/);
  assert.equal((await t.profile('a@x.com')).client_id, C1);
  await t.admin(add('A@x.com', C1));
  assert.equal(t.sent.length, 2);
  assert.equal((await t.rows("select 1 from public.client_logins where email = 'a@x.com'")).length, 1);
  await t.admin(add('b@x.com', C1)); // a client can have several emails
});

test('team logins can never become client logins, or be changed by another invite', async () => {
  const t = await setup();
  for (const [email, role] of [['admin@x.com', 'admin'], ['manager@x.com', 'manager']]) {
    await assert.rejects(t.admin(add(email, C1)), /team login/);
    await assert.rejects(t.admin({ action: 'invite', email, name: 'X', role: 'client', clientId: C1 }), /team login/);
    assert.equal((await t.profile(email)).role, role);
  }
  await assert.rejects(t.admin({ action: 'invite', email: 'admin@x.com', name: 'X', role: 'manager' }), /admin role, so nothing was changed/);
  await assert.rejects(t.admin({ action: 'invite', email: 'old.client@x.com', name: 'X', role: 'manager' }), /client role/);
  assert.equal((await t.profile('admin@x.com')).role, 'admin');
  assert.equal((await t.profile('old.client@x.com')).role, 'client');
  assert.equal((await t.rows('select 1 from public.client_logins')).length, 1);
  assert.equal(t.sent.length, 0);
  await t.admin({ action: 'invite', email: 'new.manager@x.com', name: 'X', role: 'manager' });
  assert.equal((await t.profile('new.manager@x.com')).role, 'manager');
});

test('an account someone else made with a client email is replaced, so its password cannot be used', async () => {
  for (const how of ['add', 'request', 'invite']) {
    const t = await setup();
    if (how === 'request') await t.admin(add('victim@x.com', C2));
    if (how === 'request') await t.db.exec("delete from auth.users where email = 'victim@x.com'; update public.client_logins set last_sent_at = null");
    await t.db.exec(`insert into auth.users (id, email) values ('${uid(9)}', 'victim@x.com')`);
    if (how === 'add') await t.admin(add('victim@x.com', C2));
    else if (how === 'request') await t.request('victim@x.com');
    else await t.admin({ action: 'invite', email: 'victim@x.com', name: 'X', role: 'manager' });
    assert.notEqual((await t.account('victim@x.com')).id, uid(9), how);
    assert.equal((await t.rows(`select 1 from public.profiles where id = '${uid(9)}'`)).length, 0, how);
    assert.match(t.sent.at(-1).link, /invite/, how);
  }
});

test('changing the client moves the person straight away', async () => {
  const t = await setup();
  const { id } = await t.admin(add('a@x.com', C1));
  await t.admin({ action: 'login_move', id, clientId: C2 });
  const p = await t.profile('a@x.com');
  assert.equal(p.client_id, C2);
  assert.deepEqual((await as(t.db, p.id, 'select name from public.clients')).rows, [{ name: 'Two' }]);
  await assert.rejects(t.admin({ action: 'login_move', id, clientId: uid(8) }), /no longer exists/);
  assert.equal((await t.profile('a@x.com')).client_id, C2);
});

test('removing a login ends access, deletes the account, and stops new links', async () => {
  const t = await setup();
  const { id } = await t.admin(add('a@x.com', C1)), was = await t.profile('a@x.com');
  await t.admin({ action: 'login_remove', id });
  assert.deepEqual((await as(t.db, was.id, 'select name from public.clients')).rows, []);
  assert.equal(await t.account('a@x.com'), undefined);
  await t.request('a@x.com');
  assert.equal(t.sent.length, 1);
  await assert.rejects(t.admin({ action: 'login_remove', id }), /already removed/);
  await t.admin(add('a@x.com', C2));
  assert.equal((await t.profile('a@x.com')).client_id, C2);
});

test('removing a login never deletes someone who is now on the team', async () => {
  const t = await setup();
  await t.db.exec(`update public.profiles set role = 'manager', client_id = null where id = '${OLD}'`);
  const [{ id }] = await t.rows('select id from public.client_logins');
  await assert.rejects(t.admin({ action: 'login_send', id }), /team login/);
  await t.admin({ action: 'login_remove', id });
  assert.equal((await t.profile('old.client@x.com')).role, 'manager');
});

test('if the email is not sent, only the admin gets the link, and the client can try again', async () => {
  const t = await setup();
  t.mail(false);
  const r = await t.admin(add('a@x.com', C1));
  assert.equal(r.emailed, false);
  assert.match(r.link, /^https:\/\/link\//);
  assert.equal(await t.request('a@x.com'), undefined);
  t.mail(true);
  await t.request('a@x.com');
  assert.equal(t.sent.length, 1);
});

test('a failed add leaves nothing behind', async () => {
  const t = await setup();
  await assert.rejects(t.admin(add('a@x.com', uid(8))), /no longer exists/);
  t.sb.auth.admin.generateLink = async ({ type }) => (type === 'recovery' ? { error: { code: 'user_not_found' } } : { error: { code: 'over_email_send_rate_limit' } });
  await assert.rejects(t.admin(add('b@x.com', C1)));
  assert.equal((await t.rows('select 1 from public.client_logins')).length, 1);
});

test('the database stops client profiles that do not match the list', async () => {
  const t = await setup();
  await t.db.exec(`insert into auth.users (id, email) values ('${uid(7)}', 'sneaky@x.com')`);
  await assert.rejects(t.db.exec(`insert into public.profiles values ('${uid(7)}', 'old.client@x.com', 'client', '${C1}')`), /Client logins/);
  await assert.rejects(t.db.exec(`update public.profiles set client_id = '${C2}' where id = '${OLD}'`), /Client logins/);
  await assert.rejects(t.db.exec(`update public.profiles set role = 'client', client_id = '${C1}' where id = '${MANAGER}'`), /Client logins/);
  await assert.rejects(t.db.exec("update public.client_logins set email = 'other@x.com'"), /can't be changed/);
  await t.db.exec(`update public.profiles set email = 'x' where id = '${OLD}'`); // other changes still work
  for (const bad of ['Upper@x.com', ' a@x.com', 'nope', 'a b@x.com'])
    await assert.rejects(t.db.query('insert into public.client_logins (email, client_id) values ($1, $2)', [bad, C1]), undefined, bad);
});

for (const onDelete of ['set null', 'cascade'])
  test(`deleting a client removes its logins (when the profile link is "${onDelete}")`, async () => {
    const t = await setup(onDelete);
    await t.db.exec(`delete from public.clients where id = '${C1}'`);
    assert.equal((await t.rows('select 1 from public.client_logins')).length, 0);
    assert.equal(await t.profile('old.client@x.com'), undefined);
    assert.equal((await t.profile('manager@x.com')).role, 'manager');
  });

test('only admins can see the list, and nobody can read or change its table directly', async () => {
  const t = await setup(), list = 'select * from public.console_client_logins()';
  const r = await as(t.db, ADMIN, list);
  assert.equal(r.rows[0].email, 'old.client@x.com');
  assert.equal(r.rows[0].client_id, C1);
  assert.ok(r.rows[0].last_login);
  for (const who of [MANAGER, OLD, null]) assert.equal((await as(t.db, who, list)).code, '42501');
  for (const who of [ADMIN, MANAGER, OLD, null]) {
    assert.equal((await as(t.db, who, 'select * from public.client_logins')).code, '42501');
    assert.equal((await as(t.db, who, `insert into public.client_logins (email, client_id) values ('z@x.com', '${C1}')`)).code, '42501');
    assert.equal((await as(t.db, who, 'delete from public.client_logins')).code, '42501');
  }
});

test('before the SQL is run, team and client invites still work, and other actions explain what to do', async () => {
  const db = new PGlite();
  await db.exec(supabase());
  const sb = client(db), sent = [], go = body => runAdmin(sb, schemas.parse(body), async to => !!sent.push(to));
  await go({ action: 'invite', email: 'm2@x.com', name: 'M', role: 'manager' });
  await go({ action: 'invite', email: 'c2@x.com', name: 'C', role: 'client', clientId: C2 });
  assert.deepEqual(sent, ['m2@x.com', 'c2@x.com']);
  await assert.rejects(go({ action: 'invite', email: 'admin@x.com', name: 'X', role: 'client', clientId: C1 }), /nothing was changed/);
  await assert.rejects(go({ action: 'invite', email: 'c2@x.com', name: 'X', role: 'client', clientId: C1 }), /another client/);
  await assert.rejects(go(add('a@x.com', C1)), /console-client-logins\.sql/);
});

test('bad requests are refused, and names are safe in emails', () => {
  for (const bad of [{}, { action: 'nope' }, { action: 'request', email: 'x' }, { action: 'request', email: ['a@x.com'] }, add('a@x.com', ''), { action: 'login_remove', id: '1' },
    { action: 'invite', email: 'a@x.com', name: 'X', role: 'owner' }]) assert.equal(schemas.safeParse(bad).success, false, JSON.stringify(bad));
  const html = emailHtml({ link: 'https://x/?a=1&b="', heading: 'H', intro: '<img src=x onerror=1>' });
  assert.ok(!html.includes('<img src=x') && html.includes('a=1&amp;b=&quot;'));
});

test('the server refuses requests without a login', async () => {
  const old = { ...process.env };
  Object.assign(process.env, { CONSOLE_SUPABASE_URL: 'http://127.0.0.1:1', CONSOLE_SUPABASE_SERVICE_ROLE_KEY: 'x' });
  const call = (method, body) => new Promise(done => {
    const res = { setHeader() {}, status(s) { this.s = s; return this; }, json(j) { done([this.s, j]); } };
    handler({ method, headers: {}, body }, res);
  });
  try {
    assert.equal((await call('GET'))[0], 405);
    assert.equal((await call('POST', undefined))[0], 400);
    for (const body of [add('a@x.com', C1), { action: 'login_remove', id: C1 }, { email: 'a@x.com', name: 'X', role: 'manager' }]) assert.equal((await call('POST', body))[0], 401);
  } finally { process.env = old; }
});

test('admins see the team logins and can change access, but never their own', async () => {
  const t = await setup();
  await t.admin({ action: 'invite', email: 'm9@x.com', name: 'M', role: 'manager' });
  const m9 = (await t.profile('m9@x.com')).id;
  const me = (await t.rows("select id from public.profiles where role = 'admin' limit 1"))[0].id;
  const go = body => runAdmin(t.sb, schemas.parse(body), async () => true, me);
  const list = await go({ action: 'team_logins' });
  assert.ok(list.logins.length >= 2 && list.logins[0].you && list.logins[0].role === 'admin');
  assert.ok(list.logins.every(l => ['admin', 'manager'].includes(l.role)), 'clients are not listed');
  assert.equal(list.telegramReadable, false, 'no Telegram table in this test');
  assert.deepEqual(await go({ action: 'login_role', id: m9, role: 'admin' }), { id: m9, role: 'admin' });
  assert.equal((await t.profile('m9@x.com')).role, 'admin');
  await go({ action: 'login_role', id: m9, role: 'manager' });
  assert.equal((await t.profile('m9@x.com')).role, 'manager');
  await assert.rejects(go({ action: 'login_role', id: me, role: 'manager' }), /your own access/);
  assert.equal(schemas.safeParse({ action: 'login_role', id: m9, role: 'client' }).success, false);
});
