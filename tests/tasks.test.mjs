// Runs the console's own voice-to-tasks rules, taken from the page, and the task SQL on a local Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const page = fs.readFileSync(new URL('../public/db/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const a = page.indexOf('/* Voice tasks: start */'), b = page.indexOf('/* Voice tasks: end */');
assert.ok(a > 0 && b > a, 'voice code not found');
const { parseTasks } = new Function(page.slice(a, b) + ';return {parseTasks}')();
const today = new Date(2026, 11, 3).getTime(); // a Thursday
const ctx = { today, people: [{ id: 'h', name: 'Heena' }, { id: 'r', name: 'Ravi Kumar' }, { id: 's', name: 'Sai' }, { id: 'x', name: 'Sai Ram' }], clients: [{ id: 'i', name: 'Icons' }, { id: 'v', name: 'Veto Power Fitness Hub' }] };
const day = t => (t == null ? null : new Date(t).toDateString().slice(4, 15));
const read = text => parseTasks(text, ctx).map(t => [t.title, t.note, day(t.due), t.owner, t.c]);

test('a spoken list becomes separate tasks with owners, clients, dates and notes', () => {
  assert.deepEqual(read('Heena to call Icons tomorrow about the new reels note they want a gym tour. Then send the invoice to Veto Power Fitness Hub by Friday'), [
    ['Call Icons about the new reels', 'They want a gym tour', 'Dec 04 2026', 'h', 'i'],
    ['Send the invoice to Veto Power Fitness Hub', '', 'Dec 04 2026', null, 'v'],
  ]);
  assert.deepEqual(read('ask Ravi to edit the Icons reels by 5th December because the client is travelling'), [['Edit the Icons reels', 'The client is travelling', 'Dec 05 2026', 'r', 'i']]);
  assert.deepEqual(read('renew veto power fitness hub plan next week also buy a new tripod'), [['Renew veto power fitness hub plan', '', 'Dec 07 2026', null, 'v'], ['Buy a new tripod', '', null, null, null]]);
  assert.deepEqual(read('okay so next task shoot at Icons on 10/12 and then upload the raw files in 3 days'), [['Shoot at Icons', '', 'Dec 10 2026', null, 'i'], ['Upload the raw files', '', 'Dec 06 2026', null, null]]);
  assert.deepEqual(read('Ravi Kumar should collect the payment end of month note ask for UPI'), [['Collect the payment', 'Ask for UPI', 'Dec 31 2026', 'r', null]]);
});

test('each pause or line is its own task', () => {
  assert.deepEqual(read('call the printer\npost the Icons reel today\n\n  \nbook the studio').map(t => t[0]), ['Call the printer', 'Post the Icons reel', 'Book the studio']);
  assert.deepEqual(read('um ok'), []);
  assert.deepEqual(read(''), []);
});

test('a name on its own is not an owner, and an unclear first name is not guessed', () => {
  assert.deepEqual(read('call Heena today'), [['Call Heena', '', 'Dec 03 2026', null, null]]);
  assert.equal(read('Sai to send the files')[0][3], 's');
  assert.equal(read('Sai Ram to send the files')[0][3], 'x');
  assert.deepEqual(read('please remember to post the reel on Monday for Ravi')[0], ['Post the reel', '', 'Dec 07 2026', 'r', null]);
  assert.equal(read('give it to Heena: check the edits')[0][3], 'h');
});

test('dates', () => {
  const due = t => read('pay rent ' + t)[0][2];
  assert.equal(due('today'), 'Dec 03 2026');
  assert.equal(due('day after tomorrow'), 'Dec 05 2026');
  assert.equal(due('on Thursday'), 'Dec 10 2026'); // said on a Thursday, so next week
  assert.equal(due('next Friday'), 'Dec 04 2026');
  assert.equal(due('this weekend'), 'Dec 05 2026');
  assert.equal(due('in two weeks'), 'Dec 17 2026');
  assert.equal(due('by January 3'), 'Jan 03 2027');
  assert.equal(due('on 2nd November'), 'Nov 02 2027'); // already passed this year
  assert.equal(due('on the 20th'), 'Dec 20 2026');
  assert.equal(due('on the 1st'), 'Jan 01 2027');
  assert.equal(due('on 31 February'), null);
  assert.equal(read('pay rent on 31 February')[0][0], 'Pay rent on 31 February');
  assert.equal(read('edit 2 reels')[0][2], null);
});

test('very long speech is cut to the saved limits', () => {
  const t = parseTasks('x'.repeat(500) + ' note ' + 'y'.repeat(3000), ctx)[0];
  assert.equal(t.title.length, 200);
  assert.equal(t.note.length, 2000);
});

test('task SQL adds the columns, keeps old tasks, and is safe to run again', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create table public.tasks (id uuid primary key default gen_random_uuid(), title text not null, due_date date, done boolean not null default false, owner_id uuid, client_id uuid, lead_id uuid, created_at timestamptz not null default now());
    alter table public.tasks enable row level security; grant select on public.tasks to authenticated;
    insert into public.tasks (title, done) values ('Old open', false), ('Old done', true);`);
  const sql = fs.readFileSync(new URL('../supabase/console-tasks.sql', import.meta.url), 'utf8');
  for (let i = 0; i < 2; i++) assert.deepEqual((await db.exec(sql)).at(-1).rows.map(r => r.result), ['OK', 'OK']);
  assert.deepEqual((await db.query('select title, done, note, done_at from public.tasks order by title')).rows, [
    { title: 'Old done', done: true, note: null, done_at: null }, { title: 'Old open', done: false, note: null, done_at: null }]);
  await assert.rejects(db.query("update public.tasks set note = $1", ['x'.repeat(2001)]), /check/);
});
