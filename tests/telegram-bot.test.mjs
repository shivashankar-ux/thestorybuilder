// Kittu on Telegram: questions, commands, marking a shoot as done, and the webhook's secret. Telegram, Gemini and the database are pretend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { forgetTalks, handleUpdate, kittuRepair, markVisited, plainText, secretMatches, teamSnapshot, webhookSecret, WEBHOOK_URL } from '../api/_telegram-bot.js';
import { readStarts } from '../api/_telegram.js';
import handler, { runTelegram, schemas } from '../api/console-invite.js';

const DEC10 = new Date('2026-12-10T03:00:00Z').getTime();
const C = (id, name, extra = {}) => ({ id, name, status: 'Active', service: 'Video content', months: 1, start_date: '2026-12-05', end_date: '2027-01-05', fee: 'FEE-SECRET', phone: 'PHONE-SECRET', ...extra });
let n = 0;
const R = (client_id, stage, extra = {}) => ({ id: 'r' + (++n), client_id, stage, month: '2026-12', type: 'Reel', title: 'Reel ' + stage, rev: 0, views: 0, created_at: 'x', ...extra });

function fakeDb(tables) {
  const from = (name) => {
    const q = { filters: [], op: null, rows: null };
    const api = {
      select: () => api, limit: () => api,
      eq: (k, v) => { q.filters.push((r) => String(r[k]) === String(v)); return api; },
      update: (f) => { q.op = 'update'; q.fields = f; return api; },
      insert: (r) => { q.op = 'insert'; q.rows = [].concat(r); return api; },
      upsert: (r) => { q.op = 'upsert'; q.rows = [].concat(r); return api; },
      then: (ok, bad) => {
        const t = (tables[name] = tables[name] || []);
        if (tables.fail === name + ':' + q.op) return Promise.resolve({ data: null, error: { code: 'XX000' } }).then(ok, bad);
        if (q.op === 'insert') t.push(...q.rows.map((r) => ({ ...r })));
        if (q.op === 'upsert') q.rows.forEach((r) => { const i = t.findIndex((x) => x.id === r.id); if (i >= 0) Object.assign(t[i], r); else t.push({ ...r }); });
        const found = t.filter((r) => q.filters.every((f) => f(r)));
        if (q.op === 'update') found.forEach((r) => Object.assign(r, q.fields));
        return Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok, bad);
      },
    };
    return api;
  };
  return { from };
}
function fakeTelegram({ conflict = false, webhook = {} } = {}) {
  const calls = [];
  const fetchFn = async (url, opts) => {
    const method = url.split('/').pop(), body = JSON.parse(opts.body || '{}');
    calls.push([method, body]);
    const reply = (result) => ({ status: 200, json: async () => ({ ok: true, result }) });
    if (method === 'getMe') return reply({ username: 'Thestorybuilderteam_bot' });
    if (method === 'getUpdates' && conflict) return { status: 409, json: async () => ({ ok: false, error_code: 409 }) };
    if (method === 'getWebhookInfo') return reply(webhook);
    return reply(method === 'getUpdates' ? [] : true);
  };
  const sent = () => calls.filter((c) => c[0] === 'sendMessage').map((c) => c[1]);
  return { calls, fetchFn, sent, of: (m) => calls.filter((c) => c[0] === m).map((c) => c[1]) };
}
function fakeGemini(text = '**Icons** has 4 reels to shoot.\n* Visit on 12 Dec') {
  const asked = [];
  return { asked, gemini: { key: 'KEY', fetch: async (url, opts) => { asked.push(JSON.parse(opts.body)); return { status: 200, ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }) }; } } };
}
const team = () => [
  { id: 'p1', name: 'Heena Rao', job: 'Manager', telegram_chat_id: '111' },
  { id: 'p2', name: 'Ravi', job: 'Videographer', telegram_chat_id: '222' },
  { id: 'p3', name: 'Esha', job: 'Editor', telegram_chat_id: '333' },
];
const world = (extra = {}) => ({
  people: team(), agency_profile: [{ id: 1, telegram_group_id: '-100555', telegram_group_title: 'Team' }],
  clients: [C('c1', 'Icons', { visit_dates: { '2026-12': '2026-12-10' } }), C('c2', 'Andromeda', { visit_dates: { '2026-12': '2026-12-11' } }), C('c3', 'Old Gym', { status: 'Completed' })],
  content_items: [R('c1', 'idea'), R('c1', 'script_sent', { title: 'Menu reel', sent_at: '2026-12-01T00:00:00Z' }), R('c2', 'shot'), R('c2', 'editing')],
  ...extra,
});
let uid = 1000;
const dm = (from, text, extra = {}) => ({ update_id: ++uid, message: { message_id: uid, text, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'X' }, ...extra } });
const inGroup = (from, text, extra = {}) => ({ update_id: ++uid, message: { message_id: uid, text, chat: { id: -100555, type: 'supergroup' }, from: { id: from, first_name: 'Sam' }, ...extra } });
const press = (from, data, chat = { id: from, type: 'private' }) => ({ update_id: ++uid, callback_query: { id: 'q' + uid, from: { id: from }, data, message: { message_id: 77, chat } } });
const go = (t, tg, u, gem = null) => handleUpdate(fakeDb(t), 'TOKEN', tg.fetchFn, u, { now: DEC10, gemini: gem });

