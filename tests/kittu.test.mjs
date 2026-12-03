// Checks Kittu's server code with a pretend Claude and a pretend database. No real AI calls are made.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { schemas, run, explain, KITTU_MODEL } from '../api/console-documents.js';

const db = role => ({ from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: role ? { role } : null, error: null }) }; return q; } });
const claude = (reply = {}) => {
  const calls = [];
  return { calls, beta: { messages: { create: async p => { calls.push(p); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You have 2 shoots to go.' }], ...reply }; } } } };
};
const ask = (extra = {}) => schemas.parse({ action: 'kittu', question: ' How many shoots? ', snapshot: '{"clients":[]}', ...extra });

test('admins and managers get an answer, and everyone else is refused', async () => {
  for (const role of ['admin', 'manager']) {
    const c = claude();
    assert.deepEqual(await run(db(role), 'u1', ask(), { claude: c }), { answer: 'You have 2 shoots to go.', cut: false });
  }
  for (const role of ['client', 'employee', null]) {
    const c = claude();
    await assert.rejects(run(db(role), 'u1', ask(), { claude: c }), e => explain(e)[0] === 403 && /Only admins and managers/.test(e.message));
    assert.equal(c.calls.length, 0, 'Claude was asked for ' + role);
  }
});

test('without the API key, Kittu says it is not set up', async () => {
  await assert.rejects(run(db('admin'), 'u1', ask(), {}), e => explain(e)[0] === 503 && /Claude API key in Vercel/.test(e.message));
});

test('the request uses the right model, keeps the data reusable, and takes turns correctly', async () => {
  const c = claude();
  await run(db('admin'), 'u1', ask({ history: [
    { role: 'assistant', text: 'Hi' }, { role: 'user', text: 'First?' }, { role: 'user', text: 'Also this' },
    { role: 'assistant', text: 'Answer one' }, { role: 'user', text: 'Unanswered' },
  ] }), { claude: c });
  const p = c.calls[0];
  assert.equal(p.model, KITTU_MODEL);
  assert.equal(KITTU_MODEL, 'claude-opus-5-5');
  assert.deepEqual([p.fallbacks, p.betas, p.output_config, p.max_tokens], ['default', ['server-side-fallback-2026-07-01'], { effort: 'medium' }, 4000]);
  assert.equal(p.thinking, undefined);
  assert.match(p.system[0].text, /You are Kittu/);
  assert.equal(p.system[0].cache_control, undefined);
  assert.deepEqual(p.system[1], { type: 'text', text: 'Console data (JSON):\n{"clients":[]}', cache_control: { type: 'ephemeral' } });
  assert.deepEqual(p.messages, [
    { role: 'user', content: 'First?\n\nAlso this' }, { role: 'assistant', content: 'Answer one' }, { role: 'user', content: 'How many shoots?' }]);
});

test('refusals, cut-off answers and empty answers get a friendly reply', async () => {
  assert.match((await run(db('admin'), 'u1', ask(), { claude: claude({ stop_reason: 'refusal', content: [] }) })).answer, /can't help with that/);
  assert.deepEqual(await run(db('admin'), 'u1', ask(), { claude: claude({ stop_reason: 'max_tokens' }) }), { answer: 'You have 2 shoots to go.', cut: true });
  assert.match((await run(db('admin'), 'u1', ask(), { claude: claude({ content: [{ type: 'thinking', thinking: '' }] }) })).answer, /couldn't find an answer/);
});

test('problems with Claude show a clear message and never the details', () => {
  const as = C => Object.assign(Object.create(C.prototype), { message: 'secret detail sk-ant-123' });
  const cases = [[Anthropic.AuthenticationError, 503, /check the Claude API key/], [Anthropic.PermissionDeniedError, 503, /check the Claude API key/],
    [Anthropic.RateLimitError, 429, /busy/], [Anthropic.BadRequestError, 503, /credit/], [Anthropic.InternalServerError, 503, /couldn't reach Claude/],
    [Anthropic.APIConnectionError, 503, /couldn't reach Claude/], [Anthropic.APIError, 503, /couldn't answer right now/]];
  for (const [C, status, re] of cases) {
    const [s, m] = explain(as(C));
    assert.equal(s, status, C.name);
    assert.match(m, re, C.name);
    assert.doesNotMatch(m, /secret|sk-ant/);
  }
});

test('questions, data and history are limited in size', () => {
  const bad = x => !schemas.safeParse({ action: 'kittu', question: 'Hi', snapshot: '{}', ...x }).success;
  assert.ok(bad({ question: '   ' }));
  assert.ok(bad({ question: 'x'.repeat(2001) }));
  assert.ok(bad({ snapshot: 'x'.repeat(400001) }));
  assert.ok(bad({ history: Array(21).fill({ role: 'user', text: 'x' }) }));
  assert.ok(bad({ history: [{ role: 'system', text: 'x' }] }));
  assert.ok(!bad({ history: Array(20).fill({ role: 'user', text: 'x' }) }));
});
