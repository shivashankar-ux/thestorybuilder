// Leads: the 9 AM email of today's and overdue follow-ups, so no lead is forgotten even when nobody opens the console.
// Each person gets the leads assigned to them. Admins get everyone's, with the ones overdue by more than
// 2 days and the ones untouched for 7 days called out. Runs from the console-reminders timer (?job=leads).

export const ACTIVE = ["New", "Contacted", "Interested", "Proposal Sent", "Negotiation"];
const DAY = 864e5;
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
const SITE = "https://thestorybuilder.in/db";
import { call, htmlText } from "./_telegram.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const istDay = (t) => new Date(t + 330 * 60000).toISOString().slice(0, 10);
const istTime = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const leadName = (l) => [l.name, l.business_name].filter((x) => x && String(x).trim()).join(" · ") || "Lead";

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
    '<div style="margin-top:6px"><a href="tel:+' + esc(phone) + '" style="margin-right:12px">📞 Call +' + esc(phone) + '</a><a href="' + esc(wa) + '">💬 WhatsApp</a></div></td></tr>';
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
  return (red ? "🔴" : "🟡") + " <b>Follow up: " + htmlText(leadName(l)) + "</b>\n" +
    "📞 +" + htmlText(l.phone || "") + "\n" +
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
      lines.push((needsAttention(l, now) ? "🔴 " : "🟡 ") + "<b>" + htmlText(leadName(l)) + "</b>" + (who ? " · " + htmlText(who) : "") +
        "\n   +" + htmlText(l.phone || "") + " · " + overdueBy(l, now).replace("due now", "due today") + " · " + contactLine(l, now) +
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
  const hour = istHour(now), morning = full && hour === 10, evening = full && hour === 19;
  const sends = [];
  for (const c of chats) {
    const p = byId.get(c.user_id);
    if (!c.chat_id || !p) continue;
    const admin = p.role === "admin", mine = open.filter((l) => l.assigned_to === p.id);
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
      if (at >= top - HOUR && at < top) sends.push({ chatId: c.chat_id, text: leadPing(l, now), buttons: [[{ text: "💬 WhatsApp", url: waLink(l) }, { text: "Open in console", url: SITE }]] });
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
