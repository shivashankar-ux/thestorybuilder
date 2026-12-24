import { createClient } from "@supabase/supabase-js";
import { htmlText, indiaToday, isCheckinHour, loadGroup, loadWork, sendGroup, sendMornings, sendText, slotAt } from "./_telegram.js";
import { kittuRepair } from "./_telegram-bot.js";
import { leadDigest, leadTelegram } from "./_leads.js";
import { backupLeads } from "./_meta.js";
import { clearOldDone, monthlyNotes, notesPeople, sendNoteReminders, teamNotesSummary, weeklyReport } from "./_notes.js";

function getConsoleAdminClient() {
  const url = process.env.CONSOLE_SUPABASE_URL;
  const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

const HOUR = 36e5;
const DAY = 24 * HOUR;
const FOLLOWUP_STALE_DAYS = 3;
const APPROVAL_WINDOW_HOURS = 48;
const RENEWAL_WINDOW_DAYS = 14;

// Telegram reminders are paused: no check-ins, note reminders, to-do summaries, lead
// reminders or weekly report go out. Set to false to turn them back on.
const TELEGRAM_REMINDERS_PAUSED = true;

// Sends one email. Returns true only if the mail server accepted it.
async function sendMail(to, subject, html) {
  const user = process.env.SMTP_EMAIL, pass = process.env.SMTP_PASSWORD;
  if (!user || !pass || !to) return false;
  try {
    const nodemailer = await import("nodemailer");
    const transporter = nodemailer.createTransport({ host: process.env.SMTP_HOST || "smtp.gmail.com", port: Number(process.env.SMTP_PORT) || 465, secure: true, auth: { user, pass } });
    await transporter.sendMail({ from: `"Story Builder Console" <${user}>`, to, subject, html });
    return true;
  } catch (err) {
    console.error("console-reminders: email not sent:", err?.code || err?.name);
    return false;
  }
}

// Kittu's notes work can take a while.
export const config = { maxDuration: 60 };

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export default async function handler(req, res) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.replace("Bearer ", "").trim();
  if (!token || token !== process.env.CRON_SECRET) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const admin = getConsoleAdminClient();
  if (!admin) {
    return res.status(500).json({ ok: false, error: "Server misconfigured: console Supabase env vars not set." });
  }

  // 9 AM in India: each person's lead follow-ups for the day, by email (a separate timer, ?job=leads).
  if (String((req.query && req.query.job) || "") === "leads") {
    try {
      return res.status(200).json({ ok: true, leads: await leadDigest(admin, { now: Date.now(), sendMail }) });
    } catch (err) {
      console.error("lead digest failed:", err?.code || err?.name);
      return res.status(200).json({ ok: false, leads: { sent: 0, reason: "failed" } });
    }
  }

  // The team's check-ins on Telegram at 10 AM, 1 PM, 4 PM and 7 PM, and the wrap-up at 9 PM, in India.
  // The timer runs every hour so reminders set for a time arrive on time. A problem here never stops the rest.
  const started = Date.now(), slot = slotAt(started), full = isCheckinHour(started), botToken = process.env.TELEGRAM_BOT_TOKEN;
  const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY, gemini = geminiKey ? { key: geminiKey, fetch: globalThis.fetch } : null;
  const safely = async (what, job) => {
    try {
      return await job();
    } catch (err) {
      console.error(what + " failed:", err?.status || err?.telegram || err?.code || err?.name);
      return { sent: 0, reason: "failed" };
    }
  };
  // Every hour: all of Leads goes to the Google Sheet, in case a console page was closed before its own backup.
  const sheet = safely("sheet backup", () => backupLeads(admin, globalThis.fetch));
  let telegram = { sent: 0, reason: TELEGRAM_REMINDERS_PAUSED ? "Telegram reminders paused" : "TELEGRAM_BOT_TOKEN not set" }, notes = telegram, teamNotes = telegram, leadPings = telegram, weekly = null;
  // If the bot's key was changed, Kittu is reconnected first, so the team's messages reach it again.
  if (botToken) await safely("kittu repair", () => kittuRepair(globalThis.fetch, botToken, started));
  if (botToken && !TELEGRAM_REMINDERS_PAUSED) {
    [telegram, notes, teamNotes, leadPings] = await Promise.all([
      full ? safely("telegram check-in", () => sendMornings(admin, botToken, globalThis.fetch, started, slot)) : { sent: 0, reason: "not a check-in hour" },
      // Each admin and manager gets reminders from their own notes.
      safely("note reminders", () => sendNoteReminders(admin, botToken, globalThis.fetch, { now: started, slot, gemini })),
      // Only admins: the team's to-dos, what got done today and what's still open. Once a day at 9 PM, Monday to Saturday.
      full && slot === "evening" && new Date(started + 330 * 60000).getUTCDay() !== 0
        ? safely("team notes", () => teamNotesSummary(admin, botToken, globalThis.fetch, { now: started }))
        : { sent: 0, reason: "only at 9 PM, Monday to Saturday" },
      // Leads: each follow-up when it's due, the 10 AM list and the 7 PM "still pending", until the lead is Won or Lost.
      safely("lead reminders", () => leadTelegram(admin, botToken, globalThis.fetch, { now: started, full })),
    ]);
    // On Sunday evening, the week's report goes to the team group, or to the admins if there is no group.
    const t = indiaToday(started);
    if (slot === "evening" && full && new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay() === 0) {
      weekly = await safely("weekly report", async () => {
        const text = weeklyReport(await loadWork(admin, null, { activitySince: started - 7 * DAY }), started);
        const group = await loadGroup(admin);
        if (group && group.telegram_group_id) {
          await sendGroup(admin, botToken, globalThis.fetch, group, htmlText(text.replace("Your week", "This week")));
          return { sent: 1, group: true };
        }
        const admins = (await notesPeople(admin)).filter((p) => p.role === "admin");
        if (!admins.length) return { sent: 0 };
        for (const a of admins) await sendText(globalThis.fetch, botToken, a.chatId, text);
        return { sent: admins.length };
      });
    }
  }
  await sheet;
  if (slot !== "morning") return res.status(200).json({ ok: true, slot, telegram, notes, teamNotes, leadPings, weekly });

  // Each morning: last month's notes are summarised by email, then cleared. Only runs when there are some.
  const monthly = await safely("monthly notes", () => monthlyNotes(admin, { now: started, gemini, sendMail }));
  // Done to-dos stay visible for a week, then they're removed.
  await safely("old done to-dos", () => clearOldDone(admin, { now: started }));

  try {
    const now = Date.now();

    const [{ data: adminProfiles }, { data: leads }, { data: items }, { data: clients }, { data: invoices }] = await Promise.all([
      admin.from("profiles").select("email").eq("role", "admin"),
      admin.from("leads").select("*").is("client_id", null),
      admin.from("content_items").select("*"),
      admin.from("clients").select("*"),
      admin.from("invoices").select("*"),
    ]);

    const adminEmails = (adminProfiles || []).map((p) => p.email).filter(Boolean);
    if (!adminEmails.length) {
      return res.status(200).json({ telegram, notes, teamNotes, monthly, ok: true, sent: false, reason: "No admin email on file." });
    }

    const clientName = (id) => (clients || []).find((c) => c.id === id)?.name || "(deleted client)";

    const staleLeads = (leads || []).filter((l) => {
      if (l.stage !== "To visit") return false; // Visited is the last stage
      const since = now - new Date(l.updated_at || l.created_at).getTime();
      return since > FOLLOWUP_STALE_DAYS * DAY;
    });

    const overdueApprovals = (items || []).filter((r) => {
      if (r.stage !== "script_sent" && r.stage !== "edit_sent") return false;
      if (!r.sent_at) return false;
      return new Date(r.sent_at).getTime() + APPROVAL_WINDOW_HOURS * HOUR < now;
    });

    const renewalsDue = (clients || []).filter((c) => {
      if (c.status !== "Active" || !c.months || !c.end_date) return false;
      const daysLeft = Math.ceil((new Date(c.end_date).getTime() - now) / DAY);
      return daysLeft >= 0 && daysLeft <= RENEWAL_WINDOW_DAYS;
    });

    const overdueInvoices = (invoices || []).filter((i) => !i.paid && new Date(i.due_date).getTime() < now);

    const totalIssues = staleLeads.length + overdueApprovals.length + renewalsDue.length + overdueInvoices.length;
    if (totalIssues === 0) {
      return res.status(200).json({ telegram, notes, teamNotes, monthly, ok: true, sent: false, reason: "Nothing to report today." });
    }

    const section = (title, rows) =>
      rows.length
        ? `<h3 style="margin:18px 0 8px;color:#16181d">${title} (${rows.length})</h3><ul style="margin:0;padding-left:18px;color:#333">${rows.join("")}</ul>`
        : "";

    const html = `
      <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #eee; border-radius: 8px;">
        <h2 style="color:#ff7a1a;margin-top:0">Story Builder Console — daily digest</h2>
        <p style="color:#666;font-size:13px">${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
        ${section(
          "Leads gone quiet (3+ days with no update)",
          staleLeads.map((l) => `<li>${esc(l.name)} — still "${esc(l.stage)}"</li>`)
        )}
        ${section(
          "Approvals overdue (past 48h)",
          overdueApprovals.map((r) => `<li>${esc(r.title)} — ${esc(clientName(r.client_id))}</li>`)
        )}
        ${section(
          "Renewals due within 14 days",
          renewalsDue.map((c) => `<li>${esc(c.name)} — ends ${new Date(c.end_date).toLocaleDateString("en-IN")}</li>`)
        )}
        ${section(
          "Invoices overdue",
          overdueInvoices.map((i) => `<li>${esc(i.invoice_no)} — ${esc(clientName(i.client_id))} — ₹${Number(i.amount).toLocaleString("en-IN")}</li>`)
        )}
        <p style="margin-top:24px"><a href="https://thestorybuilder.in/db" style="background-color:#ff7a1a;color:white;padding:12px 22px;text-decoration:none;border-radius:6px;font-weight:bold;display:inline-block">Open Story Builder Console</a></p>
      </div>
    `;

    const smtpUser = process.env.SMTP_EMAIL;
    const smtpPass = process.env.SMTP_PASSWORD;
    if (!smtpUser || !smtpPass) {
      return res.status(200).json({ telegram, notes, teamNotes, monthly, ok: true, sent: false, reason: "SMTP not configured." });
    }

    const nodemailer = await import("nodemailer");
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 465,
      secure: true,
      auth: { user: smtpUser, pass: smtpPass },
    });

    await transporter.sendMail({
      from: `"Story Builder Console" <${smtpUser}>`,
      to: adminEmails.join(","),
      subject: `Story Builder Console: ${totalIssues} item(s) need attention today`,
      html,
    });

    return res.status(200).json({
      telegram,
      notes,
      monthly, teamNotes,
      ok: true,
      sent: true,
      counts: { staleLeads: staleLeads.length, overdueApprovals: overdueApprovals.length, renewalsDue: renewalsDue.length, overdueInvoices: overdueInvoices.length },
    });
  } catch (err) {
    console.error("console-reminders error:", err);
    return res.status(500).json({ ok: false, error: err.message || "Failed to run reminders job." });
  }
}
