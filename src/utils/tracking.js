/* ----------------------------------------------------------
   Visitor tracking — logs to a Google Sheet via Apps Script
   webhook and fires email alerts on key events.

   SETUP: paste your Apps Script Web App URL below.
   Until this is set, tracking silently no-ops.
---------------------------------------------------------- */
const WEBHOOK_URL = ""; // <-- paste Apps Script /exec URL here

const SESSION_KEY = "tsb_session";
const SEEN_EVENT_KEY = "tsb_seen_events";
import { hasAnalyticsConsent, hasMarketingConsent } from "./consent";

export { hasAnalyticsConsent, hasMarketingConsent };

/* Pixel hygiene ---------------------------------------------
   Nothing personal ever goes to Meta in an event: no names,
   emails, phones, messages or links that could carry them, and
   no value that looks like an email or a phone number. */
const BLOCKED_PARAM_KEYS = /name|mail|phone|mobile|whatsapp|tel|address|message|note|detail|brand|business|company|city|href|url|text|purpose|budget|income|salary|health|age/i;
const EMAIL_LIKE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_LIKE = /\+?\d[\d\s().-]{6,}\d/;
const ALLOWED_KEYS = new Set(["content_name", "content_category", "currency", "value", "method", "channel", "placement", "page", "path", "volume", "reason", "unmuted"]);

export function cleanPixelParams(extra = {}) {
  const out = {};
  if (!extra || typeof extra !== "object") return out;
  for (const [k, v] of Object.entries(extra)) {
    if (!ALLOWED_KEYS.has(k) && BLOCKED_PARAM_KEYS.test(k)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === "number" || typeof v === "boolean") { out[k] = v; continue; }
    if (typeof v !== "string") continue;
    const val = v.slice(0, 100);
    if (EMAIL_LIKE.test(val) || PHONE_LIKE.test(val) || /[?&=]/.test(val)) continue;
    out[k] = val;
  }
  return out;
}

function pixelReady() {
  return typeof window !== "undefined" && typeof window.fbq === "function" && hasMarketingConsent();
}

function isEnabled() {
  return typeof WEBHOOK_URL === "string" && WEBHOOK_URL.startsWith("https://");
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getSession() {
  try {
    let s = sessionStorage.getItem(SESSION_KEY);
    if (!s) {
      s = uid();
      sessionStorage.setItem(SESSION_KEY, s);
    }
    return s;
  } catch {
    return "no-storage";
  }
}

function getDeviceType() {
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet/i.test(ua)) return "tablet";
  if (/Mobi|Android|iPhone/i.test(ua)) return "mobile";
  return "desktop";
}

function getReferrer() {
  const r = document.referrer || "direct";
  try {
    if (r === "direct") return "direct";
    const u = new URL(r);
    if (u.hostname === window.location.hostname) return "internal";
    return u.hostname;
  } catch {
    return r;
  }
}

let cachedGeo = null;
async function fetchGeo() {
  if (!hasAnalyticsConsent()) {
    return { ip: "[anonymized]", city: "", region: "", country: "", org: "" };
  }
  if (cachedGeo) return cachedGeo;
  try {
    const res = await fetch("https://ipapi.co/json/", { method: "GET" });
    if (!res.ok) throw new Error("geo fetch failed");
    const data = await res.json();
    cachedGeo = {
      ip: "[anonymized]", // Minimize raw IP storage to protect visitor privacy
      city: data.city || "",
      region: data.region || "",
      country: data.country_name || "",
      org: data.org || "",
    };
  } catch {
    cachedGeo = { ip: "", city: "", region: "", country: "", org: "" };
  }
  return cachedGeo;
}

