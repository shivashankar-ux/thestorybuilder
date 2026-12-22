// Kittu on Claude: answers from the console data, remembers what each person tells it, and proposes changes
// that only happen after the person taps Yes. Used by the console page and Telegram (both through console-invite.js).
// This file starts with "_", so Vercel doesn't count it as a separate function.
// Runs with the server key, so every permission is checked here, by role, before anything is read or changed.
import { randomUUID } from "node:crypto";
import { KITTU_RULES } from "./_kittu.js";
import { addLead } from "./_leads.js";
import { hiddenNumbers, teamLead } from "./_team-leads.js";
import { AREAS, anyAccess, can, checkGeneric, doGeneric, effectivePerms, loadPerms, readArea } from "./_console-areas.js";

export const AGENT_MODEL = "claude-opus-5-5";
const MAX_STEPS = 6;
const DEADLINE_MS = 45 * 1000;
const ACTION_TTL_MS = 30 * 60 * 1000;
const MEMORY_LIMIT = 150;
const TURNS = 12;

export const LEAD_STATUS = ["New", "Contacted", "Interested", "Proposal Sent", "Negotiation", "Won", "Lost"];
export const STAGES = { idea: "Idea", script_drafted: "Draft ready", script_sent: "Sent for approval", script_approved: "Approved to produce", shot: "Shot", editing: "Editing", edit_sent: "Edit sent", edit_approved: "Edit approved", posted: "Delivered" };
export const CLIENT_STATUS = ["Active", "On hold", "Completed"];

// Which part of the console each kind of change belongs to. The admin decides who may change each part
// (see _console-areas.js); it's checked when a change is prepared and again after the Yes.
export const CHANGES = {
  lead_status: "leads", lead_follow_up: "leads", lead_note: "leads", lead_add: "leads",
  task_add: "tasks", task_done: "tasks", reel_stage: "reels", client_visit: "reels",
  client_status: "clients", invoice_paid: "invoices", add: null, update: null, delete: null,
};
// who: a person with their permissions, or just a role (its usual permissions). area: for add, update and delete.
export const canChange = (who, type, area) => {
  const me = typeof who === "string" ? { role: who, perms: effectivePerms(who) } : who;
  const part = CHANGES[type] === undefined ? undefined : CHANGES[type] || area;
  return !!part && !!AREAS[part] && can(me, part, "change");
};

