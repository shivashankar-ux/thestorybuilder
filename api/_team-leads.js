// Leads as managers see them: exactly what Meta sent, never the names the owner saved or typed,
// and never the owner's own numbers. The console's managers get their leads only through this.
// This file starts with "_", so Vercel doesn't count it as a separate function.

// The owner's business WhatsApp. Leads are contacted from it; it is never shown to managers.
export const BUSINESS_WA = "918341928526";
const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);
export const E164 = /^\+[1-9][0-9]{7,14}$/;

// The numbers managers must never see: the business number, and every number an admin saved in Profile.
export async function hiddenNumbers(sb) {
  const set = new Set([last10(BUSINESS_WA)]);
  const { data: admins } = await sb.from("profiles").select("id").eq("role", "admin");
  const ids = (admins || []).map((a) => a.id);
  if (ids.length) {
    const { data: s } = await sb.from("console_user_settings").select("user_id,whatsapp_number,personal_number").in("user_id", ids);
    for (const r of s || []) for (const n of [r.whatsapp_number, r.personal_number]) if (last10(n).length === 10) set.add(last10(n));
  }
  return set;
}

// Any of those numbers inside a piece of text becomes [hidden].
export function maskText(v, hidden) {
  if (v == null) return v;
  return String(v).replace(/\+?\d[\d\s\-().]{7,}\d/g, (m) => (hidden.has(last10(m)) ? "[hidden]" : m));
}

// The person's name and email as they wrote them in the Meta form (or their WhatsApp/Instagram profile name).
function metaPick(fields, keys) {
  for (const f of fields) {
    const k = String(f.name || "").toLowerCase().replace(/[^a-z0-9]+/g, "_");
    if (keys.includes(k)) {
      const v = [].concat(f.values || f.value || []).join(", ").trim();
      if (v) return v;
    }
  }
  return "";
}
export function metaName(m) {
  const f = Array.isArray(m && m.field_data) ? m.field_data : [];
  return metaPick(f, ["full_name", "name", "fullname", "your_name", "profile_name"]) || [metaPick(f, ["first_name"]), metaPick(f, ["last_name"])].filter(Boolean).join(" ");
}
const metaEmail = (m) => metaPick(Array.isArray(m && m.field_data) ? m.field_data : [], ["email", "email_address", "work_email"]);

// The raw Meta lead, with the owner's numbers taken out.
function cleanMeta(m, hidden) {
  const keep = ["lead_id", "created_time", "campaign_name", "campaign_id", "adset_name", "ad_name", "ad_id", "form_name", "form_id", "platform", "is_organic", "headline"];
  const out = {};
  for (const k of keep) if (m[k] != null && m[k] !== "") out[k] = maskText(String(m[k]), hidden);
  out.field_data = (Array.isArray(m.field_data) ? m.field_data : []).slice(0, 60).map((f) => ({
    name: String(f.name || "").slice(0, 120),
    values: [].concat(f.values || f.value || []).slice(0, 20).map((v) => maskText(String(v).slice(0, 1000), hidden)),
  }));
  return out;
}

// One lead for a manager (me = their user id). A lead they added themselves keeps what they typed.
export function teamLead(l, me, hidden) {
  const m = l.meta_raw && typeof l.meta_raw === "object" ? l.meta_raw : null;
  const own = !!me && l.created_by === me;
  const phone = l.phone && !hidden.has(last10(l.phone)) ? l.phone : null;
  const mask = (v) => maskText(v, hidden);
  return {
    id: l.id, raw: true, status: l.status, priority: l.priority, source: l.source, category: l.category || null,
    campaign: (m && m.campaign_name) || l.campaign || null, campaign_id: (m && m.campaign_id) || l.campaign_id || null,
    ad_name: (m && m.ad_name) || l.ad_name || null, ad_id: l.ad_id || null, form_name: (m && m.form_name) || l.form_name || null,
    created_at: l.created_at, updated_at: l.updated_at, assigned_to: l.assigned_to, created_by: l.created_by,
    next_follow_up_at: l.next_follow_up_at, follow_up_reason: mask(l.follow_up_reason), last_note: mask(l.last_note),
    last_contacted_at: l.last_contacted_at, lost_reason: mask(l.lost_reason), expected_value: l.expected_value, contact_ref: l.contact_ref || null,
    phone,
    name: own ? l.name : m ? metaName(m) || null : null,
    business_name: own ? l.business_name : null,
    email: own ? l.email || null : m ? metaEmail(m) || null : null,
    location: own ? l.location || null : null, business_type: own ? l.business_type || null : null,
    requirement: own || m ? mask(l.requirement) : null,
    meta: m ? cleanMeta(m, hidden) : null,
  };
}
export const teamAct = (a, hidden) => ({ ...a, what_they_said: maskText(a.what_they_said, hidden) });

