// Shared helpers for the lead and privacy-request endpoints.
// Files starting with "_" are not routes on Vercel.
import crypto from "node:crypto";

export const CURRENT_CONSENT_VERSION = "v1-2026-12";
const DEFAULT_PIXEL_ID = "1416964727051831";

/* ---------- request basics ---------- */

export function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff && typeof xff === "string") return xff.split(",")[0].trim();
  return req.headers["x-real-ip"] || req.socket?.remoteAddress || "";
}

export function createRateLimiter(max, windowMs) {
  const hits = new Map();
  return function isLimited(key) {
    const now = Date.now();
    if (hits.size > 1000) {
      for (const [k, v] of hits) if (now > v.resetTime) hits.delete(k);
    }
    const rec = hits.get(key);
    if (!rec || now > rec.resetTime) {
      hits.set(key, { count: 1, resetTime: now + windowMs });
      return false;
    }
    if (rec.count >= max) return true;
    rec.count += 1;
    return false;
  };
}

export function isAllowedOrigin(req) {
  const origin = req.headers.origin || req.headers.referer || "";
  if (!origin) return true;
  return ["thestorybuilder.in", "localhost", "127.0.0.1", "vercel.app"].some((h) => origin.includes(h));
}

export function sanitizeText(str) {
  if (typeof str !== "string") return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/** "2026-12-11 14:05 IST" */
export function istNow(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 16).replace("T", " ") + " IST";
}

/** Keep only origin + path: never store or forward query strings. */
export function stripQuery(url) {
  if (typeof url !== "string" || !url) return "";
  try {
    const u = new URL(url);
    return (u.origin + u.pathname).slice(0, 300);
  } catch {
    return url.split("?")[0].split("#")[0].slice(0, 300);
  }
}

/* ---------- consent ---------- */

/**
 * Reads the consent record a form sent. `consent` is true only when
 * the visitor ticked the box; everything else is cleaned for storage.
 */
export function readLeadConsent(body = {}) {
  const eventId = typeof body.event_id === "string" && /^[\w-]{8,64}$/.test(body.event_id) ? body.event_id : "";
  return {
    consent: body.consent === true,
    consent_text_version: sanitizeText(String(body.consent_text_version || "")).slice(0, 30),
    consent_timestamp_ist: sanitizeText(String(body.consent_timestamp_ist || "")).slice(0, 40),
    form_name: sanitizeText(String(body.form_name || "")).slice(0, 80),
    page_url: sanitizeText(stripQuery(String(body.page_url || ""))),
    event_id: eventId,
    marketing_cookie_consent: body.marketing_cookie_consent === true,
    fbp: typeof body.fbp === "string" && /^fb\.\d\.\d+\.\d+$/.test(body.fbp) ? body.fbp : "",
    fbc: typeof body.fbc === "string" && /^fb\.\d\.\d+\.[\w-]+$/.test(body.fbc) ? body.fbc.slice(0, 300) : "",
  };
}

/* ---------- normalising & hashing (Meta's rules) ---------- */

export function normalizeEmail(email) {
  if (typeof email !== "string") return "";
  const e = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
}

/** Digits only with country code, e.g. "918341928526". India (91) by default. */
export function normalizePhone(phone, defaultCountry = "91") {
  if (typeof phone !== "string" && typeof phone !== "number") return "";
  const raw = String(phone).trim();
  let d = raw.replace(/\D/g, "");
  if (!d) return "";
  if (raw.startsWith("+")) return d.length >= 8 && d.length <= 15 ? d : "";
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = defaultCountry + d.slice(1);
  else if (d.length === 10) d = defaultCountry + d;
  return d.length >= 8 && d.length <= 15 ? d : "";
}

export function normalizeName(name) {
  if (typeof name !== "string") return "";
  return name.trim().toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\s'-]/gu, "").replace(/\s+/g, " ").trim();
}

export function splitName(full) {
  const n = normalizeName(full);
  if (!n) return { fn: "", ln: "" };
  const parts = n.split(" ");
  return { fn: parts[0].replace(/[\s'-]/g, ""), ln: parts.length > 1 ? parts[parts.length - 1].replace(/[\s'-]/g, "") : "" };
}

