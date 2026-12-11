import { LEGAL_PATHS } from "../../config/business";

/**
 * The unticked, required consent box shown under every lead form's
 * submit button. Colours follow the surrounding form (currentColor),
 * so it fits light and dark sections alike.
 */
export function ConsentCheckbox({ checked, onChange, id, error, accent = "currentColor", style }) {
  return (
    <div style={{ textAlign: "left", ...style }}>
      <label
        htmlFor={id}
        style={{ display: "flex", alignItems: "flex-start", gap: 10, fontSize: 13, lineHeight: 1.5, cursor: "pointer", opacity: 0.92 }}
      >
        <input
          id={id}
          type="checkbox"
          required
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={error ? "true" : undefined}
          style={{ marginTop: 3, width: 16, height: 16, flexShrink: 0, accentColor: accent === "currentColor" ? undefined : accent, cursor: "pointer" }}
        />
        <span>
          I agree to The Story Builder contacting me and using my details (securely hashed) to show me relevant ads on
          Facebook/Instagram, as described in the{" "}
          <a
            href={LEGAL_PATHS.privacy}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: accent === "currentColor" ? "inherit" : accent, textDecoration: "underline", fontWeight: 600 }}
          >
            Privacy Policy
          </a>
          .
        </span>
      </label>
      {error && (
        <div role="alert" style={{ marginTop: 6, fontSize: 12.5, color: "#ef4444", fontWeight: 600 }}>
          {error}
        </div>
      )}
    </div>
  );
}

export const CONSENT_REQUIRED_MSG = "Please tick the box to agree before sending.";

/**
 * Hidden field that people never see or fill; bots usually do.
 * A filled value makes the server quietly drop the submission.
 */
export function HoneypotField({ value, onChange, name = "company_website" }) {
  return (
    <div aria-hidden="true" style={{ position: "absolute", left: -10000, top: "auto", width: 1, height: 1, overflow: "hidden" }}>
      <label>
        Leave this field empty
        <input type="text" name={name} tabIndex={-1} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}
