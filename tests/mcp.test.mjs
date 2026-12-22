// The console as an MCP server for Claude, with a pretend database. Each link acts as one person, with their role.
import test from "node:test";
import assert from "node:assert/strict";
import { MCP_TOOLS, MCP_URL, mcpCreate, mcpHandle, mcpLinks, mcpRevoke } from "../api/_mcp.js";

const NOW = Date.UTC(2026, 11, 22, 6, 0);
function fakeDb(tables) {
  const from = (name) => {
    const f = [];
    let op = null, rows = null, fields = null, lim = Infinity;
    const api = {
      select: () => api, order: () => api, limit: (n) => { lim = n; return api; },
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      is: (k, v) => { f.push((r) => (r[k] ?? null) === v); return api; },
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
  return { from, auth: { admin: { getUserById: async (id) => ({ data: { user: { email: id + "@example.com" } } }) } } };
}
const LEAD = "11111111-1111-1111-1111-111111111111";
const world = () => ({
  profiles: [{ id: "adm", role: "admin" }, { id: "mgr", role: "manager" }, { id: "emp", role: "employee" }],
  console_user_settings: [{ user_id: "adm", display_name: "Shiva", whatsapp_number: "+918341928526" }],
  console_leads: [
    { id: LEAD, name: "Chinna", business_name: "Interior business", phone: "919948049490", status: "Contacted", created_by: "adm", assigned_to: "adm", created_at: "2026-12-17T06:00:00Z",
      next_follow_up_at: "2026-12-21T10:00:00Z", meta_raw: { platform: "ig", field_data: [{ name: "full_name", values: ["Chinnaiah K"] }] } },
    { id: "22222222-2222-2222-2222-222222222222", name: "Later lead", phone: "919000000002", status: "New", created_by: "adm", created_at: "2026-12-18T06:00:00Z", next_follow_up_at: "2026-12-30T10:00:00Z" },
  ],
  console_lead_activity: [{ id: "a1", lead_id: LEAD, type: "Note", what_they_said: "Call me on 8341928526", created_by_name: "Shiva", created_at: "2026-12-17T07:00:00Z" }],
  clients: [{ id: "c1", name: "Ravi Gym", status: "Active", visit_dates: {} }],
  invoices: [{ id: "i1", invoice_no: "TSB-12", amount: 25000, paid: false, client_id: "c1", due_date: "2026-12-05", clients: { name: "Ravi Gym" } }],
  content_items: [], tasks: [], people: [], activity_log: [], console_notes: [],
  console_kittu_memory: [], console_kittu_turns: [], console_kittu_actions: [], console_mcp_tokens: [],
});
const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, params });
const call = async (db, token, name, args) => {
  const [status, out] = await mcpHandle(db, token, rpc("tools/call", { name, arguments: args }), { now: NOW });
  assert.equal(status, 200);
  return { ...out.result, data: JSON.parse(out.result.content[0].text) };
};
const linkFor = async (db, id) => (await mcpCreate(db, { id }, "Claude", NOW)).url.slice(MCP_URL.length);

test("a link works only while it exists and its person is an admin or manager", async () => {
  const t = world(), db = fakeDb(t);
  assert.equal((await mcpHandle(db, "nope", rpc("ping")))[0], 401);
  const token = await linkFor(db, "mgr");
  assert.ok(token.length >= 40);
  assert.ok(!JSON.stringify(t.console_mcp_tokens).includes(token), "only a hash is stored");
  assert.equal((await mcpHandle(db, token, rpc("ping")))[0], 200);
  t.profiles[1].role = "client";
  assert.equal((await mcpHandle(db, token, rpc("ping")))[0], 401, "a changed role stops it at once");
  t.profiles[1].role = "manager";
  const [{ id }] = (await mcpLinks(db, { id: "mgr" })).links;
  await mcpRevoke(db, { id: "mgr" }, id, NOW);
  assert.equal((await mcpHandle(db, token, rpc("ping")))[0], 401, "a removed link stops at once");
  // A team member's link works with what the admin allows; with nothing allowed, it doesn't work at all.
  const emp = await linkFor(db, "emp");
  assert.equal((await mcpHandle(db, emp, rpc("ping")))[0], 200);
  t.console_ai_permissions = [{ user_id: "emp", perms: { clients: "none", reels: "none", tasks: "none", notes: "none", team: "none" } }];
  assert.equal((await mcpHandle(db, emp, rpc("ping")))[0], 401);
});