async function send(payload) {
  if (!isEnabled() || !hasAnalyticsConsent()) return;
  try {
    // text/plain content-type avoids CORS preflight; Apps Script reads e.postData.contents
    await fetch(WEBHOOK_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    /* silent — never break the site */
  }
}

function basePayload() {
  return {
    sessionId: getSession(),
    timestamp: new Date().toISOString(),
    page: window.location.pathname + window.location.hash,
    referrer: getReferrer(),
    device: getDeviceType(),
    language: navigator.language || "",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
    screen: `${window.screen.width}x${window.screen.height}`,
  };
}

/* Public API ------------------------------------------------- */

let pageviewSent = false;

// Meta Pixel Standard Event Map according to official Meta specifications
const META_STANDARD_EVENTS = {
  addpaymentinfo: "AddPaymentInfo",
  addtocart: "AddToCart",
  addtowishlist: "AddToWishlist",
  completeregistration: "CompleteRegistration",
  contact: "Contact",
  customizeproduct: "CustomizeProduct",
  donate: "Donate",
  findlocation: "FindLocation",
  initiatecheckout: "InitiateCheckout",
  lead: "Lead",
  purchase: "Purchase",
  schedule: "Schedule",
  search: "Search",
  starttrial: "StartTrial",
  submitapplication: "SubmitApplication",
  subscribe: "Subscribe",
  viewcontent: "ViewContent",
};

/**
 * Resolves event name to Meta Pixel standard event if applicable
 */
function resolveMetaStandardEvent(name) {
  if (!name) return null;
  const sanitized = name.toLowerCase().replace(/[^a-z]/g, "");
  
  if (META_STANDARD_EVENTS[sanitized]) {
    return META_STANDARD_EVENTS[sanitized];
  }

  // Keyword mapping to standard events. Nothing maps to "Lead" here:
  // a lead is only counted by trackLeadSuccess() after a real submit.
  if (
    sanitized.includes("whatsapp") ||
    sanitized.includes("phoneclick") ||
    sanitized.includes("emailclick") ||
    sanitized.includes("contactclick")
  ) {
    return "Contact";
  }

  if (
    sanitized.includes("book") ||
    sanitized.includes("schedule") ||
    sanitized.includes("calendly")
  ) {
    return "Schedule";
  }

  if (
    sanitized.includes("pricing") ||
    sanitized.includes("services") ||
    sanitized.includes("viewedpage") ||
    sanitized.includes("viewcase") ||
    sanitized.includes("viewarticle")
  ) {
    return "ViewContent";
  }

  if (
    sanitized.includes("location") ||
    sanitized.includes("address") ||
    sanitized.includes("mapclick")
  ) {
    return "FindLocation";
  }

  if (
    sanitized.includes("newsletter") ||
    sanitized.includes("subscribe") ||
    sanitized.includes("retainer")
  ) {
    return "Subscribe";
  }

  if (
    sanitized.includes("customizepackage") ||
    sanitized.includes("quotebuilder") ||
    sanitized.includes("pricingcalculator")
  ) {
    return "CustomizeProduct";
  }

  if (
    sanitized.includes("projectapplication") ||
    sanitized.includes("submitproposal")
  ) {
    return "SubmitApplication";
  }

  if (
    sanitized.includes("trial") ||
    sanitized.includes("build7day")
  ) {
    return "StartTrial";
  }

  if (
    sanitized.includes("search")
  ) {
    return "Search";
  }

  if (
    sanitized.includes("checkout") ||
    sanitized.includes("getstarted") ||
    sanitized.includes("chooseplan")
  ) {
    return "InitiateCheckout";
  }

  if (
    sanitized.includes("payment") ||
    sanitized.includes("payinfo")
  ) {
    return "AddPaymentInfo";
  }

  if (
    sanitized.includes("purchase") ||
    sanitized.includes("ordersuccess")
  ) {
    return "Purchase";
  }

  return null;
}

export async function trackPageView(page) {
  if (pixelReady()) {
    try {
      window.fbq("track", "PageView");
    } catch (err) {
      console.warn("Meta Pixel PageView error:", err);
    }
  }

  if (!isEnabled() || !hasAnalyticsConsent()) return;
  const geo = await fetchGeo();
  await send({
    type: "pageview",
    alert: !pageviewSent, // first pageview of session triggers email
    ...basePayload(),
    page: page || basePayload().page,
    ...geo,
  });
  pageviewSent = true;
}

export async function trackEvent(name, extra = {}) {
  // Meta Pixel events only with Marketing consent, and never with personal data.
  // "Lead" is reserved for trackLeadSuccess(), after the server accepted the form.
  if (pixelReady()) {
    try {
      const stdEvent = resolveMetaStandardEvent(name);
      const params = cleanPixelParams(extra);
      if (stdEvent === "Lead") {
        /* skipped: see trackLeadSuccess */
      } else if (stdEvent) {
        window.fbq("track", stdEvent, params);
      } else {
        window.fbq("trackCustom", String(name).replace(/[^\w]/g, "_").slice(0, 40), params);
      }
    } catch (err) {
      console.warn("Meta Pixel event tracking error:", err);
    }
  }

  if (!isEnabled() || !hasAnalyticsConsent()) return;
  // dedupe per session: don't email about the same event repeatedly
  const seen = (() => {
    try { return JSON.parse(sessionStorage.getItem(SEEN_EVENT_KEY) || "[]"); }
    catch { return []; }
  })();
  const isFirstThisSession = !seen.includes(name);
  if (isFirstThisSession) {
    try {
      sessionStorage.setItem(SEEN_EVENT_KEY, JSON.stringify([...seen, name]));
    } catch { /* ignore */ }
  }
  const geo = await fetchGeo();
  await send({
    type: "event",
    name,
    alert: isFirstThisSession, // only email once per session per event
    ...basePayload(),
    ...geo,
    ...cleanPixelParams(extra),
  });
}

/**
 * Fire the Pixel "Lead" event once a form was accepted by the server.
 * eventId is the same id the server sends to the Conversions API,
 * so Meta counts the lead once.
 */
export function trackLeadSuccess(formName, eventId) {
  if (!pixelReady()) return;
  try {
    const params = { content_name: String(formName || "Enquiry").slice(0, 60) };
    if (eventId) window.fbq("track", "Lead", params, { eventID: eventId });
    else window.fbq("track", "Lead", params);
  } catch (err) {
    console.warn("Meta Pixel Lead error:", err);
  }
}

/* Standalone Meta Pixel Standard Event Helper Functions */
export const trackAddPaymentInfo = (extra = {}) => trackEvent("AddPaymentInfo", extra);
export const trackAddToCart = (extra = {}) => trackEvent("AddToCart", extra);
export const trackAddToWishlist = (extra = {}) => trackEvent("AddToWishlist", extra);
export const trackCompleteRegistration = (extra = {}) => trackEvent("CompleteRegistration", extra);
export const trackContact = (extra = {}) => trackEvent("Contact", extra);
export const trackCustomizeProduct = (extra = {}) => trackEvent("CustomizeProduct", extra);
export const trackDonate = (extra = {}) => trackEvent("Donate", extra);
export const trackFindLocation = (extra = {}) => trackEvent("FindLocation", extra);
export const trackInitiateCheckout = (extra = {}) => trackEvent("InitiateCheckout", extra);
export const trackLead = (formName, eventId) => trackLeadSuccess(formName, eventId);
export const trackPurchase = (extra = {}) => trackEvent("Purchase", { currency: "INR", ...extra });
export const trackSchedule = (extra = {}) => trackEvent("Schedule", extra);
export const trackSearch = (extra = {}) => trackEvent("Search", extra);
export const trackStartTrial = (extra = {}) => trackEvent("StartTrial", extra);
export const trackSubmitApplication = (extra = {}) => trackEvent("SubmitApplication", extra);
export const trackSubscribe = (extra = {}) => trackEvent("Subscribe", extra);
export const trackViewContent = (extra = {}) => trackEvent("ViewContent", extra);

/* Engagement timer — fires once after 30s on the site */
let engagedFired = false;
export function startEngagementTimer() {
  if (engagedFired) return;
  setTimeout(() => {
    if (engagedFired) return;
    engagedFired = true;
    if (hasAnalyticsConsent() || hasMarketingConsent()) {
      trackEvent("engaged_30s");
    }
  }, 30_000);
}

/* Auto-bind clicks on elements with data-track attribute and contact links */
export function bindAutoTracking() {
  document.addEventListener(
    "click",
    (e) => {
      if (!hasAnalyticsConsent() && !hasMarketingConsent()) return;
      const link = e.target.closest("a");
      if (link && link.href) {
        if (link.href.includes("wa.me")) {
          trackContact({ channel: "WhatsApp" });
        } else if (link.href.startsWith("tel:")) {
          trackContact({ method: "phone" });
        } else if (link.href.startsWith("mailto:")) {
          trackContact({ method: "email" });
        } else if (link.href.includes("google.com/maps") || link.href.includes("maps.google.com") || link.href.includes("goo.gl/maps")) {
          trackFindLocation({ method: "map" });
        }
      }

      const t = e.target.closest("[data-track]");
      if (!t) return;
      trackEvent(t.getAttribute("data-track") || "click");
    },
    { passive: true, capture: true }
  );
}



