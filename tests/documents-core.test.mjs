// Tests filling templates, template checks, and the documents API.
// Word files and the screens need a browser, so they aren't tested here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../public/db/documents-core.js';
import { schemas, run, explain } from '../api/console-documents.js';

const C = globalThis.DocsCore;
const form = { items: [], services: [], plan: 'monthly' };

test('blank fields print a line, and zero is not blank', () => {
  assert.equal(C.merge('{{a}}|{{b}}|{{c}}', { a: '', b: null, c: 0 }), '<span class="dc-blank"></span>|<span class="dc-blank"></span>|0');
});
test('typed text is escaped, and is never treated as a template field', () => {
  assert.equal(C.merge('{{a}}', { a: '<b>"x"&\'' }), '&lt;b&gt;&quot;x&quot;&amp;&#39;');
  assert.equal(C.merge('{{a}} {{b}}', { a: '{{b}} {{#b}}x{{/b}} $&', b: 'secret' }), '{{b}} {{#b}}x{{/b}} $&amp; secret');
  assert.equal(C.merge('{{{a_html}}}', { a_html: '<i>{{b}}</i>', b: 'x' }), '<i>{{b}}</i>');
});
test('conditional blocks work, including inside each other', () => {
  const t = '{{#a}}A{{#b}}B{{/b}}{{^b}}no B{{/b}}{{/a}}{{^a}}no A{{/a}}';
  assert.equal(C.merge(t, { a: 1, b: 1 }), 'AB');
  assert.equal(C.merge(t, { a: 1 }), 'Ano B');
  assert.equal(C.merge(t, {}), 'no A');
});
test('totals and GST are rounded to paise', () => {
  assert.deepEqual(C.totals({ items: [{ q: '2', r: '500' }], gst_on: true, gst_rate: '18' }), { sub: 1000, gst: 180, total: 1180 });
  assert.deepEqual(C.totals({ items: [{ q: '3', r: '33.33' }], gst_on: true, gst_rate: '18' }), { sub: 99.99, gst: 18, total: 117.99 });
  assert.deepEqual(C.totals({ items: [{ q: '1', r: '50' }], gst_on: false, gst_rate: '18' }), { sub: 50, gst: 0, total: 50 });
  assert.equal(C.inr(125000), '₹1,25,000');
  assert.equal(C.inr('1000.5'), '₹1,000.50');
  assert.equal(C.inr(''), '');
});
test('fees come only from the agency details', () => {
  assert.match(C.derive(form, {}).plans_html, /Ask us/);
  assert.doesNotMatch(C.derive(form, {}).plans_html, /₹/);
  const html = C.derive(form, { fee_monthly: 100, fee_quarterly: '250.00' }).plans_html;
  assert.match(html, /₹100 per month/);
  assert.match(html, /₹250<\/td><td>₹50/);
});
test('services and invoice items are escaped', () => {
  const d = C.derive({ ...form, services_custom: '<img>', items: [{ d: '<script>', q: '1', r: '5' }] }, {});
  assert.doesNotMatch(d.services_html + d.items_html, /<img|<script/);
});
test('every field works in a template, and nothing is left unfilled', () => {
  const t = C.FIELDS.map(k => (C.RAW_FIELDS.includes(k) ? `{{{${k}}}}` : `{{${k}}}`)).join(' ');
  assert.equal(C.checkTemplate(t), '');
  assert.doesNotMatch(C.merge(t, C.derive(form, {})), /\{\{|\}\}|undefined|NaN|null/);
});
test('template mistakes are caught', () => {
  for (const bad of ['{{nope}}', '{{#video}}x', 'x{{/video}}', '{{#video}}{{#gst_on}}{{/video}}{{/gst_on}}', '{{{client_name}}}', '{{items_html}}', '{{client_name}', '{{ client_name }}'])
    assert.notEqual(C.checkTemplate(bad), '', bad);
  assert.equal(C.checkTemplate('<p>{{client_name}}</p>{{#video}}x{{/video}}{{^video}}y{{/video}}{{{items_html}}}'), '');
});
test('the private templates are valid and leave nothing unfilled', { skip: !fs.existsSync('docs-reference/for_developer/templates.json') }, () => {
  const { templates } = JSON.parse(fs.readFileSync('docs-reference/for_developer/templates.json', 'utf8'));
  assert.equal(templates.length, 7);
  for (const t of templates) for (const s of [form, { ...form, services: [C.VIDEO], gst_on: true, gst_rate: '18', rcpt_balance: '5' }]) {
    assert.equal(C.checkTemplate(t.html), '', t.key);
    assert.doesNotMatch(C.merge(t.html, C.derive(s, { name: 'A', gst: 'G', phone: '1' })), /\{\{|\}\}|undefined|NaN|>null</, t.key);
  }
});

