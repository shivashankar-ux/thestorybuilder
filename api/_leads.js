// Leads: the 9 AM email of today's and overdue follow-ups, so no lead is forgotten even when nobody opens the console.
// Each person gets the leads assigned to them. Admins get everyone's, with the ones overdue by more than
// 2 days and the ones untouched for 7 days called out. Runs from the console-reminders timer (?job=leads).

export const ACTIVE = ["New", "Contacted", "Interested", "Proposal Sent", "Negotiation"];
const DAY = 864e5;
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
const SITE = "https://thestorybuilder.in/db";
export const INBOX = "https://business.facebook.com/latest/inbox/all";
import { createHash, timingSafeEqual } from "node:crypto";
import { hiddenNumbers, teamLead } from "./_team-leads.js";
import { call, htmlText } from "./_telegram.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const istDay = (t) => new Date(t + 330 * 60000).toISOString().slice(0, 10);
const istTime = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const leadName = (l) => [l.name, l.business_name].filter((x) => x && String(x).trim()).join(" · ") || (l.phone ? "+" + l.phone : "Lead");

// Sorts one person's (or everyone's) leads into what the email shows.
export function leadBuckets(leads, now = Date.now()) {
  const today = istDay(now), active = (leads || []).filter((l) => ACTIVE.includes(l.status) && l.next_follow_up_at);
  const at = (l) => new Date(l.next_follow_up_at).getTime();
  const overdue = active.filter((l) => at(l) < now).sort((a, b) => at(a) - at(b));
  const dueToday = active.filter((l) => istDay(at(l)) === today && at(l) >= now).sort((a, b) => at(a) - at(b));
  const late = overdue.filter((l) => now - at(l) > 2 * DAY);
  const stale = active.filter((l) => now - new Date(l.last_contacted_at || l.created_at).getTime() > 7 * DAY);
  return { overdue, dueToday, late, stale };
}

function leadRow(l, now, who) {
  const days = Math.floor((now - new Date(l.last_contacted_at || l.created_at).getTime()) / DAY);
  const phone = String(l.phone || "");
  const wa = "https://wa.me/" + phone + "?text=" + encodeURIComponent("Hi " + (l.name || l.business_name || "") + ", following up on our last conversation. Is this a good time to talk?");
  return '<tr><td style="padding:10px 0;border-top:1px solid #eee;vertical-align:top">' +
    '<b>' + esc(leadName(l)) + "</b>" + (who ? ' <span style="color:#888">· ' + esc(who) + "</span>" : "") +
    '<div style="color:#555;font-size:13px">' + esc(istTime(new Date(l.next_follow_up_at).getTime())) + " · " + (l.last_contacted_at ? days + " days since last contact" : "not contacted yet") + "</div>" +
    (l.last_note ? '<div style="font-size:13px;margin-top:4px">Last time: ' + esc(l.last_note) + "</div>" : "") +
    (l.follow_up_reason ? '<div style="font-size:13px;color:#555">Why: ' + esc(l.follow_up_reason) + "</div>" : "") +
    (phone ? '<div style="margin-top:6px"><a href="tel:+' + esc(phone) + '" style="margin-right:12px">📞 Call +' + esc(phone) + '</a><a href="' + esc(wa) + '">💬 WhatsApp</a></div>' : '<div style="margin-top:6px"><a href="' + INBOX + '">💬 Reply in the Meta inbox</a></div>') + "</td></tr>";
}

export function digestHtml(name, { overdue, dueToday, late, stale }, now, whoOf = null) {
  const block = (title, color, list) => list.length
    ? '<h3 style="margin:18px 0 4px;color:' + color + ';font-size:16px">' + title + " (" + list.length + ")</h3><table style=\"width:100%;border-collapse:collapse\">" + list.map((l) => leadRow(l, now, whoOf && whoOf(l))).join("") + "</table>"
    : "";
  return '<div style="font-family:Arial,sans-serif;max-width:600px;color:#16181d">' +
    "<p>Hi " + esc(name || "there") + ", here are your lead follow-ups for today.</p>" +
    block("🔴 Overdue", "#c92a2a", overdue) + block("📅 Due today", "#1d62c9", dueToday) +
    (whoOf ? block("⚠️ Overdue by more than 2 days", "#c92a2a", late) + block("💤 No activity for 7 days", "#966300", stale) : "") +
    '<p style="margin-top:20px"><a href="' + SITE + '">Open Leads in the console</a></p></div>';
}

