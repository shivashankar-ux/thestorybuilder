// Every part of the console that Claude (the connector) and Kittu can work with, and who may read or change each one.
// The admin sets each person's access (none, read or change) per part; admins always have everything.
// Runs with the server key, so these rules are the only gate: every read and change is checked here.
// This file starts with "_", so Vercel doesn't count it as a separate function.
import { randomUUID } from "node:crypto";
import { addLead } from "./_leads.js";
import { hiddenNumbers, teamLead } from "./_team-leads.js";

export const LEVELS = ["none", "read", "change"];
const STAGE_KEYS = ["idea", "script_drafted", "script_sent", "script_approved", "shot", "editing", "edit_sent", "edit_approved", "posted"];

// Field kinds: text (max length), int, num, bool, date (YYYY-MM-DD), time (date and time), month (YYYY-MM), ref (an id in another part), one of a list.
const T = (max) => ({ kind: "text", max }), REF = (table) => ({ kind: "ref", table }), ONE = (list) => ({ kind: "one", list });
export const AREAS = {
  clients: { label: "Clients", table: "clients", name: "name", add: true, del: false,
    fields: { name: { ...T(120), need: true }, contact: T(120), phone: T(20), email: T(200), address: T(500), service: T(120), status: ONE(["Active", "On hold", "Completed"]),
      notes: T(2000), start_date: { kind: "date" }, end_date: { kind: "date" }, reels_per_month: { kind: "int" }, fee: { kind: "num", money: true } } },
  reels: { label: "Reels and shoots", table: "content_items", name: "title", add: true, del: true,
    fields: { title: { ...T(200), need: true }, client_id: { ...REF("clients"), need: true }, type: T(40), stage: ONE(STAGE_KEYS), month: { kind: "month" }, shoot_date: { kind: "time" },
      note: T(2000), planner_id: REF("people"), shooter_id: REF("people"), editor_id: REF("people"), video_link: T(500), post_link: T(500) } },
  tasks: { label: "Tasks", table: "tasks", name: "title", add: true, del: true,
    fields: { title: { ...T(200), need: true }, due_date: { kind: "date" }, done: { kind: "bool" }, owner_id: REF("people"), client_id: REF("clients"), note: T(1000) } },
  notes: { label: "My notes", table: "console_notes", name: "text", add: true, del: true, own: "owner_id",
    fields: { text: { ...T(5000), need: true }, client_id: REF("clients"), remind_at: { kind: "time" } } },
  leads: { label: "Leads", table: "console_leads", name: "name", add: true, del: false,
    fields: { name: T(120), phone: T(20), business_name: T(160), email: T(200), location: T(160), business_type: T(160), source: T(40),
      status: ONE(["New", "Contacted", "Interested", "Proposal Sent", "Negotiation", "Won", "Lost"]), priority: ONE(["Hot", "Warm", "Cold"]),
      next_follow_up_at: { kind: "time" }, follow_up_reason: T(160), lost_reason: T(160), last_note: T(2000), requirement: T(2000), campaign: T(160), category: T(60),
      expected_value: { kind: "num", money: true } } },
  invoices: { label: "Invoices and payments", table: "invoices", name: "invoice_no", add: true, del: true, money: true,
    fields: { invoice_no: { ...T(40), need: true }, client_id: { ...REF("clients"), need: true }, amount: { kind: "num", need: true }, due_date: { kind: "date", need: true }, paid: { kind: "bool" }, paid_on: { kind: "date" } } },
  freelancers: { label: "Freelancers", table: "freelancers", name: "name", add: true, del: false,
    fields: { name: { ...T(120), need: true }, profession: T(60), area: T(120), phone: T(20), notes: T(1000) } },
  expenses: { label: "Freelancer expenses", table: "freelancer_expenses", name: "type", add: true, del: true, money: true,
    fields: { freelancer_id: { ...REF("freelancers"), need: true }, type: T(60), amount: { kind: "num", need: true }, expense_date: { kind: "date" }, client_id: REF("clients"), note: T(500), paid: { kind: "bool" }, paid_on: { kind: "date" } } },
  team: { label: "Team", table: "people", name: "name", add: false, del: false, readOnly: true, fields: { name: T(120), job: T(60) } },
  activity: { label: "Activity log", table: "activity_log", name: "text", add: false, del: false, readOnly: true, fields: { who: T(120), text: T(500), client_id: REF("clients") } },
};
// Lead fields a non-admin may change only on leads they added themselves.
const LEAD_OWN = ["name", "phone", "business_name", "email", "location", "business_type", "source"];

