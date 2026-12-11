import LegalLayout, { Section, PageLink, ContactBlock, pStyle, strong } from "./LegalLayout";
import { LEGAL_PATHS } from "../../config/business";
import { openCookieSettings } from "../../utils/consent";

const ROWS = {
  Necessary: [
    ["tsb_cookie_consent_v2", "The Story Builder", "Remembers your cookie choice", "6 months (browser storage)"],
    ["tsb_utm_params", "The Story Builder", "Remembers which ad or link brought you here, so a form you send is credited correctly", "Session / until cleared (browser storage)"],
    ["tsb_session, tsb_exit_dismissed", "The Story Builder", "Keeps the site working in this visit and stops pop-ups repeating", "Session / 7 days (browser storage)"],
  ],
  Analytics: [
    ["_ga, _ga_9NQBHF1BQD", "Google Analytics 4", "Counts visits and pages anonymously so we can improve the site", "Up to 2 years"],
    ["Google Tag Manager", "Google", "Loads our analytics and ad tags; only after you allow analytics or marketing", "No cookie of its own"],
  ],
  Marketing: [
    ["_fbp, _fbc", "Meta Platforms (Meta Pixel)", "Measures our Facebook/Instagram ads and lets Meta show you relevant ads", "90 days"],
    ["fr, datr", "Meta Platforms (set on facebook.com)", "Ad delivery and measurement on Facebook/Instagram", "Up to 90 days"],
    ["_gcl_au, IDE", "Google Ads", "Measures our Google ads and shows relevant ads", "Up to 13 months"],
  ],
};

const cell = { padding: "10px 12px", borderBottom: "1px solid var(--border)", verticalAlign: "top", fontSize: 14, color: "var(--muted, #4a4031)" };
const head = { ...cell, color: "var(--text, #1A1208)", fontWeight: 700, textAlign: "left" };

function CookieTable({ rows }) {
  return (
    <div style={{ overflowX: "auto", marginBottom: 12 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
        <thead>
          <tr>
            <th style={head}>Cookie / script</th>
            <th style={head}>Provider</th>
            <th style={head}>Purpose</th>
            <th style={head}>How long</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, provider, purpose, life]) => (
            <tr key={name}>
              <td style={{ ...cell, fontFamily: "monospace", color: "var(--text, #1A1208)" }}>{name}</td>
              <td style={cell}>{provider}</td>
              <td style={cell}>{purpose}</td>
              <td style={cell}>{life}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function CookiesPage({ setPage }) {
  return (
    <LegalLayout
      setPage={setPage}
      title="Cookie Policy"
      intro="Cookies are small files a website saves in your browser. Here is every cookie and script we use, grouped the same way as our cookie banner."
    >
      <Section id="choice" title="1. Your choice">
        <p style={pStyle}>
          Only <strong style={strong}>Necessary</strong> cookies run by default. <strong style={strong}>Analytics</strong>{" "}
          and <strong style={strong}>Marketing</strong> cookies and scripts only run after you allow them in the banner, and
          your choice lasts 6 months. Before that, the Meta Pixel and Google tags are held in a "consent denied" state and
          send no tracking data.
        </p>
        <p style={pStyle}>
          <button type="button" onClick={openCookieSettings} className="btn btn-primary" style={{ fontSize: 14 }}>
            Change cookie settings
          </button>
        </p>
      </Section>

      <Section id="necessary" title="2. Necessary (always on)">
        <CookieTable rows={ROWS.Necessary} />
      </Section>

      <Section id="analytics" title="3. Analytics (only with your consent)">
        <CookieTable rows={ROWS.Analytics} />
      </Section>

      <Section id="marketing" title="4. Marketing (only with your consent)">
        <CookieTable rows={ROWS.Marketing} />
        <p style={pStyle}>
          Videos on our site play from YouTube's privacy-enhanced mode (youtube-nocookie.com), which doesn't set tracking
          cookies until you press play.
        </p>
      </Section>

      <Section id="more" title="5. More control">
        <p style={pStyle}>
          You can also delete cookies in your browser settings. To stop us using your contact details for ads, use the{" "}
          <PageLink setPage={setPage} page="opt-out" href={LEGAL_PATHS["opt-out"]}>opt-out page</PageLink>. More detail is in
          our <PageLink setPage={setPage} page="privacy" href={LEGAL_PATHS.privacy}>Privacy Policy</PageLink>.
        </p>
        <ContactBlock />
      </Section>
    </LegalLayout>
  );
}