export const sha256 = (v) => crypto.createHash("sha256").update(v, "utf8").digest("hex");

// Addresses forms used to fill in when a visitor left email empty: never real people.
const PLACEHOLDER_EMAIL = /@thestorybuilder\.in$/i;

/* ---------- outbound: Google Sheet, Telegram, Meta ---------- */

export async function sendGoogleSheetWebhook(payload) {
  const url = process.env.GOOGLE_SHEET_WEBHOOK_URL;
  if (!url || !url.startsWith("https://")) {
    console.warn("GOOGLE_SHEET_WEBHOOK_URL is not configured.");
    return false;
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      redirect: "follow",
    });
    if ([301, 302, 307].includes(res.status)) {
      const location = res.headers.get("location");
      if (location) {
        await fetch(location, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      }
    }
    if (!res.ok) console.warn("Google Sheet webhook returned HTTP", res.status);
    return res.ok;
  } catch (err) {
    console.warn("Google Sheet webhook error:", err.message);
    return false;
  }
}

export async function sendTelegram(text, { markdown = true } = {}) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(markdown ? { chat_id: chatId, text, parse_mode: "Markdown" } : { chat_id: chatId, text }),
    });
    if (!r.ok) console.warn("Telegram returned HTTP", r.status);
    return r.ok;
  } catch (err) {
    console.warn("Telegram dispatch failed:", err.message);
    return false;
  }
}

/**
 * Builds the Conversions API "Lead" event, or returns { skip } with the
 * reason it must not be sent. Pure, so it can be tested.
 */
export function buildCapiLead({ consentInfo, email, phone, name, ip, userAgent, now = Date.now() }) {
  if (!consentInfo?.consent) return { skip: "no_form_consent" };
  if (!consentInfo.marketing_cookie_consent) return { skip: "no_marketing_consent" };
  if (!consentInfo.event_id) return { skip: "no_event_id" };

  const em = normalizeEmail(email);
  const ph = normalizePhone(phone);
  const { fn, ln } = splitName(name);
  const user_data = {};
  if (em && !PLACEHOLDER_EMAIL.test(em)) user_data.em = [sha256(em)];
  if (ph) user_data.ph = [sha256(ph)];
  if (fn) user_data.fn = [sha256(fn)];
  if (ln) user_data.ln = [sha256(ln)];
  if (!user_data.em && !user_data.ph) return { skip: "no_contact_details" };
  user_data.country = [sha256("in")];
  if (ip) user_data.client_ip_address = ip;
  if (userAgent) user_data.client_user_agent = String(userAgent).slice(0, 400);
  if (consentInfo.fbp) user_data.fbp = consentInfo.fbp;
  if (consentInfo.fbc) user_data.fbc = consentInfo.fbc;

  return {
    event: {
      event_name: "Lead",
      event_time: Math.floor(now / 1000),
      event_id: consentInfo.event_id,
      action_source: "website",
      event_source_url: consentInfo.page_url || "https://thestorybuilder.in/",
      user_data,
      custom_data: { content_name: consentInfo.form_name || "Enquiry" },
    },
  };
}

/** Sends the Lead to Meta's Conversions API. No-op until META_CAPI_TOKEN is set. */
export async function sendCapiLead(args) {
  const token = process.env.META_CAPI_TOKEN;
  if (!token) return { skipped: "no_token" };
  const built = buildCapiLead(args);
  if (built.skip) return { skipped: built.skip };

  const pixelId = process.env.META_PIXEL_ID || DEFAULT_PIXEL_ID;
  const version = process.env.META_GRAPH_VERSION || "v24.0";
  const body = { data: [built.event] };
  if (process.env.META_TEST_EVENT_CODE) body.test_event_code = process.env.META_TEST_EVENT_CODE;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const r = await fetch(`https://graph.facebook.com/${version}/${pixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!r.ok) console.warn("Conversions API returned HTTP", r.status, (await r.text()).slice(0, 300));
    return { sent: r.ok };
  } catch (err) {
    console.warn("Conversions API error:", err.message);
    return { sent: false };
  } finally {
    clearTimeout(timer);
  }
}
