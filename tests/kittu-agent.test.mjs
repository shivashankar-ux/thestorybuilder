// Kittu on Claude, with a pretend Claude and a pretend database. No real AI calls are made.
import test from "node:test";
import assert from "node:assert/strict";
import { AGENT_MODEL, AGENT_TOOLS, CHANGES, canChange, checkChange, find, indiaTime, kittuAgent, kittuConfirm } from "../api/_kittu-agent.js";

const NOW = Date.UTC(2026, 11, 22, 6, 0);

function fakeDb(tables) {
  const from = (name) => {
    const f = [];
    let op = null, rows = null, fields = null, lim = Infinity;
    const api = {
      select: () => api, order: () => api, limit: (n) => { lim = n; return api; },
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      in: (k, vs) => { f.push((r) => vs.map(String).includes(String(r[k]))); return api; },
      gte: (k, v) => { f.push((r) => String(r[k]) >= String(v)); return api; },
      ilike: (k, pat) => { const w = pat.replace(/%/g, "").trim().toLowerCase(); f.push((r) => String(r[k] || "").toLowerCase().includes(w)); return api; },
      insert: (r) => { op = "insert"; rows = [].concat(r).map((x, i) => ({ id: x.id || name + "-" + ((tables[name] || []).length + i), created_at: new Date(NOW).toISOString(), ...x })); return api; },
      update: (x) => { op = "update"; fields = x; return api; },
      delete: () => { op = "delete"; return api; },
      then: (ok, no) => {
        const t = (tables[name] = tables[name] || []);
        if (op === "insert") { t.push(...rows); return Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(ok, no); }
        const found = t.filter((r) => f.every((g) => g(r)));
        if (op === "update") found.forEach((r) => Object.assign(r, fields));
        if (op === "delete") tables[name] = t.filter((r) => !found.includes(r));
        return Promise.resolve({ data: found.slice(0, lim).map((r) => ({ ...r })), error: null }).then(ok, no);
      },
    };
    return api;
  };
  return { from };
}
const world = () => ({
  console_user_settings: [{ user_id: "adm", whatsapp_number: "+918341928526" }],
  console_leads: [
    { id: "11111111-1111-1111-1111-111111111111", name: "Chinna", business_name: "Interior business", phone: "919948049490", status: "New", created_by: "adm", assigned_to: "adm", created_at: "2026-12-17T06:00:00Z",
      meta_raw: { platform: "ig", field_data: [{ name: "full_name", values: ["Chinnaiah K"] }] } },
  ],
  console_lead_activity: [], clients: [{ id: "c1", name: "Ravi Gym", status: "Active", visit_dates: {} }],
  invoices: [{ id: "i1", invoice_no: "TSB-12", amount: 25000, paid: false, client_id: "c1", due_date: "2026-12-05" }],
  content_items: [{ id: "r1", title: "Gym tour reel", stage: "shot", client_id: "c1", month: "2026-12" }],
  tasks: [], people: [{ id: "p1", name: "Heena", job: "Manager" }], activity_log: [],
  console_kittu_memory: [], console_kittu_turns: [], console_kittu_actions: [],
});
const ADMIN = { id: "adm", role: "admin", name: "Shiva" }, MANAGER = { id: "mgr", role: "manager", name: "Heena" };

// A pretend Claude that plays the given steps: each is a list of tool calls, or a final text.
function claude(steps) {
  const calls = [];
  let i = 0;
  return { calls, beta: { messages: { create: async (p) => {
    calls.push(JSON.parse(JSON.stringify(p)));
    const step = steps[i++];
    if (typeof step === "string") return { stop_reason: "end_turn", content: [{ type: "text", text: step }] };
    return { stop_reason: "tool_use", content: step.map((t, n) => ({ type: "tool_use", id: "t" + i + n, name: t[0], input: t[1] })) };
  } } } };
}
const change = (c) => ({ id: null, status: null, stage: null, date: null, month: null, note: null, name: null, phone: null, title: null, person_id: null, client_id: null, ...c });
const LEAD = "11111111-1111-1111-1111-111111111111";

