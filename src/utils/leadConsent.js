/* ----------------------------------------------------------
   Consent record saved with every lead.
   If the checkbox wording changes, bump CONSENT_TEXT_VERSION and
   keep the old wording in docs/compliance-checklist.md, so each
   stored lead still shows exactly what that person agreed to.
---------------------------------------------------------- */
import { getUTMParams } from "./utm";
import { hasMarketingConsent } from "./consent";

export const CONSENT_TEXT_VERSION = "v1-2026-12";

export const CONSENT_TEXT =
  "I agree to The Story Builder contacting me and using my details (securely hashed) to show me relevant ads on Facebook/Instagram, as described in the Privacy Policy.";

export function newEventId() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  return "ev-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

/** Current time in India, e.g. "2026-12-11T14:05:33+05:30". */
export function istTimestamp(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().replace(/\.\d{3}Z$/, "+05:30");
}

function readCookie(name) {
  try {
    const m = document.cookie.match(new RegExp("(?:^|; )" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
  } catch {
    return "";
  }
}

/**
 * Everything the server stores next to a lead to prove consent, plus
 * the event id shared by the Pixel and the Conversions API.
 * Only call it after the visitor ticked the consent box.
 */
export function buildLeadConsent(formName) {
  const marketing = hasMarketingConsent();
  const utm = getUTMParams();
  let fbc = "";
  if (marketing) {
    fbc = readCookie("_fbc");
    if (!fbc && utm.fbclid) fbc = `fb.1.${Date.now()}.${utm.fbclid}`;
  }
  return {
    consent: true,
    consent_text_version: CONSENT_TEXT_VERSION,
    consent_timestamp_ist: istTimestamp(),
    form_name: formName,
    page_url: typeof window !== "undefined" ? window.location.origin + window.location.pathname : "",
    event_id: newEventId(),
    marketing_cookie_consent: marketing,
    fbp: marketing ? readCookie("_fbp") : "",
    fbc,
    utm,
  };
}
