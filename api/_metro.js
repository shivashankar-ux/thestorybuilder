// Project Metro thoughts from thestorybuilder.in/qa.
// Served through /api/contact (body.type = "metro_thought"), because Vercel's
// Hobby plan allows only 12 serverless functions.
// Only a first name or nickname is asked for; no IP, email or phone is stored.
// Rows go to the Project Metro Google Sheet through its own Apps Script
// (scripts/metro-sheet-apps-script.gs, URL in METRO_SHEET_WEBHOOK_URL), which also
// refuses duplicates. Telegram gets a copy, so nothing is lost if the sheet is down.
import { getClientIp, createRateLimiter, isAllowedOrigin, sendTelegram, istNow } from "./_lead.js";

const isRateLimited = createRateLimiter(8, 15 * 60 * 1000);

export const METRO_TOPICS = [
  "Problem",
  "Suggestion",
  "Crowding",
  "Getting to the station",
  "Tickets & cards",
  "Safety",
  "Accessibility",
  "Cleanliness & facilities",
  "Timings & frequency",
  "Information & signs",
  "Something else",
];
export const METRO_FREQUENCY = ["Every trip", "Often", "Sometimes", "Once"];

// Plain text for the sheet: strip control characters and a leading formula sign.
export function clean(v, max) {
  if (typeof v !== "string") return "";
  let s = v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

async function postToSheet(record) {
  const url = process.env.METRO_SHEET_WEBHOOK_URL;
  if (!url || !url.startsWith("https://")) return { configured: false };
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it with a GET.
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
      redirect: "follow",
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      console.warn("Metro sheet webhook failed", res.status, data && data.error);
      return { configured: true, ok: false };
    }
    return { configured: true, ok: true, duplicate: !!data.duplicate };
  } catch (err) {
    console.warn("Metro sheet webhook error:", err.message);
    return { configured: true, ok: false };
  }
}

export default async function metroHandler(req, res) {
  const ip = getClientIp(req);
  if (isRateLimited(ip || "unknown")) {
    return res.status(429).json({ ok: false, error: "You've shared a lot in a short time. Please try again in 15 minutes." });
  }
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: "Forbidden origin" });
  }

  const b = req.body || {};
  if (typeof b.honeypot === "string" && b.honeypot.trim() !== "") {
    return res.status(200).json({ ok: true, duplicate: false });
  }

  const name = clean(b.name, 60);
  const problem = clean(b.problem, 1500);
  const idea = clean(b.idea, 1500);
  const where = clean(b.where, 120);
  const topic = METRO_TOPICS.includes(b.topic) ? b.topic : "";
  const frequency = METRO_FREQUENCY.includes(b.frequency) ? b.frequency : "";

  if (name.replace(/[^\p{L}\p{N}]/gu, "").length < 2) {
    return res.status(400).json({ ok: false, error: "Please add a first name or nickname (2+ letters)." });
  }
  if (problem.length < 10) {
    return res.status(400).json({ ok: false, error: "Tell us a little more about the problem (at least a sentence)." });
  }

  const record = {
    submitted_ist: istNow(),
    name,
    topic,
    where,
    problem,
    idea,
    frequency,
    ref: Math.random().toString(36).slice(2, 8).toUpperCase(),
  };

  const sheet = await postToSheet(record);
  if (sheet.duplicate) {
    return res.status(200).json({ ok: true, duplicate: true });
  }

  const telegram = await sendTelegram(
    [
      "🚇 Project Metro · new " + (topic === "Suggestion" ? "suggestion" : "thought"),
      "━━━━━━━━━━━━━━━━━━━━━",
      "👤 " + name,
      topic || frequency ? "🏷️ " + [topic, frequency].filter(Boolean).join(" · ") : "",
      where ? "📍 " + where : "",
      "😣 " + problem,
      idea ? "💡 " + idea : "",
      sheet.configured ? (sheet.ok ? "✅ Saved to sheet" : "⚠️ Sheet write failed: copy this in by hand") : "⚠️ METRO_SHEET_WEBHOOK_URL not set: copy this in by hand",
      "⏰ " + record.submitted_ist + " · #" + record.ref,
    ].filter(Boolean).join("\n"),
    { markdown: false },
  );

  if (!sheet.ok && !telegram) {
    return res.status(503).json({ ok: false, error: "We couldn't save that just now. Please try again in a minute." });
  }
  return res.status(200).json({ ok: true, duplicate: false, ref: record.ref });
}
