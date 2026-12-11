// API Handler for US Video Editing Lead Qualification Funnel
import {
  getClientIp,
  createRateLimiter,
  sanitizeText,
  readLeadConsent,
  sendGoogleSheetWebhook,
  sendCapiLead,
} from "./_lead.js";

// Max 5 lead submissions per IP per 15 minutes
const isRateLimited = createRateLimiter(5, 15 * 60 * 1000);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const clientIp = getClientIp(req);

  if (isRateLimited(clientIp || "unknown")) {
    return res.status(429).json({
      ok: false,
      error: "Too many quote requests from your network. Please try again in a few minutes.",
    });
  }

  try {
    const {
      name,
      email,
      phone,
      company,
      content_types,
      monthly_volume,
      business_type,
      message,
      utm_source,
      utm_medium,
      utm_campaign,
      utm_content,
      utm_term,
      fbclid,
      gclid,
      landing_page,
      timestamp,
      honeypot,
    } = req.body || {};

    // Silent honeypot for bots
    if (honeypot && typeof honeypot === "string" && honeypot.trim() !== "") {
      return res.status(200).json({ ok: true, message: "Quote request received" });
    }

    const consentInfo = readLeadConsent(req.body || {});
    if (!consentInfo.consent) {
      return res.status(400).json({ ok: false, error: "Please tick the consent box so we can reply to you." });
    }

    if (!name || typeof name !== "string" || name.trim().length < 2) {
      return res.status(400).json({ ok: false, error: "Please enter your name." });
    }

    if (!email || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ ok: false, error: "Please enter a valid email address." });
    }

    if (!phone || typeof phone !== "string" || phone.trim().length < 5) {
      return res.status(400).json({ ok: false, error: "Please enter a contact phone/WhatsApp number." });
    }

    const payload = {
      timestamp: timestamp || new Date().toISOString(),
      form_type: "US Video Quote Form",
      name: sanitizeText(name.trim()),
      email: sanitizeText(email.trim()),
      phone: sanitizeText(phone.trim()),
      company: sanitizeText((company || "").trim()),
      content_types: Array.isArray(content_types) ? content_types.map(sanitizeText).join(", ") : sanitizeText(String(content_types || "")),
      monthly_volume: sanitizeText(String(monthly_volume || "Not specified")),
      business_type: sanitizeText(String(business_type || "Not specified")),
      message: sanitizeText((message || "").trim()),
      utm_source: sanitizeText(utm_source || "direct"),
      utm_medium: sanitizeText(utm_medium || "none"),
      utm_campaign: sanitizeText(utm_campaign || "none"),
      utm_content: sanitizeText(utm_content || ""),
      utm_term: sanitizeText(utm_term || ""),
      fbclid: sanitizeText(fbclid || ""),
      gclid: sanitizeText(gclid || ""),
      landing_page: sanitizeText(landing_page || "/us-video-editing"),
      form_name: consentInfo.form_name || "US Video Quote Form",
      consent: true,
      consent_text_version: consentInfo.consent_text_version,
      consent_timestamp_ist: consentInfo.consent_timestamp_ist,
      page_url: consentInfo.page_url,
      event_id: consentInfo.event_id,
      marketing_cookie_consent: consentInfo.marketing_cookie_consent,
    };

    console.log("📥 [US Lead Received]:", payload.form_name, payload.utm_source);

    // 1. Send to Google Sheet Webhook if configured, and the Lead to Meta's Conversions API
    await Promise.all([
      sendGoogleSheetWebhook(payload),
      sendCapiLead({
        consentInfo,
        email,
        phone,
        name,
        ip: clientIp,
        userAgent: req.headers["user-agent"],
      }),
    ]);

    // 2. Telegram Alert
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;

    if (botToken && chatId) {
      const formattedText = [
        "🇺🇸 **NEW US VIDEO EDITING LEAD!**",
        "━━━━━━━━━━━━━━━━━━━━━",
        `👤 **Name:** ${payload.name}`,
        `📧 **Email:** ${payload.email}`,
        `📞 **Phone/WhatsApp:** ${payload.phone}`,
        `🏢 **Company/Brand:** ${payload.company || "N/A"}`,
        `💼 **Business Type:** ${payload.business_type}`,
        `🎬 **Content Types:** ${payload.content_types}`,
        `📦 **Monthly Volume:** ${payload.monthly_volume}`,
        `💬 **Notes:** ${payload.message || "None provided"}`,
        "━━━━━━━━━━━━━━━━━━━━━",
        `✅ Consent ${payload.consent_text_version || "given"} · ${payload.consent_timestamp_ist}`,
        `📌 **Source:** ${payload.utm_source} | ${payload.utm_medium}`,
        `🎯 **Campaign:** ${payload.utm_campaign}`,
        payload.fbclid ? `⚡ **Meta Click ID:** ${payload.fbclid}` : "",
        payload.gclid ? `⚡ **Google Click ID:** ${payload.gclid}` : "",
        `⏰ **Time:** ${new Date().toLocaleString("en-US", { timeZone: "America/New_York" })} EST`,
      ].filter(Boolean).join("\n");

      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text: formattedText, parse_mode: "Markdown" }),
        });
      } catch (err) {
        console.warn("Telegram alert failed:", err);
      }
    }

    return res.status(200).json({
      ok: true,
      message: "Lead processed successfully. Custom quote will be dispatched.",
      lead_id: `us_lead_${Date.now()}`,
    });
  } catch (err) {
    console.error("Error in US quote handler:", err);
    return res.status(500).json({ ok: false, error: "Internal server error." });
  }
}
