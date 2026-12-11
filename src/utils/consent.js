/* ----------------------------------------------------------
   Cookie consent: one place that stores the visitor's choice and
   switches Google Consent Mode, the Meta Pixel and GTM to match.

   The same key is read by the inline script in index.html, so a
   returning visitor's choice is applied before any tag runs.
---------------------------------------------------------- */

export const CONSENT_KEY = "tsb_cookie_consent_v2";
export const CONSENT_MAX_AGE_MS = 182 * 24 * 60 * 60 * 1000; // about 6 months
export const OPEN_SETTINGS_EVENT = "tsb:open-cookie-settings";
export const CONSENT_CHANGED_EVENT = "tsb:consent-changed";

const OLD_KEYS = ["tsb_cookie_consent_v1"];

/** The stored choice, or null when there is none or it has expired. */
export function readConsent() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (!c || typeof c.expires !== "number" || c.expires < Date.now()) return null;
    return { analytics: c.analytics === true, marketing: c.marketing === true, date: c.date, expires: c.expires };
  } catch {
    return null;
  }
}

export const hasAnalyticsConsent = () => readConsent()?.analytics === true;
export const hasMarketingConsent = () => readConsent()?.marketing === true;

function setMetaPixel(granted) {
  if (typeof window === "undefined" || typeof window.fbq !== "function") return;
  try {
    window.fbq("consent", granted ? "grant" : "revoke");
  } catch { /* never break the page */ }
}

function setGoogleConsent({ analytics, marketing }) {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  const a = analytics ? "granted" : "denied";
  const m = marketing ? "granted" : "denied";
  try {
    window.gtag("consent", "update", {
      analytics_storage: a,
      ad_storage: m,
      ad_user_data: m,
      ad_personalization: m,
    });
  } catch { /* ignore */ }
}

/** Save a choice for 6 months and apply it at once. */
export function saveConsent({ analytics, marketing }) {
  const before = readConsent();
  const now = Date.now();
  const record = {
    analytics: analytics === true,
    marketing: marketing === true,
    date: new Date(now).toISOString(),
    expires: now + CONSENT_MAX_AGE_MS,
  };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(record));
  } catch { /* storage blocked: the choice still applies for this page */ }

  setGoogleConsent(record);
  setMetaPixel(record.marketing);
  if (typeof window !== "undefined") {
    // GTM only loads once the visitor has allowed analytics or marketing.
    if ((record.analytics || record.marketing) && typeof window.__tsbLoadGtm === "function") {
      window.__tsbLoadGtm();
    }
    // The PageView sent at page load was blocked; count this page now.
    if (record.marketing && !before?.marketing && typeof window.fbq === "function") {
      try { window.fbq("track", "PageView"); } catch { /* ignore */ }
    }
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT, { detail: record }));
  }
  return record;
}

export function openCookieSettings() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

// Remove choices saved by the old banner: it had no settings and no
// expiry, so those visitors are asked again.
if (typeof window !== "undefined") {
  try {
    OLD_KEYS.forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}