export async function leadDigest(sb, { now = Date.now(), sendMail }) {
  const { data: leads, error } = await sb.from("console_leads").select("*").in("status", ACTIVE);
  if (error) return { sent: 0, reason: NOT_SET_UP.includes(error.code) ? "leads not set up" : "failed" };
  const { data: people } = await sb.from("profiles").select("*").in("role", ["admin", "manager", "employee"]);
  const nameOf = (p) => (p && (p.name || p.full_name || String(p.email || "").split("@")[0])) || "Someone";
  const byId = new Map((people || []).map((p) => [p.id, p]));
  let sent = 0;
  for (const p of people || []) {
    if (!p.email) continue;
    const admin = p.role === "admin", mine = admin ? leads || [] : (leads || []).filter((l) => l.assigned_to === p.id);
    const b = leadBuckets(mine, now);
    if (!b.overdue.length && !b.dueToday.length && !(admin && (b.late.length || b.stale.length))) continue;
    const subject = "Leads today: " + b.dueToday.length + " due" + (b.overdue.length ? ", " + b.overdue.length + " overdue" : "");
    const html = digestHtml(nameOf(p).split(" ")[0], b, now, admin ? (l) => (l.assigned_to && l.assigned_to !== p.id ? nameOf(byId.get(l.assigned_to)) : "") : null);
    if (await sendMail(p.email, subject, html)) sent++;
  }
  return { sent };
}

/* ---------- Kittu on Telegram ---------- */
// Leads are followed up until they are Won or Lost:
// - every hour (10 AM to 10 PM), each lead whose follow-up time just came is sent to the person it's assigned to,
//   with the last note and the reason, plus a WhatsApp button;
// - at 10 AM each person gets their list: overdue, due today, and leads with no contact for 7 days;
// - at 7 PM, overdue leads that still weren't contacted today are sent again.
// 🔴 means it needs attention now (overdue, Hot, or no contact for 7 days); 🟡 means it's simply due.
// Admins also get everyone's leads in the 10 AM and 7 PM lists, with whose lead it is.
const HOUR = 36e5;
const istHour = (t) => new Date(t + 330 * 60000).getUTCHours();
const sinceContact = (l, now) => Math.floor((now - new Date(l.last_contacted_at || l.created_at).getTime()) / DAY);
export const needsAttention = (l, now = Date.now()) =>
  new Date(l.next_follow_up_at).getTime() < now - HOUR || l.priority === "Hot" || sinceContact(l, now) >= 7;
const waLink = (l) => "https://wa.me/" + String(l.phone || "") + "?text=" + encodeURIComponent("Hi " + (String(l.name || l.business_name || "").trim().split(/\s+/)[0] || "") + ", following up on our last conversation. Is this a good time to talk?");
const overdueBy = (l, now) => {
  const ms = now - new Date(l.next_follow_up_at).getTime();
  if (ms < HOUR) return "due now";
  return ms < DAY ? Math.floor(ms / HOUR) + "h overdue" : Math.floor(ms / DAY) + (ms < 2 * DAY ? " day" : " days") + " overdue";
};
const contactLine = (l, now) => (l.last_contacted_at ? sinceContact(l, now) + " days since last contact" : "not contacted yet");

// One lead, as Kittu sends it when its follow-up time comes.
export function leadPing(l, now) {
  const red = needsAttention(l, now);
  return (red ? "🔴" : "🟡") + " <b>Follow up: " + htmlText(leadName(l)) + "</b>" + (l.business_type ? " (" + htmlText(l.business_type) + ")" : "") + "\n" +
    (l.phone ? "📞 +" + htmlText(l.phone) : "💬 " + (String(l.contact_ref || "").startsWith("ig:") ? "Instagram DM" : "Messenger")) + (l.location ? " · 📍 " + htmlText(l.location) : "") + "\n" +
    (l.last_note ? "🗒 Last time: " + htmlText(l.last_note) + "\n" : "") +
    (l.follow_up_reason ? "❓ Why: " + htmlText(l.follow_up_reason) + "\n" : "") +
    "⏱ " + contactLine(l, now) + " · " + htmlText(l.status) + " · " + htmlText(l.priority || "Warm") +
    (red ? "\n<b>Needs attention.</b> Log what happened in the console so this stops." : "");
}

