# Meta & DPDP compliance checklist: thestorybuilder.in

Last reviewed: 11 December 2026. Covers Meta's Customer List Custom Audiences Terms, Business Tools Terms,
Advertising Standards (landing pages) and India's DPDP Act 2023.

## What the site now does

**Cookie consent** ([CookieConsent.jsx](../src/components/CookieConsent.jsx), [consent.js](../src/utils/consent.js), [index.html](../index.html))
- Banner with equal-size **Accept all** / **Reject non-essential** / **Settings** (Analytics and Marketing toggles, both off by default).
- The choice is kept for 6 months; the footer's **Cookie settings** link (on every page, including the ad landing pages) reopens it.
- Meta Pixel: `fbq('consent','revoke')` runs before `init`; it is granted only with Marketing consent, and a returning visitor's saved choice is applied before the Pixel starts.
  Automatic button-click events (`autoConfig`) are off.
- Google Consent Mode v2: all four signals start as denied and are updated by the choice; `ads_data_redaction` is on.
- Google Tag Manager now loads **only after** analytics or marketing consent. The `<noscript>` Pixel and GTM fallbacks were removed, because they fired without consent.
- YouTube embeds use `youtube-nocookie.com`.

**Lead forms**: all 6: Contact page, `/landing` quote popup, Reels booking, US video quote, Video portfolio quote, Latest portfolio order form
- An unticked, required consent box under the submit button, with the exact agreed wording and a link to the Privacy Policy.
- Each lead is stored with `consent=true`, `consent_text_version` (`v1-2026-12`), `consent_timestamp_ist`, `page_url` (no query string), `form_name`, `event_id`, UTM parameters and whether Marketing cookies were allowed.
  The server **rejects** a lead without consent.
- Hidden honeypot field on every form.
- The Reels form now goes to the main WhatsApp number (+91 83419 28526) and is also saved to the lead sheet; the `/landing` popup is saved too (before, both only opened WhatsApp).
- No form asks for health, financial, ID or card details. Nothing had to be removed.

**Pixel and Conversions API hygiene** ([tracking.js](../src/utils/tracking.js), [api/_lead.js](../api/_lead.js))
- **Fixed:** the `/landing` popup used to send the visitor's name and phone to the Pixel. All Pixel parameters now pass through a filter that drops names, emails, phones, messages, links and anything that looks like an email or phone.
- `Lead` fires only after the server accepted the form, once, with an `eventID`. Button clicks such as "exit intent claimed" no longer count as leads.
- Conversions API (server-side `Lead`) is built in: email, phone, first and last name are normalised (lowercase, trimmed, phone as `91XXXXXXXXXX`) and SHA-256 hashed on the server, use the same `event_id` as the browser, and are sent **only** when the form box was ticked **and** Marketing cookies were allowed. It stays switched off until `META_CAPI_TOKEN` is set.

