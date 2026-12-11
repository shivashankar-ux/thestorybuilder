// Opt-out ("stop using my data for ads") and data-deletion requests.
// Served through /api/contact (body.type = "suppression" | "deletion_request"), because
// Vercel's Hobby plan allows only 12 serverless functions.
// Each request goes to the same Google Sheet webhook as leads, marked so the
// Apps Script files it in its own tab (see docs/meta-audience-upload.md),
// and to Telegram so someone acts on it.
import {
  getClientIp,
  createRateLimiter,
  isAllowedOrigin,
  sanitizeText,
  normalizeEmail,
  normalizePhone,
  sendGoogleSheetWebhook,
  sendTelegram,
  istNow,
} from "./_lead.js";

const isRateLimited = createRateLimiter(5, 15 * 60 * 1000);

const TYPES = {
  suppression: { sheet: "suppression_list", label: "🚫 Opt-out from ads (add to suppression list)" },
  deletion_request: { sheet: "deletion_request", label: "🗑️ Data deletion request" },
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const ip = getClientIp(req);
  if (isRateLimited(ip || "unknown")) {
    return res.status(429).json({ ok: false, error: "Too many requests. Please try again in 15 minutes or email us." });
  }
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: "Forbidden origin" });
  }

  try {
    const { type, email, phone, name, note, honeypot } = req.body || {};
    if (honeypot && typeof honeypot === "string" && honeypot.trim() !== "") {
      return res.status(200).json({ ok: true });
    }
    const kind = TYPES[type];
    if (!kind) return res.status(400).json({ ok: false, error: "Unknown request type." });

    const rawEmail = typeof email === "string" ? email.trim().slice(0, 100) : "";
    const rawPhone = typeof phone === "string" ? phone.trim().slice(0, 30) : "";
    const em = normalizeEmail(rawEmail);
    const ph = normalizePhone(rawPhone);
    if (rawEmail && !em) return res.status(400).json({ ok: false, error: "Please check the email address." });
    if (rawPhone && !ph) return res.status(400).json({ ok: false, error: "Please check the phone number." });
    if (!em && !ph) return res.status(400).json({ ok: false, error: "Please enter your email address or phone number." });

    const record = {
      sheet: kind.sheet,
      form_type: kind.sheet,
      type: kind.sheet,
      email: em,
      phone: ph,
      name: typeof name === "string" ? sanitizeText(name.trim().slice(0, 100)) : "",
      note: typeof note === "string" ? sanitizeText(note.trim().slice(0, 1000)) : "",
      timestamp: new Date().toISOString(),
      timestamp_ist: istNow(),
      source: "website:" + (kind.sheet === "suppression_list" ? "/opt-out" : "/data-deletion"),
    };

    const text = [
      kind.label,
      "━━━━━━━━━━━━━━━━━━━━━",
      em ? "📧 " + em : "",
      ph ? "📱 +" + ph : "",
      record.name ? "👤 " + record.name : "",
      record.note ? "💬 " + record.note : "",
      "⏰ " + record.timestamp_ist,
      kind.sheet === "deletion_request"
        ? "➡️ Delete from the leads Sheet, Telegram, WhatsApp, email and any Meta custom audience, add to suppression list, and reply within 30 days."
        : "➡️ Already added to suppression_list. Run the audience cleaner before every Meta upload.",
    ].filter(Boolean).join("\n");

    const [stored, notified] = await Promise.all([sendGoogleSheetWebhook(record), sendTelegram(text, { markdown: false })]);
    if (!stored && !notified) {
      console.error("Privacy request could not be stored or notified:", kind.sheet);
      return res.status(502).json({ ok: false, error: "We couldn't save your request just now. Please email us instead." });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("privacy-request error:", err);
    return res.status(500).json({ ok: false, error: "Something went wrong. Please email us instead." });
  }
}
