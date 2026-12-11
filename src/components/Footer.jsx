import { BUSINESS, addressOneLine, mapsUrl, LEGAL_PATHS } from "../config/business";
import { openCookieSettings } from "../utils/consent";

export default function Footer({ setPage }) {
  const scrollTo = (id) => {
    if (setPage) setPage({ page: "home", scrollTo: id });
  };

  const navTo = (dest) => {
    if (setPage) setPage(dest);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="footer" style={{ borderTop: "1px solid rgba(255,255,255,0.08)", background: "rgba(10,10,12,0.95)", padding: "60px 0 30px" }}>
      <div className="wrap">
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 40, marginBottom: 48 }}>
          
          {/* COL 1: Brand & Contact Info */}
          <div>
            <a
              className="logo"
              href="/"
              onClick={(e) => { e.preventDefault(); navTo("home"); }}
              style={{ background: "none", border: "none", fontFamily: "var(--fd)", fontSize: 24, fontWeight: 800, color: "#fff", cursor: "pointer", padding: 0, marginBottom: 16, display: "flex", alignItems: "center", textDecoration: "none" }}
            >
              <img src="/logo-mark.png" alt="" width="48" height="48" style={{ width: 48, height: 48, flexShrink: 0, marginRight: 10 }} />
              <span style={{ color: "var(--gold, #facc15)", whiteSpace: "pre" }}>The </span>Story Builder
            </a>
            <p style={{ color: "var(--muted, #94a3b8)", fontSize: 14, lineHeight: 1.6, marginBottom: 16 }}>
              Full-service digital marketing agency engineered for measurable business growth across India.
            </p>
            <div style={{ color: "#cbd5e1", fontSize: 13, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ color: "#facc15" }}>📍</span>
                <a href={mapsUrl()} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>{addressOneLine()}</a>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ color: "#facc15" }}>📞</span>
                <a href="tel:+918341928526" style={{ color: "inherit", textDecoration: "none" }}>+91 83419 28526</a>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ color: "#facc15" }}>📧</span>
                <a href={`mailto:${BUSINESS.email}`} style={{ color: "inherit", textDecoration: "none" }}>{BUSINESS.email}</a>
              </div>
            </div>
          </div>

          {/* COL 2: Quick Links */}
          <div>
            <h4 style={{ color: "#fff", fontSize: 15, fontWeight: 700, marginBottom: 16, textTransform: "uppercase", letterSpacing: 1 }}>
              Navigation
            </h4>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10, fontSize: 14 }}>
              <li><a href="/" onClick={(e) => { e.preventDefault(); navTo("home"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Home</a></li>
              <li><a href="/services" onClick={(e) => { e.preventDefault(); navTo("services"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Services</a></li>
              <li><a href="/#projects" onClick={(e) => { e.preventDefault(); scrollTo("projects"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Case Studies</a></li>
              <li><a href="/faq" onClick={(e) => { e.preventDefault(); navTo("faq"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>FAQ</a></li>
              <li><a href="/contact" onClick={(e) => { e.preventDefault(); navTo("contact"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Contact Us</a></li>
            </ul>
          </div>

          {/* COL 3: Services */}
          <div>
            <h4 style={{ color: "#fff", fontSize: 15, fontWeight: 700, marginBottom: 16, textTransform: "uppercase", letterSpacing: 1 }}>
              Core Services
            </h4>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10, fontSize: 14 }}>
              <li><a href="/services/web-development" onClick={(e) => { e.preventDefault(); navTo("service-web-dev"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Web Development</a></li>
              <li><a href="/services/performance-marketing" onClick={(e) => { e.preventDefault(); navTo("service-perf-mktg"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Performance Marketing</a></li>
              <li><a href="/services/seo-services-hyderabad" onClick={(e) => { e.preventDefault(); navTo("service-seo"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>SEO Services Hyderabad</a></li>
              <li><a href="/services/google-ads-hyderabad" onClick={(e) => { e.preventDefault(); navTo("service-google-ads"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Google Ads Hyderabad</a></li>
              <li><a href="/services/social-media-marketing" onClick={(e) => { e.preventDefault(); navTo("service-smm"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Social Media Marketing</a></li>
            </ul>
          </div>

          {/* COL 4: Legal & Connect */}
          <div>
            <h4 style={{ color: "#fff", fontSize: 15, fontWeight: 700, marginBottom: 16, textTransform: "uppercase", letterSpacing: 1 }}>
              Legal & Privacy
            </h4>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 10, fontSize: 14, marginBottom: 20 }}>
              <li><a href={LEGAL_PATHS.privacy} onClick={(e) => { e.preventDefault(); navTo("privacy"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Privacy Policy</a></li>
              <li><a href="/privacy-ai-automation" onClick={(e) => { e.preventDefault(); navTo("ai-automation-privacy"); }} style={{ color: "#facc15", textDecoration: "none", fontWeight: 600 }}>AI Automation Policy</a></li>
              <li><a href={LEGAL_PATHS.terms} onClick={(e) => { e.preventDefault(); navTo("terms"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Terms & Conditions</a></li>
              <li><a href="/shipping-policy" onClick={(e) => { e.preventDefault(); navTo("shipping"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Shipping & Delivery Policy</a></li>
              <li><a href="/refund-cancellation" onClick={(e) => { e.preventDefault(); navTo("refund"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Refund & Cancellation</a></li>
              <li><a href={LEGAL_PATHS.cookies} onClick={(e) => { e.preventDefault(); navTo("cookies"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Cookie Policy</a></li>
              <li><button type="button" onClick={openCookieSettings} style={{ color: "#94a3b8", background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer", textAlign: "left" }}>Cookie settings</button></li>
              <li><a href={LEGAL_PATHS["opt-out"]} onClick={(e) => { e.preventDefault(); navTo("opt-out"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Opt out of ads</a></li>
              <li><a href={LEGAL_PATHS["data-deletion"]} onClick={(e) => { e.preventDefault(); navTo("data-deletion"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Data deletion</a></li>
              <li><a href="/disclaimer" onClick={(e) => { e.preventDefault(); navTo("disclaimer"); }} style={{ color: "#94a3b8", textDecoration: "none" }}>Disclaimer</a></li>
            </ul>

            <div style={{ display: "flex", gap: 12, marginBottom: 16 }}>
              <a href="https://wa.me/918341928526" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" style={{ color: "#facc15", fontSize: 20, textDecoration: "none" }}>💬</a>
              <a href="tel:+918341928526" aria-label="Phone" style={{ color: "#facc15", fontSize: 20, textDecoration: "none" }}>📞</a>
              <a href={`mailto:${BUSINESS.email}`} aria-label="Email" style={{ color: "#facc15", fontSize: 20, textDecoration: "none" }}>✉️</a>
            </div>
          </div>

        </div>

        {/* RAZORPAY & PAYMENT ACCEPTANCE BADGE */}
        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 20, paddingBottom: 20, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, fontSize: 12, color: "#8b97b5" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span style={{ fontWeight: 700, color: "#eef2ff", letterSpacing: 0.5 }}>PAYMENTS ACCEPTED:</span>
            <span style={{ background: "rgba(255,255,255,0.06)", padding: "4px 8px", borderRadius: 4, color: "#fff", fontWeight: 600 }}>UPI (GPay / PhonePe / Paytm)</span>
            <span style={{ background: "rgba(255,255,255,0.06)", padding: "4px 8px", borderRadius: 4, color: "#fff", fontWeight: 600 }}>Visa / Mastercard / RuPay</span>
            <span style={{ background: "rgba(255,255,255,0.06)", padding: "4px 8px", borderRadius: 4, color: "#fff", fontWeight: 600 }}>NetBanking</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#facc15", fontWeight: 700 }}>
            <span>🔒 256-Bit Encrypted Payments Secured by Razorpay</span>
          </div>
        </div>

        <div style={{ borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: 24, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, color: "var(--muted, #94a3b8)", fontSize: 13 }}>
          <p style={{ margin: 0 }}>© 2026 The Story Builder. All rights reserved.</p>
          <p style={{ margin: 0 }}>Made with precision in Hyderabad, India 🇮🇳</p>
        </div>
      </div>
    </footer>
  );
}
