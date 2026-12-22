// Every part of the console through Claude and Kittu, and the admin's permissions for each person. Pretend database only.
import test from "node:test";
import assert from "node:assert/strict";
import { AREAS, DEFAULTS, can, checkGeneric, doGeneric, effectivePerms, loadPerms, readArea } from "../api/_console-areas.js";
import { kittuConfirm, proposeChanges } from "../api/_kittu-agent.js";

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
      insert: (r) => { op = "insert"; rows = [].concat(r).map((x) => ({ created_at: new Date(NOW).toISOString(), ...x })); return api; },
      upsert: (r) => { op = "insert"; rows = [].concat(r); return api; },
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
  clients: [{ id: "c1", name: "Ravi Gym", status: "Active", fee: 30000, phone: "9000000001" }],
  content_items: [{ id: "r1", title: "Gym tour reel", stage: "edit_approved", client_id: "c1", month: "2026-12" }],
  tasks: [], people: [{ id: "p1", name: "Heena", job: "Editor" }],
  console_notes: [{ id: "n1", owner_id: "adm", text: "Admin's private note" }, { id: "n2", owner_id: "mgr", text: "Manager's note" }],
  invoices: [{ id: "i1", invoice_no: "TSB-12", amount: 25000, paid: false, client_id: "c1", due_date: "2026-12-05" }],
  freelancers: [{ id: "f1", name: "Ramesh", profession: "Videographer" }], freelancer_expenses: [{ id: "x1", freelancer_id: "f1", amount: 2000, type: "Shoot", paid: false }],
  console_leads: [{ id: "l1", name: "Chinna", phone: "919948049490", status: "New", created_by: "adm" }], console_lead_activity: [],
  activity_log: [], console_ai_permissions: [], console_kittu_actions: [], console_kittu_turns: [],
});
const ADMIN = { id: "adm", role: "admin", name: "Shiva" };
const mgr = (perms) => ({ id: "mgr", role: "manager", name: "Heena", perms: effectivePerms("manager", perms) });
const f = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));

test("the admin has everything; others get their role's usual access until the admin changes it", () => {
  const a = effectivePerms("admin");
  for (const k of Object.keys(AREAS)) assert.equal(a[k], AREAS[k].readOnly ? "read" : "change", k);
  assert.deepEqual(effectivePerms("manager"), DEFAULTS.manager);
  assert.equal(effectivePerms("manager", { invoices: "change" }).invoices, "change");
  assert.equal(effectivePerms("manager", { team: "change" }).team, "read", "read-only parts stay read-only");
  assert.ok(Object.values(effectivePerms("client")).every((v) => v === "none"));
  assert.ok(Object.values(effectivePerms("someone")).every((v) => v === "none"));
});

test("saved permissions are loaded for everyone except the admin", async () => {
  const t = world();
  t.console_ai_permissions = [{ user_id: "mgr", perms: { leads: "none", invoices: "read" } }];
  const m = await loadPerms(fakeDb(t), { id: "mgr", role: "manager" });
  assert.equal(m.perms.leads, "none");
  assert.equal(m.perms.invoices, "read");
  assert.equal((await loadPerms(fakeDb(t), ADMIN)).perms.invoices, "change");
});