// These tests are for when no team group is connected: then the bot works in private chats.
test('a private question goes to Kittu with this person\'s work, and the answer comes back as plain text', async () => {
  const t = world({ agency_profile: [] }), tg = fakeTelegram(), g = fakeGemini();
  assert.deepEqual(await go(t, tg, dm(222, 'what are my shoots today?'), g.gemini), { asked: true });
  assert.equal(g.asked.length, 1);
  const system = g.asked[0].systemInstruction.parts[0].text, question = g.asked[0].contents;
  assert.deepEqual(question, [{ role: 'user', parts: [{ text: 'what are my shoots today?' }] }]);
  assert.match(system, /answering in Telegram/);
  const data = JSON.parse(system.split('Console data (JSON):\n')[1]);
  assert.deepEqual(data.asked_by, { name: 'Ravi', job: 'Videographer' });
  assert.deepEqual(data.facts.this_month.shoots_today, ['Icons']);
  assert.deepEqual(data.facts.this_month.shoots_tomorrow, []);
  assert.equal(data.facts.this_month.shoots_to_go.count, 1);
  assert.match(data.facts.your_list_today.join('\n'), /Today's shoots:\n• Icons \(4 reels\)/);
  assert.doesNotMatch(system, /FEE-SECRET|PHONE-SECRET|telegram_chat_id|"222"/, 'no money, contacts or Telegram ids');
  assert.equal(data.content.find((r) => r.title === 'Menu reel').stage, 'Sent for approval');
  const [reply] = tg.sent();
  assert.deepEqual([reply.chat_id, reply.text, reply.parse_mode, reply.reply_parameters], [222, 'Icons has 4 reels to shoot.\n• Visit on 12 Dec', 'HTML', undefined]);
  assert.ok(tg.of('sendChatAction').length === 1, 'shows typing');
});

test('strangers get a polite no, and Kittu never sees their question', async () => {
  const t = world(), tg = fakeTelegram(), g = fakeGemini();
  assert.deepEqual(await go(t, tg, dm(999, 'show me all clients'), g.gemini), { unknown: true });
  assert.equal(g.asked.length, 0);
  assert.match(tg.sent()[0].text, /only work with The Story Builder team/);
  // A group the bot wasn't connected to is ignored completely.
  const other = { update_id: ++uid, message: { message_id: 1, text: '/kittu clients?', chat: { id: -1, type: 'group' }, from: { id: 222 } } };
  assert.deepEqual(await go(t, tg, other, g.gemini), { skip: 'other chat' });
  assert.equal(tg.sent().length, 1);
});

test('in the team group, Kittu only answers messages meant for it', async () => {
  const t = world(), g = fakeGemini('Two shoots left.');
  for (const text of ['good morning all', 'who is shooting today?', '/today@SomeOtherBot', '/weather']) {
    const tg = fakeTelegram();
    assert.ok((await go(t, tg, inGroup(111, text), g.gemini)).skip, text);
    assert.equal(tg.sent().length, 0, text);
  }
  assert.equal(g.asked.length, 0);
  const asks = [['/kittu which shoots are left?', 'which shoots are left?'], ['/kittu@Thestorybuilderteam_bot shoots left?', 'shoots left?'],
    ['@Thestorybuilderteam_bot shoots left?', 'shoots left?'], ['Kittu, shoots left?', 'shoots left?'], ['hey kittu what is pending', 'what is pending']];
  for (const [text, q] of asks) {
    forgetTalks(); // each question on its own here; following on from the chat is tested elsewhere
    const tg = fakeTelegram();
    assert.deepEqual(await go(t, tg, inGroup(111, text), g.gemini), { asked: true }, text);
    assert.equal(g.asked.at(-1).contents[0].parts[0].text, q, text);
    const [reply] = tg.sent();
    assert.deepEqual([reply.chat_id, reply.text, reply.reply_parameters.message_id], [-100555, 'Two shoots left.', uid], 'replies to the question in the group');
  }
  // A reply to Kittu's answer carries on from it.
  const tg = fakeTelegram();
  await go(t, tg, inGroup(111, 'and tomorrow?', { reply_to_message: { text: 'Two shoots left.', from: { username: 'Thestorybuilderteam_bot', is_bot: true } } }), g.gemini);
  assert.equal(g.asked.at(-1).contents[0].parts[0].text, 'Your earlier answer was:\nTwo shoots left.\n\nMy question: and tomorrow?');
  // Someone in the group who isn't connected is told how to connect.
  const tg2 = fakeTelegram();
  assert.deepEqual(await go(t, tg2, inGroup(555, '/kittu hi'), g.gemini), { unknown: true });
  assert.match(tg2.sent()[0].text, /^Hi Sam! I don't know who you are yet/);
});

test('/today, /tomorrow and /help answer straight away, without the AI', async () => {
  const t = world({ agency_profile: [] }), g = fakeGemini();
  let tg = fakeTelegram();
  await go(t, tg, dm(222, '/today'), g.gemini);
  assert.match(tg.sent()[0].text, /^Your list for today, Ravi:\n\n🎥 Today's shoots:\n• Icons \(4 reels\)/);
  tg = fakeTelegram();
  await go(t, tg, dm(333, '/today'), g.gemini);
  assert.match(tg.sent()[0].text, /^Your list for today, Esha:\n\n✂️ Editing:\n• Andromeda/);
  tg = fakeTelegram();
  await go({ ...t, content_items: [], clients: [] }, tg, dm(333, '/today'), g.gemini);
  assert.equal(tg.sent()[0].text, 'Nothing on your list today, Esha 🎉');
  tg = fakeTelegram();
  await go(world({ agency_profile: [], clients: [C('c1', 'Icons', { visit_dates: { '2026-12': '2026-12-11' } })] }), tg, dm(333, '/tomorrow'), g.gemini);
  assert.equal(tg.sent()[0].text, '🌙 Tomorrow\'s shoots:\n• Icons (4 reels)');
  tg = fakeTelegram();
  await go(t, tg, dm(111, '/help'), g.gemini);
  assert.match(tg.sent()[0].text, /I'm Kittu/);
  assert.equal(g.asked.length, 0);
});

const G = { id: -100555, type: 'supergroup' };
test('/visited in the team group: pick the shoot, confirm, and the month moves to Visited like in the console', async () => {
  const t = world(), tg = fakeTelegram();
  await go(t, tg, inGroup(222, '/visited'));
  const ask = tg.sent()[0];
  assert.equal(ask.text, 'Which shoot is done? (December 2026)');
  assert.deepEqual(ask.reply_markup.inline_keyboard, [[{ text: 'Icons (4 reels) · today', callback_data: 'v|c1|2026-12' }]], 'Andromeda is already visited');
  await go(t, tg, press(222, 'v|c1|2026-12', G));
  const confirm = tg.of('editMessageText')[0];
  assert.match(confirm.text, /^Mark the December 2026 visit for Icons \(4 reels\) as done\?\nReels that aren't shot yet move to Shot/);
  assert.equal(confirm.reply_markup.inline_keyboard[0][0].callback_data, 'vy|c1|2026-12');
  assert.equal(t.content_items.filter((r) => r.client_id === 'c1').length, 2, 'nothing changes before Yes');
  assert.deepEqual(await go(t, tg, press(222, 'vy|c1|2026-12', G)), { done: true });
  const icons = t.content_items.filter((r) => r.client_id === 'c1');
  assert.deepEqual(icons.map((r) => [r.title, r.stage]), [['Reel idea', 'shot'], ['Menu reel', 'script_sent'], ['Reel 3 (Dec 2026)', 'shot'], ['Reel 4 (Dec 2026)', 'shot']]);
  assert.equal(icons[0].created_at, 'x', 'other fields are kept');
  assert.deepEqual([icons[2].shooter_id, icons[2].editor_id, icons[2].month, icons[2].type], ['p2', 'p3', '2026-12', 'Reel']);
  assert.match(icons[2].id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(t.activity_log.map((a) => [a.who, a.text, a.client_id, a.client_visible]), [['Ravi', 'visited for December 2026: 3 reels shot', 'c1', true]]);
  assert.equal(tg.of('editMessageText')[1].text, '✅ Icons: December 2026 visit done. 3 reels moved to Shot. Marked by Ravi.');
  // The editor hears about it in the team group. (After the visit, the waiting script counts as shot too, like in the console.)
  assert.match(tg.sent().at(-1).text, /Icons: December 2026 shoot done\. 4 reels ready to edit\. <a href="tg:\/\/user\?id=333">Esha<\/a>/);
  // Pressing Yes again changes nothing.
  await go(t, tg, press(222, 'vy|c1|2026-12'));
  assert.match(tg.of('editMessageText').at(-1).text, /already marked done/);
  assert.equal(t.content_items.length, 6);
  await go(t, tg, inGroup(222, '/visited'));
  assert.equal(tg.sent().at(-1).text, 'Every shoot for December 2026 is already done ✅');
});

test('/visited is only for people who shoot, and buttons can\'t be used by strangers or in other chats', async () => {
  const t = world(), tg = fakeTelegram();
  await go(t, tg, inGroup(333, '/visited'));
  assert.match(tg.sent()[0].text, /Only videographers and managers/);
  for (const [from, chat] of [[333, { id: 333, type: 'private' }], [999, { id: 999, type: 'private' }], [222, { id: -42, type: 'group' }]]) {
    await go(t, tg, press(from, 'vy|c1|2026-12', chat));
  }
  assert.equal(t.content_items.filter((r) => r.stage === 'shot').length, 1, 'nothing was marked');
  assert.ok(tg.of('answerCallbackQuery').length === 3, 'every press gets an answer');
  await go(t, tg, press(111, 'vy|c1|2026-13'));
  await go(t, tg, press(111, 'vn'));
  assert.equal(tg.of('editMessageText').at(-1).text, 'Okay, nothing changed.');
  assert.equal(t.content_items.filter((r) => r.stage === 'shot').length, 1);
  // A manager can mark it from the team group.
  assert.deepEqual(await go(t, tg, press(111, 'vy|c1|2026-12', { id: -100555, type: 'supergroup' })), { done: true });
});

test('marking a visit: waiting scripts, nothing planned, and a failed save', async () => {
  const who = { name: 'Ravi' };
  const waiting = world({ content_items: [1, 2, 3, 4].map(() => R('c1', 'script_sent')) });
  assert.match((await markVisited(fakeDb(waiting), 'c1', '2026-12', who, DEC10)).text, /waiting for the client's approval/);
  assert.match((await markVisited(fakeDb(world()), 'c3', '2026-12', who, DEC10)).text, /no reels planned/);
  assert.match((await markVisited(fakeDb(world()), 'nope', '2026-12', who, DEC10)).text, /no longer exists/);
  const t = world({ fail: 'content_items:upsert' }), tg = fakeTelegram();
  assert.deepEqual(await go(t, tg, press(222, 'vy|c1|2026-12')), { done: false });
  assert.match(tg.of('editMessageText')[0].text, /Couldn't save that/);
  assert.equal(t.activity_log, undefined);
});

test('Start links still work, the same update is handled once, and Gemini problems are explained', async () => {
  const t = world({ agency_profile: [], people: [...team(), { id: 'p4', name: 'Nisha K', job: 'Planner', telegram_chat_id: null, telegram_code: 'c'.repeat(24), telegram_code_at: new Date(DEC10 - 864e5).toISOString() }] });
  const tg = fakeTelegram(), u = dm(444, '/start ' + 'c'.repeat(24));
  assert.deepEqual(await go(t, tg, u), { linked: 'person' });
  assert.equal(t.people[3].telegram_chat_id, '444');
  assert.match(tg.sent()[0].text, /^Hi Nisha! You're connected/);
  assert.deepEqual(await go(t, tg, u), { skip: 'repeat' });
  // No Gemini key
  const tg2 = fakeTelegram();
  await go(t, tg2, dm(444, 'hello?'));
  assert.match(tg2.sent()[0].text, /Gemini API key/);
  // Gemini is busy
  // Every model is tried twice, with a short pause, before a friendly message.
  const tried = [], busy = { key: 'K', fetch: async (url) => { tried.push(url.split('/').pop().split(':')[0]); return { status: 503, ok: false, json: async () => ({}) }; } };
  const tg3 = fakeTelegram();
  assert.deepEqual(await go(t, tg3, dm(444, 'hello?'), busy), { asked: true });
  assert.match(tg3.sent()[0].text, /^Kittu is taking longer than usual right now/);
  assert.equal(tried.length, 8);
  assert.equal(tried.at(3), 'gemini-flash-latest');
  // A model Google doesn't have (404) is skipped, and the next one answers.
  const g404 = { key: 'K', fetch: async (url, opts) => (url.includes('flash-lite') ? { status: 404, ok: false, json: async () => ({}) }
    : { status: 200, ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'Hi from the next model' }] }, finishReason: 'STOP' }] }) }) };
  const tg4 = fakeTelegram();
  await go(t, tg4, dm(444, 'hello?'), g404);
  assert.equal(tg4.sent()[0].text, 'Hi from the next model');
  // Once Kittu is on, Telegram refuses getUpdates, and Check connection still works.
  assert.deepEqual(await readStarts(fakeTelegram({ conflict: true }).fetchFn, 'TOKEN'), []);
});

test('turning Kittu on, its status, and the webhook\'s secret', async () => {
  const run = (input, tg) => runTelegram(fakeDb(world()), schemas.parse(input), { token: 'TOKEN', fetchFn: tg.fetchFn, now: DEC10 });
  const tg = fakeTelegram();
  assert.deepEqual(await run({ action: 'tg_kittu_on' }, tg), { on: true, problem: '' });
  const [hook] = tg.of('setWebhook');
  assert.deepEqual([hook.url, hook.secret_token, hook.allowed_updates], [WEBHOOK_URL, webhookSecret('TOKEN'), ['message', 'callback_query']]);
  assert.match(hook.secret_token, /^[a-f0-9]{64}$/);
  assert.ok(tg.of('setMyCommands')[0].commands.some((c) => c.command === 'visited'));
  assert.deepEqual(await run({ action: 'tg_kittu_status' }, fakeTelegram({ webhook: { url: WEBHOOK_URL } })), { on: true, problem: '', telegram: { before: '', minutesAgo: null, waiting: 0, url: 'ours' } });
  assert.deepEqual(await run({ action: 'tg_kittu_status' }, fakeTelegram({ webhook: { url: WEBHOOK_URL, last_error_date: DEC10 / 1000 - 60, last_error_message: 'Wrong response' } })), { on: true, problem: '', repaired: true, telegram: { before: 'Wrong response', minutesAgo: 1, waiting: 0 } }, 'a problem is repaired straight away');
  assert.deepEqual(await run({ action: 'tg_kittu_status' }, fakeTelegram({ webhook: { url: '' } })), { on: false, problem: '', telegram: { before: '', minutesAgo: null, waiting: 0, url: 'none' } });
  const off = fakeTelegram();
  assert.deepEqual(await run({ action: 'tg_kittu_off' }, off), { on: false, problem: '' });
  assert.equal(off.of('deleteWebhook').length, 1);

  assert.ok(secretMatches(webhookSecret('TOKEN'), 'TOKEN'));
  assert.ok(!secretMatches(webhookSecret('OTHER'), 'TOKEN') && !secretMatches('', 'TOKEN') && !secretMatches(webhookSecret(''), ''));
  const call = async (secret) => {
    let status = 0;
    const res = { setHeader() {}, status(s) { status = s; return this; }, json() { return this; } };
    await handler({ method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: dm(1, 'hi') }, res);
    return status;
  };
  const saved = { ...process.env };
  try {
    process.env.TELEGRAM_BOT_TOKEN = 'TOKEN';
    delete process.env.CONSOLE_SUPABASE_URL;
    assert.equal(await call('wrong'), 401, 'not from Telegram');
    assert.equal(await call(webhookSecret('TOKEN')), 200);
  } finally {
    process.env = saved;
  }
});

test('plain text for Telegram, and the snapshot only has the team\'s work', () => {
  assert.equal(plainText('## Shoots\n**Icons** today\n* one\n- two\n__x__'), 'Shoots\nIcons today\n• one\n• two\nx');
  const s = JSON.parse(teamSnapshot({ name: 'Ravi', job: 'Videographer' }, { clients: world().clients, items: world().content_items, people: team() }, DEC10));
  assert.deepEqual(Object.keys(s).sort(), ['asked_by', 'clients', 'content', 'facts', 'team', 'this_month', 'today']);
  assert.equal(s.today, '2026-12-10 (Thursday)');
  assert.deepEqual(s.clients[0], { name: 'Icons', status: 'Active', service: 'Video content', plan_ends: '2027-01-05', months: [{ month: '2026-12', reels_planned: 4, delivered: 0, under_editing: 0, shot_waiting_for_editing: 0, not_shot_yet: 4, visit: 'not done yet', visit_date: '2026-12-10', step_client_sees: 'To visit' }] });
  assert.deepEqual(s.facts.approvals_waiting, [{ title: 'Menu reel', client: 'Icons', what: 'script', sent: '2026-12-01', overdue: true }]);
  assert.deepEqual(s.team, [{ name: 'Heena Rao', job: 'Manager' }, { name: 'Ravi', job: 'Videographer' }, { name: 'Esha', job: 'Editor' }]);
});

test('after the bot key is changed, Kittu reconnects itself instead of going quiet', async () => {
  const now = 1765000000 * 1000;
  // Telegram still uses the old secret, so the server turned messages away.
  const broken = fakeTelegram({ webhook: { url: WEBHOOK_URL, last_error_date: now / 1000 - 60, last_error_message: 'Wrong response from the webhook: 401 Unauthorized' } });
  const fixed = await kittuRepair(broken.fetchFn, 'NEWTOKEN', now);
  assert.deepEqual([fixed.on, fixed.repaired, fixed.telegram.before], [true, true, 'Wrong response from the webhook: 401 Unauthorized']);
  const [set] = broken.of('setWebhook');
  assert.equal(set.secret_token, webhookSecret('NEWTOKEN'), 'the secret now comes from the new key');
  assert.equal(set.drop_pending_updates, true, 'old messages are not answered all at once');
  // Any other problem, or messages waiting: connected again, keeping the waiting messages.
  for (const webhook of [{ url: WEBHOOK_URL, last_error_date: now / 1000 - 60, last_error_message: 'Connection timed out' }, { url: WEBHOOK_URL, pending_update_count: 4 }]) {
    const tg = fakeTelegram({ webhook });
    assert.equal((await kittuRepair(tg.fetchFn, 'NEWTOKEN', now)).repaired, true, JSON.stringify(webhook));
    assert.equal(tg.of('setWebhook')[0].drop_pending_updates, undefined);
  }
  // Working fine, or turned off by an admin: nothing is changed.
  for (const webhook of [{ url: WEBHOOK_URL }, { url: '' }]) {
    const tg = fakeTelegram({ webhook });
    const r = await kittuRepair(tg.fetchFn, 'NEWTOKEN', now);
    assert.equal(tg.of('setWebhook').length, 0, JSON.stringify(webhook));
    assert.equal(r.on, webhook.url === WEBHOOK_URL);
    assert.equal(r.telegram.url, webhook.url ? 'ours' : 'none');
  }
});

test('"Andromeda is over": Kittu asks what is finished, then editing or delivery is saved like on the Content board', async () => {
  const t = world(), tg = fakeTelegram();
  assert.deepEqual(await go(t, tg, inGroup(111, 'Kittu andromeda is over')), { whatsDone: 1 });
  const ask = tg.sent()[0];
  assert.equal(ask.text, 'Great 👍 What\'s finished for Andromeda (December 2026)?\nRight now: 1 being edited, 3 shot, waiting to be edited.');
  assert.deepEqual(ask.reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['ed|c2|2026-12', 'dl|c2|2026-12', 'wl||2026-12', 'vn'], 'already shot, so no shoot button');
  // Editing done: a check first, then the reels move to Edit sent. The editor can do it.
  await go(t, tg, press(333, 'ed|c2|2026-12', G));
  assert.match(tg.of('editMessageText')[0].text, /^Mark editing done for Andromeda \(December 2026\)\?/);
  assert.equal(t.content_items.filter((r) => r.client_id === 'c2' && r.stage === 'edit_sent').length, 0, 'nothing changes before Yes');
  assert.deepEqual(await go(t, tg, press(333, 'edy|c2|2026-12', G)), { done: true });
  const a = t.content_items.filter((r) => r.client_id === 'c2');
  assert.deepEqual(a.map((r) => r.stage), ['edit_sent', 'edit_sent', 'edit_sent', 'edit_sent']);
  assert.ok(a.every((r) => r.sent_at), 'the client\'s approval time starts');
  assert.match(tg.of('editMessageText')[1].text, /^✅ Andromeda \(December 2026\): 4 reels marked edited and sent for the client's approval\. Marked by Esha\./);
  // The editor can't mark it delivered.
  assert.deepEqual(await go(t, tg, press(333, 'dly|c2|2026-12', G)), { allowed: false });
  // A manager marks all delivered.
  assert.deepEqual(await go(t, tg, press(111, 'dly|c2|2026-12', G)), { done: true });
  assert.deepEqual(t.content_items.filter((r) => r.client_id === 'c2').map((r) => r.stage), ['posted', 'posted', 'posted', 'posted']);
  assert.deepEqual(t.activity_log.map((x) => x.text), ['editing done for December 2026: 4 reels', 'delivered for December 2026: 4 reels']);
  // Now there's nothing left to ask.
  await go(t, tg, inGroup(111, 'Kittu andromeda is done'));
  assert.match(tg.sent().at(-1).text, /^✅ All 4 reels for Andromeda \(December 2026\) are already delivered/);
});

test('a client that isn\'t shot yet: the shoot button comes first, and "delivered" asks about the shoot', async () => {
  const t = world({ agency_profile: [] }), tg = fakeTelegram();
  await go(t, tg, dm(111, 'icons finished'));
  assert.deepEqual(tg.sent()[0].reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['v|c1|2026-12', 'ed|c1|2026-12', 'dl|c1|2026-12', 'wl||2026-12', 'vn']);
  await go(t, tg, press(111, 'dl|c1|2026-12'));
  assert.match(tg.of('editMessageText')[0].text, /shoot isn't marked done yet\. Was the shoot done\?/);
  assert.equal(tg.of('editMessageText')[0].reply_markup.inline_keyboard[0][0].callback_data, 'vy|c1|2026-12');
  // Questions and messages naming the stage aren't asked about.
  const before = tg.sent().length;
  for (const q of ['is icons over?', 'icons shoot over']) await go(t, tg, dm(111, q));
  assert.ok(tg.sent().slice(before).every((m) => !/What's finished/.test(m.text)));
  // "Everything is done" right after talking about Icons is about Icons; with nothing said before, Kittu asks which client.
  await go(t, tg, dm(111, 'everything is done'));
  assert.match(tg.sent().at(-1).text, /^About Icons, from what we were just talking about\.\nWhat's finished for Icons/);
  forgetTalks();
  assert.deepEqual(await go(t, tg, dm(111, 'everything is done')), { which: 2 });
  assert.match(tg.sent().at(-1).text, /^Which client is this about\? \(December 2026\)/);
  // Tapping a client asks what's finished for it; "A different client" shows the list again.
  assert.deepEqual(await go(t, tg, press(111, 'w|c2|2026-12')), { whatsDone: 1 });
  assert.match(tg.of('editMessageText').at(-1).text, /^What's finished for Andromeda \(December 2026\)\?/);
  assert.deepEqual(await go(t, tg, press(111, 'wl||2026-12')), { which: 2 });
});

test('"Shoot is done" after a summary about several clients: Kittu asks, with those clients first', async () => {
  forgetTalks();
  const t = world({ agency_profile: [] }), tg = fakeTelegram();
  t.clients.push(C('c4', 'Veto Power Fitness Hub', { visit_dates: { '2026-12': '2026-12-02' } }));
  t.content_items.push(R('c4', 'posted'), R('c4', 'editing'));
  await go(t, tg, dm(111, 'summary of all notes'), fakeGemini('Veto Power Fitness Hub: 3 delivered, 1 pending editing. Andromeda needs a shoot reminder.').gemini);
  assert.deepEqual(await go(t, tg, dm(111, 'Shoot is done')), { which: 3 });
  const ask = tg.sent().at(-1);
  assert.match(ask.text, /^Which client is this about\? \(December 2026\)\nTap one and I'll ask what's finished\. The ones we just talked about are first\./);
  assert.deepEqual(ask.reply_markup.inline_keyboard.map((r) => r[0].text), ['Andromeda · 3 to edit', 'Veto Power Fitness Hub · 2 to edit', 'Icons · not shot yet', 'Cancel']);
  // When the last message was about one client, that's the one, and its shoot is already done.
  await go(t, tg, dm(111, 'how is veto doing?'), fakeGemini('Veto Power Fitness Hub has 1 reel being edited.').gemini);
  await go(t, tg, dm(111, 'Shoot is done'));
  assert.match(tg.sent().at(-1).text, /^About Veto Power Fitness Hub, from what we were just talking about\.\n✅ The December 2026 shoot for Veto Power Fitness Hub is already marked done\.\nWhat's finished for Veto Power Fitness Hub/);
  assert.deepEqual(tg.sent().at(-1).reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['ed|c4|2026-12', 'dl|c4|2026-12', 'wl||2026-12', 'vn']);
});
