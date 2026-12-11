import { useEffect, useState } from "react";
import { readConsent, saveConsent, OPEN_SETTINGS_EVENT } from "../utils/consent";
import { LEGAL_PATHS } from "../config/business";

/*
  Cookie banner. "Accept all" and "Reject non-essential" are the same size
  and weight, so rejecting is as easy as accepting. Settings has two
  toggles that start off. The choice lasts 6 months, and the footer's
  "Cookie settings" link reopens this panel at any time.
*/

const btnBase = {
  flex: "1 1 0",
  minWidth: 0,
  borderRadius: 8,
  padding: "10px 12px",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  lineHeight: 1.2,
  fontFamily: "inherit",
};
const primaryBtn = { ...btnBase, background: "#facc15", border: "1px solid #facc15", color: "#0f172a" };
const secondaryBtn = { ...btnBase, background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.35)", color: "#f1f5f9" };
const linkStyle = { color: "#facc15", textDecoration: "underline" };

function Toggle({ id, label, desc, checked, disabled, onChange }) {
  return (
    <label htmlFor={id} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", borderTop: "1px solid rgba(255,255,255,0.08)", cursor: disabled ? "default" : "pointer" }}>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange && onChange(e.target.checked)}
        style={{ marginTop: 3, width: 18, height: 18, accentColor: "#facc15", flexShrink: 0 }}
      />
      <span>
        <span style={{ display: "block", fontWeight: 700, color: "#fff", fontSize: 13.5 }}>{label}</span>
        <span style={{ display: "block", color: "#94a3b8", fontSize: 12.5, lineHeight: 1.45 }}>{desc}</span>
      </span>
    </label>
  );
}

export default function CookieConsent({ setPage }) {
  const [visible, setVisible] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    // Ask again when there is no choice or it has expired (6 months).
    if (!readConsent()) {
      const t = setTimeout(() => setVisible(true), 800);
      return () => clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    const open = () => {
      const c = readConsent();
      setAnalytics(c?.analytics === true);
      setMarketing(c?.marketing === true);
      setShowSettings(true);
      setVisible(true);
    };
    window.addEventListener(OPEN_SETTINGS_EVENT, open);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, open);
  }, []);

  const finish = (choice) => {
    saveConsent(choice);
    setVisible(false);
    setShowSettings(false);
  };

  const go = (e, page) => {
    e.preventDefault();
    if (setPage) setPage(page);
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-title"
      style={{
        position: "fixed",
        bottom: 12,
        left: 12,
        right: 12,
        maxWidth: 520,
        maxHeight: "calc(100vh - 24px)",
        overflowY: "auto",
        margin: "0 auto",
        backgroundColor: "rgba(18, 18, 22, 0.97)",
        border: "1px solid rgba(250, 204, 21, 0.25)",
        borderRadius: 14,
        padding: "18px 20px",
        zIndex: 9999,
        boxShadow: "0 20px 40px rgba(0, 0, 0, 0.5)",
        color: "#e2e8f0",
        fontFamily: "var(--font-sans, system-ui, sans-serif)",
      }}
    >
      <h2 id="cookie-title" style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 700, color: "#fff" }}>
        Cookies on this site
      </h2>
      <p style={{ margin: 0, fontSize: 13, color: "#cbd5e1", lineHeight: 1.5 }}>
        We use necessary cookies to run the site. With your OK we also use analytics cookies to see how the site is used,
        and marketing cookies (Meta Pixel, Google) to measure and show our ads. Nothing optional runs until you choose.{" "}
        <a href={LEGAL_PATHS.cookies} onClick={(e) => go(e, "cookies")} style={linkStyle}>Cookie Policy</a> ·{" "}
        <a href={LEGAL_PATHS.privacy} onClick={(e) => go(e, "privacy")} style={linkStyle}>Privacy Policy</a>
      </p>

      {showSettings && (
        <div style={{ marginTop: 12 }}>
          <Toggle id="ck-necessary" label="Necessary" desc="Needed for the site, forms and remembering this choice. Always on." checked disabled />
          <Toggle id="ck-analytics" label="Analytics" desc="Google Analytics: anonymous counts of visits and pages." checked={analytics} onChange={setAnalytics} />
          <Toggle id="ck-marketing" label="Marketing" desc="Meta Pixel and Google ads: measure our ads and show you relevant ones on Facebook, Instagram and Google." checked={marketing} onChange={setMarketing} />
        </div>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap" }}>
        <button type="button" onClick={() => finish({ analytics: false, marketing: false })} style={secondaryBtn}>
          Reject non-essential
        </button>
        {showSettings ? (
          <button type="button" onClick={() => finish({ analytics, marketing })} style={secondaryBtn}>
            Save choices
          </button>
        ) : (
          <button type="button" onClick={() => setShowSettings(true)} style={secondaryBtn}>
            Settings
          </button>
        )}
        <button type="button" onClick={() => finish({ analytics: true, marketing: true })} style={primaryBtn}>
          Accept all
        </button>
      </div>
    </div>
  );
}
