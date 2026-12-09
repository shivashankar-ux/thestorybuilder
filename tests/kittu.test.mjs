// Checks Kittu's server code with a pretend Claude and a pretend database. No real AI calls are made.
import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { schemas, run, explain, KITTU_MODEL, GEMINI_MODELS } from '../api/console-documents.js';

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
  await assert.rejects(run(db('admin'), 'u1', ask(), {}), e => explain(e)[0] === 503 && /Gemini API key in Vercel/.test(e.message));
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

// A pretend Gemini: each model gives the reply listed for it, in order.
const gemini = replies => {
  const calls = [];
  const fetch = async (url, opts) => {
    const model = url.split('/models/')[1].split(':')[0];
    calls.wait = calls.wait || [];
    calls.push({ model, url, opts, body: JSON.parse(opts.body) });
    const r = replies[model] ?? replies['*'];
    if (r === 'timeout') throw new DOMException('timed out', 'TimeoutError');
    const [status, json] = r;
    return { status, ok: status >= 200 && status < 300, json: async () => json };
  };
  return { calls, ai: { gemini: { key: 'test-key', fetch } } };
};
const said = (text, extra = {}) => [200, { candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text }] }, finishReason: 'STOP', ...extra }] }];

test('Gemini: the request has the key, the rules, the data and the conversation', async () => {
  const g = gemini({ '*': said('2 shoots to go.') });
  const r = await run(db('manager'), 'u1', ask({ history: [{ role: 'user', text: 'Hi' }, { role: 'assistant', text: 'Hello' }] }), g.ai);
  assert.deepEqual(r, { answer: '2 shoots to go.', cut: false });
  const c = g.calls[0];
  assert.equal(c.model, 'gemini-3.5-flash-lite');
  assert.equal(c.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(c.opts.headers['x-goog-api-key'], 'test-key');
  assert.ok(!c.url.includes('test-key'), 'the key must not be in the address');
  assert.match(c.body.systemInstruction.parts[0].text, /^You are Kittu[\s\S]*Console data \(JSON\):\n\{"clients":\[\]\}$/);
  assert.deepEqual(c.body.contents, [
    { role: 'user', parts: [{ text: 'Hi' }] }, { role: 'model', parts: [{ text: 'Hello' }] }, { role: 'user', parts: [{ text: 'How many shoots?' }] }]);
  assert.deepEqual(c.body.generationConfig, { maxOutputTokens: 4000, thinkingConfig: { thinkingLevel: 'MINIMAL' } });
  assert.match(c.body.systemInstruction.parts[0].text, /Start with "facts"[\s\S]*Never recount/);
});

test('Gemini: a busy model is skipped and the next one answers', async () => {
  const ids = GEMINI_MODELS.map(m => m.id);
  const g = gemini({ [ids[0]]: [503, { error: { message: 'high demand' } }], [ids[1]]: 'timeout', [ids[2]]: said('From the third model') });
  assert.equal((await run(db('admin'), 'u1', ask(), g.ai)).answer, 'From the third model');
  assert.deepEqual(g.calls.map(c => c.model), ids.slice(0, 3));
  assert.deepEqual(g.calls.map(c => c.body.generationConfig.thinkingConfig.thinkingLevel), ['MINIMAL', 'LOW', 'LOW']);
  // No model may hold up the answer for long. The last one, Google's "latest Flash", is sent without a thinking setting.
  assert.ok(GEMINI_MODELS.every(m => m.wait <= 25 * 1000));
  assert.deepEqual(GEMINI_MODELS.at(-1), { id: 'gemini-flash-latest', thinking: null, wait: 25 * 1000 });
  const g2 = gemini({ [ids[0]]: [429, {}], '*': said('Second') });
  assert.equal((await run(db('admin'), 'u1', ask(), g2.ai)).answer, 'Second');
});

test('Gemini: all busy, a wrong key, blocked or cut-off answers show clear messages', async () => {
  const fails = async (replies, status, re) => {
    const g = gemini(replies);
    await assert.rejects(run(db('admin'), 'u1', ask(), g.ai), e => { const [s, m] = explain(e); return s === status && re.test(m) && !/test-key/.test(m); });
    return g;
  };
  // All busy: every model is tried twice, with a short pause, and the message never says "busy".
  const busy = await fails({ '*': [503, {}] }, 503, /^Kittu is taking longer than usual right now/);
  assert.equal(busy.calls.length, GEMINI_MODELS.length * 2);
  assert.equal(busy.calls.at(-1).body.generationConfig.thinkingConfig, undefined);
  const wrong = await fails({ '*': [400, { error: { message: 'API key not valid. Please pass a valid API key.' } }] }, 503, /check the GEMINI_API_KEY/);
  assert.equal(wrong.calls.length, 1, 'a wrong key should not be tried on every model');
  await fails({ '*': [403, {}] }, 503, /check the GEMINI_API_KEY/);
  await fails({ '*': [400, { error: { message: 'Invalid argument' } }] }, 503, /couldn't answer right now/);
  for (const reply of [[200, { promptFeedback: { blockReason: 'SAFETY' } }], [200, { candidates: [{ finishReason: 'SAFETY' }] }], [200, { candidates: [] }]])
    assert.match((await run(db('admin'), 'u1', ask(), gemini({ '*': reply }).ai)).answer, /can't help with that/);
  assert.deepEqual(await run(db('admin'), 'u1', ask(), gemini({ '*': said('Part of it', { finishReason: 'MAX_TOKENS' }) }).ai), { answer: 'Part of it', cut: true });
  assert.match((await run(db('admin'), 'u1', ask(), gemini({ '*': said('') }).ai)).answer, /couldn't find an answer/);
});

test('Gemini: only admins and managers, and nothing is sent for anyone else', async () => {
  for (const role of ['client', 'employee', null]) {
    const g = gemini({ '*': said('x') });
    await assert.rejects(run(db(role), 'u1', ask(), g.ai), e => explain(e)[0] === 403);
    assert.equal(g.calls.length, 0);
  }
});