const AGENT_RULES = KITTU_RULES.replace(/- You can read the data, but you can't change anything\.[^\n]*\n/, "") + `

Memory and changes:
- "memories" below are things this person asked you to remember, or lasting facts they told you. Use them. When they tell you something worth keeping (a preference, a fact about a client, a lead or the team, or "remember …"), save it with remember, in one short sentence. Use forget when they say it's no longer true. Never save passwords, keys or bank details.
- "recent_chat" is your last few messages with this person, on the console or Telegram. Use it to understand what they mean.
- You can change things in the console, but only through propose_changes, and nothing changes until the person taps Yes. Before proposing, use find to get the exact record, and never guess an id. If several records match, ask which one.
- After propose_changes, say in one short line what will change and ask them to tap Yes to confirm. Never say a change is done: it isn't until they confirm.
- "can_use" lists each part of the console and whether this person can read it or change it; the admin decides this. Use read to look at any part they can read. For changes, use the special types (lead_status, task_add, reel_stage and so on) when they fit, or add, update and delete with an area and its fields for anything else.
- If they don't have access to a part, say the admin can give it to them under Connect Claude → Permissions.`;

const s = (v, n = 200) => (v == null ? "" : String(v)).slice(0, n);
const nul = (type) => ({ type: [type, "null"] });

export const AGENT_TOOLS = [
  {
    name: "read",
    description: "Read any part of the console this person can read: clients, reels (content and shoots), tasks, notes (their own), leads, invoices, freelancers, expenses, team or activity. Optional: search words, a client's name, a month (YYYY-MM, for reels), limit (up to 100). Returns ids and the field names to use for changes.",
    input_schema: { type: "object", additionalProperties: false, required: ["area", "search", "client", "month", "limit"], properties: {
      area: { type: "string", enum: Object.keys(AREAS) }, search: nul("string"), client: nul("string"), month: nul("string"), limit: nul("integer"),
    } },
  },
  {
    name: "find",
    description: "Find records in the console by name or words, to get their ids and current state before proposing a change. kind: client, lead, reel (a content item), task, invoice or person (a team member). Returns up to 10 matches.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["kind", "text"], properties: {
      kind: { type: "string", enum: ["client", "lead", "reel", "task", "invoice", "person"] },
      text: { type: "string", description: "Words to look for, like a name, a title or a phone number." },
    } },
  },
  {
    name: "remember",
    description: "Save one short fact or preference this person wants you to remember, for future chats.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["fact"], properties: { fact: { type: "string" } } },
  },
  {
    name: "forget",
    description: "Delete a saved memory by its id, when the person says it's wrong or no longer true.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["memory_id"], properties: { memory_id: { type: "string" } } },
  },
  {
    name: "propose_changes",
    description: "Prepare changes for the person to confirm. Nothing changes until they tap Yes. Use ids from find or read. " +
      "For any part of the console: add (area, fields), update (area, id, fields) or delete (area, id); fields is a list of {name, value} using the field names read returns. " +
      "Types: lead_status (id, status), lead_follow_up (id, date, note optional), lead_note (id, note), lead_add (name, phone, note optional), " +
      "task_add (title, date optional, person_id optional, client_id optional, note optional), task_done (id), reel_stage (id, stage), " +
      "client_visit (id = client id, month YYYY-MM, date YYYY-MM-DD), client_status (id, status), invoice_paid (id, date optional). Leave unused fields null.",
    input_schema: { type: "object", additionalProperties: false, required: ["changes"], properties: {
      changes: { type: "array", items: { type: "object", additionalProperties: false,
        required: ["type", "area", "fields", "id", "status", "stage", "date", "month", "note", "name", "phone", "title", "person_id", "client_id"],
        properties: {
          type: { type: "string", enum: Object.keys(CHANGES) },
          area: { type: ["string", "null"], enum: [...Object.keys(AREAS), null] },
          fields: { type: ["array", "null"], items: { type: "object", additionalProperties: false, required: ["name", "value"], properties: { name: { type: "string" }, value: nul("string") } } },
          id: nul("string"), status: nul("string"), stage: { type: ["string", "null"], enum: [...Object.keys(STAGES), null] },
          date: { ...nul("string"), description: "YYYY-MM-DD, or YYYY-MM-DDTHH:MM for a time (India time)." },
          month: nul("string"), note: nul("string"), name: nul("string"), phone: nul("string"), title: nul("string"),
          person_id: nul("string"), client_id: nul("string"),
        } } },
    } },
  },
];

const UUIDISH = /^[0-9a-zA-Z_-]{1,64}$/;
const one = async (q) => { const { data, error } = await q; if (error) throw error; return (data || [])[0] || null; };
const rows = async (q) => { const { data, error } = await q; if (error) throw error; return data || []; };
const day = (v) => (v ? String(v).slice(0, 10) : null);
const ist = (v) => (v ? new Date(v).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
// "2026-12-24" or "2026-12-24T15:30" in India time, as a real time.
export function indiaTime(v) {
  const m = String(v || "").match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!m) return null;
  const t = new Date(m[1] + "T" + (m[2] ? m[2] + ":" + m[3] : "10:00") + ":00+05:30");
  return isNaN(t) ? null : t.toISOString();
}
const like = (text) => "%" + String(text || "").replace(/[%_,()]/g, " ").trim().slice(0, 60) + "%";

/* ----- reading ----- */
export async function leadsFor(sb, me) {
  const all = await rows(sb.from("console_leads").select("*").order("created_at", { ascending: false }).limit(2000));
  if (me.role === "admin") return all;
  const hidden = await hiddenNumbers(sb);
  return all.map((l) => ({ ...teamLead(l, me.id, hidden), _raw: l }));
}