/* ----- what managers may change ----- */
const STATUS = ["New", "Contacted", "Interested", "Proposal Sent", "Negotiation", "Won", "Lost"];
// Any lead: how it's going. Only a lead they added themselves: who it is.
const ANY = ["status", "priority", "next_follow_up_at", "follow_up_reason", "lost_reason", "last_note", "last_contacted_at", "expected_value", "requirement", "campaign", "campaign_id", "category"];
const OWN = ["name", "business_name", "phone", "location", "business_type", "email", "source"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACT_TYPES = ["Call", "WhatsApp", "Meeting", "Note", "Status Change"];

function pick(src, keys) {
  const out = {};
  for (const k of keys) if (src && Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k] === "" ? null : src[k];
  return out;
}
const bad = (message, status = 400) => Object.assign(new Error(message), { user: true, status });

// The manager's lead list, their timeline, and their changes. Admins use the database directly.
export async function teamLeads(sb, input, me) {
  const hidden = await hiddenNumbers(sb);
  const view = (rows) => (rows || []).map((l) => teamLead(l, me.id, hidden));
  if (input.action === "leads_list") {
    const { data, error } = await sb.from("console_leads").select("*").order("next_follow_up_at", { ascending: true, nullsFirst: false }).limit(2000);
    if (error) throw error;
    return { leads: view(data) };
  }
  if (input.action === "lead_acts") {
    const { data, error } = await sb.from("console_lead_activity").select("*").eq("lead_id", input.id).order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    return { acts: (data || []).map((a) => teamAct(a, hidden)) };
  }
  // lead_write
  const fail = (error) => { throw bad(String(error.message || "Couldn't save").slice(0, 200)); };
  if (input.op === "update") {
    const fields = pick(input.fields, ANY.concat(OWN));
    if (fields.status && !STATUS.includes(fields.status)) throw bad("That status doesn't exist.");
    const { data: leads, error } = await sb.from("console_leads").select("id,created_by").in("id", input.ids);
    if (error) throw error;
    const out = [];
    for (const l of leads || []) {
      const row = pick(fields, l.created_by === me.id ? ANY.concat(OWN) : ANY);
      if (!Object.keys(row).length) continue;
      const r = await sb.from("console_leads").update(row).eq("id", l.id).select();
      if (r.error) fail(r.error);
      out.push(...(r.data || []));
    }
    return { leads: view(out) };
  }
  if (input.op === "insert") {
    const row = { ...pick(input.row, ANY.concat(OWN)), assigned_to: me.id, created_by: me.id };
    if (input.row && UUID.test(String(input.row.id || ""))) row.id = input.row.id;
    const r = await sb.from("console_leads").insert(row).select();
    if (r.error) fail(r.error);
    return { leads: view(r.data) };
  }
  if (input.op === "act") {
    const a = input.row || {};
    if (!ACT_TYPES.includes(a.type)) throw bad("That kind of note doesn't exist.");
    const { data: lead } = await sb.from("console_leads").select("id").eq("id", a.lead_id).limit(1);
    if (!lead || !lead.length) throw bad("That lead isn't there any more.", 404);
    const row = { lead_id: a.lead_id, type: a.type, outcome: a.outcome || null, what_they_said: a.what_they_said ? String(a.what_they_said).slice(0, 2000) : null,
      next_follow_up_at: a.next_follow_up_at || null, created_by: me.id, created_by_name: String(me.name || "Team").slice(0, 80) };
    if (UUID.test(String(a.id || ""))) row.id = a.id;
    const r = await sb.from("console_lead_activity").insert(row).select();
    if (r.error) fail(r.error);
    return { acts: (r.data || []).map((x) => teamAct(x, hidden)) };
  }
  throw bad("Unknown change.");
}