// What each role gets until the admin changes it.
export const DEFAULTS = {
  manager: { clients: "read", reels: "change", tasks: "change", notes: "change", leads: "change", invoices: "none", freelancers: "read", expenses: "none", team: "read", activity: "read" },
  employee: { clients: "read", reels: "read", tasks: "change", notes: "change", leads: "none", invoices: "none", freelancers: "none", expenses: "none", team: "read", activity: "none" },
};

export function effectivePerms(role, saved) {
  if (role === "admin") return Object.fromEntries(Object.keys(AREAS).map((a) => [a, AREAS[a].readOnly ? "read" : "change"]));
  const base = DEFAULTS[role];
  if (!base) return Object.fromEntries(Object.keys(AREAS).map((a) => [a, "none"]));
  const out = {};
  for (const a of Object.keys(AREAS)) {
    const v = saved && LEVELS.includes(saved[a]) ? saved[a] : base[a];
    out[a] = AREAS[a].readOnly && v === "change" ? "read" : v;
  }
  return out;
}
export async function loadPerms(sb, me) {
  let saved = null;
  if (me.role !== "admin") {
    const { data } = await sb.from("console_ai_permissions").select("perms").eq("user_id", me.id).limit(1).then((r) => r, () => ({ data: null }));
    saved = data && data[0] && data[0].perms;
  }
  return { ...me, perms: effectivePerms(me.role, saved) };
}
export const can = (me, area, level = "read") => {
  const have = (me.perms || effectivePerms(me.role))[area] || "none";
  return level === "read" ? have !== "none" : have === "change";
};
export const anyAccess = (me) => Object.keys(AREAS).some((a) => can(me, a, "read"));

/* ----- reading ----- */
const like = (text) => "%" + String(text || "").replace(/[%_,()]/g, " ").trim().slice(0, 60) + "%";
async function names(sb, table, ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const { data } = await sb.from(table).select("id,name").in("id", list);
  return new Map((data || []).map((r) => [r.id, r.name]));
}

// area: which part. search: words in its name or title. client: a client's name. month: YYYY-MM (reels). limit: up to 100.
export async function readArea(sb, me, { area, search = "", client = "", month = "", limit = 30 } = {}) {
  const A = AREAS[area];
  if (!A) return { error: "Unknown part of the console." };
  if (!can(me, area, "read")) return { error: "You don't have access to " + A.label + ". Ask the admin." };
  const n = Math.max(1, Math.min(100, Number(limit) || 30));
  const money = can(me, "invoices", "read");
  if (area === "leads") {
    let all = (await sb.from("console_leads").select("*").order("created_at", { ascending: false }).limit(2000)).data || [];
    if (me.role !== "admin") { const hidden = await hiddenNumbers(sb); all = all.map((l) => teamLead(l, me.id, hidden)); }
    const w = String(search || "").toLowerCase(), digits = w.replace(/\D/g, "");
    const hit = all.filter((l) => !w || (digits.length >= 4 && String(l.phone || "").includes(digits.slice(-10))) || [l.name, l.business_name, l.campaign, l.status].join(" ").toLowerCase().includes(w));
    return { count: hit.length, rows: hit.slice(0, n).map((l) => ({ id: l.id, name: l.name || null, business: l.business_name || null, phone: l.phone ? "+" + l.phone : null, status: l.status,
      priority: l.priority || null, next_follow_up_at: l.next_follow_up_at || null, last_note: l.last_note || null, campaign: l.campaign || null, source: l.source || null, added: l.created_at,
      ...(money && l.expected_value ? { expected_value: l.expected_value } : {}) })) };
  }
  let q = sb.from(A.table).select("*");
  if (A.own) q = q.eq(A.own, me.id);
  if (search) q = q.ilike(A.name, like(search));
  if (client && A.fields.client_id) {
    const { data: cs } = await sb.from("clients").select("id").ilike("name", like(client)).limit(10);
    if (!(cs || []).length) return { count: 0, rows: [] };
    q = q.in("client_id", cs.map((c) => c.id));
  }
  if (month && area === "reels" && /^\d{4}-\d{2}$/.test(month)) q = q.eq("month", month);
  const order = { activity: "created_at", notes: "updated_at", reels: "month", tasks: "due_date", invoices: "due_date", expenses: "expense_date" }[area];
  if (order) q = q.order(order, { ascending: area === "tasks" || area === "invoices" });
  const { data, error } = await q.limit(n);
  if (error) throw error;
  const rows = data || [];
  const cl = await names(sb, "clients", rows.map((r) => r.client_id));
  const pp = await names(sb, "people", rows.flatMap((r) => [r.owner_id, r.planner_id, r.shooter_id, r.editor_id]));
  const fr = area === "expenses" ? await names(sb, "freelancers", rows.map((r) => r.freelancer_id)) : new Map();
  return { count: rows.length, rows: rows.map((r) => {
    const o = { id: r.id };
    for (const [k, f] of Object.entries(A.fields)) {
      if (f.money && !money) continue;
      if (r[k] === undefined || r[k] === null || r[k] === "") continue;
      o[k] = r[k];
      if (k === "client_id") o.client = cl.get(r[k]) || null;
      if (k === "freelancer_id") o.freelancer = fr.get(r[k]) || null;
      if (/^(owner|planner|shooter|editor)_id$/.test(k)) o[k.replace("_id", "")] = pp.get(r[k]) || null;
    }
    if (area === "clients" && r.visit_dates) o.visit_dates = r.visit_dates;
    if (area === "tasks" || area === "activity" || area === "notes") o.at = r.created_at || r.updated_at || null;
    return o;
  }) };
}