const id = '20000000-0000-4000-8000-000000000001';
const save = { action: 'save', id, template_key: 'terms', client_id: null, title: 'T', data: {}, html: '<p>x</p>', updated_at: null, billing: false, invoice_id: null, total: null };
test('the API rejects bad requests and drops unknown fields', () => {
  assert.ok(schemas.safeParse(save).success);
  assert.equal(schemas.parse({ ...save, created_by: 'x', data: { hack: 1 } }).created_by, undefined);
  assert.equal(schemas.parse({ ...save, data: { hack: 1 } }).data.hack, undefined);
  for (const bad of [undefined, {}, { action: 'drop' }, { ...save, id: 'x' }, { ...save, title: ' ' }, { ...save, html: 'x'.repeat(500001) }, { ...save, data: { fee: '1e5' } },
    { ...save, data: { fee: '-5' } }, { ...save, data: { gst_rate: '101' } }, { ...save, data: { start: 'tomorrow' } }, { ...save, total: -1 }, { action: 'sent', id, via: 'Fax' },
    { action: 'signed', id, path: '../x.pdf', updated_at: '2026-12-01T00:00:00Z' }])
    assert.equal(schemas.safeParse(bad).success, false, JSON.stringify(bad)?.slice(0, 80));
  const t = { key: 'a', name: 'A', category: 'C', description: '', field_groups: ['invoice', 'receipt'], html: 'x' };
  assert.equal(schemas.safeParse({ action: 'template_save', id: null, template: t }).success, false);
});

// A stand-in for the database that records each request and gives the replies in order.
function fake(...replies) {
  const calls = [];
  const chain = log => new Proxy({}, { get: (_, k) => (k === 'then' ? (a, b) => Promise.resolve(replies.shift()).then(a, b) : (...args) => { log.push([k, ...args]); return chain(log); }) });
  return { calls, from: table => { const log = [['from', table]]; calls.push(log); return chain(log); }, rpc: (name, args) => { calls.push([['rpc', name, args]]); return Promise.resolve(replies.shift()); } };
}
test('a save the rules block is never reported as saved', async () => {
  await assert.rejects(run(fake({ data: [] }), 'u', { ...save, updated_at: '2026-12-01T00:00:00Z' }), /Nothing was changed/);
  await assert.rejects(run(fake({ data: [] }), 'u', { action: 'delete', id }), /Nothing was changed/);
  await assert.rejects(run(fake({ data: [] }, { data: [] }), 'u', { action: 'sent', id, via: 'Email' }), /Nothing was changed/);
});
test('saving again after a lost reply updates only your own document', async () => {
  const sb = fake({ error: { code: '23505' } }, { data: [{ id }] });
  await run(sb, 'me', save);
  assert.ok(sb.calls[1].some(c => c[0] === 'eq' && c[1] === 'created_by' && c[2] === 'me'));
});
test('invoices and receipts are always saved by the all-in-one database step', async () => {
  const sb = fake({ data: { id } });
  await run(sb, 'u', { ...save, billing: true, total: 5 });
  assert.equal(sb.calls.length, 1);
  assert.equal(sb.calls[0][0][1], 'console_save_billing');
});
test('sending a signed document again keeps it signed', async () => {
  const sb = fake({ data: [] }, { data: [{ id, status: 'signed' }] });
  assert.equal((await run(sb, 'u', { action: 'sent', id, via: 'Email' })).status, 'signed');
  assert.equal(sb.calls[1].find(c => c[0] === 'update')[1].status, undefined);
});
test('database details are never shown in error messages', () => {
  assert.equal(explain({ code: 'P0001', message: 'Ours' })[1], 'Ours');
  for (const code of ['42501', '23505', '23514', 'PGRST202', 'XX000']) assert.doesNotMatch(explain({ code, message: 'secret table' })[1], /secret/);
});