const FIND_AREA = { client: "clients", lead: "leads", reel: "reels", task: "tasks", invoice: "invoices", person: "team" };
export async function find(sb, me, { kind, text }) {
  if (FIND_AREA[kind] && me.perms && !can(me, FIND_AREA[kind], "read")) return { error: "You don't have access to " + AREAS[FIND_AREA[kind]].label + ". Ask the admin." };
  const words = String(text || "").toLowerCase().trim();
  const has = (...v) => !words || words.split(/\s+/).every((w) => v.join(" ").toLowerCase().includes(w));
  if (kind === "client") {
    return (await rows(sb.from("clients").select("id,name,status,service,start_date,end_date,visit_dates").ilike("name", like(text)).limit(10)))
      .map((c) => ({ id: c.id, name: c.name, status: c.status, service: c.service, visit_dates: c.visit_dates || {} }));
  }
  if (kind === "person") return (await rows(sb.from("people").select("id,name,job").ilike("name", like(text)).limit(10))).map((p) => ({ id: p.id, name: p.name, job: p.job }));
  if (kind === "reel") {
    const items = await rows(sb.from("content_items").select("id,title,stage,month,client_id,clients(name)").ilike("title", like(text)).limit(10));
    const extra = items.length ? [] : await rows(sb.from("clients").select("id").ilike("name", like(text)).limit(3)).then((cs) =>
      cs.length ? rows(sb.from("content_items").select("id,title,stage,month,client_id,clients(name)").in("client_id", cs.map((c) => c.id)).order("month", { ascending: false }).limit(10)) : []);
    return items.concat(extra).map((r) => ({ id: r.id, title: r.title, client: r.clients ? r.clients.name : null, month: r.month, stage: STAGES[r.stage] || r.stage, stage_key: r.stage }));
  }
  if (kind === "task") {
    return (await rows(sb.from("tasks").select("id,title,due_date,done,owner_id,client_id").ilike("title", like(text)).limit(10)))
      .map((t) => ({ id: t.id, title: t.title, due: t.due_date, done: !!t.done }));
  }
  if (kind === "invoice") {
    if (me.perms ? !can(me, "invoices", "read") : me.role !== "admin") return { error: "Only admins can see invoices." };
    const cs = await rows(sb.from("clients").select("id,name").ilike("name", like(text)).limit(5));
    const inv = await rows(cs.length ? sb.from("invoices").select("id,invoice_no,amount,due_date,paid,client_id").in("client_id", cs.map((c) => c.id)).limit(10)
      : sb.from("invoices").select("id,invoice_no,amount,due_date,paid,client_id").ilike("invoice_no", like(text)).limit(10));
    return inv.map((i) => ({ id: i.id, number: i.invoice_no, client: (cs.find((c) => c.id === i.client_id) || {}).name || null, amount: Number(i.amount), due: day(i.due_date), paid: !!i.paid }));
  }
  if (kind === "lead") {
    const digits = words.replace(/\D/g, "");
    return (await leadsFor(sb, me)).filter((l) => (digits.length >= 4 && String(l.phone || "").includes(digits.slice(-10))) || has(l.name || "", l.business_name || "", l.campaign || ""))
      .slice(0, 10).map((l) => ({ id: l.id, name: l.name || null, business: l.business_name || null, phone: l.phone ? "+" + l.phone : null, status: l.status, next_follow_up: ist(l.next_follow_up_at), campaign: l.campaign || null }));
  }
  return { error: "Unknown kind." };
}

/* ----- memory and chat ----- */
export async function memories(sb, me) {
  return rows(sb.from("console_kittu_memory").select("id,fact,created_at").eq("owner", me.id).order("created_at", { ascending: false }).limit(MEMORY_LIMIT)).then((l) => l.reverse(), () => []);
}
export async function rememberFact(sb, me, fact) {
  const f = s(fact, 500).trim();
  if (!f) return { error: "Nothing to remember." };
  const r = await sb.from("console_kittu_memory").insert({ owner: me.id, fact: f }).select("id");
  if (r.error) return { error: "Couldn't save it. An admin may need to run supabase/console-kittu-claude.sql." };
  return { saved: true, id: r.data && r.data[0] && r.data[0].id };
}
export async function forgetFact(sb, me, id) {
  const r = await sb.from("console_kittu_memory").delete().eq("owner", me.id).eq("id", String(id)).select("id");
  return r.error || !(r.data || []).length ? { error: "No memory with that id." } : { forgotten: true };
}
async function recentChat(sb, me, now) {
  const since = new Date(now - 7 * 86400000).toISOString();
  const list = await rows(sb.from("console_kittu_turns").select("role,text,created_at").eq("owner", me.id).gte("created_at", since).order("created_at", { ascending: false }).limit(TURNS)).catch(() => []);
  return list.reverse().map((t) => ({ role: t.role, text: s(t.text, 1500), at: ist(t.created_at) }));
}
export async function saveTurns(sb, me, list, now = Date.now()) {
  if (!list.length) return;
  await sb.from("console_kittu_turns").insert(list.map((t, i) => ({ owner: me.id, role: t.role, text: s(t.text, 4000), created_at: new Date(now + i).toISOString() }))).then(() => {}, () => {});
}

