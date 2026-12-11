// Meta / DPDP compliance: hashing rules, Conversions API gating, consent on lead forms,
// opt-out & deletion requests, and the audience cleaner. Network calls are pretend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEmail, normalizePhone, splitName, sha256, buildCapiLead, readLeadConsent, stripQuery } from '../api/_lead.js';
import contactHandler from '../api/contact.js';
import usQuoteHandler from '../api/us-quote.js';
import { parseCsv, cleanAudience } from '../scripts/clean-audience.mjs';

const consent = (extra = {}) => ({
  consent: true,
  consent_text_version: 'v1-2026-12',
  consent_timestamp_ist: '2026-12-11T14:05:33+05:30',
  form_name: 'Contact page form',
  page_url: 'https://thestorybuilder.in/contact?utm_source=fb&email=x@y.com',
  event_id: 'abcd1234-ef56-7890-abcd-1234567890ab',
  marketing_cookie_consent: true,
  ...extra,
});

function fakeRes() {
  const r = { statusCode: 200, body: null };
  r.status = (c) => { r.statusCode = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}
let ipN = 0;
const req = (body) => ({ method: 'POST', body, headers: { origin: 'https://thestorybuilder.in', 'x-forwarded-for': '10.0.0.' + (++ipN), 'user-agent': 'test' } });

function withFetch(fn) {
  return async () => {
    const calls = [];
    const orig = globalThis.fetch;
    globalThis.fetch = async (url, opts = {}) => {
      calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
      return { ok: true, status: 200, headers: { get: () => null }, text: async () => '' };
    };
    const env = { ...process.env };
    process.env.GOOGLE_SHEET_WEBHOOK_URL = 'https://script.google.com/macros/s/x/exec';
    process.env.TELEGRAM_BOT_TOKEN = 't';
    process.env.TELEGRAM_CHAT_ID = '1';
    try { await fn(calls); } finally { globalThis.fetch = orig; process.env = env; }
  };
}

test('emails and phones are normalised the way Meta expects', () => {
  assert.equal(normalizeEmail('  Shiva@Example.COM '), 'shiva@example.com');
  assert.equal(normalizeEmail('not-an-email'), '');
  assert.equal(normalizePhone('98765 43210'), '919876543210');
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizePhone('098765 43210'), '919876543210');
  assert.equal(normalizePhone('+1 (415) 555-0100'), '14155550100');
  assert.equal(normalizePhone('12'), '');
  assert.deepEqual(splitName('  Shiva Shankar K. '), { fn: 'shiva', ln: 'k' });
  assert.equal(sha256('shiva@example.com').length, 64);
});

test('page addresses never keep their query string', () => {
  assert.equal(stripQuery('https://thestorybuilder.in/contact?email=a@b.com#x'), 'https://thestorybuilder.in/contact');
  assert.equal(readLeadConsent(consent()).page_url, 'https://thestorybuilder.in/contact');
});

test('the Conversions API lead is hashed and only built with both consents', () => {
  const base = { email: 'Shiva@Example.com', phone: '9876543210', name: 'Shiva Shankar', ip: '1.2.3.4', userAgent: 'UA' };
  const { event } = buildCapiLead({ ...base, consentInfo: readLeadConsent(consent()) });
  assert.equal(event.event_name, 'Lead');
  assert.equal(event.event_id, 'abcd1234-ef56-7890-abcd-1234567890ab');
  assert.deepEqual(event.user_data.em, [sha256('shiva@example.com')]);
  assert.deepEqual(event.user_data.ph, [sha256('919876543210')]);
  assert.deepEqual(event.user_data.fn, [sha256('shiva')]);
  assert.equal(event.event_source_url, 'https://thestorybuilder.in/contact');
  const raw = JSON.stringify(event);
  assert.ok(!raw.includes('Shiva') && !raw.includes('9876543210'), 'no plain personal data');

  assert.equal(buildCapiLead({ ...base, consentInfo: readLeadConsent(consent({ marketing_cookie_consent: false })) }).skip, 'no_marketing_consent');
  assert.equal(buildCapiLead({ ...base, consentInfo: readLeadConsent(consent({ consent: false })) }).skip, 'no_form_consent');
  assert.equal(buildCapiLead({ ...base, email: 'video-lead@thestorybuilder.in', phone: '', consentInfo: readLeadConsent(consent()) }).skip, 'no_contact_details');
});

test('a contact form without the consent box ticked is refused', withFetch(async (calls) => {
  const res = fakeRes();
  await contactHandler(req({ name: 'Shiva', email: 'shiva@example.com', message: 'Need a website' }), res);
  assert.equal(res.statusCode, 400);
  assert.equal(calls.length, 0);
}));

