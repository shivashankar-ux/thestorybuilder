// "Who is near Rampally?": freelancers, nearest first, in Telegram and the console's Kittu.
process.env.NEARBY_GAP_MS = '0';
import test from 'node:test';
import assert from 'node:assert/strict';
import { km, nearQuestion, nearest, nearestText } from '../api/_nearby.js';
import { handleUpdate } from '../api/_telegram-bot.js';

// Places around Hyderabad (roughly where they are).
const PLACES = { rampally: [17.46, 78.62], kompally: [17.54, 78.49], ecil: [17.47, 78.57], gachibowli: [17.44, 78.35], 'road 5, jubilee hills': [17.43, 78.41] };
function fakeMap() {
  const asked = [];
  const fetchFn = async (url, opts) => {
    const q = decodeURIComponent(new URL(url).searchParams.get('q')).toLowerCase();
    asked.push({ q, agent: opts.headers['User-Agent'] });
    const hit = PLACES[q.replace(/, hyderabad$/, '')];
    return { ok: true, json: async () => (hit ? [{ lat: String(hit[0]), lon: String(hit[1]) }] : []) };
  };
  return { asked, fetchFn };
}
function fakeDb(tables) {
  const from = (name) => {
    const q = { filters: [], op: null };
    const api = {
      select: () => api, limit: () => api, gte: () => api,
      eq: (k, v) => { q.filters.push((r) => String(r[k]) === String(v)); return api; },
      update: (f) => { q.op = 'update'; q.fields = f; return api; },
      insert: (r) => { q.op = 'insert'; q.rows = [].concat(r); return api; },
      then: (ok, bad) => {
        const t = (tables[name] = tables[name] || []);
        if (q.op === 'insert') t.push(...q.rows);
        const found = t.filter((r) => q.filters.every((f) => f(r)));
        if (q.op === 'update') found.forEach((r) => Object.assign(r, q.fields));
        return Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok, bad);
      },
    };
    return api;
  };
  return { from };
}
const world = () => ({
  freelancers: [
    { id: 'f1', name: 'Gopi', profession: 'Videographer', phone: '90000 00001', area: 'Gachibowli' },
    { id: 'f2', name: 'Anil', profession: 'Reel creator', phone: '90000 00002', area: 'ECIL' },
    { id: 'f3', name: 'Kiran', profession: 'Reel creator', phone: '90000 00003', notes: 'Lives in Kompally, has a gimbal' },
    { id: 'f4', name: 'Zoya', profession: 'Editor', phone: '', notes: 'Works from home' },
  ],
  clients: [{ id: 'c1', name: 'Veto Power Fitness', status: 'Active', address: 'Road 5, Jubilee Hills' }, { id: 'c2', name: 'Icons', status: 'Active', address: '' }],
});
const fakeGemini = (text) => ({ key: 'K', fetch: async () => ({ status: 200, ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }) }) });

test('questions about who is near a place are understood', () => {
  assert.deepEqual(nearQuestion('who is near Rampally?'), { place: 'Rampally', job: null });
  assert.deepEqual(nearQuestion('nearest reel creator to Veto Power location'), { place: 'Veto Power', job: 'reel creator' });
  assert.deepEqual(nearQuestion('any videographers around ECIL please'), { place: 'ECIL', job: 'videographer' });
  for (const q of ['is the shoot near?', 'Icons is near completion', 'how many shoots this month']) assert.equal(nearQuestion(q), null, q);
  assert.ok(Math.abs(km({ lat: 17.46, lng: 78.62 }, { lat: 17.47, lng: 78.57 }) - 5.4) < 0.3);
});

test('freelancers come nearest first, areas are read from notes once, and clients mean their address', async () => {
  const t = world(), map = fakeMap();
  const r = await nearest(fakeDb(t), { place: 'Rampally', gemini: fakeGemini('{"Kiran":"Kompally","Zoya":null}'), fetchFn: map.fetchFn });
  assert.deepEqual(r.rows.map((x) => [x.name, x.area, x.km === null ? null : Math.round(x.km)]), [['Anil', 'ECIL', 5], ['Kiran', 'Kompally', 16], ['Gopi', 'Gachibowli', 29], ['Zoya', '', null]]);
  assert.equal(r.map, 'https://www.google.com/maps/search/?api=1&query=Rampally');
  assert.ok(map.asked.every((a) => a.agent === 'console-assistant/1.0' && !/gopi|anil|kiran|9000/i.test(a.q)), 'only place names go to the map');
  // The area read from the notes, and the place, are kept on the freelancer.
  assert.deepEqual([t.freelancers[2].area, t.freelancers[2].located_area, t.freelancers[2].lat], ['Kompally', 'Kompally', 17.54]);
  // Only reel creators, and a client's name uses its address.
  const r2 = await nearest(fakeDb(t), { place: 'Veto Power', job: 'reel creator', fetchFn: map.fetchFn });
  assert.equal(r2.place, 'Veto Power Fitness (Road 5, Jubilee Hills)');
  assert.deepEqual(r2.rows.map((x) => x.name), ['Kiran', 'Anil']);
  assert.match((await nearest(fakeDb(t), { place: 'Icons', fetchFn: map.fetchFn })).error, /Icons has no address/);
  assert.match((await nearest(fakeDb(t), { place: 'Atlantis', fetchFn: map.fetchFn })).error, /couldn't find “Atlantis”/);
  // The message: phone numbers only in private chats.
  const text = nearestText(r);
  assert.match(text, /^📍 Nearest to Rampally\n🗺 https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Rampally\n\n1\. Anil · Reel creator\n    📍 ECIL · about 5 km\n    📞 90000 00002\n2\. Kiran/);
  assert.match(text, /4\. Zoya · Editor\n    📍 area not saved/);
  assert.doesNotMatch(nearestText(r, { phones: false }), /📞/);
});

test('in Telegram, admins and managers ask who is near; other team members are not given freelancers', async () => {
  const t = { ...world(), people: [{ id: 'p1', name: 'Heena', job: 'Manager', telegram_chat_id: '111' }, { id: 'p2', name: 'Ravi', job: 'Videographer', telegram_chat_id: '222' }], agency_profile: [] };
  const calls = [];
  const tg = async (url, opts) => { calls.push([url.split('/').pop(), JSON.parse(opts.body || '{}')]); return { status: 200, json: async () => ({ ok: true, result: url.endsWith('getMe') ? { username: 'bot' } : true }) }; };
  const dm = (from, text) => ({ update_id: Math.floor(Math.random() * 1e9), message: { message_id: 1, text, chat: { id: from, type: 'private' }, from: { id: from } } });
  const map = fakeMap();
  assert.deepEqual(await handleUpdate(fakeDb(t), 'TOKEN', tg, dm(111, 'who is near Rampally?'), { geoFetch: map.fetchFn }), { nearest: 4 });
  assert.match(calls.filter((c) => c[0] === 'sendMessage').at(-1)[1].text, /^📍 Nearest to Rampally[\s\S]*1\. Anil[\s\S]*📞 90000 00002/);
  const r = await handleUpdate(fakeDb(t), 'TOKEN', tg, dm(222, 'who is near Rampally?'), { geoFetch: map.fetchFn });
  assert.equal(r.nearest, undefined, 'a videographer gets no freelancer list');
});