/* ----- proposing changes ----- */
const fail = (why) => ({ ok: false, why });
// Checks one proposed change and describes it. Returns the change ready to run, or why it can't be done.
export async function checkChange(sb, me, c) {
  if (["add", "update", "delete"].includes(c.type)) return checkGeneric(sb, me, { area: c.area, op: c.type, id: c.id, fields: c.fields || [] });
  if (!canChange(me.perms ? me : me.role, c.type)) return fail("You don't have permission for that. The admin can give it under Connect Claude → Permissions" + (c.type === "invoice_paid" || c.type === "client_status" ? " (only an admin can do that by default)." : "."));
  const lead = async () => {
    if (!UUIDISH.test(String(c.id || ""))) return null;
    const list = await leadsFor(sb, me);
    return list.find((l) => l.id === c.id) || null;
  };
  const leadName = (l) => l.name || l.business_name || (l.phone ? "+" + l.phone : "lead");
  switch (c.type) {
    case "lead_status": {
      const l = await lead(); if (!l) return fail("That lead wasn't found.");
      if (!LEAD_STATUS.includes(c.status)) return fail("That status doesn't exist.");
      return { ok: true, change: { type: c.type, id: l.id, status: c.status }, line: "Lead " + leadName(l) + ": " + l.status + " → " + c.status };
    }
    case "lead_follow_up": {
      const l = await lead(); if (!l) return fail("That lead wasn't found.");
      const at = indiaTime(c.date); if (!at) return fail("That follow-up date isn't valid.");
      return { ok: true, change: { type: c.type, id: l.id, at, note: s(c.note, 300) || null }, line: "Lead " + leadName(l) + ": follow up " + ist(at) + (c.note ? " (" + s(c.note, 80) + ")" : "") };
    }
    case "lead_note": {
      const l = await lead(); if (!l) return fail("That lead wasn't found.");
      if (!s(c.note).trim()) return fail("The note is empty.");
      return { ok: true, change: { type: c.type, id: l.id, note: s(c.note, 2000) }, line: "Lead " + leadName(l) + ": add note “" + s(c.note, 120) + "”" };
    }
    case "lead_add": {
      const phone = String(c.phone || "").replace(/\D/g, "");
      if (!s(c.name).trim() || phone.length < 10) return fail("A new lead needs a name and a phone number.");
      return { ok: true, change: { type: c.type, name: s(c.name, 120), phone, note: s(c.note, 1000) || null }, line: "New lead: " + s(c.name, 80) + " (+" + (phone.length === 10 ? "91" + phone : phone) + ")" };
    }
    case "task_add": {
      if (!s(c.title).trim()) return fail("The task needs a title.");
      const who = c.person_id ? await one(sb.from("people").select("id,name").eq("id", c.person_id).limit(1)) : null;
      if (c.person_id && !who) return fail("That team member wasn't found.");
      const cl = c.client_id ? await one(sb.from("clients").select("id,name").eq("id", c.client_id).limit(1)) : null;
      if (c.client_id && !cl) return fail("That client wasn't found.");
      const due = c.date ? day(c.date) : null;
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return fail("That date isn't valid.");
      return { ok: true, change: { type: c.type, title: s(c.title, 200), due, owner: who && who.id, client: cl && cl.id, note: s(c.note, 1000) || null },
        line: "New task: " + s(c.title, 100) + (who ? " for " + who.name : "") + (cl ? " (" + cl.name + ")" : "") + (due ? ", due " + due : "") };
    }
    case "task_done": {
      const t = c.id ? await one(sb.from("tasks").select("id,title,done").eq("id", c.id).limit(1)) : null;
      if (!t) return fail("That task wasn't found.");
      if (t.done) return fail("That task is already done.");
      return { ok: true, change: { type: c.type, id: t.id }, line: "Task done: " + t.title };
    }
    case "reel_stage": {
      const r = c.id ? await one(sb.from("content_items").select("id,title,stage,client_id").eq("id", c.id).limit(1)) : null;
      if (!r) return fail("That reel wasn't found.");
      if (!STAGES[c.stage]) return fail("That stage doesn't exist.");
      return { ok: true, change: { type: c.type, id: r.id, from: r.stage, stage: c.stage, client: r.client_id }, line: "Reel " + r.title + ": " + (STAGES[r.stage] || r.stage) + " → " + STAGES[c.stage] };
    }
    case "client_visit": {
      const cl = c.id ? await one(sb.from("clients").select("id,name").eq("id", c.id).limit(1)) : null;
      if (!cl) return fail("That client wasn't found.");
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(c.month || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(c.date || ""))) return fail("The month or date isn't valid.");
      return { ok: true, change: { type: c.type, id: cl.id, month: c.month, date: c.date }, line: cl.name + ": visit for " + c.month + " on " + c.date };
    }
    case "client_status": {
      const cl = c.id ? await one(sb.from("clients").select("id,name,status").eq("id", c.id).limit(1)) : null;
      if (!cl) return fail("That client wasn't found.");
      if (!CLIENT_STATUS.includes(c.status)) return fail("Client status must be Active, On hold or Completed.");
      return { ok: true, change: { type: c.type, id: cl.id, status: c.status }, line: cl.name + ": " + cl.status + " → " + c.status };
    }
    case "invoice_paid": {
      const i = c.id ? await one(sb.from("invoices").select("id,invoice_no,amount,paid,client_id").eq("id", c.id).limit(1)) : null;
      if (!i) return fail("That invoice wasn't found.");
      if (i.paid) return fail("That invoice is already paid.");
      const on = c.date ? day(c.date) : null;
      return { ok: true, change: { type: c.type, id: i.id, on, client: i.client_id }, line: "Invoice " + i.invoice_no + " (₹" + Number(i.amount).toLocaleString("en-IN") + "): paid" + (on ? " on " + on : "") };
    }
  }
  return fail("Unknown change.");
}

