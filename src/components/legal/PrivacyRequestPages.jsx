import { useState } from "react";
import LegalLayout, { Section, PageLink, pStyle, ulStyle, strong, aStyle } from "./LegalLayout";
import { HoneypotField } from "../common/LeadConsent";
import { BUSINESS, LEGAL_PATHS } from "../../config/business";
import { openCookieSettings } from "../../utils/consent";

const inputStyle = {
  width: "100%",
  padding: "12px 14px",
  fontSize: 15,
  borderRadius: 10,
  border: "1px solid var(--border, rgba(0,0,0,0.15))",
  background: "var(--surface, #fff)",
  color: "var(--text, #1A1208)",
  fontFamily: "inherit",
  boxSizing: "border-box",
};
const labelStyle = { display: "block", fontWeight: 600, fontSize: 14, marginBottom: 6, color: "var(--text, #1A1208)" };

function PrivacyRequestForm({ type, submitLabel, successTitle, successText, showNote }) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [trap, setTrap] = useState("");
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!email.trim() && !phone.trim()) {
      setError("Please enter your email address or phone number (or both).");
      return;
    }
    setStatus("sending");
    try {
      const res = await fetch("/api/privacy-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, email: email.trim(), phone: phone.trim(), name: name.trim(), note: note.trim(), honeypot: trap }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setStatus("done");
      } else {
        setError(data.error || "Something went wrong. Please email us instead.");
        setStatus("idle");
      }
    } catch {
      setError("We couldn't reach the server. Please email us instead.");
      setStatus("idle");
    }
  };

  if (status === "done") {
    return (
      <div role="status" style={{ padding: "22px 24px", borderRadius: 12, background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.4)" }}>
        <strong style={{ ...strong, fontSize: 18 }}>✅ {successTitle}</strong>
        <p style={{ ...pStyle, marginTop: 8, marginBottom: 0 }}>{successText}</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 16, position: "relative", maxWidth: 520 }}>
      <div>
        <label htmlFor={`${type}-email`} style={labelStyle}>Email address</label>
        <input id={`${type}-email`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} style={inputStyle} placeholder="you@example.com" />
      </div>
      <div>
        <label htmlFor={`${type}-phone`} style={labelStyle}>Phone / WhatsApp number</label>
        <input id={`${type}-phone`} type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={inputStyle} placeholder="+91 98765 43210" />
      </div>
      {showNote && (
        <>
          <div>
            <label htmlFor={`${type}-name`} style={labelStyle}>Your name <span style={{ fontWeight: 400 }}>(optional)</span></label>
            <input id={`${type}-name`} type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label htmlFor={`${type}-note`} style={labelStyle}>Anything else we should know <span style={{ fontWeight: 400 }}>(optional)</span></label>
            <textarea id={`${type}-note`} rows={3} value={note} onChange={(e) => setNote(e.target.value)} style={{ ...inputStyle, resize: "vertical" }} />
          </div>
        </>
      )}
      <HoneypotField value={trap} onChange={setTrap} />
      {error && <div role="alert" style={{ color: "#dc2626", fontWeight: 600, fontSize: 14 }}>{error}</div>}
      <button type="submit" className="btn btn-primary" disabled={status === "sending"} style={{ alignSelf: "flex-start", opacity: status === "sending" ? 0.7 : 1 }}>
        {status === "sending" ? "Sending…" : submitLabel}
      </button>
      <p style={{ ...pStyle, fontSize: 13, marginBottom: 0 }}>
        We only use these details to find your records and carry out this request.
      </p>
    </form>
  );
}

export function OptOutPage({ setPage }) {
  return (
    <LegalLayout
      setPage={setPage}
      tag="Your Privacy"
      title="Stop using my data for ads"
      intro="Enter the email address and/or phone number you gave us. We'll add them to our suppression list, so they're never included in any customer list we upload to Meta (Facebook/Instagram) or other ad platforms."
    >
      <Section id="form" title="Opt out of ad targeting">
        <PrivacyRequestForm
          type="suppression"
          submitLabel="Stop using my data for ads"
          successTitle="Done: you're on our suppression list"
          successText="We won't use these details for ads from now on. It can take up to 7 days to reach every audience we already uploaded. We may still reply to an enquiry you sent us."
        />
      </Section>
      <Section id="more" title="Other ways">
        <ul style={ulStyle}>
          <li>Email <a href={`mailto:${BUSINESS.email}?subject=Stop%20using%20my%20data%20for%20ads`} style={aStyle}>{BUSINESS.email}</a> with the subject "Stop using my data for ads".</li>
          <li>Reply "STOP" to any WhatsApp message or email from us.</li>
          <li>Turn off Marketing cookies in <button type="button" onClick={openCookieSettings} style={{ ...aStyle, background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit" }}>cookie settings</button>.</li>
          <li>On Facebook or Instagram, open Settings → Accounts Centre → Ad preferences.</li>
        </ul>
        <p style={pStyle}>
          Want everything deleted instead? Use the <PageLink setPage={setPage} page="data-deletion" href={LEGAL_PATHS["data-deletion"]}>data deletion page</PageLink>.
          See also our <PageLink setPage={setPage} page="privacy" href={LEGAL_PATHS.privacy}>Privacy Policy</PageLink>.
        </p>
      </Section>
    </LegalLayout>
  );
}

export function DataDeletionPage({ setPage }) {
  return (
    <LegalLayout
      setPage={setPage}
      tag="Your Privacy"
      title="Delete my data"
      intro="You can ask The Story Builder to delete all the personal data we hold about you. This page is also our data deletion instructions URL for Meta (Facebook/Instagram) apps and logins."
    >
      <Section id="form" title="Request deletion">
        <PrivacyRequestForm
          type="deletion_request"
          showNote
          submitLabel="Delete my data"
          successTitle="Request received"
          successText={`We'll confirm by email or WhatsApp, may ask you to verify it's you, and complete the deletion within ${BUSINESS.responseDays} days.`}
        />
      </Section>
      <Section id="what-happens" title="What we delete">
        <ul style={ulStyle}>
          <li>Your enquiries and contact details in our lead sheet, email and chat alerts.</li>
          <li>Your details in any customer list we uploaded to Meta or Google. We also add your hashed email/phone to our suppression list, so you're never uploaded again.</li>
          <li>Any data from a Facebook or Instagram login or Meta app connected to us.</li>
        </ul>
        <p style={pStyle}>
          We may keep a minimal record where the law requires it (for example invoices under Indian tax law), and the
          suppression entry itself, so we can keep honouring your request.
        </p>
      </Section>
      <Section id="manual" title="Prefer email?">
        <p style={pStyle}>
          Email <a href={`mailto:${BUSINESS.email}?subject=Data%20deletion%20request`} style={aStyle}>{BUSINESS.email}</a>{" "}
          with the subject "Data deletion request" and the email/phone you used with us. We reply within{" "}
          {BUSINESS.responseDays} days.
        </p>
      </Section>
    </LegalLayout>
  );
}
