/* ----------------------------------------------------------
   Business details shown on legal pages, footers and forms.
   Change them here once and every page follows.

   A value that still starts with "[FILL" is treated as unknown:
   pages hide it (or show the fallback) instead of printing the
   placeholder on the live site. See docs/compliance-checklist.md.
---------------------------------------------------------- */

export const BUSINESS = {
  name: "The Story Builder",
  street: "[FILL: street address, building and area]",
  city: "Hyderabad",
  state: "Telangana",
  pin: "500081",
  country: "India",
  email: "shivashankar.7991@gmail.com",
  phoneDisplay: "+91 83419 28526",
  phoneE164: "+918341928526",
  whatsapp: "918341928526",
  grievanceOfficer: "[FILL: grievance officer full name]",
  grievanceEmail: "shivashankar.7991@gmail.com",
  retention: "24 months after our last contact with you",
  responseDays: 30,
  site: "https://thestorybuilder.in",
};

export const isFilled = (v) => typeof v === "string" && v.trim() !== "" && !v.trim().startsWith("[FILL");

export const shown = (v, fallback = "") => (isFilled(v) ? v : fallback);

/** Full postal address with any unfilled parts left out. */
export function addressLines() {
  return [
    shown(BUSINESS.street),
    `${BUSINESS.city}, ${BUSINESS.state} ${BUSINESS.pin}`,
    BUSINESS.country,
  ].filter(Boolean);
}

export const addressOneLine = () => addressLines().join(", ");

export const mapsUrl = () =>
  "https://www.google.com/maps/search/?api=1&query=" +
  encodeURIComponent(`${BUSINESS.name}, ${addressOneLine()}`);

export const grievanceOfficerName = () =>
  shown(BUSINESS.grievanceOfficer, "Grievance Officer, The Story Builder");

/** Canonical URLs of the legal pages. */
export const LEGAL_PATHS = {
  privacy: "/privacy-policy",
  terms: "/terms-and-conditions",
  cookies: "/cookie-policy",
  "opt-out": "/opt-out",
  "data-deletion": "/data-deletion",
};