export async function proposeChanges(sb, me, changes, now) {
  if (!Array.isArray(changes) || !changes.length) return { error: "No changes given." };
  if (changes.length > 20) return { error: "Too many changes at once. Do up to 20." };
  const checked = [];
  for (const c of changes) checked.push(await checkChange(sb, me, c));
  const bad = checked.filter((x) => !x.ok);
  if (bad.length) return { error: "Not prepared: " + bad.map((b) => b.why).join(" ") };
  const id = randomUUID(), lines = checked.map((x) => x.line);
  const r = await sb.from("console_kittu_actions").insert({ id, owner: me.id, lines, changes: checked.map((x) => x.change), status: "pending", created_at: new Date(now).toISOString() });
  if (r.error) return { error: "Couldn't prepare it. An admin may need to run supabase/console-kittu-claude.sql." };
  return { prepared: true, waiting_for_yes: lines, action_id: id };
}

/* ----- doing confirmed changes ----- */
async function doChange(sb, me, c, now) {
  const at = new Date(now).toISOString(), log = (text, client) => sb.from("activity_log").insert({ id: randomUUID(), who: me.name, text: text + " (via Kittu)", client_id: client || null, client_visible: false, created_at: at }).then(() => {}, () => {});
  const ok = (r) => { if (r.error) throw r.error; return r; };
  if (c.kind === "generic") return doGeneric(sb, me, c, now);
  const note = (leadId, text, type = "Note") => sb.from("console_lead_activity").insert({ lead_id: leadId, type, what_they_said: s(text, 2000), created_by: me.id, created_by_name: s(me.name, 80) }).then(() => {}, () => {});
  switch (c.type) {
    case "lead_status": {
      const l = await one(sb.from("console_leads").select("id,status,last_contacted_at").eq("id", c.id).limit(1));
      if (!l) throw new Error("The lead isn't there any more.");
      ok(await sb.from("console_leads").update({ status: c.status, ...(l.status === "New" && !l.last_contacted_at ? { last_contacted_at: at } : {}) }).eq("id", c.id));
      await note(c.id, l.status + " → " + c.status, "Status Change");
      return;
    }
    case "lead_follow_up":
      ok(await sb.from("console_leads").update({ next_follow_up_at: c.at, ...(c.note ? { follow_up_reason: c.note } : {}) }).eq("id", c.id));
      await note(c.id, "Follow-up set for " + ist(c.at) + (c.note ? ": " + c.note : ""));
      return;
    case "lead_note":
      ok(await sb.from("console_leads").update({ last_note: c.note }).eq("id", c.id));
      await note(c.id, c.note);
      return;
    case "lead_add": {
      const r = await addLead(sb, { name: c.name, phone: c.phone.length === 10 ? "91" + c.phone : c.phone, note: c.note || "", source: "Other", by: { id: me.id, name: me.name }, now, how: "Added by Kittu for " + me.name });
      if (r.existing) throw new Error("A lead with that number already exists.");
      if (r.client) throw new Error("That number is already a client.");
      return;
    }
    case "task_add":
      ok(await sb.from("tasks").insert({ id: randomUUID(), title: c.title, due_date: c.due, done: false, owner_id: c.owner || null, client_id: c.client || null, note: c.note, added_by: me.name }));
      return;
    case "task_done":
      ok(await sb.from("tasks").update({ done: true, done_at: at }).eq("id", c.id));
      return;
    case "reel_stage": {
      // Only if it's still at the stage that was shown, so a client's reply in between is never undone.
      const r = ok(await sb.from("content_items").update({ stage: c.stage, ...(/_sent$/.test(c.stage) ? { sent_at: at } : {}) }).eq("id", c.id).eq("stage", c.from).select("id,title"));
      if (!(r.data || []).length) throw new Error("It changed in the meantime. Ask again.");
      await log("moved " + r.data[0].title + " to " + STAGES[c.stage], c.client);
      return;
    }
    case "client_visit": {
      const cl = await one(sb.from("clients").select("visit_dates").eq("id", c.id).limit(1));
      if (!cl) throw new Error("The client isn't there any more.");
      ok(await sb.from("clients").update({ visit_dates: { ...(cl.visit_dates || {}), [c.month]: c.date } }).eq("id", c.id));
      await log("set the " + c.month + " visit for " + c.date, c.id);
      return;
    }
    case "client_status":
      ok(await sb.from("clients").update({ status: c.status }).eq("id", c.id));
      await log("changed the client status to " + c.status, c.id);
      return;
    case "invoice_paid":
      ok(await sb.from("invoices").update({ paid: true, paid_on: c.on ? new Date(c.on + "T12:00:00+05:30").toISOString() : at }).eq("id", c.id));
      await log("marked an invoice paid", c.client);
      return;
  }
  throw new Error("Unknown change.");
}

