// Runs the real documents SQL on a local Postgres, then checks what each role can do.
// The templates here are made up, because the real ones are private.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = name => fs.readFileSync(new URL('../supabase/' + name, import.meta.url), 'utf8');
const D1 = sql('console-documents.sql'), D2 = sql('console-documents-2.sql');
const WHO = ['admin', 'manager', 'employee', 'client', 'client2', 'admin2'];
const uid = who => '00000000-0000-0000-0000-00000000000' + (WHO.indexOf(who) + 1);
const C1 = '10000000-0000-0000-0000-000000000001', C2 = '10000000-0000-0000-0000-000000000002';
const PENDING = '[Number set when saved]';
const year = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());

// A small copy of the parts of Supabase these files use, including its open default grants.
const SUPABASE = `
create role anon; create role authenticated; create schema auth; create schema storage;
grant usage on schema public, auth, storage to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table auth.users (id uuid primary key);
create table public.clients (id uuid primary key, name text);
insert into public.clients values ('${C1}', 'One'), ('${C2}', 'Two');
create table public.invoices (id uuid primary key default gen_random_uuid(), client_id uuid references public.clients(id) on delete cascade,
  invoice_no text, amount numeric, due_date timestamptz, paid boolean default false, paid_on timestamptz, created_at timestamptz not null default now());
create table public.profiles (id uuid primary key, role text, client_id uuid);
alter table public.profiles enable row level security;
create policy "own" on public.profiles for select to authenticated using (id = auth.uid());
revoke all on public.profiles from anon;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated;
create policy "too broad" on storage.objects for all to public using (true) with check (true);
insert into storage.objects (bucket_id, name) values ('other', 'x.png');
${WHO.map(w => `insert into auth.users values ('${uid(w)}'); insert into public.profiles values ('${uid(w)}', '${w.replace(/\d/, '')}', ${{ client: `'${C1}'`, client2: `'${C2}'` }[w] || 'null'});`).join('\n')}`;

async function setup() {
  const db = new PGlite();
  await db.exec(SUPABASE);
  await db.exec(D1);
  const checks = (await db.exec(D2)).at(-1).rows;
  assert.equal(checks.length, 5);
  assert.ok(checks.every(r => r.result === 'OK'), JSON.stringify(checks));
  await db.exec(`insert into public.document_templates (key, name, category, field_groups, html, is_system) values
    ('terms', 'Terms', 'C', '{client}', 'x', true), ('invoice', 'Invoice', 'C', '{client,invoice}', 'x', true), ('receipt', 'Receipt', 'C', '{client,receipt}', 'x', true)`);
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
    return { error: e.message, code: e.code, rows: [], n: 0 };
  }
}
let next = 0;
const newId = () => '20000000-0000-0000-0000-' + String(++next).padStart(12, '0');
const bill = (over = {}) => {
  const receipt = over.template_key === 'receipt';
  return {
    id: newId(), template_key: 'invoice', client_id: C1, title: 'Invoice ' + PENDING, html: 'No ' + PENDING, updated_at: null, invoice_id: null, total: 1180,
    data: receipt ? { rcpt_amount: '1180' } : { items: [{ q: '2', r: '500' }], gst_on: true, gst_rate: '18', inv_due: '2026-12-08' }, ...over,
  };
};
const saveBill = async (db, p, who = 'admin') => {
  const r = await as(db, who, 'select public.console_save_billing($1::jsonb) as v', [JSON.stringify(p)]);
  return r.error ? r : r.rows[0].v;
};
const addDoc = async (db, over = '', who = 'manager') =>
  (await as(db, who, `insert into public.generated_documents (id, template_key, client_id, title, html) values ('${newId()}', 'terms', '${C1}', 'T${over}', 'x') returning *`)).rows[0];
async function sign(db, id, who = 'manager') {
  const path = `signed/${id}/30000000-0000-0000-0000-000000000001.pdf`;
  const up = await as(db, who, `insert into storage.objects (bucket_id, name) values ('documents', '${path}')`);
  const r = await as(db, who, `update public.generated_documents set status = 'signed', signed_path = '${path}' where id = '${id}'`);
  return { up, r, path };
}

