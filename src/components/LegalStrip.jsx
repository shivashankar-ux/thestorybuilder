import { BUSINESS, addressOneLine, mapsUrl, LEGAL_PATHS } from "../config/business";
import { openCookieSettings } from "../utils/consent";

/*
  Compact business-details and legal-links bar for the ad landing pages,
  which don't show the main footer. Meta's ad review expects the business
  name, address, contact details and privacy links on every landing page.
*/

export const LEGAL_LINKS = [
  ["privacy", LEGAL_PATHS.privacy, "Privacy Policy"],
  ["terms", LEGAL_PATHS.terms, "Terms & Conditions"],
  ["cookies", LEGAL_PATHS.cookies, "Cookie Policy"],
  ["opt-out", LEGAL_PATHS["opt-out"], "Opt out of ads"],
  ["data-deletion", LEGAL_PATHS["data-deletion"], "Data deletion"],
];

const link = { color: "#cbd5e1", textDecoration: "underline", textUnderlineOffset: 3 };

export default function LegalStrip({ setPage }) {
  const go = (e, page) => {
    if (!setPage || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    setPage(page);
    window.scrollTo({ top: 0 });
  };

  return (
    <footer
      aria-label="Business details and legal links"
      style={{ background: "#0b0b0e", color: "#94a3b8", fontSize: 13, lineHeight: 1.7, padding: "22px 20px 26px", borderTop: "1px solid rgba(255,255,255,0.08)", fontFamily: "var(--font-sans, system-ui, sans-serif)" }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto", display: "flex", flexDirection: "column", gap: 8 }}>
        <div>
          <strong style={{ color: "#fff" }}>{BUSINESS.name}</strong> ·{" "}
          <a href={mapsUrl()} target="_blank" rel="noopener noreferrer" style={{ ...link, textDecoration: "none" }}>{addressOneLine()}</a> ·{" "}
          <a href={`mailto:${BUSINESS.email}`} style={{ ...link, textDecoration: "none" }}>{BUSINESS.email}</a> ·{" "}
          <a href={`tel:${BUSINESS.phoneE164}`} style={{ ...link, textDecoration: "none" }}>{BUSINESS.phoneDisplay}</a>
        </div>
        <nav aria-label="Legal" style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
          {LEGAL_LINKS.map(([page, href, label]) => (
            <a key={page} href={href} onClick={(e) => go(e, page)} style={link}>{label}</a>
          ))}
          <button type="button" onClick={openCookieSettings} style={{ ...link, background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit" }}>
            Cookie settings
          </button>
        </nav>
        <div style={{ fontSize: 12 }}>© {new Date().getFullYear()} {BUSINESS.name}. Results vary by business; examples on this page are not a promise of results.</div>
      </div>
    </footer>
  );
}