// The person tapped Yes (or Cancel). Checks it's theirs, still waiting and not too old, and checks permissions again.
export async function kittuConfirm(sb, who, actionId, yes, { now = Date.now() } = {}) {
  const me = who.perms ? who : await loadPerms(sb, who);
  const a = await one(sb.from("console_kittu_actions").select("*").eq("id", String(actionId)).eq("owner", me.id).limit(1)).catch(() => null);
  if (!a) return { done: false, text: "I couldn't find that change." };
  if (a.status !== "pending") return { done: false, text: a.status === "done" ? "That was already done." : "That was cancelled." };
  // Marked first, so two taps can't run it twice.
  const claim = await sb.from("console_kittu_actions").update({ status: yes ? "running" : "cancelled", decided_at: new Date(now).toISOString() }).eq("id", a.id).eq("status", "pending").select("id");
  if (claim.error || !(claim.data || []).length) return { done: false, text: "That was already answered." };
  if (!yes) { await saveTurns(sb, me, [{ role: "assistant", text: "(Cancelled: " + (a.lines || []).join("; ") + ")" }], now); return { done: false, text: "Okay, nothing changed." }; }
  if (now - new Date(a.created_at).getTime() > ACTION_TTL_MS) {
    await sb.from("console_kittu_actions").update({ status: "expired" }).eq("id", a.id);
    return { done: false, text: "That was more than 30 minutes ago, so I didn't do it. Ask me again." };
  }
  const results = [];
  for (const [i, c] of (a.changes || []).entries()) {
    const line = (a.lines || [])[i] || c.type;
    if (c.kind === "generic" ? !can(me, c.area, "change") : !canChange(me, c.type)) { results.push("❌ " + line + ": not allowed for you any more"); continue; }
    try { await doChange(sb, me, c, now); results.push("✅ " + line); }
    catch (err) { results.push("❌ " + line + ": " + s(err && err.message ? err.message : "couldn't save", 120)); }
  }
  const text = results.join("\n");
  await sb.from("console_kittu_actions").update({ status: "done", result: text }).eq("id", a.id).then(() => {}, () => {});
  await saveTurns(sb, me, [{ role: "assistant", text: "(Done after they confirmed)\n" + text }], now);
  return { done: true, text, changed: results.some((r) => r.startsWith("✅")) };
}

