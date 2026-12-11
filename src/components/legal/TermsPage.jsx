import LegalLayout, { Section, PageLink, ContactBlock, pStyle, ulStyle, strong } from "./LegalLayout";
import { BUSINESS, LEGAL_PATHS } from "../../config/business";

export default function TermsPage({ setPage }) {
  return (
    <LegalLayout
      setPage={setPage}
      title="Terms & Conditions"
      intro={`These terms apply when you use ${BUSINESS.site} or hire The Story Builder. A signed proposal, quote or statement of work for your project adds to these terms; if the two disagree, the signed document wins.`}
    >
      <Section id="who" title="1. Who we are">
        <p style={pStyle}>
          The Story Builder ("we", "us") is a digital marketing, web development and video production agency in Hyderabad,
          Telangana, India. By using this website or our services you agree to these terms.
        </p>
      </Section>

      <Section id="services" title="2. Our services">
        <p style={pStyle}>
          We offer website design and development, performance marketing (Meta and Google ads), social media and Reels
          production, video shoot and editing, branding, SEO and marketing automation. The exact work, number of
          deliverables, revisions, timeline and price for each project are set out in your quote or proposal.
        </p>
        <p style={pStyle}>
          Timelines (for example "live in 7 days") assume you send content, feedback and approvals on time. Delays on your
          side move the timeline.
        </p>
      </Section>

      <Section id="payments" title="3. Quotes, payments and taxes">
        <ul style={ulStyle}>
          <li>Quotes are valid for 15 days unless they say otherwise. Prices are in Indian Rupees and exclude GST, which is added at the applicable rate.</li>
          <li>Most projects start after an advance payment; the balance is due on delivery or as set out in the proposal. Monthly retainers are billed in advance.</li>
          <li>Invoices are due within 7 days. We may pause work on overdue accounts after giving notice.</li>
          <li>Ad spend is separate from our fees and is paid by you directly to Meta, Google or other platforms.</li>
          <li>Refunds and cancellations follow our <PageLink setPage={setPage} page="refund" href="/refund-cancellation">Refund & Cancellation Policy</PageLink>.</li>
        </ul>
      </Section>

      <Section id="client" title="4. Your responsibilities">
        <ul style={ulStyle}>
          <li>Give us accurate information, the access we need (domains, hosting, ad accounts, pages) and timely feedback.</li>
          <li>Make sure the content, logos, photos, music and claims you give us are yours to use, true, and lawful.</li>
          <li>For ads we run for you: your products, landing pages and offers must follow the law and the ad platforms' policies. If you give us customer lists to upload as Custom Audiences, you confirm you collected them lawfully with the consent needed, and you are responsible for that data as its Data Fiduciary.</li>
          <li>Don't ask us to collect sensitive data (health, financial, ID numbers) through ads or forms unless the law allows it and the platform permits it.</li>
        </ul>
      </Section>

      <Section id="results" title="5. No guaranteed results">
        <p style={pStyle}>
          We work hard to get you results, but leads, sales, rankings, views and ad performance depend on things outside our
          control: your market, product, pricing, follow-up, and platform algorithms. Past results in our case studies are
          examples, not promises. We don't guarantee any specific outcome.
        </p>
      </Section>

      <Section id="ip" title="6. Intellectual property">
        <ul style={ulStyle}>
          <li>Once you have paid in full, you own the final deliverables made for you: website code and design, videos, graphics and copy.</li>
          <li>We keep ownership of our own tools, templates, code libraries, know-how and raw footage not delivered, and give you a licence to use anything of ours that is part of your deliverables.</li>
          <li>Third-party items (stock media, fonts, plugins, music) are used under their own licences.</li>
          <li>We may show the finished work in our portfolio unless you ask us in writing not to.</li>
        </ul>
      </Section>

      <Section id="confidential" title="7. Confidentiality and data">
        <p style={pStyle}>
          We keep your business information confidential and use your data only as described in our{" "}
          <PageLink setPage={setPage} page="privacy" href={LEGAL_PATHS.privacy}>Privacy Policy</PageLink>. When we handle
          your customers' personal data for you, we act on your instructions as your Data Processor.
        </p>
      </Section>

      <Section id="liability" title="8. Limitation of liability">
        <p style={pStyle}>
          To the extent the law allows, we are not liable for indirect or consequential losses (such as lost profit, lost
          data or business interruption), or for actions of third-party platforms (Meta, Google, hosting providers),
          including ad account restrictions. Our total liability for any claim is limited to the fees you paid us for that
          project.
        </p>
      </Section>

      <Section id="termination" title="9. Ending a project">
        <p style={pStyle}>
          Either side can end a project or retainer with 15 days' written notice, or straight away if the other side
          seriously breaks these terms. You pay for work done up to the end date.
        </p>
      </Section>

      <Section id="site" title="10. Using this website">
        <p style={pStyle}>
          Don't misuse this site: no spam, scraping, hacking attempts or false form submissions. Content on the site is for
          general information and may change without notice.
        </p>
      </Section>

      <Section id="law" title="11. Governing law">
        <p style={pStyle}>
          These terms are governed by the laws of India. Any dispute goes to the exclusive jurisdiction of the courts in{" "}
          <strong style={strong}>Hyderabad, Telangana</strong>. We will always try to settle a disagreement by talking first.
        </p>
      </Section>

      <Section id="contact" title="12. Contact">
        <ContactBlock />
      </Section>
    </LegalLayout>
  );
}
