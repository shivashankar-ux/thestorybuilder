// Runs the console's own month rules, taken from the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const page = fs.readFileSync(new URL('../public/db/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const part = (from, to) => { const a = page.indexOf(from), b = page.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return page.slice(a, b); };
const code = ['const iso=', 'const fromIso=', 'const addMonths=', 'const isRet='].map(x => part(x, '\n')).join('\n') + '\n' + part('/* Months are written like', '\nconst itemsOf=').replace(/\nconst daysLeft=.*/, '');
const load = (today, items = []) => new Function('state', 'now', code + '\nreturn {mkey,madd,mrange,planMonths,reelTarget,reelRate,isMonthly,keepMonths,defaultMonth,fromIso,addMonths};')({ items }, () => new Date(today + 'T12:00:00').getTime());
const client = (M, start, months = 1, more = {}) => ({ id: 'c', start: M.fromIso(start), end: months ? M.addMonths(M.fromIso(start), months) : null, months, service: 'Video content', status: 'Active', reels: null, plan: {}, ...more });

test('a plan covers one calendar month for each month paid for', () => {
  const M = load('2026-12-02');
  const covers = (start, n) => M.planMonths(client(M, start, n)).join();
  assert.equal(covers('2026-11-27', 1), '2026-12');
  assert.equal(covers('2026-12-05', 1), '2026-12');
  assert.equal(covers('2026-12-05', 3), '2026-12,2027-01,2027-02');
  for (let day = 1; day <= 28; day++) for (const n of [1, 3, 6, 12])
    assert.equal(M.planMonths(client(M, '2026-11-' + String(day).padStart(2, '0'), n)).length, n, day + ' / ' + n);
  for (const d of ['2027-01-29', '2027-01-30', '2027-01-31', '2026-12-31']) assert.equal(M.planMonths(client(M, d, 1)).length, 1, d);
  assert.deepEqual(M.planMonths(client(M, '2026-12-20', 1, { end: M.fromIso('2027-01-10') })), ['2027-01']);
  assert.deepEqual(M.planMonths(client(M, '2026-12-01', 0)), []);
  assert.equal(M.madd('2026-12', 1), '2027-01');
  assert.equal(M.madd('2027-01', -1), '2026-12');
});

test('video retainers get 4 a month, and other work gets none unless a number is set', () => {
  const M = load('2026-12-02');
  assert.equal(M.reelTarget(client(M, '2026-12-05'), '2026-12'), 4);
  assert.equal(M.reelTarget(client(M, '2026-12-05'), '2027-01'), 0);
  assert.equal(M.reelTarget(client(M, '2026-12-05', 1, { reels: 8 }), '2026-12'), 8);
  assert.equal(M.reelTarget(client(M, '2026-12-05', 1, { reels: 0 }), '2026-12'), 0);
  assert.equal(M.isMonthly(client(M, '2026-12-05', 1, { service: 'Website' })), false);
  assert.equal(M.isMonthly(client(M, '2026-12-05', 1, { service: 'Social media', reels: 4 })), true);
  assert.equal(M.isMonthly(client(M, '2026-12-05', 0, { reels: 4 })), false);
  assert.equal(M.reelTarget(client(M, '2026-12-05', 1, { status: 'On hold' }), '2026-12'), 0);
});

test('a new monthly number changes this month and later, but not earlier months', () => {
  const M = load('2026-12-10'), was = client(M, '2026-11-05', 3), c = { ...was, reels: 6 };
  M.keepMonths(was, c);
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02'].map(m => M.reelTarget(c, m)), [4, 6, 6, 0]);
  assert.deepEqual(was.plan, {});
});

test('renewing keeps every month of the old plan, even when renewed early', () => {
  const M = load('2026-12-10'), was = client(M, '2026-11-27', 3);
  const c = { ...was, start: was.end, end: M.addMonths(was.end, 3) };
  M.keepMonths(was, c, true);
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'].map(m => M.reelTarget(c, m)), [0, 4, 4, 4, 4, 4, 4, 0]);
  // Changing the number after renewing also changes the rest of the old plan.
  const d = { ...c, reels: 5 };
  M.keepMonths(c, d);
  assert.deepEqual(['2026-12', '2027-01', '2027-03'].map(m => M.reelTarget(d, m)), [5, 5, 5]);
});

test('renewing late leaves the gap empty, and an earlier start date fills it', () => {
  const M = load('2027-02-03'), expired = client(M, '2026-11-05', 1);
  const edited = { ...expired };
  M.keepMonths(expired, edited);
  const late = { ...edited, start: M.fromIso('2027-02-05'), end: M.fromIso('2027-03-05') };
  M.keepMonths(edited, late, true);
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02'].map(m => M.reelTarget(late, m)), [4, 0, 0, 4]);
  const early = { ...edited, start: M.fromIso('2026-12-05'), end: M.fromIso('2027-03-05') };
  M.keepMonths(edited, early, true);
  assert.deepEqual(['2026-11', '2026-12', '2027-01', '2027-02'].map(m => M.reelTarget(early, m)), [4, 4, 4, 4]);
});

test('putting a client on hold keeps this month, and the months on hold stay empty', () => {
  const dec = load('2026-12-10'), was = client(dec, '2026-11-05', 6), hold = { ...was, status: 'On hold' };
  dec.keepMonths(was, hold);
  assert.deepEqual(['2026-11', '2026-12', '2027-01'].map(m => dec.reelTarget(hold, m)), [4, 4, 0]);
  const feb = load('2027-02-10'), back = { ...hold, status: 'Active' };
  feb.keepMonths(hold, back);
  assert.deepEqual(['2026-12', '2027-01', '2027-02'].map(m => feb.reelTarget(back, m)), [4, 0, 4]);
});

test('correcting a start date removes earlier months only if they have no reels', () => {
  for (const [items, want] of [[[], 0], [[{ c: 'c', month: '2026-11' }], 4]]) {
    const M = load('2026-12-10', items), was = client(M, '2026-11-05', 3), c = { ...was, start: M.fromIso('2026-12-05'), end: M.fromIso('2027-03-05') };
    M.keepMonths(was, c);
    assert.equal(M.reelTarget(c, '2026-11'), want);
  }
});

test('new content goes into this month, or the first month of a plan that hasn\'t started', () => {
  const M = load('2026-11-28');
  assert.equal(M.defaultMonth(client(M, '2026-11-05')), '2026-11');
  assert.equal(M.defaultMonth(client(M, '2026-11-27')), '2026-12');
  assert.equal(M.defaultMonth(client(M, '2026-11-27', 0)), '2026-11');
  assert.equal(M.defaultMonth(undefined), '2026-11');
});