// A list of leads (10 AM or 7 PM), split into messages small enough for Telegram.
export function leadList(title, sections, now, whoOf) {
  const out = [];
  let cur = "<b>" + htmlText(title) + "</b>";
  for (const [head, list] of sections) {
    if (!list.length) continue;
    const lines = ["", "<b>" + head + " (" + list.length + ")</b>"];
    for (const l of list) {
      const who = whoOf && whoOf(l);
      lines.push((needsAttention(l, now) ? "🔴 " : "🟡 ") + "<b>" + htmlText(leadName(l)) + "</b>" + (l.business_type ? " (" + htmlText(l.business_type) + ")" : "") + (who ? " · " + htmlText(who) : "") +
        "\n   " + (l.phone ? "+" + htmlText(l.phone) : String(l.contact_ref || "").startsWith("ig:") ? "Instagram DM" : "Messenger") + (l.location ? " · 📍 " + htmlText(l.location) : "") + " · " + overdueBy(l, now).replace("due now", "due today") + " · " + contactLine(l, now) +
        (l.last_note ? "\n   🗒 " + htmlText(l.last_note) : "") + (l.follow_up_reason ? "\n   ❓ " + htmlText(l.follow_up_reason) : ""));
    }
    for (const line of lines) {
      if ((cur + "\n" + line).length > 3800) { out.push(cur); cur = line.trim() ? line : ""; } else cur += "\n" + line;
    }
  }
  out.push(cur + "\n\nOpen Leads: " + SITE);
  return out;
}

export async function leadTelegram(sb, token, fetchFn, { now = Date.now(), full = false } = {}) {
  if (!token) return { sent: 0, reason: "no bot" };
  const { data: leads, error } = await sb.from("console_leads").select("*").in("status", ACTIVE);
  if (error) return { sent: 0, reason: NOT_SET_UP.includes(error.code) ? "leads not set up" : "failed" };
  const { data: chats, error: chatErr } = await sb.from("console_login_telegram").select("user_id,chat_id");
  if (chatErr || !(chats || []).length) return { sent: 0, reason: "nobody on Telegram" };
  const { data: people } = await sb.from("profiles").select("*").in("role", ["admin", "manager", "employee"]);
  const byId = new Map((people || []).map((p) => [p.id, p]));
  const nameOf = (id) => { const p = byId.get(id); return (p && (p.name || p.full_name || String(p.email || "").split("@")[0])) || "Someone"; };
  const open = (leads || []).filter((l) => ACTIVE.includes(l.status) && l.next_follow_up_at);
  // Managers' reminders show the lead as Meta sent it, like their console: no saved names, none of the owner's numbers.
  let hidden = null;
  const teamView = async (list, id) => { if (!hidden) hidden = await hiddenNumbers(sb).catch(() => new Set()); return list.map((l) => teamLead(l, id, hidden)); };
  const hour = istHour(now), morning = full && hour === 10, evening = full && hour === 19;
  const sends = [];
  for (const c of chats) {
    const p = byId.get(c.user_id);
    if (!c.chat_id || !p) continue;
    const admin = p.role === "admin", mine = admin ? open.filter((l) => l.assigned_to === p.id) : await teamView(open.filter((l) => l.assigned_to === p.id), p.id);
    const whoOf = admin ? (l) => (l.assigned_to && l.assigned_to !== p.id ? nameOf(l.assigned_to) : "") : null;
    if (morning || evening) {
      const b = leadBuckets(admin ? open : mine, now);
      const today = new Date(now + 330 * 60000).toISOString().slice(0, 10);
      const touchedToday = (l) => l.last_contacted_at && new Date(new Date(l.last_contacted_at).getTime() + 330 * 60000).toISOString().slice(0, 10) === today;
      const sections = morning
        ? [["🔴 Overdue", b.overdue], ["📅 Due today", b.dueToday], ["💤 No contact for 7 days", b.stale.filter((l) => !b.overdue.includes(l) && !b.dueToday.includes(l))]]
        : [["🔴 Still pending today", b.overdue.filter((l) => !touchedToday(l))]];
      if (sections.some(([, list]) => list.length)) {
        for (const text of leadList(morning ? "🌅 Leads to follow up today" : "⏰ Leads still waiting for you", sections, now, whoOf)) sends.push({ chatId: c.chat_id, text });
      }
      continue;
    }
    // Leads whose follow-up time came in the last hour. Each is sent once; the 10 AM and 7 PM lists repeat what's still overdue.
    const top = Math.floor((now + HOUR / 2) / HOUR) * HOUR - HOUR / 2; // the hour on the clock in India (IST is +5:30)
    for (const l of mine) {
      const at = new Date(l.next_follow_up_at).getTime();
      if (at >= top - HOUR && at < top) sends.push({ chatId: c.chat_id, text: leadPing(l, now), buttons: [[l.phone ? { text: "💬 WhatsApp", url: waLink(l) } : { text: "💬 Reply in Meta inbox", url: INBOX }, { text: "Open in console", url: SITE }]] });
    }
  }
  let sent = 0;
  for (const s of sends) {
    try {
      await call(fetchFn, token, "sendMessage", { chat_id: s.chatId, text: s.text.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, ...(s.buttons ? { reply_markup: { inline_keyboard: s.buttons } } : {}) });
      sent++;
    } catch { /* one blocked chat shouldn't stop the rest */ }
  }
  return { sent };
}