/* ----- changing ----- */
// Turns one value into what the database expects, or says what's wrong.
async function clean(sb, f, v) {
  if (v === null || v === undefined || v === "") return { v: null };
  const s = String(v).trim();
  switch (f.kind) {
    case "text": return { v: s.slice(0, f.max) };
    case "int": return /^-?\d+$/.test(s) ? { v: Number(s) } : { bad: "a whole number" };
    case "num": { const n = Number(s.replace(/[₹,\s]/g, "")); return isFinite(n) ? { v: n } : { bad: "a number" }; }
    case "bool": return /^(true|yes|1)$/i.test(s) ? { v: true } : /^(false|no|0)$/i.test(s) ? { v: false } : { bad: "yes or no" };
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { v: s } : { bad: "a date like 2026-12-24" };
    case "month": return /^\d{4}-(0[1-9]|1[0-2])$/.test(s) ? { v: s } : { bad: "a month like 2026-12" };
    case "time": {
      const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?/);
      const t = m && new Date(m[1] + "T" + (m[2] ? m[2] + ":" + m[3] : "10:00") + ":00+05:30");
      return t && !isNaN(t) ? { v: t.toISOString() } : { bad: "a date and time like 2026-12-24T16:00" };
    }
    case "one": return f.list.includes(s) ? { v: s } : { bad: "one of: " + f.list.join(", ") };
    case "ref": {
      const { data } = await sb.from(f.table).select("id").eq("id", s).limit(1);
      return data && data.length ? { v: s } : { bad: "an id from " + f.table };
    }
  }
  return { bad: "something else" };
}
const show = (k, v) => k + " = " + (v === null ? "(empty)" : typeof v === "string" ? "“" + v.slice(0, 80) + "”" : String(v));

