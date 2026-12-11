// Notes and check-ins: the 4 daily check-ins, reminders from private notes, the monthly summary email,
// the Sunday report, and notes sent from Telegram. Telegram, Gemini, email and the database are pretend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkinLabel, isCheckinHour, groupMessage, morningMessage, slotAt, teamTop } from '../api/_telegram.js';
import { monthlyNotes, noteLine, sendNoteReminders, teamNotesSummary, testForMe, weeklyReport } from '../api/_notes.js';
import { forgetTalks, handleUpdate } from '../api/_telegram-bot.js';
import { runTelegram, schemas } from '../api/console-invite.js';

const DEC10 = new Date('2026-12-10T03:30:00Z').getTime(); // 9 AM in India, a Thursday
const at = (h, m = 0) => Date.UTC(2026, 11, 10, h, m) - 330 * 60000; // h:m in India on 10 Dec
const C = (id, name, extra = {}) => ({ id, name, status: 'Active', service: 'Video content', months: 1, start_date: '2026-12-05', end_date: '2027-01-05', ...extra });
let n = 0;
const R = (client_id, stage, extra = {}) => ({ id: 'r' + (++n), client_id, stage, month: '2026-12', type: 'Reel', title: 'Reel ' + stage, ...extra });

function fakeDb(tables) {
  const storage = { uploaded: [], removed: [] };
  const from = (name) => {
    const q = { filters: [], op: null };
    const api = {
      select: () => api, limit: () => api,
      eq: (k, v) => { q.filters.push((r) => String(r[k]) === String(v)); return api; },
      gte: (k, v) => { q.filters.push((r) => String(r[k]) >= String(v)); return api; },
      lte: (k, v) => { q.filters.push((r) => String(r[k]) <= String(v)); return api; },
      lt: (k, v) => { q.filters.push((r) => String(r[k]) < String(v)); return api; },
      update: (f) => { q.op = 'update'; q.fields = f; return api; },
      insert: (r) => { q.op = 'insert'; q.rows = [].concat(r); return api; },
      upsert: (r) => { q.op = 'upsert'; q.rows = [].concat(r); return api; },
      delete: () => { q.op = 'delete'; return api; },
      then: (ok, bad) => {
        if (tables.missing && tables.missing.includes(name)) return Promise.resolve({ data: null, error: { code: '42P01' } }).then(ok, bad);
        const t = (tables[name] = tables[name] || []);
        if (q.op === 'insert') t.push(...q.rows.map((r) => ({ ...r })));
        if (q.op === 'upsert') q.rows.forEach((r) => { const k = r.id ? 'id' : 'user_id', i = t.findIndex((x) => x[k] === r[k]); if (i >= 0) Object.assign(t[i], r); else t.push({ ...r }); });
        const found = t.filter((r) => q.filters.every((f) => f(r)));
        if (q.op === 'update') found.forEach((r) => Object.assign(r, q.fields));
        if (q.op === 'delete') tables[name] = t.filter((r) => !found.includes(r));
        return Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok, bad);
      },
    };
    return api;
  };
  return {
    from, storage: { from: () => ({ upload: async (p) => { storage.uploaded.push(p); return { error: null }; }, remove: async (ps) => { storage.removed.push(...ps); return { error: null }; } }) }, files: storage,
  };
}
function fakeTelegram() {
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    if (url.includes('/file/botTOKEN/')) return { ok: true, arrayBuffer: async () => new TextEncoder().encode('FILE:' + url.split('/').pop()).buffer };
    const method = url.split('/').pop(), body = JSON.parse(opts.body || '{}');
    calls.push([method, body]);
    const reply = (result) => ({ status: 200, json: async () => ({ ok: true, result }) });
    if (method === 'getMe') return reply({ username: 'Thestorybuilderteam_bot' });
    if (method === 'getFile') return reply({ file_path: 'x/' + body.file_id + '.bin', file_size: 1000 });
    return reply(true);
  };
  // "text" is what people read (bold and the line under names taken out); "html" is what was sent.
  const read = (s) => String(s).replace(/<\/?b>/g, '').replace(/\n┈+/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return { calls, fetchFn, sent: () => calls.filter((c) => c[0] === 'sendMessage').map((c) => ({ ...c[1], html: c[1].text, text: read(c[1].text) })) };
}
function fakeGemini(answer) {
  const asked = [];
  return { asked, gemini: { key: 'K', fetch: async (url, opts) => { const b = JSON.parse(opts.body); asked.push(b); return { status: 200, ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: typeof answer === 'function' ? answer(b) : answer }] }, finishReason: 'STOP' }] }) }; } } };
}
const ADMIN = '00000000-0000-0000-0000-000000000001', MGR = '00000000-0000-0000-0000-000000000002';
const people = () => [{ id: 'p1', name: 'Heena', job: 'Manager', telegram_chat_id: '111' }, { id: 'p2', name: 'Umesh', job: 'Manager', telegram_chat_id: '112' }, { id: 'p3', name: 'Ravi', job: 'Videographer', telegram_chat_id: '222' }];
const world = (extra = {}) => ({
  people: people(),
  profiles: [{ id: ADMIN, role: 'admin', email: 'boss@example.com', name: 'Shiva Kumar' }, { id: MGR, role: 'manager', email: 'heena@example.com', name: 'Heena' }],
  console_login_telegram: [{ user_id: ADMIN, chat_id: '900' }, { user_id: MGR, chat_id: '111' }],
  clients: [
    C('c1', 'Icons', { visit_dates: { '2026-12': '2026-12-10' } }),
    C('c2', 'Vision', { visit_dates: { '2026-12': '2026-12-10' }, visit_reasons: { '2026-12': 'Client is travelling' } }),
    C('c3', 'Beta', { visit_dates: { '2026-12': '2026-12-08' } }),
    C('c4', 'Gamma', { visit_dates: { '2026-12': '2026-12-10' } }),
  ],
  content_items: [R('c4', 'shot'), R('c4', 'posted')],
  console_notes: [],
  ...extra,
});

test('the check-ins run every 2 hours, and their names come from the time in India', () => {
  assert.deepEqual([at(10), at(11, 59), at(12), at(14, 30), at(16), at(20, 40), at(22), at(23)].map(slotAt), ['morning', 'morning', 'midday', 'midday', 'afternoon', 'afternoon', 'evening', 'evening']);
});