/* ---------- adding leads from outside the console: Kittu, and WhatsApp (through Make.com) ---------- */
// Phone numbers are kept as digits with the country code, like the console does: 98765 43210 → 919876543210.
export function cleanPhone(raw) {
  let n = String(raw || "").replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10) n = "91" + n;
  return /^[0-9]{8,15}$/.test(n) ? n : "";
}
// "Ravi Gym 98765 43210 wants monthly reels" → name, phone and what they want.
export function leadFromText(text) {
  const t = String(text || "").replace(/^\/?lead\b[:\s-]*/i, "").trim();
  const m = t.match(/\+?\d[\d\s\-().]{8,}\d/);
  if (!m) return null;
  const phone = cleanPhone(m[0]);
  if (!phone) return null;
  const tidy = (s) => s.replace(/^[\s\-:,.|]+|[\s\-:,.|]+$/g, "").replace(/\s+/g, " ").trim();
  return { name: tidy(t.slice(0, m.index)), phone, note: tidy(t.slice(m.index + m[0].length)) };
}
// When a new lead should be followed up: in an hour during the day, or 10 AM the next morning.
export function firstFollowUp(now = Date.now(), soon = true) {
  const ist = new Date(now + 330 * 60000), h = ist.getUTCHours();
  const at10 = (days) => Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + days, 10, 0) - 330 * 60000;
  if (!soon) return new Date(at10(1) + HOUR).toISOString(); // tomorrow 11 AM
  if (h < 9) return new Date(at10(0)).toISOString();
  if (h >= 20) return new Date(at10(1)).toISOString();
  return new Date(Math.ceil((now + HOUR) / (15 * 60000)) * 15 * 60000).toISOString();
}
const last10 = (p) => String(p || "").replace(/\D/g, "").slice(-10);
// A lead that came with only an email (a form without a phone question): is that email already a lead?
export async function emailTaken(sb, email) {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return null;
  const { data, error } = await sb.from("console_leads").select("*").eq("email", e).limit(1);
  if (error) return null; // the email column comes with console-leads-meta.sql
  return (data && data[0]) || null;
}
// Is this number already a lead, or a client? Returns the lead, "client", or null.
export async function phoneTaken(sb, phone) {
  const { data: found, error } = await sb.from("console_leads").select("*").eq("phone", phone).limit(1);
  if (error) throw error;
  if (found && found[0]) return found[0];
  const { data: clients } = await sb.from("clients").select("id,name,phone");
  const c = (clients || []).find((x) => last10(x.phone).length === 10 && last10(x.phone) === last10(phone));
  return c ? { client: c } : null;
}
// Adds a lead (or says why not). by: who it's for, { id, name }.
// extra: other columns, like location, business_type, business_name or requirement.
export async function addLead(sb, { name = "", phone, note = "", source = "Other", by, now = Date.now(), soon = true, how = "", extra = {} }) {
  // A lead from Messenger or Instagram may have no phone yet: it's known by extra.contact_ref instead.
  // A form lead without a phone is known by its email.
  const taken = (phone ? await phoneTaken(sb, phone) : null) || (extra.email ? await emailTaken(sb, extra.email) : null);
  if (taken) return taken.client ? { client: taken.client } : { existing: taken };
  const row = {
    name: name ? String(name).slice(0, 120) : null, business_name: name ? null : source === "WhatsApp" ? "WhatsApp contact" : "New lead", phone: phone || null, source,
    priority: "Warm", status: "New", last_note: note ? String(note).slice(0, 2000) : null,
    next_follow_up_at: firstFollowUp(now, soon), follow_up_reason: soon ? "New enquiry: reply to them" : "First message",
    assigned_to: by.id, created_by: by.id,
  };
  for (const [k, v] of Object.entries(extra)) if (v) row[k] = k === "meta_raw" ? v : k === "email" ? String(v).trim().toLowerCase().slice(0, 200) : String(v).slice(0, k === "requirement" || k === "last_note" ? 2000 : 160);
  let { data, error } = await sb.from("console_leads").insert(row).select();
  // Location, business type, category and the ad's names need console-leads-meta.sql; until it's run, the lead is saved without them.
  const later = ["location", "business_type", "category", "campaign", "form_name", "ad_name", "campaign_id", "ad_id", "email", "meta_raw"];
  if (error && ["PGRST204", "42703"].includes(error.code) && later.some((k) => row[k])) {
    for (const k of later) delete row[k];
    ({ data, error } = await sb.from("console_leads").insert(row).select());
  }
  if (error) throw error;
  const lead = data[0];
  await sb.from("console_lead_activity").insert({ lead_id: lead.id, type: "Note", created_by: by.id, created_by_name: by.name || "Kittu", what_they_said: how + (note ? ": " + String(note).slice(0, 1500) : "") });
  return { lead };
}

