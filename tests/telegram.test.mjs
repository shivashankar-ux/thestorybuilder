// Telegram team messages: the month rules, the messages, and connecting people. Telegram and the database are pretend.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { planMonths, reelTarget, isMonthly, monthWork, morningMessage, stepMessages, indiaToday, monthAdd, groupMessage, stepGroupMessage, dayParts } from '../api/_telegram.js';
import { runTelegram, schemas, UserError } from '../api/console-invite.js';

// The console page's own month rules, to check the server agrees with them.
const page = fs.readFileSync(new URL('../public/db/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const part = (from, to) => { const a = page.indexOf(from), b = page.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return page.slice(a, b); };
const pageCode = ['const iso=', 'const fromIso=', 'const addMonths=', 'const isRet='].map(x => part(x, '\n')).join('\n') + '\n' + part('/* Months are written like', '\nconst itemsOf=').replace(/\nconst daysLeft=.*/, '');
const P = new Function('state', 'now', pageCode + '\nreturn {planMonths,reelTarget,isMonthly,fromIso};')({ items: [] }, () => Date.now());
const asPage = c => ({ id: c.id, start: c.start_date ? P.fromIso(c.start_date) : null, end: c.end_date ? P.fromIso(c.end_date) : null, months: c.months, service: c.service, status: c.status, reels: c.reels_per_month ?? null, plan: c.reel_plan || {} });

test('the server works out plan months and monthly reels exactly like the console', () => {
  const cases = [];
  for (const months of [0, 1, 3, 6, 12]) for (const d of [1, 5, 14, 15, 16, 27, 28, 29, 30, 31]) for (const mo of [1, 2, 11, 12]) {
    const day = String(Math.min(d, mo === 2 ? 28 : d)).padStart(2, '0'), start = '2026-' + String(mo).padStart(2, '0') + '-' + day;
    cases.push({ id: 'x', start_date: start, end_date: null, months, service: 'Video content', status: 'Active' });
    cases.push({ id: 'x', start_date: start, end_date: '2027-03-' + day.replace(/^(29|30|31)$/, '28'), months, service: 'Website', status: 'Active', reels_per_month: 6 });
  }
  cases.push({ id: 'x', start_date: '2026-11-05', end_date: '2027-02-05', months: 3, service: 'Video content', status: 'On hold', reel_plan: { '2026-11': 4 } });
  cases.push({ id: 'x', start_date: '2026-11-05', end_date: '2027-02-05', months: 3, service: 'Social media', status: 'Active', reel_plan: { '2026-12': 0, '2027-01': 5 } });
  let checked = 0;
  for (const c of cases) {
    // Plans are compared with the end date the console would save.
    const pc = asPage(c);
    if (!c.end_date && c.months) { const e = new Date(P.planMonths({ ...pc }).length ? 0 : 0); void e; }
    assert.deepEqual(planMonths(c), P.planMonths(pc), JSON.stringify(c));
    for (let m = 0; m < 18; m++) {
      const key = monthAdd('2025-12', m);
      assert.equal(reelTarget(c, key), P.reelTarget(pc, key), key + ' ' + JSON.stringify(c));
      checked++;
    }
    assert.equal(isMonthly(c), P.isMonthly(pc));
  }
  assert.ok(checked > 1500);
});

const C = (id, name, extra = {}) => ({ id, name, status: 'Active', service: 'Video content', months: 1, start_date: '2026-12-05', end_date: '2027-01-05', ...extra });
const R = (client_id, stage, extra = {}) => ({ client_id, stage, month: '2026-12', type: 'Reel', title: 'Reel ' + stage, ...extra });
const DEC10 = new Date('2026-12-10T03:00:00Z').getTime();

test('a month\'s reels: visited, shot, editing and delivered', () => {
  const c = C('c1', 'Icons');
  assert.deepEqual(monthWork(c, [], '2026-12'), { total: 4, visited: false, n: { done: 0, edit: 0, seen: 0, visit: 4 }, step: 'visit' });
  assert.deepEqual(monthWork(c, [R('c1', 'idea'), R('c1', 'shot')], '2026-12'), { total: 4, visited: true, n: { done: 0, edit: 0, seen: 4, visit: 0 }, step: 'seen' });
  assert.deepEqual(monthWork(c, [R('c1', 'editing'), R('c1', 'posted'), R('c1', 'shot'), R('c1', 'script_sent')], '2026-12').n, { done: 1, edit: 1, seen: 2, visit: 0 });
  assert.equal(monthWork(c, ['posted', 'posted', 'posted', 'posted'].map(s => R('c1', s)), '2026-12').step, 'done');
  assert.equal(monthWork(c, [R('c1', 'shot', { type: 'Post' })], '2026-12').visited, false, 'posts are not reels');
  assert.deepEqual(indiaToday(new Date('2026-12-31T19:00:00Z').getTime()), { y: 2027, m: 1, d: 1 }, 'midnight in India');
});

test('morning messages: each job gets its own list, and nothing means no message', () => {
  const data = {
    clients: [C('c1', 'Icons'), C('c2', 'Andromeda'), C('c3', 'Old Gym', { status: 'Completed' }), C('c4', 'Website Co', { months: 0, service: 'Website' })],
    items: [R('c1', 'shot'), R('c1', 'editing'), R('c2', 'idea', { title: 'Gym tour' }), R('c1', 'edit_sent', { sent_at: '2026-12-05T00:00:00Z', title: 'Menu reel' }), R('c3', 'idea')],
  };
  const msg = job => morningMessage({ name: 'Heena Rao', job }, data, DEC10);
  const v = msg('Videographer');
  assert.match(v, /^Good morning, Heena 👋/);
  assert.match(v, /Still to visit in December 2026:\n• Andromeda \(4 reels\) · no date yet/);
  assert.doesNotMatch(v, /Icons|Old Gym|Website|Editing/);
  const e = msg('Editor');
  assert.match(e, /Editing:\n• Icons: 2 shot, waiting to be edited, 2 being edited\n\nOpen/);
  assert.doesNotMatch(e, /to visit/);
  assert.match(msg('Planner'), /Scripts to write:\n• Gym tour \(Andromeda\)$/m);
  assert.doesNotMatch(msg('Planner'), /Old Gym/);
  const m = msg('Manager');
  assert.match(m, /Still to visit/); assert.match(m, /No visit date yet\. Please plan it:\n• Andromeda/); assert.match(m, /Editing/); assert.match(m, /Approvals overdue:\n• Menu reel \(Icons\)/); assert.match(m, /December 2026: 0\/8 reels delivered, 2 being edited\./);
  assert.match(m, /https:\/\/thestorybuilder\.in\/db$/);
  assert.doesNotMatch(m, /₹|\d{10}/, 'no money or phone numbers');
  const done = { clients: [C('c1', 'Icons')], items: ['posted', 'posted', 'posted', 'posted'].map(s => R('c1', s)) };
  for (const job of ['Videographer', 'Editor', 'Planner']) assert.equal(morningMessage({ name: 'A', job }, done, DEC10), null, job);
  // Last month's unfinished editing still shows until it's delivered.
  assert.match(morningMessage({ name: 'A', job: 'Editor' }, { clients: [C('c1', 'Icons', { start_date: '2026-11-05', end_date: '2027-02-05', months: 3 })], items: [R('c1', 'editing', { month: '2026-11' })] }, DEC10), /Icons \(November 2026\): 3 shot, waiting to be edited, 1 being edited/);
});

test('step messages are only sent when the step really happened', () => {
  const c = C('c1', 'Icons');
  assert.deepEqual(stepMessages('visited', c, [R('c1', 'idea')], '2026-12'), []);
  const v = stepMessages('visited', c, [R('c1', 'shot')], '2026-12');
  assert.deepEqual(v.map(x => [x.jobs.join(), x.text]), [['Editor', '🎬 Icons: December 2026 shoot done. 4 reels ready to edit.'], ['Manager,Admin,Other', '📍 Icons: December 2026 shoot done (4 reels).']]);
  assert.deepEqual(stepMessages('delivered', c, [R('c1', 'posted')], '2026-12'), []);
  assert.deepEqual(stepMessages('delivered', c, ['posted', 'posted', 'posted', 'posted'].map(s => R('c1', s)), '2026-12').map(x => x.text), ['✅ Icons: all 4 reels for December 2026 delivered.']);
});

// A pretend database with just what the server uses.
function fakeDb(tables) {
  const from = name => {
    const q = { filters: [], fields: null, cols: '*' };
    const match = r => q.filters.every(f => f(r));
    const api = {
      select: c => { q.cols = c; return api; }, limit: () => api,
      eq: (k, v) => { q.filters.push(r => String(r[k]) === String(v)); return api; },
      not: (k, op, v) => { q.filters.push(r => r[k] != null); return api; },
      update: f => { q.fields = f; return api; },
      then: (ok, bad) => {
        if (q.error) return Promise.resolve({ data: null, error: q.error }).then(ok, bad);
        if (tables.error) return Promise.resolve({ data: null, error: tables.error }).then(ok, bad);
        const rows = (tables[name] || []).filter(match);
        if (q.fields) rows.forEach(r => Object.assign(r, q.fields));
        return Promise.resolve({ data: rows.map(r => ({ ...r })), error: null }).then(ok, bad);
      },
    };
    return api;
  };
  return { from };
}
// A pretend Telegram.
function fakeTelegram({ updates = [], blocked = [], badToken = false, migrate = null } = {}) {
  const sent = [], calls = [];
  const fetchFn = async (url, opts) => {
    const method = url.split('/').pop(), body = JSON.parse(opts.body || '{}');
    calls.push([method, body]);
    assert.ok(url.startsWith('https://api.telegram.org/botTOKEN/'), url);
    const reply = (ok, result, code) => ({ status: ok ? 200 : code, json: async () => (ok ? { ok, result } : { ok, error_code: code }) });
    if (badToken) return reply(false, null, 401);
    if (method === 'getMe') return reply(true, { username: 'Thestorybuilderteam_bot' });
    if (method === 'getUpdates') { const u = body.offset ? [] : updates; return reply(true, u); }
    if (method === 'sendMessage' && migrate && body.chat_id === migrate[0]) return { status: 400, json: async () => ({ ok: false, error_code: 400, parameters: { migrate_to_chat_id: migrate[1] } }) };
    if (method === 'sendMessage') { if (blocked.includes(body.chat_id)) return reply(false, null, 403); sent.push([body.chat_id, body.text, body.parse_mode]); return reply(true, {}); }
    return reply(false, null, 400);
  };
  return { sent, calls, fetchFn };
}
const people = () => [
  { id: 'p1', name: 'Heena Rao', job: 'Editor', telegram_chat_id: null, telegram_code: null, telegram_code_at: null },
  { id: 'p2', name: 'Ravi', job: 'Videographer', telegram_chat_id: '222', telegram_code: null, telegram_code_at: null },
  { id: 'p3', name: 'Umesh', job: 'Manager', telegram_chat_id: '333', telegram_code: null, telegram_code_at: null },
];
const run = (tables, input, tg, now = DEC10) => runTelegram(fakeDb(tables), schemas.parse(input), { token: 'TOKEN', fetchFn: tg.fetchFn, now });

test('connecting: a one-time link, then Start in Telegram links the person', async () => {
  const t = { people: people() }, tg0 = fakeTelegram();
  const { link } = await run(t, { action: 'tg_link', personId: 'p1' }, tg0);
  const code = t.people[0].telegram_code;
  assert.match(code, /^[a-f0-9]{24}$/);
  assert.equal(link, 'https://t.me/Thestorybuilderteam_bot?start=' + code);
  const tg = fakeTelegram({ updates: [
    { update_id: 5, message: { text: '/start ' + code, chat: { id: 111, type: 'private' } } },
    { update_id: 6, message: { text: '/start ' + code, chat: { id: 999, type: 'group' } } },
    { update_id: 7, message: { text: '/start ' + 'a'.repeat(24), chat: { id: 555, type: 'private' } } },
    { update_id: 8, message: { text: 'hello', chat: { id: 666, type: 'private' } } },
  ] });
  assert.deepEqual(await run(t, { action: 'tg_check', personId: 'p1' }, tg), { connected: true });
  assert.deepEqual([t.people[0].telegram_chat_id, t.people[0].telegram_code], ['111', null]);
  assert.equal(tg.sent.length, 1);
  assert.match(tg.sent[0][1], /^Hi Heena! You're connected/);
  assert.ok(tg.calls.some(c => c[0] === 'getUpdates' && c[1].offset === 9), 'read messages are cleared');
  // A second check finds nothing new and stays connected.
  assert.deepEqual(await run(t, { action: 'tg_check', personId: 'p1' }, fakeTelegram()), { connected: true });
});

test('connecting: an old link doesn\'t work, and a person who hasn\'t pressed Start isn\'t connected', async () => {
  const t = { people: people() };
  await run(t, { action: 'tg_link', personId: 'p1' }, fakeTelegram());
  const code = t.people[0].telegram_code;
  const tg = fakeTelegram({ updates: [{ update_id: 1, message: { text: '/start ' + code, chat: { id: 111, type: 'private' } } }] });
  assert.deepEqual(await run(t, { action: 'tg_check', personId: 'p1' }, tg, DEC10 + 8 * 864e5), { connected: false });
  assert.equal(t.people[0].telegram_chat_id, null);
  assert.deepEqual(await run({ people: people() }, { action: 'tg_check', personId: 'p1' }, fakeTelegram()), { connected: false });
});

test('test messages, disconnecting, and a stopped bot', async () => {
  const t = { people: people() }, tg = fakeTelegram();
  assert.deepEqual(await run(t, { action: 'tg_test', personId: 'p2' }, tg), { sent: true });
  assert.deepEqual(tg.sent.map(s => s[0]), ['222']);
  await assert.rejects(run(t, { action: 'tg_test', personId: 'p1' }, tg), /isn't connected yet/);
  await assert.rejects(run(t, { action: 'tg_test', personId: 'p3' }, fakeTelegram({ blocked: ['333'] })), /stopped the bot/);
  assert.equal(t.people[2].telegram_chat_id, null);
  assert.deepEqual(await run(t, { action: 'tg_unlink', personId: 'p2' }, tg), { connected: false });
  assert.equal(t.people[1].telegram_chat_id, null);
  await assert.rejects(run(t, { action: 'tg_test', personId: 'nobody' }, tg), e => e instanceof UserError && e.status === 404);
});

test('step and morning messages go to the right people', async () => {
  const t = { people: people().map(p => ({ ...p, telegram_chat_id: p.telegram_chat_id || '111' })), clients: [C('c1', 'Icons'), C('c2', 'Andromeda')], content_items: [R('c1', 'shot'), R('c2', 'idea')] };
  const tg = fakeTelegram();
  assert.deepEqual(await run(t, { action: 'tg_event', clientId: 'c1', month: '2026-12', kind: 'visited' }, tg), { sent: 2 });
  assert.deepEqual(tg.sent.map(s => s[0]).sort(), ['111', '333'], 'editor and manager, not the videographer');
  const tg2 = fakeTelegram();
  assert.deepEqual(await run(t, { action: 'tg_event', clientId: 'c2', month: '2026-12', kind: 'visited' }, tg2), { sent: 0 }, 'not visited, so nothing is sent');
  assert.deepEqual(await run(t, { action: 'tg_event', clientId: 'c1', month: '2026-12', kind: 'delivered' }, tg2), { sent: 0 });
  const tg3 = fakeTelegram({ blocked: ['222'] });
  assert.deepEqual(await run(t, { action: 'tg_morning' }, tg3), { people: 3, sent: 2 });
  assert.equal(t.people[1].telegram_chat_id, null, 'a person who stopped the bot is disconnected');
  assert.ok(tg3.sent.every(([, text]) => text.startsWith('Good morning')));
});

test('clear messages when Telegram or the database isn\'t set up', async () => {
  await assert.rejects(runTelegram(fakeDb({ people: people() }), { action: 'tg_morning' }, { token: '' }), e => e.status === 503 && /TELEGRAM_BOT_TOKEN/.test(e.message));
  await assert.rejects(run({ people: people() }, { action: 'tg_link', personId: 'p1' }, fakeTelegram({ badToken: true })), e => e.status === 503 && /didn't accept the bot token/.test(e.message));
  await assert.rejects(run({ error: { code: '42703' } }, { action: 'tg_link', personId: 'p1' }, fakeTelegram()), e => e.status === 503 && /console-telegram\.sql/.test(e.message));
  await assert.rejects(run({ error: { code: '42703' } }, { action: 'tg_morning' }, fakeTelegram()), e => e.status === 503 && /console-telegram\.sql/.test(e.message));
  for (const bad of [{ action: 'tg_event', clientId: 'c1', month: '2026-13', kind: 'visited' }, { action: 'tg_event', clientId: 'c1', month: '2026-12', kind: 'shout' }, { action: 'tg_link', personId: '' }])
    assert.ok(!schemas.safeParse(bad).success, JSON.stringify(bad));
});

test('opening Connect again keeps the same link, so a Start already sent still matches', async () => {
  const t = { people: people() };
  const first = (await run(t, { action: 'tg_link', personId: 'p1' }, fakeTelegram())).link;
  const again = (await run(t, { action: 'tg_link', personId: 'p1' }, fakeTelegram(), DEC10 + 2 * 864e5)).link;
  assert.equal(again, first);
  const later = (await run(t, { action: 'tg_link', personId: 'p1' }, fakeTelegram(), DEC10 + 7 * 864e5)).link;
  assert.notEqual(later, first, 'an old link is replaced');
  const code = later.split('start=')[1];
  const tg = fakeTelegram({ updates: [{ update_id: 1, message: { text: '/start ' + code, chat: { id: 444, type: 'private' } } }] });
  assert.deepEqual(await run(t, { action: 'tg_check', personId: 'p1' }, tg, DEC10 + 7 * 864e5), { connected: true });
});

const withVisit = (c, date) => ({ ...c, visit_dates: { '2026-12': date } });
test('reminders from visit dates: today, tomorrow evening, missed, and no date yet', () => {
  const data = { people: [{ name: 'Ravi', job: 'Videographer' }], items: [], clients: [withVisit(C('c1', 'Icons'), '2026-12-10'), withVisit(C('c2', 'Vision'), '2026-12-11'), withVisit(C('c3', 'Andromeda'), '2026-12-08'), C('c4', 'Beta')] };
  const v = morningMessage({ name: 'Ravi', job: 'Videographer' }, data, DEC10);
  assert.match(v, /🎥 Today's shoots:\n• Icons \(4 reels\)/);
  assert.match(v, /Still to visit in December 2026:\n• Vision \(4 reels\) · 11 Dec\n• Andromeda \(4 reels\) · missed, planned 8 Dec\n• Beta \(4 reels\) · no date yet/);
  const m = morningMessage({ name: 'Heena', job: 'Manager' }, data, DEC10);
  assert.match(m, /No visit date yet\. Please plan it and tell Ravi:\n• Beta/);
  assert.match(m, /Missed visits \(date passed, not marked Visited\):\n• Andromeda · planned 8 Dec/);
  assert.doesNotMatch(morningMessage({ name: 'E', job: 'Editor' }, data, DEC10) || '', /visit|shoot/i);
  // Evening: only tomorrow's shoots, for the people who shoot.
  assert.equal(morningMessage({ name: 'Ravi', job: 'Videographer' }, data, DEC10, 'evening'), 'Day wrap-up, Ravi 🌙\n\n🌙 Tomorrow\'s shoots:\n• Vision (4 reels)\n\nOpen the console: https://thestorybuilder.in/db');
  assert.equal(morningMessage({ name: 'E', job: 'Editor' }, data, DEC10, 'evening'), null);
  // A visited month needs no reminder, even with a date.
  const visited = { ...data, items: [R('c1', 'shot')] };
  assert.doesNotMatch(morningMessage({ name: 'Ravi', job: 'Videographer' }, visited, DEC10), /Today's shoots|Icons/);
});

test('the team group: each person is mentioned, and names are shown safely', () => {
  const data = { items: [], clients: [withVisit(C('c1', 'Icons <Gym> & Co'), '2026-12-10')], people: [
    { name: 'Ravi', job: 'Videographer', telegram_chat_id: '222' }, { name: 'Heena <b>', job: 'Manager', telegram_chat_id: null }, { name: 'Editor', job: 'Editor', telegram_chat_id: '333' }] };
  const g = groupMessage(data, DEC10);
  assert.match(g, /^Good morning, team 👋\n\n<a href="tg:\/\/user\?id=222">Ravi<\/a>\n🎥 Today's shoots:\n• Icons &lt;Gym&gt; &amp; Co \(4 reels\)/);
  assert.match(g, /<b>Heena &lt;b&gt;<\/b>\n/, 'an unconnected person is shown in bold');
  assert.doesNotMatch(g, /id=333/, 'the editor has nothing today, so is not mentioned');
  assert.doesNotMatch(g, /<Gym>|<b>Heena <b>/);
  assert.equal(groupMessage({ ...data, clients: [] }, DEC10), null);
  const step = stepGroupMessage('visited', C('c1', 'Icons'), [R('c1', 'shot')], '2026-12', data.people);
  assert.equal(step, '🎬 Icons: December 2026 shoot done. 4 reels ready to edit. <a href="tg://user?id=333">Editor</a>');
  assert.equal(stepGroupMessage('visited', C('c1', 'Icons'), [R('c1', 'idea')], '2026-12', data.people), null);
  assert.deepEqual(dayParts({ job: 'Videographer' }, { ...data, people: undefined }, DEC10).length, 1);
});

const agency = (extra = {}) => [{ id: 1, telegram_group_id: null, telegram_group_title: null, telegram_group_code: null, telegram_group_code_at: null, ...extra }];
test('connecting the team group, posting there instead of private chats, and a moved group', async () => {
  const t = { people: people().map(p => ({ ...p, telegram_chat_id: p.telegram_chat_id || '111' })), agency_profile: agency(), clients: [withVisit(C('c1', 'Icons'), '2026-12-10')], content_items: [] };
  assert.deepEqual(await run(t, { action: 'tg_group_status' }, fakeTelegram()), { connected: false, title: '' });
  const { link } = await run(t, { action: 'tg_group_link' }, fakeTelegram());
  const code = t.agency_profile[0].telegram_group_code;
  assert.equal(link, 'https://t.me/Thestorybuilderteam_bot?startgroup=' + code);
  assert.equal((await run(t, { action: 'tg_group_link' }, fakeTelegram())).link, link, 'the same link when opened again');
  const tg = fakeTelegram({ updates: [{ update_id: 3, message: { text: '/start@Thestorybuilderteam_bot ' + code, chat: { id: -100555, type: 'supergroup', title: 'Story Builder Team' } } }] });
  assert.deepEqual(await run(t, { action: 'tg_group_check' }, tg), { connected: true, title: 'Story Builder Team' });
  assert.equal(t.agency_profile[0].telegram_group_code, null);
  assert.match(tg.sent[0][1], /^Hi team 👋/);
  // Morning messages and step news now go to the group only, as one message.
  const tg2 = fakeTelegram();
  assert.deepEqual(await run(t, { action: 'tg_morning' }, tg2), { group: true, sent: 1 });
  assert.deepEqual(tg2.sent.map(s => [s[0], s[2]]), [['-100555', 'HTML']]);
  assert.match(tg2.sent[0][1], /<a href="tg:\/\/user\?id=222">Ravi<\/a>\n🎥 Today's shoots:\n• Icons/);
  const tg3 = fakeTelegram();
  t.content_items.push(R('c1', 'shot'));
  assert.deepEqual(await run(t, { action: 'tg_event', clientId: 'c1', month: '2026-12', kind: 'visited' }, tg3), { group: true, sent: 1 });
  assert.match(tg3.sent[0][1], /shoot done\. 4 reels ready to edit\. <a href="tg:\/\/user\?id=111">Heena Rao<\/a>/);
  // Telegram moved the group to a new id: the new one is saved and used.
  const tg4 = fakeTelegram({ migrate: ['-100555', -100777] });
  assert.deepEqual(await run(t, { action: 'tg_group_test' }, tg4), { sent: true });
  assert.deepEqual([t.agency_profile[0].telegram_group_id, tg4.sent[0][0]], ['-100777', '-100777']);
  // Removed from the group: disconnected, with a clear message.
  await assert.rejects(run(t, { action: 'tg_group_test' }, fakeTelegram({ blocked: ['-100777'] })), /removed from the group/);
  assert.equal(t.agency_profile[0].telegram_group_id, null);
  assert.deepEqual(await run(t, { action: 'tg_group_unlink' }, fakeTelegram()), { connected: false, title: '' });
});

test('group links: an old or wrong code doesn\'t connect, and a person\'s link can\'t connect the group', async () => {
  const t = { people: people(), agency_profile: agency({ telegram_group_code: 'b'.repeat(24), telegram_group_code_at: new Date(DEC10 - 8 * 864e5).toISOString() }) };
  const tg = fakeTelegram({ updates: [{ update_id: 1, message: { text: '/start ' + 'b'.repeat(24), chat: { id: -1, type: 'group', title: 'Old' } } }] });
  assert.deepEqual(await run(t, { action: 'tg_group_check' }, tg), { connected: false, title: '' });
  await run(t, { action: 'tg_link', personId: 'p1' }, fakeTelegram());
  const personCode = t.people[0].telegram_code;
  const tg2 = fakeTelegram({ updates: [{ update_id: 2, message: { text: '/start ' + personCode, chat: { id: -2, type: 'group', title: 'Sneaky' } } }] });
  assert.deepEqual(await run(t, { action: 'tg_group_check' }, tg2), { connected: false, title: '' });
  assert.equal(t.people[0].telegram_chat_id, null, 'a group can\'t take a person\'s link');
  await assert.rejects(run({ people: people(), error: { code: '42703' } }, { action: 'tg_group_status' }, fakeTelegram()), /console-telegram-2\.sql/);
});