test('a consented lead is stored with its consent record and sent to Meta only with a token', withFetch(async (calls) => {
  const res = fakeRes();
  await contactHandler(req({ name: 'Shiva Shankar', phone: '98765 43210', message: 'Need a website', ...consent() }), res);
  assert.equal(res.statusCode, 200);
  const sheet = calls.find((c) => c.url.includes('script.google.com')).body;
  assert.equal(sheet.consent, true);
  assert.equal(sheet.consent_text_version, 'v1-2026-12');
  assert.equal(sheet.consent_timestamp_ist, '2026-12-11T14:05:33+05:30');
  assert.equal(sheet.page_url, 'https://thestorybuilder.in/contact');
  assert.equal(sheet.form_name, 'Contact page form');
  assert.equal(sheet.email, 'Not provided', 'phone-only leads are accepted');
  assert.ok(!calls.some((c) => c.url.includes('graph.facebook.com')), 'no Conversions API call without META_CAPI_TOKEN');

  process.env.META_CAPI_TOKEN = 'tok';
  const res2 = fakeRes();
  await contactHandler(req({ name: 'Shiva Shankar', phone: '98765 43210', ...consent() }), res2);
  const capi = calls.find((c) => c.url.includes('graph.facebook.com'));
  assert.ok(capi, 'Conversions API called once a token is set');
  assert.equal(capi.body.data[0].event_id, 'abcd1234-ef56-7890-abcd-1234567890ab');
  assert.ok(!JSON.stringify(capi.body).includes('98765'));
}));

test('honeypot submissions are dropped silently', withFetch(async (calls) => {
  const res = fakeRes();
  await contactHandler(req({ name: 'Bot', email: 'b@b.com', honeypot: 'http://spam', ...consent() }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 0);
}));

test('the US quote form also needs consent', withFetch(async (calls) => {
  const res = fakeRes();
  await usQuoteHandler(req({ name: 'Ann Lee', email: 'ann@example.com', phone: '+1 415 555 0100' }), res);
  assert.equal(res.statusCode, 400);
  const ok = fakeRes();
  await usQuoteHandler(req({ name: 'Ann Lee', email: 'ann@example.com', phone: '+1 415 555 0100', ...consent({ form_name: 'US video editing quote form' }) }), ok);
  assert.equal(ok.statusCode, 200);
  assert.equal(calls.find((c) => c.url.includes('script.google.com')).body.consent, true);
}));

const privacyRequestHandler = contactHandler; // requests are routed through /api/contact

test('opt-out and deletion requests go to their own sheet tabs, normalised', withFetch(async (calls) => {
  const res = fakeRes();
  await privacyRequestHandler(req({ type: 'suppression', email: ' Ann@Example.com ', phone: '98765 43210' }), res);
  assert.equal(res.statusCode, 200);
  const row = calls.find((c) => c.url.includes('script.google.com')).body;
  assert.equal(row.sheet, 'suppression_list');
  assert.equal(row.email, 'ann@example.com');
  assert.equal(row.phone, '919876543210');
  assert.ok(row.timestamp && row.source === 'website:/opt-out');

  const del = fakeRes();
  await privacyRequestHandler(req({ type: 'deletion_request', phone: '+91 98765 43210' }), del);
  assert.equal(del.statusCode, 200);
  assert.equal(calls.filter((c) => c.url.includes('script.google.com'))[1].body.sheet, 'deletion_request');

  const empty = fakeRes();
  await privacyRequestHandler(req({ type: 'suppression' }), empty);
  assert.equal(empty.statusCode, 400);
}));

test('the audience cleaner removes suppressed, unconsented, placeholder and duplicate rows', () => {
  const leads = parseCsv([
    'timestamp,name,email,phone,consent,consent_text_version',
    '2026-12-01,Ravi Kumar,ravi@example.com,98480 12345,TRUE,v1-2026-12',
    '2026-12-02,Opted Out,OUT@example.com,,TRUE,v1-2026-12',
    '2026-12-03,Phone Match,other@example.com,+91 99999 88888,TRUE,v1-2026-12',
    '2026-12-04,No Consent,nc@example.com,,,',
    '2026-12-05,"Dup, Ravi",ravi@example.com,,TRUE,v1-2026-12',
    '2026-12-06,Placeholder,video-lead@thestorybuilder.in,,TRUE,v1-2026-12',
    '2026-12-07,Phone Only,,9000000001,TRUE,v1-2026-12',
  ].join('\n'));
  const suppression = parseCsv('email,phone,timestamp,source\nout@example.com,,2026-12-09,website:/opt-out\n,919999988888,2026-12-09,website:/opt-out\n');
  const { rows, stats } = cleanAudience({ leads, suppression });
  assert.deepEqual(rows.map((r) => r.email || r.phone), ['ravi@example.com', '919000000001']);
  assert.equal(rows[0].phone, '919848012345');
  assert.equal(rows[0].fn, 'ravi');
  assert.deepEqual(stats, { total: 7, suppressed: 2, noConsent: 1, noContact: 1, duplicates: 1, kept: 2, consentColumnMissing: false });

  const hashed = cleanAudience({ leads, suppression, hash: true }).rows;
  assert.equal(hashed[0].email, sha256('ravi@example.com'));
});