/* ----- categories: which kind of ad a lead came from ----- */
// "[Partnership] Brand collab" → Partnership. Words like hiring, job or career → Hiring. Anything else → Sales.
export function leadCategory(...names) {
  const all = names.filter(Boolean).map(String);
  for (const n of all) { const m = n.match(/^\s*\[([^\]]{1,40})\]/); if (m) return m[1].trim(); }
  if (all.some((n) => /\b(hir(e|ing)|jobs?|careers?|recruit\w*|vacanc(y|ies)|intern(ship)?s?|applicants?|apply|join (our|the) team|we.?re looking for)\b/i.test(n))) return "Hiring";
  return "Sales";
}

/* ----- Facebook and Instagram lead forms → Leads ----- */
export const metaSecret = (key) => createHash("sha256").update("tsb-meta-leads:" + String(key || "")).digest("hex").slice(0, 40);
export const metaLeadUrl = (key) => "https://www.thestorybuilder.in/api/console-invite?meta=" + metaSecret(key);
export function metaSecretOk(got, key) {
  const a = Buffer.from(String(got || "")), b = Buffer.from(metaSecret(key));
  return !!key && a.length === b.length && timingSafeEqual(a, b);
}
// The form's fields, whatever Make calls them: the usual ones are picked out, every other answer is kept as "Question: answer".
const META_KEYS = {
  phone: ["phone", "phone_number", "mobile", "mobile_number", "whatsapp", "whatsapp_number", "contact_number"],
  name: ["name", "full_name", "fullname", "your_name"], first: ["first_name"], last: ["last_name"],
  email: ["email", "email_address", "work_email"], location: ["city", "location", "area", "street_address", "address", "state"],
  business_name: ["business", "business_name", "company", "company_name", "brand", "brand_name"],
  business_type: ["business_type", "type_of_business", "industry", "category"],
  platform: ["platform"], campaign: ["campaign", "campaign_name"], ad: ["ad", "ad_name"], form: ["form", "form_name"], id: ["lead_id", "leadgen_id", "id"],
  campaign_id: ["campaign_id"], ad_id: ["ad_id"],
  skip: ["created_time", "adset_id", "adset_name", "form_id", "page_id", "is_organic", "partner_name", "retailer_item_id", "vehicle"],
};
export function metaLeadFields(body) {
  const b = body && typeof body === "object" ? body : {}, out = { answers: [] };
  const norm = (k) => String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const kind = (k) => Object.keys(META_KEYS).find((x) => META_KEYS[x].includes(k));
  // Make can also pass Meta's own list: field_data: [{ name, values: [...] }].
  const pairs = Object.entries(b).filter(([k]) => k !== "field_data");
  if (Array.isArray(b.field_data)) for (const f of b.field_data) pairs.push([f.name, [].concat(f.values || f.value || []).join(", ")]);
  for (const [rawK, rawV] of pairs) {
    const v = String(Array.isArray(rawV) ? rawV.join(", ") : rawV == null ? "" : rawV).trim();
    if (!v) continue;
    const k = norm(rawK), t = kind(k);
    if (t === "skip") continue;
    if (t && !out[t]) out[t] = v.slice(0, 300);
    else if (!t) out.answers.push(String(rawK).replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()).slice(0, 120) + ": " + v.slice(0, 500));
  }
  if (!out.name && (out.first || out.last)) out.name = [out.first, out.last].filter(Boolean).join(" ");
  out.phone = cleanPhone(out.phone);
  out.email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(out.email || "") ? out.email.toLowerCase() : "";
  for (const k of ["campaign_id", "ad_id"]) out[k] = /^[0-9]{1,40}$/.test(out[k] || "") ? out[k] : "";
  out.source = /^(ig|instagram)$/i.test(out.platform || "") ? "Instagram" : "Facebook";
  out.category = leadCategory(out.form, out.campaign, out.ad);
  return out;
}
// The lead exactly as Meta sent it: what managers see in the console (never the names saved in the console).
const META_ONLY = new Set(["platform", "campaign", "campaign_name", "campaign_id", "ad", "ad_name", "ad_id", "adset_id", "adset_name", "form", "form_name", "form_id", "lead_id", "leadgen_id", "id", "created_time", "page_id", "is_organic"]);
export function metaRawOf(body, f, now = Date.now()) {
  const b = body && typeof body === "object" ? body : {};
  const field_data = Array.isArray(b.field_data)
    ? b.field_data.map((x) => ({ name: String(x.name || ""), values: [].concat(x.values || x.value || []).map(String) }))
    : Object.entries(b).filter(([k, v]) => !META_ONLY.has(String(k).toLowerCase()) && v != null && v !== "" && typeof v !== "object").map(([k, v]) => ({ name: String(k), values: [String(v)] }));
  const s = (v) => (v == null ? "" : String(v));
  return {
    lead_id: s(f.id || b.lead_id || b.leadgen_id), created_time: s(b.created_time) || new Date(now).toISOString(), campaign_name: s(f.campaign), campaign_id: s(f.campaign_id),
    adset_name: s(b.adset_name), ad_name: s(f.ad), ad_id: s(f.ad_id), form_name: s(f.form), form_id: s(b.form_id), platform: s(b.platform || f.platform), is_organic: b.is_organic == null ? "" : s(b.is_organic),
    field_data: field_data.slice(0, 60),
  };
}
export async function metaLeadIn(sb, token, fetchFn, body, { now = Date.now() } = {}) {
  const f = metaLeadFields(body);
  const owner = await leadOwner(sb);
  if (!owner) return { added: 0, reason: "no admin" };
  const where = [f.form && "form “" + f.form + "”", f.campaign && "campaign “" + f.campaign + "”"].filter(Boolean).join(", ");
  const tag = f.category && f.category !== "Sales" ? " [" + htmlText(f.category) + "]" : "";
  const details = [f.email && "Email: " + f.email].concat(f.answers).join("\n");
  const ping = (head, extra = {}) => token && owner.chatId ? call(fetchFn, token, "sendMessage", {
    chat_id: owner.chatId, parse_mode: "HTML", disable_web_page_preview: true,
    text: head + "\n" + (f.phone ? "📞 +" + f.phone + "\n" : "") + (f.location ? "📍 " + htmlText(f.location) + "\n" : "") + (details ? htmlText(details.slice(0, 1500)) + "\n" : "") + (where ? "🎯 " + htmlText(where) : ""), ...extra,
  }).catch(() => {}) : null;
  // Neither a phone nor an email: nothing to follow up in Leads, but the admin still hears about it, so it isn't lost.
  if (!f.phone && !f.email) {
    await ping("📣 <b>New " + f.source + " lead without a phone number or email: " + htmlText(f.name || "no name") + "</b>");
    return { added: 0, reason: "no phone" };
  }
  const note = ["Filled the " + f.source + " form" + (where ? " (" + where + ")" : ""), details].filter(Boolean).join("\n");
  let r;
  try {
    r = await addLead(sb, {
      name: f.name, phone: f.phone, note, source: f.source, by: { id: owner.id, name: f.source }, now, how: "New " + f.source + " lead",
      extra: { meta_raw: metaRawOf(body, f, now), email: f.email, location: f.location, business_type: f.business_type, business_name: f.business_name, requirement: f.answers.join("\n"), category: f.category, campaign: f.campaign, campaign_id: f.campaign_id, ad_id: f.ad_id, form_name: f.form, ad_name: f.ad },
    });
  } catch (err) {
    // An email-only lead needs console-leads-meta.sql; until then the admin is still told about it.
    if (f.phone) throw err;
    await ping("📣 <b>New " + f.source + " lead with only an email: " + htmlText(f.name || f.email) + "</b>");
    return { added: 0, reason: "no phone" };
  }
  if (r.lead) {
    await ping("📣 <b>New " + f.source + " lead" + tag + ": " + htmlText(f.name || (f.phone ? "+" + f.phone : f.email)) + "</b>" + (f.business_name ? " · " + htmlText(f.business_name) : ""), {
      reply_markup: { inline_keyboard: [[f.phone ? { text: "💬 WhatsApp", url: "https://wa.me/" + f.phone } : { text: "✉️ " + f.email.slice(0, 40), url: SITE }, { text: "Open in console", url: SITE }]] },
    });
    return { added: 1 };
  }
  if (r.existing) {
    await sb.from("console_lead_activity").insert({ lead_id: r.existing.id, type: "Note", created_by_name: f.source, what_they_said: "Filled the " + f.source + " form again" + (where ? " (" + where + ")" : "") + (details ? "\n" + details : "") });
    return { added: 0, existing: true };
  }
  return { added: 0, client: true };
}