test('both SQL files can be run again without changing data', async () => {
  const db = await setup();
  const a = await saveBill(db, bill());
  await db.exec(D1); await db.exec(D2);
  assert.equal((await db.query('select doc_no from public.generated_documents')).rows[0].doc_no, a.doc_no);
  assert.equal((await saveBill(db, bill())).doc_no, `INV-${year}-002`);
});

test('the second file stops if the first has not been run', async () => {
  const db = new PGlite();
  await db.exec(SUPABASE);
  await assert.rejects(db.exec(D2), /Run console-documents.sql first/);
  await db.exec('rollback');
  assert.equal((await db.query("select 1 from information_schema.columns where table_name = 'clients' and column_name = 'address'")).rows.length, 0);
});

test('an invoice saves its number, Finance invoice and document together', async () => {
  const db = await setup();
  await db.exec(`insert into public.invoices (client_id, invoice_no, amount) values ('${C1}', 'INV-${year}-041', 5), ('${C1}', 'OLD-99', 5)`);
  const v = await saveBill(db, bill());
  assert.equal(v.doc_no, `INV-${year}-042`);
  assert.equal(v.html, 'No ' + v.doc_no);
  assert.equal(v.title, 'Invoice ' + v.doc_no);
  const inv = (await db.query('select * from public.invoices where id = $1', [v.invoice_id])).rows[0];
  assert.equal(Number(inv.amount), 1180);
  assert.equal(inv.invoice_no, v.doc_no);
  assert.equal(inv.paid, false);
  assert.equal(new Date(inv.due_date).toISOString(), '2026-12-08T18:29:59.000Z');
  const doc = (await db.query('select * from public.generated_documents')).rows[0];
  assert.equal(doc.created_by, uid('admin'));
  assert.equal(doc.data.inv_no, v.doc_no);
  assert.equal(doc.billing, true);
});

test('a failed save keeps nothing and uses no number', async () => {
  const db = await setup();
  assert.match((await saveBill(db, bill({ html: 'no number here' }))).error, /number is missing/);
  assert.match((await saveBill(db, bill({ total: 1 }))).error, /does not match/);
  assert.match((await saveBill(db, bill({ total: 0, data: { items: [], inv_due: '2026-12-08' } }))).error, /above 0/);
  assert.match((await saveBill(db, bill({ client_id: null }))).error, /saved client/);
  assert.equal((await db.query('select 1 from public.invoices')).rows.length, 0);
  assert.equal((await saveBill(db, bill())).doc_no, `INV-${year}-001`);
});

test('numbers are never reused, and receipts and Finance use the same counters', async () => {
  const db = await setup();
  const a = await saveBill(db, bill());
  await db.exec('delete from public.generated_documents; delete from public.invoices');
  assert.equal(a.doc_no, `INV-${year}-001`);
  const id = newId(), make = () => as(db, 'admin', `select public.console_create_invoice('${id}', '${C1}', 100, now()) as no`);
  assert.equal((await make()).rows[0].no, `INV-${year}-002`);
  assert.equal((await make()).rows[0].no, `INV-${year}-002`); // trying again
  assert.equal((await db.query('select 1 from public.invoices')).rows.length, 1);
  assert.equal((await saveBill(db, bill({ template_key: 'receipt' }))).doc_no, `RCT-${year}-001`);
  assert.equal((await saveBill(db, bill({ template_key: 'receipt' }))).doc_no, `RCT-${year}-002`);
  assert.equal((await saveBill(db, bill())).doc_no, `INV-${year}-003`);
  await db.exec(`update public.console_doc_counters set last = 999 where kind = 'INV'`);
  assert.equal((await saveBill(db, bill())).doc_no, `INV-${year}-1000`);
});

test('trying again after a lost reply does not make a second invoice', async () => {
  const db = await setup(), p = bill();
  const a = await saveBill(db, p), b = await saveBill(db, p);
  assert.equal(b.doc_no, a.doc_no);
  assert.equal((await db.query('select 1 from public.invoices')).rows.length, 1);
  assert.match((await saveBill(db, p, 'admin2')).error, /Someone else/);
});

