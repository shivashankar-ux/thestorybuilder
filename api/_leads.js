// Leads: the 9 AM email of today's and overdue follow-ups, so no lead is forgotten even when nobody opens the console.
// Each person gets the leads assigned to them. Admins get everyone's, with the ones overdue by more than
// 2 days and the ones untouched for 7 days called out. Runs from the console-reminders timer (?job=leads).

export const ACTIVE = ["New", "Contacted", "Interested", "Proposal Sent", "Negotiation"];
const DAY = 864e5;
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
const SITE = "https://thestorybuilder.in/db";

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
