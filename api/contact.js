import {
  getClientIp,
  createRateLimiter,
  isAllowedOrigin,
  sanitizeText,
  readLeadConsent,
  sendGoogleSheetWebhook,
  sendTelegram,
  sendCapiLead,
  istNow,
} from "./_lead.js";
import privacyRequestHandler from "./_privacy-request.js";
import metroHandler from "./_metro.js";

// Max 5 submissions per IP per 15 minutes
const isRateLimited = createRateLimiter(5, 15 * 60 * 1000);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  // Opt-out and data-deletion requests share this function (Hobby plan: max 12 functions).
  const reqType = req.body && req.body.type;
  if (reqType === "suppression" || reqType === "deletion_request") {
    return privacyRequestHandler(req, res);
  }
  // Project Metro thoughts from /qa.
  if (reqType === "metro_thought") {
    return metroHandler(req, res);
  }

  const clientIp = getClientIp(req);
  if (isRateLimited(clientIp || "unknown")) {
    return res.status(429).json({
      ok: false,
      error: "Too many submissions from your network. Please try again in 15 minutes.",
    });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: "Forbidden origin" });
  }

  try {
    const body = req.body || {};
    const { name, email, phone, area, project, message, utm, honeypot } = body;

    // Bots fill the hidden field: pretend it worked and drop it.
    if (honeypot && typeof honeypot === "string" && honeypot.trim() !== "") {
      return res.status(200).json({ ok: true, message: "Message received" });
    }

    const consentInfo = readLeadConsent(body);
    if (!consentInfo.consent) {
      return res.status(400).json({ ok: false, error: "Please tick the consent box so we can reply to you." });
    }

    if (!name || typeof name !== "string" || name.trim().length < 2 || name.trim().length > 100) {
      return res.status(400).json({ ok: false, error: "Please provide a valid name (2-100 characters)." });
    }

    const emailStr = typeof email === "string" ? email.trim() : "";
    const phoneStr = typeof phone === "string" ? phone.trim() : "";
    if (emailStr && (emailStr.length > 100 || !EMAIL_RE.test(emailStr))) {
      return res.status(400).json({ ok: false, error: "Please provide a valid email address." });
    }
    if (phoneStr.length > 30) {
      return res.status(400).json({ ok: false, error: "Phone number format invalid." });
    }
    if (!emailStr && phoneStr.replace(/\D/g, "").length < 7) {
      return res.status(400).json({ ok: false, error: "Please give us an email address or phone number." });
    }

    if (area && (typeof area !== "string" || area.trim().length > 100)) {
      return res.status(400).json({ ok: false, error: "Area parameter exceeds maximum length." });
    }
    if (project && (typeof project !== "string" || project.trim().length > 150)) {
      return res.status(400).json({ ok: false, error: "Project type parameter exceeds maximum length." });
    }
    if (message !== undefined && message !== null && (typeof message !== "string" || message.trim().length > 2000)) {
      return res.status(400).json({ ok: false, error: "Please keep your message under 2000 characters." });
    }

    const utmObj = utm && typeof utm === "object" ? utm : {};
    const u = (k, d = "") => sanitizeText(String(utmObj[k] || d).slice(0, 100));

    const sheetPayload = {
      timestamp: new Date().toISOString(),
      form_type: "Contact Form",
      form_name: consentInfo.form_name || "Contact Form",
      name: sanitizeText(name.trim()),
      email: emailStr ? sanitizeText(emailStr) : "Not provided",
      phone: phoneStr ? sanitizeText(phoneStr) : "Not provided",
      area: area ? sanitizeText(area.trim()) : "Not specified",
      project: project ? sanitizeText(project.trim()) : "Not specified",
      message: typeof message === "string" && message.trim() ? sanitizeText(message.trim()) : "—",
      consent: true,
      consent_text_version: consentInfo.consent_text_version,
      consent_timestamp_ist: consentInfo.consent_timestamp_ist || istNow(),
      page_url: consentInfo.page_url,
      event_id: consentInfo.event_id,
      marketing_cookie_consent: consentInfo.marketing_cookie_consent,
      utm_source: u("utm_source", "direct"),
      utm_medium: u("utm_medium", "none"),
      utm_campaign: u("utm_campaign", "none"),
      utm_content: u("utm_content"),
      utm_term: u("utm_term"),
      fbclid: u("fbclid"),
      gclid: u("gclid"),
      landing_page: sanitizeText(String(utmObj.landing_page || consentInfo.page_url || "/contact").slice(0, 200)),
    };

    const utmDetails = [
      "📌 Source: " + sheetPayload.utm_source,
      "📌 Medium: " + sheetPayload.utm_medium,
      "📌 Campaign: " + sheetPayload.utm_campaign,
      sheetPayload.fbclid ? "⚡ Meta Click ID: " + sheetPayload.fbclid : "",
      sheetPayload.gclid ? "⚡ Google Click ID: " + sheetPayload.gclid : "",
    ].filter(Boolean).join("\n");

    const text = [
      "🔔 **New Enquiry** · " + (sheetPayload.form_name || "Contact Form"),
      "━━━━━━━━━━━━━━━━━━━━━",
      "👤 **Name:** " + sheetPayload.name,
      "📧 **Email:** " + sheetPayload.email,
      "📱 **Phone:** " + sheetPayload.phone,
      "📍 **Area:** " + sheetPayload.area,
      "💼 **Project:** " + sheetPayload.project,
      "💬 **Message:** " + sheetPayload.message,
      "━━━━━━━━━━━━━━━━━━━━━",
      "✅ Consent " + (sheetPayload.consent_text_version || "given") + " · " + sheetPayload.consent_timestamp_ist,
      utmDetails,
      "⏰ " + istNow(),
    ].join("\n");

    await Promise.all([
      sendGoogleSheetWebhook(sheetPayload),
      sendTelegram(text),
      sendCapiLead({
        consentInfo,
        email: emailStr,
        phone: phoneStr,
        name,
        ip: clientIp,
        userAgent: req.headers["user-agent"],
      }),
    ]);

    return res.status(200).json({ ok: true, message: "Enquiry submitted successfully." });
  } catch (err) {
    console.error("Contact API Handler Error:", err);
    return res.status(500).json({ ok: false, error: "An unexpected error occurred." });
  }
}
