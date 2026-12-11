import { useEffect } from "react";
import { BUSINESS, addressLines } from "../../config/business";

/* Shared look for the legal pages (matches the original Privacy/Terms pages). */

export const LEGAL_UPDATED = "11 December 2026";

const h2Style = {
  fontSize: 22,
  fontFamily: "var(--fd)",
  fontWeight: 700,
  color: "var(--text, #1A1208)",
  marginBottom: 14,
  borderBottom: "1px solid var(--border)",
  paddingBottom: 10,
};
export const pStyle = { color: "var(--muted, #4a4031)", lineHeight: 1.8, marginBottom: 12 };
export const ulStyle = { paddingLeft: 24, marginBottom: 12, color: "var(--muted, #4a4031)", lineHeight: 1.8 };
export const strong = { color: "var(--text, #1A1208)" };
export const aStyle = { color: "var(--gold, #D97706)", textDecoration: "underline", fontWeight: 600 };

export function Section({ id, title, children }) {
  return (
    <section id={id} style={{ marginBottom: 36, scrollMarginTop: 100 }}>
      <h2 style={h2Style}>{title}</h2>
      {children}
    </section>
  );
}

/** Internal link that works with the app's router and still has a real href. */
export function PageLink({ setPage, page, href, children, style }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        if (!setPage || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        setPage(page);
      }}
      style={{ ...aStyle, ...style }}
    >
      {children}
    </a>
  );
}

export function ContactBlock() {
  return (
    <p style={{ marginTop: 12, color: "var(--text, #1A1208)", fontWeight: 600, lineHeight: 1.8 }}>
      {BUSINESS.name}
      <br />
      {addressLines().map((l) => (
        <span key={l}>
          {l}
          <br />
        </span>
      ))}
      Email: <a href={`mailto:${BUSINESS.email}`} style={aStyle}>{BUSINESS.email}</a>
      <br />
      Phone: <a href={`tel:${BUSINESS.phoneE164}`} style={aStyle}>{BUSINESS.phoneDisplay}</a>
    </p>
  );
}

export default function LegalLayout({ setPage, tag = "Legal Notice", title, intro, children }) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <main className="legal-page-wrapper" style={{ padding: "120px 24px 80px", maxWidth: 900, margin: "0 auto", color: "var(--text, #1A1208)" }}>
      <button
        onClick={() => setPage && setPage("home")}
        className="btn btn-ghost"
        style={{ marginBottom: 32, display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}
      >
        ← Back to Homepage
      </button>

      <span className="tag" style={{ display: "inline-flex", marginBottom: 12 }}>{tag}</span>
      <h1 style={{ fontSize: "clamp(2.2rem, 5vw, 3.2rem)", fontFamily: "var(--fd)", fontWeight: 800, color: "var(--text, #1A1208)", marginBottom: 16, lineHeight: 1.15 }}>
        {title}
      </h1>
      <p style={{ color: "var(--muted, #665843)", fontSize: 14, marginBottom: intro ? 16 : 40, fontWeight: 500 }}>
        Last updated: {LEGAL_UPDATED}
      </p>
      {intro && <p style={{ ...pStyle, fontSize: 17, marginBottom: 36 }}>{intro}</p>}

      <div className="legal-content" style={{ lineHeight: 1.8, fontSize: 16, color: "var(--text, #1A1208)" }}>
        {children}
      </div>
    </main>
  );
}