test('editing an invoice updates Finance, unless it is paid, deleted or out of date', async () => {
  const db = await setup(), p = bill(), a = await saveBill(db, p);
  const edit = (total, updated_at, over) => ({ ...p, html: a.html, title: a.title, updated_at, total, data: { items: [{ q: '1', r: String(total) }], inv_due: '2026-12-20' }, ...over });
  const b = await saveBill(db, edit(700, a.updated_at));
  assert.equal(b.error, undefined);
  assert.equal(Number((await db.query('select amount from public.invoices')).rows[0].amount), 700);
  assert.match((await saveBill(db, edit(800, a.updated_at))).error, /Someone else/);
  assert.match((await saveBill(db, edit(700, b.updated_at, { client_id: C2 }))).error, /client can't be changed/);
  await db.exec('update public.invoices set paid = true');
  assert.match((await saveBill(db, edit(800, b.updated_at))).error, /already paid/);
  const c = await saveBill(db, edit(700, b.updated_at));
  assert.equal(c.error, undefined);
  await db.exec('delete from public.invoices');
  const kept = (await db.query('select * from public.generated_documents')).rows;
  assert.equal(kept.length, 1);
  assert.equal(kept[0].invoice_id, null);
  assert.match((await saveBill(db, edit(700, (await db.query('select updated_at::text as t from public.generated_documents')).rows[0].t))).error, /Finance invoice was deleted/);
});

test('an existing Finance invoice gets one document and keeps its number', async () => {
  const db = await setup();
  await db.exec(`insert into public.invoices (id, client_id, invoice_no, amount) values ('${C1}', '${C1}', 'INV-2025-007', 1180)`);
  const link = over => bill({ invoice_id: C1, html: 'No INV-2025-007', ...over });
  assert.match((await saveBill(db, link({ client_id: C2 }))).error, /not found for this client/);
  assert.equal((await saveBill(db, link())).doc_no, 'INV-2025-007');
  assert.match((await saveBill(db, link())).error, /already has a document/);
  assert.equal((await db.query('select 1 from public.invoices')).rows.length, 1);
});

test('managers can make other documents, but not see or change invoices and receipts', async () => {
  const db = await setup(), a = await saveBill(db, bill());
  for (const who of ['manager', 'employee', 'client', 'anon']) {
    assert.equal((await saveBill(db, bill(), who)).code, '42501', who);
    assert.equal((await as(db, who, `select public.console_create_invoice('${newId()}', '${C1}', 1, now())`)).code, '42501', who);
  }
  assert.equal((await as(db, 'manager', 'select 1 from public.generated_documents')).n, 0);
  assert.equal((await as(db, 'manager', `update public.generated_documents set shared_with_client = true`)).n, 0);
  assert.equal((await as(db, 'manager', `delete from public.generated_documents`)).n, 0);
  for (const key of ['invoice', 'receipt'])
    assert.equal((await as(db, 'manager', `insert into public.generated_documents (template_key, title, html) values ('${key}', 'x', 'x')`)).code, '42501');
  assert.equal((await as(db, 'admin', `update public.generated_documents set html = 'x' where id = '${a.id}'`)).code, '42501');
  assert.ok((await addDoc(db)).id);
  assert.equal((await as(db, 'admin', 'select 1 from public.generated_documents')).n, 2);
});

test('nobody can call the private functions or read the number counter', async () => {
  const db = await setup();
  for (const who of ['admin', 'manager', 'client', 'anon']) {
    assert.equal((await as(db, who, "select public.console_doc_next('INV')")).code, '42501');
    assert.equal((await as(db, who, 'select * from public.console_doc_counters')).code, '42501');
  }
});

test('clients see only their own shared documents, including shared invoices', async () => {
  const db = await setup(), d = await addDoc(db), a = await saveBill(db, bill());
  assert.equal((await as(db, 'client', 'select 1 from public.generated_documents')).n, 0);
  await as(db, 'manager', `update public.generated_documents set shared_with_client = true where id = '${d.id}'`);
  await as(db, 'admin', `update public.generated_documents set shared_with_client = true where id = '${a.id}'`);
  assert.equal((await as(db, 'client', 'select 1 from public.generated_documents')).n, 2);
  for (const who of ['client2', 'employee', 'anon']) assert.equal((await as(db, who, 'select 1 from public.generated_documents')).n, 0, who);
  assert.equal((await as(db, 'client', "update public.generated_documents set title = 'x'")).n, 0);
  assert.equal((await as(db, 'client', 'delete from public.generated_documents')).n, 0);
});

test('editing a sent document makes it a draft and stops sharing it', async () => {
  const db = await setup(), d = await addDoc(db);
  await as(db, 'manager', `update public.generated_documents set status = 'sent', shared_with_client = true where id = '${d.id}'`);
  let r = (await db.query('select * from public.generated_documents')).rows[0];
  assert.deepEqual([r.status, r.shared_with_client], ['sent', true]);
  await as(db, 'manager', `update public.generated_documents set html = 'new' where id = '${d.id}'`);
  r = (await db.query('select * from public.generated_documents')).rows[0];
  assert.deepEqual([r.status, r.shared_with_client], ['draft', false]);
});

test('signed documents need a signed copy, and then cannot be changed or deleted', async () => {
  const db = await setup(), d = await addDoc(db), other = await addDoc(db, '2');
  const set = (id, s) => as(db, 'manager', `update public.generated_documents set ${s} where id = '${id}'`);
  assert.match((await set(d.id, "status = 'signed'")).error, /Upload the signed copy/);
  assert.match((await set(d.id, `status = 'signed', signed_path = 'signed/${d.id}/missing.pdf'`)).error, /Upload the signed copy/);
  const s = await sign(db, d.id);
  assert.equal(s.up.error, undefined);
  assert.equal(s.r.n, 1);
  assert.match((await set(other.id, `status = 'signed', signed_path = '${s.path}'`)).error, /Upload the signed copy/);
  assert.match((await set(d.id, "html = 'changed'")).error, /signed/);
  assert.match((await as(db, 'admin', `delete from public.generated_documents where id = '${d.id}'`)).error, /can't be deleted/);
  assert.match((await as(db, 'admin', `delete from public.clients where id = '${C1}'`)).error, /signed documents/);
  assert.equal((await set(d.id, 'shared_with_client = true')).n, 1);
  assert.equal((await set(d.id, "status = 'draft'")).code, '42501');
  assert.equal((await as(db, 'admin', `update public.generated_documents set status = 'draft' where id = '${d.id}'`)).n, 1);
  assert.equal((await db.query('select signed_path from public.generated_documents where id = $1', [d.id])).rows[0].signed_path, null);
  assert.equal((await as(db, 'admin', `delete from public.clients where id = '${C1}'`)).n, 1);
  assert.equal((await as(db, 'admin', `delete from public.clients where id = '${C2}'`)).n, 1);
});

test('signed copies are private, and follow the same rules as their document', async () => {
  const db = await setup(), d = await addDoc(db), a = await saveBill(db, bill());
  await sign(db, d.id);
  const copy = await sign(db, a.id, 'admin');
  assert.equal(copy.r.n, 1);
  const see = async who => (await as(db, who, "select name from storage.objects where bucket_id = 'documents'")).n;
  assert.equal(await see('admin'), 2);
  assert.equal(await see('manager'), 1);
  for (const who of ['employee', 'client', 'anon']) {
    assert.equal(await see(who), 0, who);
    assert.equal((await as(db, who, `insert into storage.objects (bucket_id, name) values ('documents', 'signed/${d.id}/x.pdf')`)).code, '42501', who);
  }
  assert.equal((await as(db, 'manager', `insert into storage.objects (bucket_id, name) values ('documents', 'signed/${a.id}/x.pdf')`)).code, '42501');
  for (const who of ['anon', 'client', 'manager']) assert.equal((await as(db, who, "select 1 from storage.objects where bucket_id = 'other'")).n, 1, who);
});

test('a document needs a template that exists, and starts as a draft', async () => {
  const db = await setup();
  assert.match((await as(db, 'admin', "insert into public.generated_documents (template_key, title, html) values ('gone', 'x', 'x')")).error, /no longer exists/);
  assert.match((await as(db, 'admin', "insert into public.generated_documents (template_key, title, html, status) values ('terms', 'x', 'x', 'sent')")).error, /start as drafts/);
});

test('deleting the login that made a signed document still works', async () => {
  const db = await setup(), d = await addDoc(db);
  await sign(db, d.id);
  await db.exec(`delete from auth.users where id = '${uid('manager')}'`);
  const r = (await db.query('select status, created_by from public.generated_documents')).rows[0];
  assert.deepEqual([r.status, r.created_by], ['signed', null]);
});
