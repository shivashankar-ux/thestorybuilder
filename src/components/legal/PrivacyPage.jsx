import LegalLayout, { Section, PageLink, ContactBlock, pStyle, ulStyle, strong, aStyle } from "./LegalLayout";
import { BUSINESS, grievanceOfficerName, LEGAL_PATHS } from "../../config/business";
import { openCookieSettings } from "../../utils/consent";

export default function PrivacyPage({ setPage }) {
  return (
    <LegalLayout
      setPage={setPage}
      title="Privacy Policy"
      intro="This page explains, in plain English, what personal data The Story Builder collects, why, who we share it with, and the rights you have under India's Digital Personal Data Protection Act, 2023 (DPDP Act)."
    >
      <Section id="who-we-are" title="1. Who we are">
        <p style={pStyle}>
          The Story Builder is a digital marketing, web development and video production agency in Hyderabad, Telangana,
          India. We run the website <strong style={strong}>{BUSINESS.site}</strong>. For your personal data we are the
          "Data Fiduciary": we decide why and how it is used.
        </p>
        <ContactBlock />
      </Section>

      <Section id="what-we-collect" title="2. What we collect">
        <ul style={ulStyle}>
          <li><strong style={strong}>Details you give us</strong> in a form, on WhatsApp, by email or on a call: your name, email address, phone or WhatsApp number, business or brand name, city, and your answers about the project (for example the service, timeline or budget range you are looking at).</li>
          <li><strong style={strong}>Technical data:</strong> IP address, device and browser type, pages visited, the ad or link that brought you here (UTM tags, Meta and Google click IDs), and cookie identifiers. Optional cookies are only set if you allow them.</li>
        </ul>
        <p style={pStyle}>
          <strong style={strong}>What we never ask for on this site:</strong> health information, financial details such as
          income or bank details, Aadhaar, PAN or any government ID number, or card numbers. Please don't send them to us.
          Payments for our services go through Razorpay, which handles card and UPI details directly; we never see or store
          them.
        </p>
      </Section>

      <Section id="why" title="3. Why we use it">
        <ul style={ulStyle}>
          <li>To reply to your enquiry, send a quote and arrange a call (based on your consent).</li>
          <li>To deliver the services you hire us for and to bill for them (to perform our contract with you).</li>
          <li>To send you relevant updates about our services, which you can stop at any time (based on your consent).</li>
          <li>To show you relevant ads on Facebook, Instagram and Google, and to measure how well our ads work (based on your consent).</li>
          <li>To keep the site secure, stop spam and meet legal duties in India.</li>
        </ul>
      </Section>

      <Section id="meta" title="4. Meta (Facebook and Instagram): Pixel, Conversions API and Custom Audiences">
        <p style={pStyle}>
          If you allow Marketing cookies, our site uses the <strong style={strong}>Meta Pixel</strong>, and our server uses
          Meta's <strong style={strong}>Conversions API</strong>, to tell Meta Platforms when someone views a page or sends
          us an enquiry. This lets us measure our ads and show relevant ads on Facebook and Instagram.
        </p>
        <p style={pStyle}>
          When you send a form and tick the consent box, we may share your email address, phone number and name with Meta
          Platforms in <strong style={strong}>hashed form (SHA-256)</strong>. Hashing turns them into a scrambled code before
          they leave our systems. Meta uses it only to match you to a Facebook or Instagram account, so it can show you
          relevant ads, build audiences of similar people, and measure our ads. We may also upload hashed contact lists
          ("Customer List Custom Audiences"). For this, <strong style={strong}>Meta acts as our data processor</strong> under
          Meta's Customer List Custom Audiences Terms, and deletes the hashed data after matching.
        </p>
        <p style={pStyle}>
          We never send your details in page addresses, page titles or event names, and never send sensitive information to
          Meta. You can stop all of this at any time on our{" "}
          <PageLink setPage={setPage} page="opt-out" href={LEGAL_PATHS["opt-out"]}>Stop using my data for ads</PageLink>{" "}
          page. On Facebook and Instagram you can also use Meta's own ad preferences.
        </p>
      </Section>

      <Section id="processors" title="5. Who else processes your data">
        <p style={pStyle}>We share data only with service providers who help us run the business, under their own privacy and security terms:</p>
        <ul style={ulStyle}>
          <li><strong style={strong}>Meta Platforms</strong>: Meta Pixel, Conversions API, Custom Audiences, Facebook and Instagram lead ads, and WhatsApp (when you message us there).</li>
          <li><strong style={strong}>Google</strong>: Google Analytics 4, Google Tag Manager, Google Ads, and Google Sheets / Apps Script, where we keep our list of enquiries. YouTube (privacy-enhanced mode) when you play a video on our site.</li>
          <li><strong style={strong}>Vercel</strong>: hosting for this website and its form servers.</li>
          <li><strong style={strong}>Telegram</strong>: instant internal alerts to our team when a form is sent.</li>
          <li><strong style={strong}>Supabase</strong>: database for our client portal and for ebook orders.</li>
          <li><strong style={strong}>Razorpay</strong>: payment processing for invoices and digital purchases.</li>
          <li><strong style={strong}>Calendly</strong>: if you book a call through it.</li>
        </ul>
        <p style={pStyle}>
          Some of these providers store data outside India. We don't sell your personal data, and we don't share it with
          anyone else unless the law requires it.
        </p>
      </Section>

      <Section id="cookies" title="6. Cookies">
        <p style={pStyle}>
          Necessary cookies always run. Analytics and Marketing cookies run only if you allow them. Your choice is kept for 6
          months, and you can change it at any time:{" "}
          <button type="button" onClick={openCookieSettings} style={{ ...aStyle, background: "none", border: "none", padding: 0, cursor: "pointer", font: "inherit" }}>
            open cookie settings
          </button>
          . Full list: <PageLink setPage={setPage} page="cookies" href={LEGAL_PATHS.cookies}>Cookie Policy</PageLink>.
        </p>
      </Section>

      <Section id="rights" title="7. Your rights under the DPDP Act, 2023">
        <ul style={ulStyle}>
          <li><strong style={strong}>Access:</strong> get a summary of the data we hold about you and who we shared it with.</li>
          <li><strong style={strong}>Correction:</strong> fix or complete data that is wrong or out of date.</li>
          <li><strong style={strong}>Erasure:</strong> ask us to delete your data. Use our <PageLink setPage={setPage} page="data-deletion" href={LEGAL_PATHS["data-deletion"]}>data deletion page</PageLink>.</li>
          <li><strong style={strong}>Withdraw consent:</strong> as easily as you gave it, at any time. Use the <PageLink setPage={setPage} page="opt-out" href={LEGAL_PATHS["opt-out"]}>opt-out page</PageLink>, cookie settings, or reply "STOP" on WhatsApp or email. Withdrawing doesn't affect what was done before.</li>
          <li><strong style={strong}>Grievance redressal:</strong> complain to our Grievance Officer (below). If you're not satisfied, you can go to the Data Protection Board of India.</li>
          <li><strong style={strong}>Nominate:</strong> name someone to use these rights for you if you die or can't act yourself.</li>
        </ul>
        <p style={pStyle}>
          To use any right, email <a href={`mailto:${BUSINESS.grievanceEmail}`} style={aStyle}>{BUSINESS.grievanceEmail}</a>.
          We may ask you to confirm who you are, and we reply within <strong style={strong}>{BUSINESS.responseDays} days</strong>.
        </p>
      </Section>

      <Section id="grievance" title="8. Grievance Officer">
        <p style={pStyle}>
          {grievanceOfficerName()}
          <br />
          Email: <a href={`mailto:${BUSINESS.grievanceEmail}`} style={aStyle}>{BUSINESS.grievanceEmail}</a>
          <br />
          Phone: <a href={`tel:${BUSINESS.phoneE164}`} style={aStyle}>{BUSINESS.phoneDisplay}</a>
          <br />
          We acknowledge complaints within 48 hours and resolve them within {BUSINESS.responseDays} days.
        </p>
      </Section>

      <Section id="opt-out" title="9. Opting out of ads">
        <p style={pStyle}>
          Don't want us to use your details for ads? Fill in the{" "}
          <PageLink setPage={setPage} page="opt-out" href={LEGAL_PATHS["opt-out"]}>Stop using my data for ads</PageLink> form,
          or email <a href={`mailto:${BUSINESS.email}`} style={aStyle}>{BUSINESS.email}</a>. We add you to our suppression
          list and remove you from every customer list we upload to Meta from then on. We may still reply to a request you
          sent us.
        </p>
      </Section>

      <Section id="retention" title="10. How long we keep data">
        <p style={pStyle}>
          We keep enquiry and contact data for <strong style={strong}>{BUSINESS.retention}</strong>, then delete it, unless
          you become a client. Client records are kept for as long as Indian tax and accounting law requires (normally 8
          years). Suppression-list entries are kept for as long as needed to honour your opt-out. Hashed data shared with
          Meta for Custom Audiences is deleted by Meta after matching.
        </p>
      </Section>

      <Section id="children" title="11. Children">
        <p style={pStyle}>
          Our services are not for anyone under 18, and we don't knowingly collect data from them. If you think a child sent
          us their details, email us and we will delete them.
        </p>
      </Section>

      <Section id="security" title="12. Security">
        <p style={pStyle}>
          We use HTTPS everywhere, limit who on our team can see lead data, protect accounts with strong passwords, and hash
          contact details before sharing them with ad platforms. If a personal data breach happens, we will tell the
          affected people and the Data Protection Board of India as the DPDP Act requires.
        </p>
      </Section>

      <Section id="ai-automation" title="13. AI automation enquiries">
        <p style={pStyle}>
          Extra terms for our AI automation and Meta lead-ad enquiries are on the{" "}
          <PageLink setPage={setPage} page="ai-automation-privacy" href="/privacy-ai-automation">AI Automation Policy</PageLink>{" "}
          page. Where it differs from this policy, this policy wins for anything about your personal data.
        </p>
      </Section>

      <Section id="changes" title="14. Changes and contact">
        <p style={pStyle}>
          When we change this policy we update the date at the top, and for big changes we will tell you where we can.
          Questions? Contact us:
        </p>
        <ContactBlock />
      </Section>
    </LegalLayout>
  );
}