test("Kittu runs on Claude Opus 5.5 with its tools; clients and people the admin gave no access can't use it", async () => {
  assert.equal(AGENT_MODEL, "claude-opus-5-5");
  assert.ok(AGENT_TOOLS.every((t) => t.input_schema.additionalProperties === false));
  // Claude refuses a request whose strict tools have too many either-or (nullable) fields; keep strict tools to simple ones.
  const unions = (o) => (o && typeof o === "object" ? (Array.isArray(o.type) || o.anyOf ? 1 : 0) + Object.values(o).reduce((n, v) => n + unions(v), 0) : 0);
  assert.ok(AGENT_TOOLS.filter((t) => t.strict).reduce((n, t) => n + unions(t.input_schema), 0) <= 16);
  const t = world(), c = claude(["hi"]);
  assert.match((await kittuAgent(fakeDb(t), c, { id: "cl", role: "client", name: "C" }, { question: "x", snapshot: "{}", now: NOW })).answer, /don't have access/);
  t.console_ai_permissions = [{ user_id: "e", perms: Object.fromEntries(["clients", "reels", "tasks", "notes", "leads", "invoices", "freelancers", "expenses", "team", "activity"].map((k) => [k, "none"])) }];
  assert.match((await kittuAgent(fakeDb(t), c, { id: "e", role: "employee", name: "E" }, { question: "x", snapshot: "{}", now: NOW })).answer, /don't have access/);
  assert.equal(c.calls.length, 0);
});

test("usual access: managers do leads, tasks, reels and visits; team members only tasks; only admins client status and invoices", () => {
  for (const t of ["lead_status", "lead_follow_up", "lead_note", "lead_add", "task_add", "task_done", "reel_stage", "client_visit"]) assert.ok(canChange("manager", t), t);
  for (const t of ["client_status", "invoice_paid"]) { assert.ok(!canChange("manager", t), t); assert.ok(canChange("admin", t), t); }
  for (const t of ["task_add", "task_done"]) assert.ok(canChange("employee", t), t);
  for (const t of ["lead_status", "reel_stage", "client_status", "invoice_paid"]) assert.ok(!canChange("employee", t), t);
  for (const t of Object.keys(CHANGES)) assert.ok(!canChange("client", t, "tasks"), t);
});

test("a change is only prepared; it happens after the person who asked taps Yes, once", async () => {
  const t = world(), db = fakeDb(t);
  const c = claude([[["find", { kind: "lead", text: "chinna" }]], [["propose_changes", { changes: [change({ type: "lead_status", id: LEAD, status: "Contacted" })] }]], "I'll mark Chinna as Contacted. Tap Yes to confirm."]);
  const r = await kittuAgent(db, c, ADMIN, { question: "mark chinna contacted", snapshot: "{}", now: NOW });
  assert.match(r.answer, /Tap Yes/);
  assert.deepEqual(r.action.lines, ["Lead Chinna: New → Contacted"]);
  assert.equal(t.console_leads[0].status, "New", "nothing changed yet");
  assert.equal(c.calls[0].model, "claude-opus-5-5");
  assert.equal(c.calls[0].system[1].cache_control.type, "ephemeral", "the data is cached");
  // Someone else can't confirm it.
  assert.match((await kittuConfirm(db, MANAGER, r.action.id, true, { now: NOW })).text, /couldn't find/);
  assert.equal(t.console_leads[0].status, "New");
  const yes = await kittuConfirm(db, ADMIN, r.action.id, true, { now: NOW + 60000 });
  assert.equal(yes.done, true);
  assert.match(yes.text, /✅ Lead Chinna: New → Contacted/);
  assert.equal(t.console_leads[0].status, "Contacted");
  assert.ok(t.console_leads[0].last_contacted_at);
  assert.equal(t.console_lead_activity.at(-1).type, "Status Change");
  assert.match((await kittuConfirm(db, ADMIN, r.action.id, true, { now: NOW + 70000 })).text, /already/);
  assert.ok(t.console_kittu_turns.length >= 3, "the chat is remembered");
});

test("Cancel changes nothing, and a Yes after 30 minutes is refused", async () => {
  const t = world(), db = fakeDb(t);
  const go = async () => (await kittuAgent(db, claude([[["propose_changes", { changes: [change({ type: "client_status", id: "c1", status: "On hold" })] }]], "Tap Yes."]), ADMIN, { question: "pause ravi gym", snapshot: "{}", now: NOW })).action;
  const a = await go();
  assert.equal((await kittuConfirm(db, ADMIN, a.id, false, { now: NOW })).done, false);
  assert.equal(t.clients[0].status, "Active");
  const b = await go();
  assert.match((await kittuConfirm(db, ADMIN, b.id, true, { now: NOW + 31 * 60000 })).text, /30 minutes/);
  assert.equal(t.clients[0].status, "Active");
});

test("a manager can't prepare admin-only changes, even if Claude tries", async () => {
  const t = world(), db = fakeDb(t);
  const c = claude([[["propose_changes", { changes: [change({ type: "invoice_paid", id: "i1" })] }]], "Only an admin can do that."]);
  const r = await kittuAgent(db, c, MANAGER, { question: "mark invoice paid", snapshot: "{}", now: NOW });
  assert.equal(r.action, null);
  const result = c.calls[1].messages.at(-1).content[0];
  assert.equal(result.is_error, true);
  assert.match(result.content, /permission/);
  assert.equal(t.console_kittu_actions.length, 0);
  assert.equal(t.invoices[0].paid, false);
  // And a manager's search never shows invoices.
  assert.deepEqual(await find(db, MANAGER, { kind: "invoice", text: "ravi" }), { error: "Only admins can see invoices." });
});

test("a manager looking up leads gets the raw Meta view, never the names saved in the console", async () => {
  const db = fakeDb(world());
  const [l] = await find(db, MANAGER, { kind: "lead", text: "99480" });
  assert.equal(l.name, "Chinnaiah K");
  assert.equal(l.business, null);
  const [a] = await find(db, ADMIN, { kind: "lead", text: "chinna" });
  assert.deepEqual([a.name, a.business], ["Chinna", "Interior business"]);
});

test("Kittu remembers: a saved fact comes back with the next question", async () => {
  const t = world(), db = fakeDb(t);
  await kittuAgent(db, claude([[["remember", { fact: "Ravi Gym shoots only on Sundays." }]], "Got it, I'll remember."]), ADMIN, { question: "remember ravi gym only shoots sundays", snapshot: "{}", now: NOW });
  assert.equal(t.console_kittu_memory[0].fact, "Ravi Gym shoots only on Sundays.");
  const c = claude(["Sunday."]);
  await kittuAgent(db, c, ADMIN, { question: "when can we shoot ravi gym?", snapshot: "{}", now: NOW + 1000 });
  const ctx = JSON.parse(c.calls[0].messages[0].content[0].text.replace(/^Context \(JSON\):\n/, ""));
  assert.equal(ctx.memories[0].fact, "Ravi Gym shoots only on Sundays.");
  assert.ok(ctx.recent_chat.some((m) => /remember ravi gym/.test(m.text)));
  // Memories are per person.
  const c2 = claude(["?"]);
  await kittuAgent(db, c2, MANAGER, { question: "x", snapshot: "{}", now: NOW + 2000 });
  assert.equal(JSON.parse(c2.calls[0].messages[0].content[0].text.replace(/^Context \(JSON\):\n/, "")).memories.length, 0);
});

test("checks before preparing: unknown records, bad statuses and stages are refused; reels move only from the stage shown", async () => {
  const t = world(), db = fakeDb(t);
  assert.match((await checkChange(db, ADMIN, change({ type: "lead_status", id: LEAD, status: "Hired" }))).why, /status/);
  assert.match((await checkChange(db, ADMIN, change({ type: "reel_stage", id: "nope", stage: "editing" }))).why, /wasn't found/);
  assert.match((await checkChange(db, ADMIN, change({ type: "lead_add", name: "X", phone: "123" }))).why, /phone/);
  const ok = await checkChange(db, MANAGER, change({ type: "reel_stage", id: "r1", stage: "editing" }));
  assert.equal(ok.line, "Reel Gym tour reel: Shot → Editing");
  const r = await kittuAgent(db, claude([[["propose_changes", { changes: [change({ type: "reel_stage", id: "r1", stage: "editing" })] }]], "Tap Yes."]), MANAGER, { question: "move it", snapshot: "{}", now: NOW });
  t.content_items[0].stage = "edit_sent"; // the editor moved it in the meantime
  const res = await kittuConfirm(db, MANAGER, r.action.id, true, { now: NOW });
  assert.match(res.text, /❌ .*changed in the meantime/);
  assert.equal(t.content_items[0].stage, "edit_sent");
  assert.equal(indiaTime("2026-12-24T15:30"), "2026-12-24T10:00:00.000Z");
  assert.equal(indiaTime("24 Dec"), null);
});