test("reading: only parts you may read, your own notes only, and money only with access to payments", async () => {
  const db = fakeDb(world());
  assert.match((await readArea(db, mgr(), { area: "invoices" })).error, /don't have access/);
  const c = (await readArea(db, mgr(), { area: "clients", search: "ravi" })).rows[0];
  assert.equal(c.name, "Ravi Gym");
  assert.equal(c.fee, undefined, "no fee without access to payments");
  assert.equal((await readArea(db, mgr({ invoices: "read" }), { area: "clients" })).rows[0].fee, 30000);
  assert.deepEqual((await readArea(db, mgr(), { area: "notes" })).rows.map((n) => n.text), ["Manager's note"]);
  const reels = await readArea(db, mgr(), { area: "reels", client: "ravi" });
  assert.deepEqual([reels.rows[0].title, reels.rows[0].client], ["Gym tour reel", "Ravi Gym"]);
  assert.equal((await readArea(db, ADMIN, { area: "invoices" })).rows[0].invoice_no, "TSB-12");
});

test("changing: needs Change access, allowed fields only, valid values, and no deleting clients or leads", async () => {
  const db = fakeDb(world());
  assert.match((await checkGeneric(db, mgr(), { area: "clients", op: "update", id: "c1", fields: f({ status: "On hold" }) })).why, /permission/);
  assert.match((await checkGeneric(db, ADMIN, { area: "clients", op: "update", id: "c1", fields: f({ password: "x" }) })).why, /isn't something that can be set/);
  assert.match((await checkGeneric(db, ADMIN, { area: "clients", op: "update", id: "c1", fields: f({ status: "Paused" }) })).why, /one of: Active, On hold, Completed/);
  assert.match((await checkGeneric(db, ADMIN, { area: "clients", op: "delete", id: "c1", fields: [] })).why, /can't be deleted/);
  assert.match((await checkGeneric(db, ADMIN, { area: "team", op: "update", id: "p1", fields: f({ name: "X" }) })).why, /only be read/);
  assert.match((await checkGeneric(db, mgr({ clients: "change" }), { area: "clients", op: "update", id: "c1", fields: f({ fee: "40000" }) })).why, /payments/);
  assert.match((await checkGeneric(db, ADMIN, { area: "tasks", op: "add", fields: f({ note: "x" }) })).why, /needs: title/);
  assert.match((await checkGeneric(db, ADMIN, { area: "tasks", op: "add", fields: f({ title: "Edit", owner_id: "nobody" }) })).why, /owner_id must be an id/);
  assert.match((await checkGeneric(db, mgr(), { area: "notes", op: "update", id: "n1", fields: f({ text: "hi" }) })).why, /wasn't found/, "someone else's note");
  assert.match((await checkGeneric(db, mgr(), { area: "leads", op: "update", id: "l1", fields: f({ phone: "911111111111" }) })).why, /only change phone on leads you added/);
  const ok = await checkGeneric(db, mgr(), { area: "leads", op: "update", id: "l1", fields: f({ status: "Contacted", next_follow_up_at: "2026-12-26T16:00" }) });
  assert.equal(ok.line, "Leads “Chinna”: status = “Contacted”, next_follow_up_at = “2026-12-26T10:30:00.000Z”");
});

test("doing: adds, updates and deletes land in the right place", async () => {
  const t = world(), db = fakeDb(t), m = mgr();
  const run = async (who, c) => { const r = await checkGeneric(db, who, c); assert.ok(r.ok, r.why); await doGeneric(db, who, r.change, NOW); };
  await run(m, { area: "tasks", op: "add", fields: f({ title: "Send edit to Ravi Gym", due_date: "2026-12-24", owner_id: "p1", client_id: "c1" }) });
  assert.deepEqual([t.tasks[0].title, t.tasks[0].owner_id, t.tasks[0].done, t.tasks[0].added_by], ["Send edit to Ravi Gym", "p1", false, "Heena"]);
  await run(m, { area: "tasks", op: "update", id: t.tasks[0].id, fields: f({ done: "yes" }) });
  assert.equal(t.tasks[0].done, true);
  assert.ok(t.tasks[0].done_at);
  await run(m, { area: "reels", op: "update", id: "r1", fields: f({ stage: "edit_sent" }) });
  assert.ok(t.content_items[0].sent_at);
  await run(m, { area: "notes", op: "add", fields: f({ text: "Call Ravi about Sunday shoot" }) });
  assert.equal(t.console_notes.at(-1).owner_id, "mgr");
  await run(ADMIN, { area: "expenses", op: "delete", id: "x1", fields: [] });
  assert.equal(t.freelancer_expenses.length, 0);
  await run(ADMIN, { area: "invoices", op: "update", id: "i1", fields: f({ paid: "true", paid_on: "2026-12-20" }) });
  assert.deepEqual([t.invoices[0].paid, t.invoices[0].paid_on], [true, "2026-12-20"]);
});

test("the admin can give a manager payments; it applies at once, and taking it away stops a waiting change", async () => {
  const t = world(), db = fakeDb(t);
  const before = await loadPerms(db, { id: "mgr", role: "manager", name: "Heena" });
  assert.ok(!can(before, "invoices", "change"));
  t.console_ai_permissions = [{ user_id: "mgr", perms: { invoices: "change" } }];
  const me = await loadPerms(db, { id: "mgr", role: "manager", name: "Heena" });
  const p = await proposeChanges(db, me, [{ type: "update", area: "invoices", id: "i1", fields: f({ paid: "yes" }) }], NOW);
  assert.ok(p.prepared, p.error);
  // The admin changes their mind before the manager says yes.
  t.console_ai_permissions = [{ user_id: "mgr", perms: { invoices: "read" } }];
  const r = await kittuConfirm(db, { id: "mgr", role: "manager", name: "Heena" }, p.action_id, true, { now: NOW });
  assert.match(r.text, /❌ .*not allowed for you any more/);
  assert.equal(t.invoices[0].paid, false);
});