test('the day\'s check-ins: today\'s shoots, what\'s pending and why, and the day\'s summary', () => {
  const w = world(), data = { clients: w.clients, items: w.content_items, people: w.people };
  assert.deepEqual(teamTop(data, at(13), 'midday'), ['🎥 Today\'s shoots:\n• Gamma ✅ done\n• Icons ⏳ not marked done yet\n• Vision ⏳ not marked done yet', '📊 December 2026: 1/16 reels delivered.']);
  const five = teamTop(data, at(16), 'afternoon')[0];
  assert.equal(five, '⏳ Still pending:\n• Icons (shoot today) · no reason written yet\n• Vision (shoot today) · reason: Client is travelling\n• Beta (planned 8 Dec, missed) · no reason written yet');
  const g = groupMessage(data, at(16), 'afternoon');
  assert.match(g, /^4 PM check-in, team ⏰\n\n⏳ Still pending:/);
  // Both managers have the same list, so they're mentioned together once.
  assert.match(g, /<a href="tg:\/\/user\?id=111">Heena<\/a>, <a href="tg:\/\/user\?id=112">Umesh<\/a>\n✍️ Please write why these are pending \(client → Overview → Reason\):\n• Icons\n• Beta/);
  assert.equal(g.split('Please write why').length, 2);
  assert.match(g, /id=222">Ravi<\/a>\n🎥 When today's shoot is done, send \/visited:\n• Icons \(4 reels\)\n• Vision \(4 reels\)/);
  const ev = teamTop({ ...data, activity: [{ text: 'visited for December 2026: 4 reels shot', client_id: 'c4' }, { text: 'delivered 2 reels for December 2026', client_id: 'c4' }, { text: 'delivered 1 reel for December 2026', client_id: 'c1' }] }, at(20), 'evening')[0];
  assert.match(ev, /^📋 Today's summary:\n• Shoots done: Gamma\n• Reels delivered: 3\n\n⏳ Still pending:\n• Icons \(shoot today\)/);
  // A manager without the group gets the same summary privately.
  assert.match(morningMessage({ name: 'Heena', job: 'Manager' }, data, at(18, 40), 'afternoon'), /^6 PM check-in, Heena ⏰\n\n⏳ Still pending:/);
  assert.equal(morningMessage({ name: 'E', job: 'Editor' }, data, at(13), 'midday'), null, 'nothing for the editor at 12 PM');
  assert.equal(groupMessage({ clients: [], items: [], people: w.people }, at(13), 'midday'), null, 'nothing to say, no message');
});

test('the monthly summary is emailed to each person, then that month is cleared, and nothing is cleared if the email fails', async () => {
  const notes = () => [
    { id: 'a', owner_id: ADMIN, day: '2026-11-03', text: 'Icons shoot went great', checks: [], image_path: ADMIN + '/a.jpg', image_kind: 'photo' },
    { id: 'b', owner_id: ADMIN, day: '2026-11-20', text: 'Vision delayed, client travelling', checks: [] },
    { id: 'c', owner_id: MGR, day: '2026-11-21', text: 'Heena note', checks: [] },
    { id: 'd', owner_id: ADMIN, day: '2026-12-02', text: 'This month', checks: [] },
  ];
  const mails = [], g = fakeGemini('✅ What went right\n• **Icons** shoot went great\n⚠️ What went wrong or got delayed\n* Vision was delayed');
  const t = world({ console_notes: notes() }), db = fakeDb(t);
  const r = await monthlyNotes(db, { now: DEC10, gemini: g.gemini, sendMail: async (to, subject, html) => { mails.push({ to, subject, html }); return true; } });
  assert.deepEqual(r, { months: 2 });
  assert.deepEqual(mails.map((m) => [m.to, m.subject]), [['boss@example.com', 'Your notes for November 2026: the summary'], ['heena@example.com', 'Your notes for November 2026: the summary']]);
  assert.match(mails[0].html, /<h3[^>]*>✅ What went right<\/h3><ul[^>]*><li>Icons shoot went great<\/li><\/ul>/);
  assert.match(mails[0].html, /<li>Vision was delayed<\/li>/);
  assert.match(mails[0].html, /your 2 notes/);
  assert.doesNotMatch(g.asked[0].systemInstruction.parts[0].text, /Heena note/, 'each summary has only that person\'s notes');
  assert.deepEqual(t.console_notes.map((x) => x.id), ['d'], 'November is cleared, December stays');
  assert.deepEqual(db.files.removed, [ADMIN + '/a.jpg']);
  // If the email isn't sent, nothing is removed.
  const t2 = world({ console_notes: notes() }), db2 = fakeDb(t2);
  assert.deepEqual(await monthlyNotes(db2, { now: DEC10, gemini: g.gemini, sendMail: async () => false }), { months: 0 });
  assert.equal(t2.console_notes.length, 4);
  assert.deepEqual(db2.files.removed, []);
  assert.equal((await monthlyNotes(db2, { now: DEC10, gemini: null, sendMail: async () => true })).months, 0, 'no AI, nothing removed');
  assert.equal(t2.console_notes.length, 4);
});

test('the Sunday report for admins', () => {
  const w = world();
  const text = weeklyReport({ clients: w.clients.concat([C('c9', 'Ending Co', { end_date: '2026-12-15' })]), items: w.content_items.concat([R('c1', 'script_sent', { sent_at: '2026-12-01T00:00:00Z' })]), people: w.people,
    activity: [{ text: 'visited for December 2026: 4 reels shot', client_id: 'c4' }, { text: 'delivered 2 reels for December 2026', client_id: 'c4' }] }, at(20));
  assert.match(text, /✅ Shoots done this week: 1 \(Gamma\)/);
  assert.match(text, /🎬 Reels delivered this week: 2/);
  assert.match(text, /⏳ Shoots still pending:\n• Icons \(planned 10 Dec\)\n• Vision \(planned 10 Dec\) · Client is travelling\n• Beta \(planned 8 Dec\)\n• Ending Co \(no date yet\)/);
  assert.match(text, /⏰ Approvals overdue: 1/);
  assert.match(text, /Plans ending in the next 2 weeks:\n• Ending Co · 15 Dec/);
});

let uid = 5000;
const dm = (from, msg) => ({ update_id: ++uid, message: { message_id: uid, chat: { id: from, type: 'private' }, from: { id: from, first_name: 'X' }, ...msg } });
const go = (t, tg, u, g = null, db = fakeDb(t)) => handleUpdate(db, 'TOKEN', tg.fetchFn, u, { now: DEC10, gemini: g });

test('connecting your own Telegram from the Notes page', async () => {
  const t = world({ console_login_telegram: [] }), tg = fakeTelegram();
  const run = (action, userId = ADMIN, now = DEC10) => runTelegram(fakeDb(t), schemas.parse({ action }), { token: 'TOKEN', fetchFn: tg.fetchFn, now, userId });
  assert.deepEqual(await run('me_tg_status'), { connected: false });
  const { link } = await run('me_tg_link');
  const code = t.console_login_telegram[0].code;
  assert.equal(link, 'https://t.me/Thestorybuilderteam_bot?start=' + code);
  assert.equal((await run('me_tg_link')).link, link, 'the same link when opened again');
  assert.deepEqual(await go(t, tg, dm(900, { text: '/start ' + code })), { linked: 'login' });
  assert.equal(t.console_login_telegram[0].chat_id, '900');
  assert.match(tg.sent().at(-1).text, /reminders from your notes/);
  assert.deepEqual(await run('me_tg_status'), { connected: true });
  assert.deepEqual(await run('me_tg_status', MGR), { connected: false }, 'each person has their own');
  assert.deepEqual(await run('me_tg_unlink'), { connected: false });
  assert.equal(t.console_login_telegram[0].chat_id, null);
  await assert.rejects(run('me_tg_status', null), /log in again/);
  await assert.rejects(runTelegram(fakeDb({ missing: ['console_login_telegram'] }), { action: 'me_tg_status' }, { token: 'TOKEN', fetchFn: tg.fetchFn, userId: ADMIN }), /console-notes\.sql/);
});

test('notes from Telegram: text, photos and voice go to your own notes', async () => {
  const t = world(), db = fakeDb(t), tg = fakeTelegram(), g = fakeGemini('Call Vision tomorrow about the reschedule');
  assert.deepEqual(await go(t, tg, dm(900, { text: 'note: Gym owner wants 6 reels from January' }), null, db), { note: true });
  assert.deepEqual(t.console_notes.map((x) => [x.owner_id, x.day, x.text, x.source]), [[ADMIN, '2026-12-10', 'Gym owner wants 6 reels from January', 'telegram']]);
  assert.match(tg.sent().at(-1).text, /^📝 Saved to your notes for 10 Dec\./);
  await go(t, tg, dm(900, { text: '/note buy a new mic' }), null, db);
  await go(t, tg, dm(900, { text: '📝 pay the editor' }), null, db);
  assert.deepEqual(t.console_notes.slice(1).map((x) => x.text), ['buy a new mic', 'pay the editor']);
  // A photo: the biggest size up to 1280 is saved in this person's folder.
  await go(t, tg, dm(900, { caption: 'Location for Icons', photo: [{ file_id: 'small', width: 320, height: 240 }, { file_id: 'mid', width: 1280, height: 960 }, { file_id: 'huge', width: 2560, height: 1920 }] }), null, db);
  const pic = t.console_notes.at(-1);
  assert.deepEqual([pic.text, pic.image_kind, pic.image_path.startsWith(ADMIN + '/')], ['Location for Icons', 'photo', true]);
  assert.deepEqual(db.files.uploaded, [pic.image_path]);
  assert.ok(tg.calls.some((c) => c[0] === 'getFile' && c[1].file_id === 'mid'));
  // A voice note is written down by Gemini.
  assert.deepEqual(await go(t, tg, dm(900, { voice: { file_id: 'v1', duration: 12, mime_type: 'audio/ogg' } }), g.gemini, db), { note: true });
  assert.equal(t.console_notes.at(-1).text, 'Call Vision tomorrow about the reschedule');
  assert.equal(t.console_notes.at(-1).source, 'voice');
  assert.equal(g.asked[0].contents[0].parts[0].inlineData.mimeType, 'audio/ogg');
  assert.match(tg.sent().at(-1).text, /Call Vision tomorrow/);
  // Videographers aren't logins, so they don't have notes.
  const before = t.console_notes.length;
  assert.deepEqual(await go(t, tg, dm(222, { text: 'note: hello' }), null, db), { note: false });
  assert.match(tg.sent().at(-1).text, /Notes are for admins and managers/);
  assert.equal(t.console_notes.length, before);
  // In the group, notes aren't taken.
  t.agency_profile = [{ id: 1, telegram_group_id: '-100555' }];
  const grp = { update_id: ++uid, message: { message_id: 1, text: '/note secret', chat: { id: -100555, type: 'supergroup' }, from: { id: 900 } } };
  assert.deepEqual(await go(t, tg, grp, null, db), { note: false });
  assert.equal(t.console_notes.length, before);
  assert.deepEqual(await go(t, tg, { update_id: ++uid, message: { message_id: 2, photo: [{ file_id: 'p' }], chat: { id: -100555, type: 'supergroup' }, from: { id: 900 } } }, null, db), { skip: 'media in the group' });
});

test('privately, the admin\'s Kittu reads everyone\'s notes, a manager\'s only hers, and never in the group', async () => {
  const t = world({ console_notes: [
    { id: 'n', owner_id: ADMIN, day: '2026-12-09', text: 'Promised Icons a discount', checks: [] },
    { id: 'm', owner_id: MGR, day: '2026-12-10', text: 'Vision wants a reshoot', checks: [{ t: 'call Vision', done: false }], client_id: 'c2' },
  ] });
  const g = fakeGemini('Here is the summary.'), tg = fakeTelegram();
  await go(t, tg, dm(900, { text: 'give me a summary of all notes' }), g.gemini);
  const admin = g.asked[0].systemInstruction.parts[0].text;
  assert.match(admin, /"team_notes":\[/);
  assert.match(admin, /"by":"Shiva Kumar \(you\)","day":"2026-12-09","text":"Promised Icons a discount"/);
  assert.match(admin, /"by":"Heena","day":"2026-12-10","text":"Vision wants a reshoot","checklist":\[\{"item":"call Vision","done":false\}\],"client":"Vision"/);
  // The manager (Heena, 111) only gets her own.
  await go(t, tg, dm(111, { text: 'what is in my notes?' }), g.gemini);
  const mgr = g.asked[1].systemInstruction.parts[0].text;
  assert.match(mgr, /"my_notes":\[\{"day":"2026-12-10","text":"Vision wants a reshoot"/);
  assert.doesNotMatch(mgr, /Promised Icons|"team_notes":/);
  // In the group, nobody's notes are used.
  t.agency_profile = [{ id: 1, telegram_group_id: '-100555' }];
  await go(t, tg, { update_id: ++uid, message: { message_id: 3, text: '/kittu what did I promise Icons?', chat: { id: -100555, type: 'supergroup' }, from: { id: 900 } } }, g.gemini);
  assert.doesNotMatch(g.asked[2].systemInstruction.parts[0].text, /Promised Icons|Vision wants/);
});

test('"Icons shoot done" without a command asks to confirm; questions still go to Kittu', async () => {
  const t = world(), tg = fakeTelegram(), g = fakeGemini('Gamma is done.');
  assert.deepEqual(await go(t, tg, dm(222, { text: 'Icons shoot done' }), g.gemini), { visited: 1 });
  const ask = tg.sent().at(-1);
  assert.match(ask.text, /^Mark the December 2026 visit for Icons as done\?/);
  assert.deepEqual(ask.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['vy|c1|2026-12', 'vn']);
  // No client named: the one we were just talking about (Icons)…
  assert.deepEqual(await go(t, tg, dm(222, { text: 'shoot completed' }), g.gemini), { visited: 1 });
  assert.match(tg.sent().at(-1).text, /^About Icons, from what we were just talking about\.\nMark the December 2026 visit for Icons as done\?/);
  assert.deepEqual(tg.sent().at(-1).reply_markup.inline_keyboard.at(-1)[0].callback_data, 'wl||2026-12', 'and a way to pick another client');
  // …or, with nothing said before, Kittu asks which client, listing every client with work left this month.
  forgetTalks();
  assert.deepEqual(await go(t, tg, dm(222, { text: 'shoot completed' }), g.gemini), { which: 4 });
  assert.deepEqual(tg.sent().at(-1).reply_markup.inline_keyboard.map((r) => r[0].text), ['Beta · not shot yet', 'Gamma · 3 to edit', 'Icons · not shot yet', 'Vision · not shot yet', 'Cancel']);
  assert.deepEqual(await go(t, tg, dm(222, { text: 'which shoots are done?' }), g.gemini), { asked: true });
  assert.deepEqual(await go(t, tg, dm(222, { text: 'is the Icons shoot done' }), g.gemini), { asked: true });
  assert.equal(t.content_items.filter((r) => r.client_id === 'c1').length, 0, 'nothing changes without Yes');
});

test('with a team group, team work goes there; a private chat is only for your own notes', async () => {
  const t = world({ agency_profile: [{ id: 1, telegram_group_id: '-100555', telegram_group_title: 'TSB Team' }], console_notes: [{ id: 'n', owner_id: ADMIN, day: '2026-12-09', text: 'Promised Icons a discount', checks: [] }] });
  const g = fakeGemini('Two shoots left.'), tg = fakeTelegram();
  // A videographer: everything is sent to the group, and Kittu isn't asked.
  for (const text of ['/today', '/visited', 'Icons shoot done', 'which shoots are left?']) {
    assert.deepEqual(await go(t, tg, dm(222, { text }), g.gemini), { toGroup: true }, text);
    assert.match(tg.sent().at(-1).text, /^Let's keep this in the team group “TSB Team”, so the whole team can see it/, text);
  }
  assert.equal(g.asked.length, 0);
  assert.match((await go(t, tg, dm(222, { text: '/help' }), g.gemini), tg.sent().at(-1).text), /^Hi Ravi! Team work happens in the team group “TSB Team”/);
  assert.doesNotMatch(tg.sent().at(-1).text, /note/i, 'no notes for team members');
  // The admin: notes and questions about their own notes still work privately; shoots go to the group.
  assert.match((await go(t, tg, dm(900, { text: '/start' }), g.gemini), tg.sent().at(-1).text), /Here in private you can add notes/);
  assert.equal((await go(t, tg, dm(900, { text: 'note: call the printer' }), g.gemini)).note, true);
  assert.deepEqual(await go(t, tg, dm(900, { text: 'what did I promise Icons?' }), g.gemini), { asked: true });
  assert.match(g.asked.at(-1).systemInstruction.parts[0].text, /Promised Icons a discount/);
  assert.deepEqual(await go(t, tg, dm(111, { text: '/visited' }), g.gemini), { toGroup: true });
  assert.deepEqual(await go(t, tg, dm(111, { text: 'Icons shoot done' }), g.gemini), { toGroup: true });
  // In the group itself, work goes on as usual.
  const inG = (text) => ({ update_id: ++uid, message: { message_id: uid, text, chat: { id: -100555, type: 'supergroup' }, from: { id: 222 } } });
  assert.ok((await go(t, tg, inG('/today'), g.gemini)).today);
});

test('every 2 hours the group is asked for an update, and 10 PM wraps up the day with what is left for tomorrow', () => {
  assert.deepEqual([at(10), at(12, 40), at(14), at(16), at(18), at(20), at(22, 30)].map((t) => checkinLabel(t)), ['10 AM', '12 PM', '2 PM', '4 PM', '6 PM', '8 PM', '10 PM']);
  const w = world({ clients: [C('c1', 'Icons', { visit_dates: { '2026-12': '2026-12-10' } }), C('c2', 'Vision', { visit_dates: { '2026-12': '2026-12-11' } }), C('c5', 'Delta'), C('c6', 'Echo', { visit_dates: { '2026-12': '2026-12-05' } })] });
  const data = { clients: w.clients, items: [R('c1', 'idea'), R('c2', 'idea'), R('c5', 'idea'), R('c6', 'editing'), R('c6', 'posted'), R('c6', 'posted'), R('c6', 'posted')], people: w.people, activity: [] };
  for (const [t, slot] of [[at(12), 'midday'], [at(16), 'afternoon'], [at(20), 'afternoon']]) {
    assert.match(groupMessage(data, t, slot), /🙋 Team, how's the work going\? Reply here with a quick update, starting with Kittu/, slot);
  }
  const wrap = groupMessage(data, at(22), 'evening');
  assert.match(wrap, /^Day wrap-up, team 🌙\n\n📋 Today's summary:\n• No shoots were marked done today\n\n⏳ Still pending:\n• Icons \(shoot today\)/);
  assert.match(wrap, /📅 For tomorrow:\n• Shoot: Vision \(4 reels\)\n• 1 reel being edited\n• Plan visit dates: Delta\n\n📊 December 2026: 3\/16 reels delivered, 1 being edited\./);
  assert.doesNotMatch(wrap, /how's the work going/, 'no question at the end of the day');
  assert.doesNotMatch(groupMessage(data, at(10), 'morning'), /how's the work going/);
});

test('the team notes summary goes only to the admin, every 2 hours', async () => {
  const t = world({ console_notes: [
    { id: 'a', owner_id: ADMIN, day: '2026-12-10', text: 'Pay the editor', checks: [], updated_at: new Date(at(13)).toISOString() },
    { id: 'b', owner_id: MGR, day: '2026-12-09', text: 'Icons wants 2 extra reels', checks: [{ t: 'send quote', done: true }, { t: 'book studio', done: false }], client_id: 'c1', updated_at: new Date(at(9)).toISOString() },
    { id: 'c', owner_id: MGR, day: '2026-11-20', text: 'too old', checks: [] },
  ] });
  const g = fakeGemini('👤 Heena\n✅ Done:\n• **Sent** the Icons quote\n⏳ To do:\n* Book the studio for Icons'), tg = fakeTelegram();
  const r = await teamNotesSummary(fakeDb(t), 'TOKEN', tg.fetchFn, { now: at(14), gemini: g.gemini });
  assert.deepEqual(r, { sent: 1, notes: 2 });
  const sent = tg.sent();
  assert.equal(sent.length, 1, 'one message');
  assert.equal(sent[0].chat_id, '900', 'only the admin, never the manager (111)');
  assert.equal(sent[0].text, '📝 Team notes · 2 PM\nOnly you get this.\n\n👤 Heena\n✅ Done:\n• Sent the Icons quote\n⏳ To do:\n• Book the studio for Icons\n\nOpen the console: https://thestorybuilder.in/db');
  const asked = g.asked[0].systemInstruction.parts[0].text;
  assert.match(asked, /"person":"Heena".*"text":"Icons wants 2 extra reels".*"client":"Icons"/);
  assert.match(asked, /"text":"Pay the editor"[^}]*"changed_in_last_2_hours":true/);
  assert.doesNotMatch(asked, /too old/);
  // Without the AI, a plain list by person; new notes are marked.
  const tg2 = fakeTelegram();
  await teamNotesSummary(fakeDb(t), 'TOKEN', tg2.fetchFn, { now: at(14), gemini: null });
  assert.match(tg2.sent()[0].text, /👤 Shiva Kumar\n• 🆕 Pay the editor/);
  assert.match(tg2.sent()[0].text, /👤 Heena\n• Icons wants 2 extra reels \(to do: book studio\) · Icons/);
  // No admin on Telegram, or no notes: nothing is sent.
  assert.equal((await teamNotesSummary(fakeDb(world({ console_login_telegram: [{ user_id: MGR, chat_id: '111' }] })), 'TOKEN', fakeTelegram().fetchFn, { now: at(14) })).sent, 0);
  assert.equal((await teamNotesSummary(fakeDb(world()), 'TOKEN', fakeTelegram().fetchFn, { now: at(14) })).sent, 0);
});

test('"Send me a test now" sends only to you: the check-in, your note reminders, and (admins) the team notes', async () => {
  const t = world({ agency_profile: [{ id: 1, telegram_group_id: '-100555' }], console_notes: [
    { id: 'a', owner_id: ADMIN, day: '2026-12-10', text: 'Call the printer', checks: [], remind_at: new Date(at(14)).toISOString(), reminded_at: null, updated_at: new Date(at(13)).toISOString() },
    { id: 'b', owner_id: MGR, day: '2026-12-10', text: 'Icons wants 2 extra reels', checks: [], updated_at: new Date(at(9)).toISOString() },
  ] });
  const g = fakeGemini((b) => (b.systemInstruction.parts[0].text.includes('summing up the team') ? '👤 Heena\n⏳ To do:\n• Quote for Icons' : '• Call the printer today')), tg = fakeTelegram();
  assert.deepEqual(await testForMe(fakeDb(t), 'TOKEN', tg.fetchFn, { userId: ADMIN, now: at(13, 30), gemini: g.gemini }), { sent: 4 });
  const sent = tg.sent();
  assert.deepEqual(sent.map((m) => m.chat_id), ['900', '900', '900', '900'], 'only the admin, never the group or the manager');
  assert.match(sent[0].text, /^🧪 Test · this is how the 1 PM check-in looks\n\n1 PM check-in, Shiva ⏰\n\n🎥 Today's shoots:/);
  assert.equal(sent[1].text, '🧪 Test · your 1 PM reminders\n\n⏰ Reminders:\n• Call the printer\n\n💬 Anything done, changed or new to remember? Reply to this message and I\'ll update your notes.');
  assert.match(sent[2].text, /^🧪 Test · your 9 PM day review\n\n🌙 Your day review:\n\n• Call the printer today/, 'the 9 PM review is shown whatever the time');
  assert.match(sent[3].text, /^📝 Team notes · 1 PM\nOnly you get this\.\n\n👤 Heena\n⏳ To do:\n• Quote for Icons/);
  // Names and headings are bold, with a line under each person; points stay plain.
  assert.match(sent[3].html, /^<b>📝 Team notes · 1 PM<\/b>\nOnly you get this\.\n\n<b>👤 Heena<\/b>\n┈+\n<b>⏳ To do:<\/b>\n• Quote for Icons/);
  assert.equal(sent[3].parse_mode, 'HTML');
  assert.equal(t.console_notes[0].reminded_at, null, 'the real check-in still sends the reminder');
  // A manager gets their own part only; someone not connected gets nothing.
  const tg2 = fakeTelegram();
  assert.deepEqual(await testForMe(fakeDb(t), 'TOKEN', tg2.fetchFn, { userId: MGR, now: at(13, 30), gemini: null }), { sent: 2 });
  assert.deepEqual(tg2.sent().map((m) => m.chat_id), ['111', '111']);
  assert.match(tg2.sent()[1].text, /Kittu can't read notes yet: the Gemini key is missing/);
  assert.deepEqual(await testForMe(fakeDb(t), 'TOKEN', fakeTelegram().fetchFn, { userId: 'nobody', now: at(13) }), { sent: 0, reason: 'not connected' });
});

test('a team member whose job is Admin gets everyone\'s notes privately, even with the team group on', async () => {
  const t = world({ agency_profile: [{ id: 1, telegram_group_id: '-100555' }], console_notes: [
    { id: 'm', owner_id: MGR, day: '2026-12-10', text: 'Vision wants a reshoot', checks: [] },
  ] });
  t.people.push({ id: 'p9', name: 'Shiva', job: 'Admin', telegram_chat_id: '333' });
  const g = fakeGemini('Here is the summary.'), tg = fakeTelegram();
  await go(t, tg, dm(333, { text: 'summary of all notes' }), g.gemini);
  assert.equal(g.asked.length, 1, tg.sent().map((m) => m.text).join(' | '));
  assert.match(g.asked[0].systemInstruction.parts[0].text, /"team_notes":\[\{"by":"Heena","day":"2026-12-10","text":"Vision wants a reshoot"/);
  // Ravi, a videographer, is still sent to the group.
  await go(t, tg, dm(222, { text: 'summary of all notes' }), g.gemini);
  assert.equal(g.asked.length, 1);
  assert.match(tg.sent().at(-1).text, /keep this in the team group/);
});

test('Kittu understands notes: finished work gets buttons to update the console, and a time becomes a reminder', async () => {
  const t = world({ content_items: [R('c4', 'shot'), R('c4', 'editing'), R('c1', 'idea')] });
  const db = fakeDb(t), tg = fakeTelegram();
  const g = fakeGemini((b) => (b.systemInstruction.parts[0].text.includes('Find two things')
    ? '```json\n{"work":[{"client":"Gamma","finished":"deliver","words":"gamma reels sent"},{"client":"Nobody","finished":"edit"}],"remind_at":"2026-12-11T11:00:00+05:30"}\n```'
    : 'NONE'));
  const r = await go(t, tg, dm(900, { text: 'note: gamma reels sent, call Bharath tomorrow 11am' }), g.gemini, db);
  assert.deepEqual(r, { note: true, asked: 1, remindAt: '2026-12-11T05:30:00.000Z' });
  const note = t.console_notes.at(-1);
  assert.equal(note.remind_at, '2026-12-11T05:30:00.000Z', 'the reminder time is saved on the note');
  const [saved, ask] = tg.sent().slice(-2);
  assert.match(saved.text, /⏰ I'll remind you tomorrow at 11:00 am\./);
  assert.match(ask.text, /^📝 Your note says “gamma reels sent”\.\nShall I update Gamma \(December 2026\) in the console\? What's finished\?\nRight now: 1 being edited, \d+ shot, waiting to be edited\./);
  assert.deepEqual(ask.reply_markup.inline_keyboard.map((x) => x[0].callback_data), ['dl|c4|2026-12', 'ed|c4|2026-12', 'vn'], 'what the note says comes first; nothing changes until a button');
  assert.deepEqual(t.content_items.filter((x) => x.client_id === 'c4').map((x) => x.stage), ['shot', 'editing']);
  // Without the AI (or when it's busy), the note is still saved, without questions.
  assert.deepEqual(await go(t, tg, dm(900, { text: 'note: gamma done' }), null, db), { note: true });
  // A reply to Kittu's reminders is a note too.
  const checkin = { text: 'Hi Shiva 👋 Your 6 PM reminders\n\n💬 Anything done, changed or new to remember? Reply to this message and I\'ll update your notes.', from: { username: 'Thestorybuilderteam_bot', is_bot: true } };
  assert.equal((await go(t, tg, dm(900, { text: 'sent the invoice to Icons', reply_to_message: checkin }), null, db)).note, true);
  assert.equal(t.console_notes.at(-1).text, 'sent the invoice to Icons');
});

test('the hourly check-in reads notes written in the console since the last one, and asks about finished work', async () => {
  const t = world({ content_items: [R('c4', 'shot'), R('c4', 'editing')], console_notes: [
    { id: 'a', owner_id: ADMIN, day: '2026-12-10', text: 'Gamma editing finished', checks: [], source: 'console', updated_at: new Date(at(17, 50)).toISOString() },
    { id: 'b', owner_id: MGR, day: '2026-12-10', text: 'Old note', checks: [], source: 'console', updated_at: new Date(at(9)).toISOString() },
  ] });
  const g = fakeGemini((b) => (b.systemInstruction.parts[0].text.includes('Find two things')
    ? (b.contents[0].parts[0].text.includes('Gamma editing finished') ? '{"work":[{"client":"Gamma","finished":"edit","words":"Gamma editing finished"}],"remind_at":null}' : '{"work":[],"remind_at":null}')
    : 'NONE'));
  const tg = fakeTelegram();
  await sendNoteReminders(fakeDb(t), 'TOKEN', tg.fetchFn, { now: at(18, 30), slot: 'evening', gemini: g.gemini });
  const asks = tg.sent().filter((m) => /Shall I update/.test(m.text));
  assert.deepEqual(asks.map((m) => m.chat_id), ['900'], 'only the person who wrote it, only for the new note');
  assert.equal(asks[0].reply_markup.inline_keyboard[0][0].callback_data, 'ed|c4|2026-12');
  assert.equal(g.asked.filter((b) => b.systemInstruction.parts[0].text.includes('Find two things')).length, 1, 'the old note isn\'t read again');
});

// Tapping a button on one of Kittu's messages, as Telegram sends it.
const tap = (from, data, m) => ({ update_id: ++uid, callback_query: { id: 'q' + uid, from: { id: from }, data, message: { message_id: 5, chat: { id: from, type: 'private' }, text: m.text, reply_markup: m.reply_markup } } });
const TASKS = (b) => b.systemInstruction.parts[0].text.includes('find the tasks they still have to do');

test('10 AM: one list of open tasks with a ✅ for each; reminders go only to their owner', async () => {
  const t = world({ console_notes: [
    { id: 'n1', owner_id: ADMIN, day: '2026-12-09', text: 'Call the gym owner about the new package', checks: [], client_id: null, remind_at: new Date(at(9)).toISOString(), reminded_at: null },
    { id: 'n2', owner_id: ADMIN, day: '2026-12-08', text: 'Ideas for Icons', checks: [{ t: 'send script', done: false }, { t: 'book studio', done: true }], client_id: 'c1', remind_at: null, reminded_at: null },
    { id: 'n3', owner_id: MGR, day: '2026-12-10', text: 'HEENA PRIVATE', checks: [], remind_at: null, reminded_at: null },
    { id: 'n4', owner_id: ADMIN, day: '2026-11-01', text: 'too old', checks: [] },
  ] });
  const tg = fakeTelegram(), g = fakeGemini((b) => (b.systemInstruction.parts[0].text.includes('HEENA PRIVATE') ? '[]'
    : '```json\n[{"note":1,"task":"Icons: send the script today"},{"note":1,"task":"Book studio"}]\n```'));
  assert.deepEqual(await sendNoteReminders(fakeDb(t), 'TOKEN', tg.fetchFn, { now: at(10), slot: 'morning', gemini: g.gemini }), { people: 2, sent: 1 });
  const [msg] = tg.sent();
  assert.equal(msg.chat_id, '900');
  assert.equal(msg.text, 'Hi Shiva 👋 Your 10 AM reminders\n\n⏰ Reminders:\n• Call the gym owner about the new package\n\n📋 Your open tasks:\n1. send script · Icons\n2. Icons: send the script today\nTap ✅ when one is done, and I won\'t remind you of it again.\n\n💬 Anything done, changed or new to remember? Reply to this message and I\'ll update your notes.\nYour notes: https://thestorybuilder.in/db');
  assert.deepEqual(msg.reply_markup.inline_keyboard.map((r) => r.map((b) => [b.text, b.callback_data])), [[['✅ 1. send script · Icons', 'ck|n2|0|1']], [['✅ 2. Icons: send the script today', 'td|n2|2']]], '"Book studio" is already ticked, so it isn\'t suggested');
  assert.ok(t.console_notes[0].reminded_at, 'a set-time reminder is sent once');
  const adminAsk = g.asked.find((b) => b.systemInstruction.parts[0].text.includes('Ideas for Icons')).systemInstruction.parts[0].text;
  assert.doesNotMatch(adminAsk, /HEENA PRIVATE|too old/, 'only this person\'s recent notes');
  // A reminder set for 2 PM comes at 2 PM, between check-ins, on its own, without the task list.
  t.console_notes.push({ id: 'n5', owner_id: ADMIN, day: '2026-12-10', text: 'Pay the editor', checks: [], remind_at: new Date(at(14)).toISOString(), reminded_at: null });
  const tg3 = fakeTelegram();
  await sendNoteReminders(fakeDb(t), 'TOKEN', tg3.fetchFn, { now: at(14, 5), slot: 'midday', gemini: g.gemini });
  assert.deepEqual(tg3.sent().map((m) => m.text), ['Hi Shiva 👋 Your 2 PM reminders\n\n⏰ Reminders:\n• Pay the editor\n\n💬 Anything done, changed or new to remember? Reply to this message and I\'ll update your notes.\nYour notes: https://thestorybuilder.in/db']);
  // Before console-notes.sql is run, nothing happens.
  assert.deepEqual(await sendNoteReminders(fakeDb({ missing: ['console_login_telegram'] }), 'TOKEN', tg3.fetchFn, { now: at(9) }), { people: 0, sent: 0 });
  assert.equal(noteLine({ text: '', checks: [{ t: 'a', done: false }, { t: 'b', done: true }] }), 'a');
  assert.equal(noteLine({ text: '', checks: [], image_kind: 'drawing', client_id: 'c1' }, () => 'Icons'), '(a drawing) · Icons');
});

test('✅ in Telegram ticks the task in your notes, so it is never sent again; "Not yet" just answers', async () => {
  const t = world({ console_notes: [
    { id: 'a', owner_id: ADMIN, day: '2026-12-09', text: 'Shoot prep', checks: [{ t: 'Charge batteries', done: false }, { t: 'Book studio', done: true }], client_id: 'c2' },
    { id: 'b', owner_id: ADMIN, day: '2026-12-10', text: 'Collect payment from Bharath', checks: [{ t: 'Send invoice', done: false }] },
    { id: 'c', owner_id: MGR, day: '2026-12-10', text: 'All done', checks: [{ t: 'Call Icons', done: true }] },
  ] });
  const db = fakeDb(t), g = fakeGemini((b) => (TASKS(b) && b.systemInstruction.parts[0].text.includes('Collect payment') ? '[{"note":0,"task":"Bharath: collect the payment"}]' : '[]'));
  // 1 PM: "are these done?", with ✅ Done and Not yet for each.
  const tg = fakeTelegram();
  assert.deepEqual(await sendNoteReminders(db, 'TOKEN', tg.fetchFn, { now: at(13), slot: 'midday', gemini: g.gemini }), { people: 2, sent: 1 });
  const ask = tg.sent()[0];
  assert.match(ask.text, /✋ Quick check: are these done\?\n1\. Send invoice\n2\. Charge batteries · Vision\n3\. Bharath: collect the payment\n/);
  assert.doesNotMatch(ask.text, /Book studio/);
  assert.deepEqual(ask.reply_markup.inline_keyboard[0].map((b) => b.callback_data), ['ck|b|0|1', 'ny|1']);
  // ✅ on 1: ticked in the note, the line is marked, its buttons go.
  assert.deepEqual(await go(t, tg, tap(900, 'ck|b|0|1', ask), null, db), { done: true });
  assert.equal(t.console_notes[1].checks[0].done, true);
  const edited = tg.calls.filter((c) => c[0] === 'editMessageText').map((c) => c[1]).at(-1);
  assert.match(edited.text, /\n✅ 1\. Send invoice\n2\. Charge batteries/);
  assert.deepEqual(edited.reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['ck|a|0|2', 'td|b|3']);
  // ✅ on the task Kittu found: it's added to that note's checklist as done.
  await go(t, tg, tap(900, 'td|b|3', edited), null, db);
  assert.deepEqual(t.console_notes[1].checks.at(-1), { t: 'Bharath: collect the payment', done: true });
  // "Not yet" changes nothing in the notes.
  const before = JSON.stringify(t.console_notes);
  assert.deepEqual(await go(t, tg, tap(900, 'ny|2', tg.calls.filter((c) => c[0] === 'editMessageText').map((c) => c[1]).at(-1)), null, db), { notYet: true });
  assert.equal(JSON.stringify(t.console_notes), before);
  assert.match(tg.calls.filter((c) => c[0] === 'editMessageText').map((c) => c[1]).at(-1).text, /⏳ 2\. Charge batteries[\s\S]*All answered 👍$/);
  // Someone else can't tick your notes.
  assert.deepEqual(await go(t, tg, tap(222, 'ck|a|0|2', ask), null, db), { allowed: false });
  // At 4 PM only what's still open is asked about: the ticked ones never come back, even if the AI suggests them again.
  const tg2 = fakeTelegram();
  await sendNoteReminders(db, 'TOKEN', tg2.fetchFn, { now: at(16), slot: 'afternoon', gemini: g.gemini });
  assert.match(tg2.sent()[0].text, /✋ Quick check: are these done\?\n1\. Charge batteries · Vision\n\n💬/);
  // All ticked: no message at all.
  t.console_notes[0].checks[0].done = true;
  assert.deepEqual(await sendNoteReminders(db, 'TOKEN', fakeTelegram().fetchFn, { now: at(19), slot: 'afternoon', gemini: g.gemini }), { people: 2, sent: 0 });
});

test('check-ins: 10 AM, 1, 4 and 7 PM and the 9 PM wrap-up; 1, 4 and 7 PM ask about different tasks each time', async () => {
  assert.deepEqual([at(10), at(11), at(13, 20), at(21)].map((t) => checkinLabel(t)), ['10 AM', '11 AM', '1 PM', '9 PM']);
  assert.deepEqual(Array.from({ length: 13 }, (_, i) => 10 + i).filter((h) => isCheckinHour(at(h, 10))), [10, 13, 16, 19, 21]);
  assert.equal(slotAt(at(21, 5)), 'evening', 'the wrap-up is at 9 PM');
  const t = world({ console_notes: [{ id: 'a', owner_id: ADMIN, day: '2026-12-10', text: '', checks: ['A', 'B', 'C', 'D', 'E'].map((x) => ({ t: 'Task ' + x, done: false })) }] });
  const g = fakeGemini('[]'), tg = fakeTelegram();
  for (const h of [11, 12, 14, 15, 17, 18, 20, 22]) assert.deepEqual(await sendNoteReminders(fakeDb(t), 'TOKEN', tg.fetchFn, { now: at(h), slot: slotAt(at(h)), gemini: g.gemini }), { people: 2, sent: 0 }, h + ':00');
  assert.equal(g.asked.length, 0, 'Kittu doesn\'t read the notes between check-ins');
  const asked = async (h) => { const x = fakeTelegram(); await sendNoteReminders(fakeDb(t), 'TOKEN', x.fetchFn, { now: at(h), slot: slotAt(at(h)), gemini: null }); return x.sent()[0].text.match(/^\d\. .+$/gm); };
  assert.deepEqual(await asked(13), ['1. Task A', '2. Task B', '3. Task C']);
  assert.deepEqual(await asked(16), ['1. Task D', '2. Task E', '3. Task A']);
  assert.deepEqual(await asked(19), ['1. Task B', '2. Task C', '3. Task D']);
  assert.equal((await asked(10)).length, 5, '10 AM shows the whole list');
});

test('at 9 PM each admin and manager gets a review of their own day, and ✅ buttons for what is still open', async () => {
  const t = world({ console_notes: [
    { id: 'a', owner_id: ADMIN, day: '2026-12-10', text: 'SHIVA NOTE', checks: [{ t: 'Charge batteries', done: true }, { t: 'Send invoice', done: false }] },
    { id: 'b', owner_id: MGR, day: '2026-12-10', text: 'HEENA NOTE', checks: [] },
  ] });
  const g = fakeGemini((b) => (TASKS(b) ? '[]' : b.systemInstruction.parts[0].text.includes('SHIVA NOTE') ? '✅ Done today:\n* Charged the batteries\n⏳ Still pending:\n* Send invoice' : '✅ Done today:\n* Called Vision'));
  const tg = fakeTelegram();
  assert.deepEqual(await sendNoteReminders(fakeDb(t), 'TOKEN', tg.fetchFn, { now: at(21), slot: 'evening', gemini: g.gemini }), { people: 2, sent: 2 });
  const reviews = g.asked.filter((b) => !TASKS(b));
  assert.equal(reviews.length, 2);
  for (const b of reviews) {
    const sys = b.systemInstruction.parts[0].text;
    assert.match(sys, /It's 9 PM\. Review this person's day/);
    assert.ok(!(sys.includes('SHIVA NOTE') && sys.includes('HEENA NOTE')), 'each person only gets their own notes');
  }
  const shiva = tg.sent().find((m) => m.chat_id === '900');
  assert.match(shiva.text, /Your 9 PM reminders\n\n🌙 Your day review:\n\n✅ Done today:\n• Charged the batteries\n⏳ Still pending:\n• Send invoice\n\n⏳ Still open\. Tap ✅ for anything you finished:\n1\. Send invoice\n/);
  assert.deepEqual(shiva.reply_markup.inline_keyboard.map((r) => r[0].callback_data), ['ck|a|1|1']);
  // Without the AI, the list of what's still open still goes.
  const tg2 = fakeTelegram();
  await sendNoteReminders(fakeDb(t), 'TOKEN', tg2.fetchFn, { now: at(21), slot: 'evening', gemini: null });
  assert.match(tg2.sent()[0].text, /⏳ Still open\. Tap ✅ for anything you finished:\n1\. Send invoice/);
});

test('the team notes summary is sent again only when someone\'s notes changed', async () => {
  const t = world({ console_notes: [{ id: 'm', owner_id: MGR, day: '2026-12-10', text: 'Vision wants a reshoot', checks: [], updated_at: new Date(at(9)).toISOString() }] });
  const g = fakeGemini('👤 Heena\n⏳ To do:\n• Vision reshoot');
  assert.equal((await teamNotesSummary(fakeDb(t), 'TOKEN', fakeTelegram().fetchFn, { now: at(10), gemini: g.gemini })).sent, 1, '10 AM always');
  assert.deepEqual(await teamNotesSummary(fakeDb(t), 'TOKEN', fakeTelegram().fetchFn, { now: at(13), gemini: g.gemini, onlyIfChanged: true }), { sent: 0, reason: 'no changes since the last one' });
  t.console_notes[0].updated_at = new Date(at(15)).toISOString();
  assert.equal((await teamNotesSummary(fakeDb(t), 'TOKEN', fakeTelegram().fetchFn, { now: at(16), gemini: g.gemini, onlyIfChanged: true })).sent, 1);
});