/* ----- WhatsApp → Leads ----- */
// The secret link Make.com posts each WhatsApp message to. It comes from a server key, so nothing extra is set in Vercel.
export const waSecret = (key) => createHash("sha256").update("tsb-wa-leads:" + String(key || "")).digest("hex").slice(0, 40);
export const waLeadUrl = (key) => "https://www.thestorybuilder.in/api/console-invite?wa=" + waSecret(key);
export function waSecretOk(got, key) {
  const a = Buffer.from(String(got || "")), b = Buffer.from(waSecret(key));
  return !!key && a.length === b.length && timingSafeEqual(a, b);
}
// The messages in what Make sends: simple fields ({ phone, name, text }) or Meta's own webhook format.
// Messages the business sent (echoes) and delivery receipts are left out: only messages from customers count.
export function waMessagesIn(body) {
  const out = [], b = body && typeof body === "object" ? body : {};
  const values = Array.isArray(b.entry) ? b.entry.flatMap((e) => (e.changes || []).filter((c) => !c.field || c.field === "messages").map((c) => c.value || {})) : [b.value || b];
  for (const v of values) {
    if (Array.isArray(v.messages)) {
      for (const m of v.messages) {
        const who = (v.contacts || []).find((c) => String(c.wa_id) === String(m.from)) || (v.contacts || [])[0] || {};
        const text = (m.text && m.text.body) || (m.button && m.button.text) || (m.interactive && ((m.interactive.button_reply || m.interactive.list_reply || {}).title)) || (m.type && m.type !== "text" ? "[" + m.type + "]" : "");
        // A tap on a click-to-WhatsApp ad: Meta adds the ad (source_id is the ad's id) and its headline.
        const rf = m.referral || null;
        const referral = rf ? { ad_id: /^ad$/i.test(rf.source_type || "") && /^[0-9]{1,40}$/.test(String(rf.source_id || "")) ? String(rf.source_id) : "", headline: String(rf.headline || "").slice(0, 160), body: String(rf.body || "").slice(0, 300), url: String(rf.source_url || "").slice(0, 300), type: String(rf.source_type || "") } : null;
        out.push({ phone: m.from, name: (who.profile && who.profile.name) || "", text, ...(referral ? { referral } : {}) });
      }
    } else if (v.phone || v.from || v.wa_id) {
      out.push({ phone: v.phone || v.from || v.wa_id, name: v.name || v.profile_name || "", text: v.text || v.message || v.body || "" });
    }
  }
  return out.map((m) => ({ ...m, phone: cleanPhone(m.phone), name: String(m.name || "").trim().slice(0, 120), text: String(m.text || "").trim().slice(0, 1500) })).filter((m) => m.phone);
}
// Who new WhatsApp leads go to: an admin, preferring one connected to Kittu.
export async function leadOwner(sb) {
  const { data: admins } = await sb.from("profiles").select("*").eq("role", "admin");
  if (!admins || !admins.length) return null;
  const { data: chats } = await sb.from("console_login_telegram").select("user_id,chat_id");
  const chatOf = (id) => ((chats || []).find((c) => c.user_id === id && c.chat_id) || {}).chat_id || null;
  const p = admins.find((a) => chatOf(a.id)) || admins[0];
  return { id: p.id, name: p.name || p.full_name || String(p.email || "").split("@")[0], chatId: chatOf(p.id) };
}
// adLookup(adId) → { ad_name, campaign_id, campaign_name } from Meta (or null); sheet(row) adds a row to the Google Sheet.
export async function waLeadIn(sb, token, fetchFn, body, { now = Date.now(), adLookup = null, sheet = null } = {}) {
  const msgs = waMessagesIn(body);
  if (!msgs.length) return { added: 0, reason: "no customer message" };
  const owner = await leadOwner(sb);
  if (!owner) return { added: 0, reason: "no admin" };
  let added = 0, noted = 0;
  for (const m of msgs.filter((x, i, a) => a.findIndex((y) => y.phone === x.phone) === i)) {
    const rf = m.referral;
    let ad = null;
    if (rf && rf.ad_id && adLookup) ad = await adLookup(rf.ad_id).catch(() => null);
    // If Meta can't tell us the ad's names, the headline people saw is kept instead.
    const campaign = (ad && ad.campaign_name) || "", adName = (ad && ad.ad_name) || (rf && rf.headline) || "";
    const fromAd = rf ? "From your " + (rf.ad_id ? "ad" : "post") + (rf.headline ? " “" + rf.headline + "”" : "") + (campaign ? " (campaign “" + campaign + "”)" : "") : "";
    const category = leadCategory(campaign, adName, rf && rf.headline);
    const note = [fromAd, m.text && "They wrote: " + m.text].filter(Boolean).join("\n");
    const extra = rf ? { category, campaign, campaign_id: (ad && ad.campaign_id) || "", ad_id: rf.ad_id, ad_name: adName } : {};
    // What Meta sent for this WhatsApp message, as it came.
    extra.meta_raw = {
      platform: "whatsapp", created_time: new Date(now).toISOString(), campaign_name: campaign, campaign_id: extra.campaign_id || "", ad_name: adName, ad_id: (rf && rf.ad_id) || "", headline: (rf && rf.headline) || "",
      field_data: [["profile_name", m.name], ["phone_number", "+" + m.phone], ["message", m.text]].filter((x) => x[1]).map(([name, v]) => ({ name, values: [v] })),
    };
    const r = await addLead(sb, { name: m.name, phone: m.phone, note, source: "WhatsApp", by: { id: owner.id, name: "WhatsApp" }, now, how: "First message on WhatsApp", extra });
    if (r.lead) {
      added++;
      if (token && owner.chatId) {
        await call(fetchFn, token, "sendMessage", {
          chat_id: owner.chatId, parse_mode: "HTML", disable_web_page_preview: true,
          text: "📥 <b>New WhatsApp lead" + (rf && category !== "Sales" ? " [" + htmlText(category) + "]" : "") + ": " + htmlText(m.name || "+" + m.phone) + "</b>\n📞 +" + m.phone + (fromAd ? "\n🎯 " + htmlText(fromAd) : "") + (m.text ? "\n💬 “" + htmlText(m.text.slice(0, 500)) + "”" : "") + "\n⏰ Follow up " + istTime(new Date(r.lead.next_follow_up_at).getTime()),
          reply_markup: { inline_keyboard: [[{ text: "💬 Reply on WhatsApp", url: "https://wa.me/" + m.phone }, { text: "Open in console", url: SITE }]] },
        }).catch(() => {});
      }
      if (sheet) await sheet({ name: m.name, phone: m.phone, platform: "WhatsApp", campaign, campaign_id: extra.campaign_id || "", ad: adName, answers: m.text, lead_id: "wa:" + m.phone, category: rf ? category : "Sales" });
    } else if (r.existing && rf) {
      // A lead came back through an ad: that goes on the timeline, and the ad is kept if the lead had none.
      if (!r.existing.campaign && !r.existing.campaign_id && (campaign || adName)) await sb.from("console_leads").update({ campaign: campaign || null, campaign_id: extra.campaign_id || null, ad_id: rf.ad_id || null, ad_name: adName || null }).eq("id", r.existing.id);
      await sb.from("console_lead_activity").insert({ lead_id: r.existing.id, type: "Note", created_by_name: "WhatsApp", what_they_said: fromAd + (m.text ? "\nThey wrote on WhatsApp: " + m.text : "") });
      noted++;
    } else if (r.existing && ACTIVE.includes(r.existing.status) && m.text) {
      // An open lead wrote again: their message goes on the lead's timeline (at most once every 3 hours).
      const { data: lastIn } = await sb.from("console_lead_activity").select("created_at").eq("lead_id", r.existing.id).eq("created_by_name", "WhatsApp").gte("created_at", new Date(now - 3 * HOUR).toISOString()).limit(1);
      if (!lastIn || !lastIn.length) {
        await sb.from("console_lead_activity").insert({ lead_id: r.existing.id, type: "Note", created_by_name: "WhatsApp", what_they_said: "They wrote on WhatsApp: " + m.text });
        noted++;
      }
    }
  }
  return { added, noted };
}