// A change to any part: { area, op: add | update | delete, id, fields: [{ name, value }] }. Returns { ok, change, line } or { ok: false, why }.
export async function checkGeneric(sb, me, c) {
  const A = AREAS[c.area];
  if (!A) return { ok: false, why: "Unknown part of the console." };
  if (A.readOnly) return { ok: false, why: A.label + " can only be read here." };
  if (!can(me, c.area, "change")) return { ok: false, why: "You don't have permission to change " + A.label + ". Ask the admin." };
  const money = can(me, "invoices", "change");
  let row = null;
  if (c.op !== "add") {
    if (!c.id) return { ok: false, why: "Which one? Use read to get its id." };
    let q = sb.from(A.table).select("*").eq("id", String(c.id));
    if (A.own) q = q.eq(A.own, me.id);
    row = ((await q.limit(1)).data || [])[0];
    if (!row) return { ok: false, why: "That " + A.label.toLowerCase() + " record wasn't found." };
  }
  const label = row ? row[A.name] || row.business_name || row.phone || c.id : "";
  if (c.op === "delete") {
    if (!A.del) return { ok: false, why: A.label + " can't be deleted from here. Do it in the console." };
    return { ok: true, change: { kind: "generic", area: c.area, op: "delete", id: row.id }, line: A.label + ": delete “" + String(label).slice(0, 80) + "”" };
  }
  if (c.op === "add" && !A.add) return { ok: false, why: "New " + A.label.toLowerCase() + " can't be added from here." };
  const set = {};
  for (const { name, value } of c.fields || []) {
    const f = A.fields[name];
    if (!f) return { ok: false, why: "“" + name + "” isn't something that can be set on " + A.label + ". Allowed: " + Object.keys(A.fields).join(", ") + "." };
    if (f.money && !money) return { ok: false, why: "Only people with access to payments can set " + name + "." };
    if (c.area === "leads" && me.role !== "admin" && LEAD_OWN.includes(name) && row && row.created_by !== me.id) return { ok: false, why: "You can only change " + name + " on leads you added." };
    const r = await clean(sb, f, value);
    if (r.bad) return { ok: false, why: name + " must be " + r.bad + "." };
    set[name] = r.v;
  }
  if (c.op === "add") {
    const missing = Object.entries(A.fields).filter(([k, f]) => f.need && (set[k] === null || set[k] === undefined)).map(([k]) => k);
    if (c.area === "leads" && !set.phone && !set.email) missing.push("phone");
    if (missing.length) return { ok: false, why: "A new " + A.label.toLowerCase() + " record needs: " + missing.join(", ") + "." };
  } else if (!Object.keys(set).length) return { ok: false, why: "Nothing to change." };
  const line = c.op === "add" ? A.label + ": add " + Object.entries(set).map(([k, v]) => show(k, v)).join(", ")
    : A.label + " “" + String(label).slice(0, 60) + "”: " + Object.entries(set).map(([k, v]) => show(k, v)).join(", ");
  return { ok: true, change: { kind: "generic", area: c.area, op: c.op, id: row ? row.id : null, set }, line };
}

export async function doGeneric(sb, me, c, now = Date.now()) {
  const A = AREAS[c.area];
  if (!can(me, c.area, "change")) throw new Error("not allowed for you any more");
  const at = new Date(now).toISOString(), done = (r) => { if (r.error) throw r.error; if (!(r.data || []).length) throw new Error("it isn't there any more"); };
  const scope = (q) => (A.own ? q.eq(A.own, me.id) : q);
  if (c.op === "delete") { done(await scope(sb.from(A.table).delete().eq("id", c.id)).select("id")); return; }
  const set = { ...c.set };
  if (c.area === "tasks" && "done" in set) set.done_at = set.done ? at : null;
  if (c.area === "reels" && /_sent$/.test(set.stage || "")) set.sent_at = at;
  if (c.op === "update") { done(await scope(sb.from(A.table).update(set).eq("id", c.id)).select("id")); return; }
  if (c.area === "leads") {
    const phone = String(set.phone || "").replace(/\D/g, "");
    const { name, phone: _p, last_note, ...extra } = set;
    const r = await addLead(sb, { name, phone: phone ? (phone.length === 10 ? "91" + phone : phone) : null, note: last_note || "", source: set.source || "Other", by: { id: me.id, name: me.name }, now, how: "Added through Claude for " + me.name, extra });
    if (r.existing) throw new Error("a lead with that number or email already exists");
    if (r.client) throw new Error("that number is already a client");
    return;
  }
  const row = { id: randomUUID(), ...set };
  if (c.area === "notes") Object.assign(row, { owner_id: me.id, day: at.slice(0, 10), checks: [], color: "white" });
  if (c.area === "tasks") Object.assign(row, { done: !!set.done, added_by: me.name });
  if (c.area === "reels") Object.assign(row, { stage: set.stage || "idea", month: set.month || at.slice(0, 7), rev: 0 });
  if (c.area === "invoices") Object.assign(row, { paid: !!set.paid });
  if (c.area === "expenses") Object.assign(row, { paid: !!set.paid });
  done(await sb.from(A.table).insert(row).select("id"));
}