/* ----- the conversation ----- */
// Marks the end of the conversation so far as cached, so each next step of the same question reads it back cheaply.
function withCacheMark(messages) {
  const out = messages.slice();
  const last = out[out.length - 1];
  if (last && Array.isArray(last.content) && last.content.length) {
    const content = last.content.slice();
    content[content.length - 1] = { ...content[content.length - 1], cache_control: { type: "ephemeral" } };
    out[out.length - 1] = { ...last, content };
  }
  return out;
}
// One question. snapshot: what this person can see (JSON text). Returns the answer and, if changes were prepared, the action to confirm.
export async function kittuAgent(sb, claude, who, { question, snapshot, channelRules = "", now = Date.now() }) {
  const me = who.perms ? who : await loadPerms(sb, who);
  if (me.role === "client" || !anyAccess(me)) return { answer: "You don't have access to Kittu yet. Ask the admin." };
  const [mem, chat] = await Promise.all([memories(sb, me), recentChat(sb, me, now)]);
  const context = { asked_by: { name: me.name, role: me.role }, now_in_india: new Date(now).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
    can_use: me.perms, memories: mem.map((m) => ({ id: m.id, fact: m.fact })), recent_chat: chat };
  const system = [
    { type: "text", text: AGENT_RULES + channelRules },
    // The data changes less often than the questions, so it's cached for the next question.
    { type: "text", text: "Console data (JSON):\n" + snapshot, cache_control: { type: "ephemeral" } },
  ];
  const messages = [{ role: "user", content: [{ type: "text", text: "Context (JSON):\n" + JSON.stringify(context) }, { type: "text", text: "My question: " + s(question, 2000) }] }];
  let action = null, answer = "", stop = "";
  const started = Date.now();
  for (let step = 0; step < MAX_STEPS; step++) {
    const reply = await claude.beta.messages.create({
      model: AGENT_MODEL, max_tokens: 4000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "medium" }, system, tools: AGENT_TOOLS, messages: withCacheMark(messages),
    });
    stop = reply.stop_reason;
    if (stop === "refusal") return { answer: "Sorry, I can't help with that one. Try asking another way." };
    answer = reply.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim() || answer;
    const uses = reply.content.filter((b) => b.type === "tool_use");
    if (stop !== "tool_use" || !uses.length) break;
    messages.push({ role: "assistant", content: reply.content });
    const results = [];
    for (const u of uses) {
      let out;
      try {
        if (u.name === "find") out = await find(sb, me, u.input || {});
        else if (u.name === "read") out = await readArea(sb, me, u.input || {});
        else if (u.name === "remember") out = await rememberFact(sb, me, (u.input || {}).fact);
        else if (u.name === "forget") out = await forgetFact(sb, me, (u.input || {}).memory_id);
        else if (u.name === "propose_changes") {
          if (action) out = { error: "Changes are already waiting for a Yes. Put everything in one proposal." };
          else { out = await proposeChanges(sb, me, (u.input || {}).changes, now); if (out.prepared) action = { id: out.action_id, lines: out.waiting_for_yes }; }
        } else out = { error: "Unknown tool." };
      } catch (err) {
        out = { error: "That didn't work: " + s(err && (err.message || err.code), 120) };
      }
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 20000), ...(out && out.error ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
    if (Date.now() - started > DEADLINE_MS) { answer = answer || "That took too long. Try asking for less at once."; break; }
  }
  answer = answer || (action ? "Shall I make these changes?" : "Sorry, I couldn't find an answer. Try asking another way.");
  await saveTurns(sb, me, [{ role: "user", text: question }, { role: "assistant", text: answer + (action ? "\n(Waiting for Yes: " + action.lines.join("; ") + ")" : "") }], now);
  return { answer, action, cut: stop === "max_tokens" };
}