test("it speaks MCP: initialize, notifications, tools/list and batches", async () => {
  const db = fakeDb(world()), token = await linkFor(db, "adm");
  const [, init] = await mcpHandle(db, token, rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-ai" } }));
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "story-builder-console");
  assert.match(init.result.instructions, /confirm_changes only after/);
  assert.deepEqual(await mcpHandle(db, token, { jsonrpc: "2.0", method: "notifications/initialized" }), [202, null]);
  const [, list] = await mcpHandle(db, token, rpc("tools/list"));
  assert.ok(list.result.tools.some((x) => x.name === "unpaid_invoices"));
  assert.ok(MCP_TOOLS.every((x) => x.inputSchema && x.inputSchema.type === "object" && x.annotations));
  const mgr = await linkFor(db, "mgr");
  const [, ml] = await mcpHandle(db, mgr, rpc("tools/list"));
  assert.ok(!ml.result.tools.some((x) => x.name === "unpaid_invoices"), "managers don't see the invoices tool");
  const [, batch] = await mcpHandle(db, token, [rpc("ping", {}, 1), rpc("nope", {}, 2)]);
  assert.equal(batch.length, 2);
  assert.equal(batch[1].error.code, -32601);
});

test("Claude prepares a change, and it happens only with confirm_changes, as that person", async () => {
  const t = world(), db = fakeDb(t), token = await linkFor(db, "adm");
  const change = { type: "lead_status", id: LEAD, status: "Interested", stage: null, date: null, month: null, note: null, name: null, phone: null, title: null, person_id: null, client_id: null };
  const p = await call(db, token, "propose_changes", { changes: [change] });
  assert.deepEqual(p.data.show_these_lines_and_ask_for_yes, ["Lead Chinna: Contacted → Interested"]);
  assert.equal(t.console_leads[0].status, "Contacted", "nothing changed yet");
  // Another person's link can't confirm it.
  const other = await linkFor(db, "mgr");
  assert.equal((await call(db, other, "confirm_changes", { action_id: p.data.action_id })).data.done, false);
  const c = await call(db, token, "confirm_changes", { action_id: p.data.action_id });
  assert.equal(c.data.done, true);
  assert.equal(t.console_leads[0].status, "Interested");
  assert.equal(t.console_lead_activity.at(-1).created_by_name, "Shiva");
});

test("managers get leads as Meta sent them, owner numbers hidden; only admins get invoices", async () => {
  const db = fakeDb(world()), mgr = await linkFor(db, "mgr"), adm = await linkFor(db, "adm");
  const l = await call(db, mgr, "list_leads", { follow_up: "overdue" });
  assert.equal(l.data.count, 1);
  assert.equal(l.data.leads[0].name, "Chinnaiah K");
  assert.equal(l.data.leads[0].business, null);
  const h = await call(db, mgr, "lead_history", { lead_id: LEAD });
  assert.equal(h.data.timeline[0].said, "Call me on [hidden]");
  assert.equal((await call(db, mgr, "unpaid_invoices", {})).isError, true);
  const inv = await call(db, adm, "unpaid_invoices", {});
  assert.deepEqual([inv.data.invoices[0].number, inv.data.invoices[0].client, inv.data.invoices[0].overdue], ["TSB-12", "Ravi Gym", true]);
  assert.equal((await call(db, adm, "list_leads", { status: "New" })).data.leads[0].name, "Later lead");
});

test("memories are kept per person and shared with Kittu", async () => {
  const t = world(), db = fakeDb(t), adm = await linkFor(db, "adm"), mgr = await linkFor(db, "mgr");
  await call(db, adm, "remember", { fact: "Ravi Gym shoots only on Sundays." });
  assert.equal((await call(db, adm, "memories", {})).data.memories[0].fact, "Ravi Gym shoots only on Sundays.");
  assert.equal((await call(db, mgr, "memories", {})).data.memories.length, 0);
  assert.equal(t.console_kittu_memory[0].owner, "adm");
});