**Pages**
- `/privacy-policy`, `/terms-and-conditions`, `/cookie-policy` (the old `/privacy`, `/terms` and `/cookies` URLs redirect), plus the new `/opt-out` and `/data-deletion`.
- Opt-out and deletion requests are stored through `/api/contact` (Vercel's Hobby plan allows only 12 server functions, so they share it) (`suppression_list` / `deletion_request`) and announced in Telegram.
- Every page shows business name, address, email, phone and links to Privacy, Terms, Cookie Policy, Cookie settings, Opt-out and Data deletion. The four ad landing pages (`/landing`, `/us-video-editing`, `/video-portfolio`, `/latestpf`) get a compact legal footer.
- Contact page: full address with a Google Maps link.
- Claims softened: "ranking #1 on Google" (SEO page and its meta description), "LIMITED" banner on `/landing`. Stock Unsplash photos were removed from the testimonials and replaced with initials.

**Process**: [scripts/clean-audience.mjs](../scripts/clean-audience.mjs) and [meta-audience-upload.md](meta-audience-upload.md).

**Tests**: `npm test` (includes [tests/compliance.test.mjs](../tests/compliance.test.mjs)).

## [FILL] values

All in [src/config/business.js](../src/config/business.js). Unfilled values are hidden on the live site, never printed as "[FILL]".

| Value | Now shown as |
|---|---|
| `street`: full street address | "Hyderabad, Telangana 500081, India" (Meta reviewers prefer a full address) |
| `grievanceOfficer`: full name of the Grievance Officer | "Grievance Officer, The Story Builder" |
| `email`: privacy contact email | shivashankar.7991@gmail.com. Change it here to switch to a business address (e.g. hello@thestorybuilder.in) everywhere |
| `retention` | "24 months after our last contact with you". Confirm or change |

## You need to do these (the code can't)

1. **Fill in** the values above and push.
2. **Apps Script:** add the snippet from [meta-audience-upload.md](meta-audience-upload.md) so opt-outs and deletions get their own tabs, and new lead columns are saved. Until then they still arrive in Telegram.
3. **Conversions API (optional):** in Events Manager → Pixel `1416964727051831` → Settings → *Generate access token*, then add `META_CAPI_TOKEN` in Vercel → Settings → Environment Variables and redeploy. Check it with Events Manager → *Test events* (set `META_TEST_EVENT_CODE` temporarily).
4. **Meta Business settings:**
   - Data deletion URL for any Meta app or login: `https://thestorybuilder.in/data-deletion`
   - Privacy policy URL (lead-ad forms, apps): `https://thestorybuilder.in/privacy-policy`
   - Events Manager → Pixel → Settings: decide on **Automatic advanced matching**. With it on, Meta hashes form fields itself, which is allowed because visitors have consented, but turn it off if you want only our server to share contact data.
   - Under **Traffic permissions**, allow `thestorybuilder.in` only.
5. **GTM container `GTM-NBQ7W9T6`:** open it and check that no tag sends a second Meta Pixel or any personal data, and that tags respect Consent Mode (Admin → Container settings → *Enable consent overview*).
6. **Testimonials and case studies:** make sure each one is real and you have permission to name the client. These include specific results that need evidence if Meta asks:
   "enquiries doubled", "cut ad waste by 40%" ([Testimonials.jsx](../src/components/Testimonials.jsx)); "inbound inquiries tripled", "filled our membership quota in two weeks", "4.2x ROAS" (`/latestpf`);
   view counts and "Viral" badges on the Reels page ([ReelsLandingPage.jsx](../src/components/services/ReelsLandingPage.jsx)). Where you can't back one up, soften it or label it anonymised.
   Project thumbnails on `/landing` are stock photos, not client screenshots; replace them with real screenshots when you can.
7. **Each ad must match its landing page:** shoot + edit offers → `/video-portfolio` or `/latestpf`; Reels packages → `/services/social-media-marketing`; websites → `/landing`; US editing → `/us-video-editing`.
8. **Terms page:** "quotes valid 15 days", "invoices due in 7 days" and "15 days' notice to end a project" are standard defaults. Change them in [TermsPage.jsx](../src/components/legal/TermsPage.jsx) if your contracts say otherwise.
9. **Every Custom Audience upload:** follow [meta-audience-upload.md](meta-audience-upload.md). Leads from before December 2026 have no consent record, so they are left out by default.
10. **Respond to requests** in the `deletion_request` tab within 30 days, and replace uploaded audiences within 7 days of an opt-out.

## Not changed (flagged)

- The hidden ebook store (`/store`) and the admin console aren't public lead forms, so they were left as they are.
- `landing.html`, `video-landing/` and `New folder/` are not deployed. `landing.html` has an un-gated Pixel; delete these folders or keep them out of the build.
- HTTPS and the HTTP→HTTPS redirect are handled by Vercel automatically.

## If the consent wording changes

Change `CONSENT_TEXT` / `CONSENT_TEXT_VERSION` in [leadConsent.js](../src/utils/leadConsent.js) **and** the text in [LeadConsent.jsx](../src/components/common/LeadConsent.jsx), bump the version (e.g. `v2-2027-03`), and add the old wording here:

- `v1-2026-12`: "I agree to The Story Builder contacting me and using my details (securely hashed) to show me relevant ads on Facebook/Instagram, as described in the Privacy Policy."
