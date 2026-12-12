import React, { useState, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Navbar from "./components/Navbar";
import Hero from "./components/Hero";
import CoreServicesGrid from "./components/CoreServicesGrid";
import ScrollUnscramble from "./components/ScrollUnscramble";
import Stats from "./components/Stats";
import TrustedBy from "./components/TrustedBy";
import About from "./components/About";
import Services from "./components/Services";
import Process from "./components/Process";
import Projects from "./components/Projects";
import ReelsSection from "./components/ReelsSection";


import FAQ from "./components/FAQ";
import CTABanner from "./components/CTABanner";
import ContactPage from "./components/ContactPage";
import CaseStudy from "./components/CaseStudy";
import WhatsAppButton from "./components/WhatsAppButton";
import ExitIntent from "./components/ExitIntent";
import Footer from "./components/Footer";
import LandingPage from "./components/LandingPage";
import ServicesPage from "./components/ServicesPage";
import PricingPage from "./components/PricingPage";

// New Route Components
import PrivacyPage from "./components/legal/PrivacyPage";
import AIAutomationPolicyPage from "./components/legal/AIAutomationPolicyPage";
import TermsPage from "./components/legal/TermsPage";
import CookiesPage from "./components/legal/CookiesPage";
import DisclaimerPage from "./components/legal/DisclaimerPage";
import RefundPage from "./components/legal/RefundPage";
import ShippingPage from "./components/legal/ShippingPage";
import WebDevPage from "./components/services/WebDevPage";
import PerformanceMarketingPage from "./components/services/PerformanceMarketingPage";
import SocialMediaPage from "./components/services/SocialMediaPage";
import BrandingPage from "./components/services/BrandingPage";
import SeoServicesPage from "./components/services/SeoServicesPage";
import GoogleAdsPage from "./components/services/GoogleAdsPage";
import ReelsLandingPage from "./components/services/ReelsLandingPage";
import USVideoEditingLandingPage from "./components/services/USVideoEditingLandingPage";
import VideoPortfolioPage from "./components/services/VideoPortfolioPage";
import LatestVideoPortfolioPage from "./components/services/LatestVideoPortfolioPage";
import FAQPage from "./components/FAQPage";
import BlogPage from "./components/BlogPage";
import NotFoundPage from "./components/NotFoundPage";
import CookieConsent from "./components/CookieConsent";
import { OptOutPage, DataDeletionPage } from "./components/legal/PrivacyRequestPages";
import LegalStrip from "./components/LegalStrip";
import MetroQA from "./components/MetroQA";

// Store Component Imports
import StoreFrontPage from "./components/store/StoreFrontPage";
import EbookDetailPage from "./components/store/EbookDetailPage";
import StoreSuccessPage from "./components/store/StoreSuccessPage";
import AdminDashboard from "./components/store/AdminDashboard";

import {
  trackPageView,
  trackEvent,
  startEngagementTimer,
  bindAutoTracking,
} from "./utils/tracking";
import { captureUTMParams } from "./utils/utm";

const pageTransition = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.35, ease: [0.4, 0, 0.2, 1] },
};

function getRouteFromPath(pathStr) {
  if (!pathStr || typeof pathStr !== "string") return { page: "home", slug: null };

  // Strip query string and hash parameters so URLs with ?utm_... or ?gclid=... or #hash match correctly
  const cleanPath = pathStr.split("?")[0].split("#")[0].trim();
  const p = (cleanPath.startsWith("/") ? cleanPath : `/${cleanPath}`)
    .toLowerCase()
    .replace(/\/$/, "") || "/";

  if (p === "" || p === "/" || p === "/home") return { page: "home", slug: null };
  if (p === "/landing") return { page: "landing", slug: null };
  if (p === "/services") return { page: "services", slug: null };
  if (p === "/services/web-development" || p === "/service-web-dev") return { page: "service-web-dev", slug: null };
  if (p === "/services/performance-marketing" || p === "/service-perf-mktg") return { page: "service-perf-mktg", slug: null };
  if (p === "/services/seo-services-hyderabad" || p === "/service-seo") return { page: "service-seo", slug: null };
  if (p === "/services/google-ads-hyderabad" || p === "/service-google-ads") return { page: "service-google-ads", slug: null };
  if (p === "/services/social-media-marketing" || p === "/service-smm" || p === "/reels" || p === "/services/reels" || p === "/reels-service") return { page: "reels", slug: null };
  if (p === "/us-video-editing" || p === "/us-editing" || p === "/services/us-video-editing" || p === "/us-video-service") return { page: "us-video-editing", slug: null };
  if (p === "/video-portfolio" || p === "/video-portfolio/" || p === "/video") return { page: "video-portfolio", slug: null };
  if (p === "/latestpf" || p === "/latestpf/" || p === "/latest-portfolio" || p === "/portfolio-latest") return { page: "latestpf", slug: null };
  if (p === "/services/branding" || p === "/service-branding") return { page: "service-branding", slug: null };
  // Hidden for now
  // if (p === "/pricing") return { page: "pricing", slug: null };
  if (p === "/contact") return { page: "contact", slug: null };
  if (p === "/qa" || p === "/metro") return { page: "qa", slug: null };
  if (p === "/faq") return { page: "faq", slug: null };
  if (p === "/privacy-ai-automation" || p === "/ai-automation-privacy" || p === "/privacy/ai-automation" || p === "/ai-automation-policy") return { page: "ai-automation-privacy", slug: null };
  if (p === "/privacy-policy" || p === "/privacy") return { page: "privacy", slug: null };
  if (p === "/terms-and-conditions" || p === "/terms") return { page: "terms", slug: null };
  if (p === "/cookie-policy" || p === "/cookies") return { page: "cookies", slug: null };
  if (p === "/opt-out" || p === "/optout") return { page: "opt-out", slug: null };
  if (p === "/data-deletion" || p === "/delete-my-data") return { page: "data-deletion", slug: null };
  if (p === "/disclaimer") return { page: "disclaimer", slug: null };
  if (p === "/refund-cancellation" || p === "/refund") return { page: "refund", slug: null };
  if (p === "/shipping-policy" || p === "/shipping-delivery" || p === "/shipping") return { page: "shipping", slug: null };
  if (p === "/blog" || p === "/resources") return { page: "blog", slug: null };
  // Hidden for now
  // if (p === "/store" || p === "/storefront" || p === "/ebooks") return { page: "store", slug: null };
  // if (p === "/store/success") return { page: "store-success", slug: null };
  // if (p === "/store/admin") return { page: "store-admin", slug: null };
  // if (p.startsWith("/store/")) {
  //   const slug = p.replace("/store/", "");
  //   return { page: "store-detail", slug };
  // }

  if (p.startsWith("/case-studies/")) {
    const slug = p.replace("/case-studies/", "");
    return { page: "case", slug };
  }

  return { page: "not-found", slug: null };
}

function getPathFromRoute(page, slug) {
  if (page === "landing") return "/landing";
  if (page === "services") return "/services";
  if (page === "service-web-dev") return "/services/web-development";
  if (page === "service-perf-mktg") return "/services/performance-marketing";
  if (page === "service-seo") return "/services/seo-services-hyderabad";
  if (page === "service-google-ads") return "/services/google-ads-hyderabad";
  if (page === "service-smm" || page === "reels") return "/services/social-media-marketing";
  if (page === "us-video-editing") return "/us-video-editing";
  if (page === "video-portfolio") return "/video-portfolio";
  if (page === "latestpf") return "/latestpf";
  if (page === "service-branding") return "/services/branding";
  if (page === "pricing") return "/pricing";
  if (page === "contact") return "/contact";
  if (page === "qa") return "/qa";
  if (page === "faq") return "/faq";
  if (page === "ai-automation-privacy") return "/privacy-ai-automation";
  if (page === "privacy") return "/privacy-policy";
  if (page === "terms") return "/terms-and-conditions";
  if (page === "cookies") return "/cookie-policy";
  if (page === "opt-out") return "/opt-out";
  if (page === "data-deletion") return "/data-deletion";
  if (page === "disclaimer") return "/disclaimer";
  if (page === "refund") return "/refund-cancellation";
  if (page === "shipping") return "/shipping-policy";
  if (page === "blog") return "/blog";
  if (page === "store") return "/store";
  if (page === "store-success") return "/store/success";
  if (page === "store-admin") return "/store/admin";
  if (page === "store-detail" && slug) return `/store/${slug}`;
  if (page === "case" && slug) return `/case-studies/${slug}`;
  if (page === "not-found") return "/404";
  return "/";
}

const pageMetadata = {
  store: {
    title: "Digital Ebook Store & Playbooks | The Story Builder",
    desc: "Actionable playbooks, step-by-step guides, and digital blueprints for website development, branding, and performance marketing.",
  },
  "store-success": {
    title: "Order Confirmed — Download Your Ebook | The Story Builder",
    desc: "Thank you for your purchase! Access your secure digital ebook download link.",
  },
  "store-admin": {
    title: "Store Admin | The Story Builder",
    desc: "Admin dashboard to manage ebooks.",
    noindex: true,
  },
  "store-detail": {
    title: "Digital Ebook Playbook | The Story Builder",
    desc: "Master high-converting digital strategy with actionable playbooks from The Story Builder.",
  },
  home: {
    title: "Website Design Hyderabad — Web Design & Development Agency | The Story Builder",
    desc: "Website design & web development agency in Hyderabad. Custom websites, performance marketing, and brand strategy shipped in 7 days for businesses across India.",
  },
  landing: {
    title: "Website Design Hyderabad — Live in 7 Days | The Story Builder",
    desc: "Get a custom, high-converting website built in 7 days. Web design, lead generation, and performance marketing in Hyderabad. Free quote.",
  },
  services: {
    title: "Digital Marketing & Web Design Services Hyderabad | The Story Builder",
    desc: "Full-service digital marketing solutions: Website Development, Meta & Google Ads, Social Media Marketing, and Brand Strategy for growing businesses.",
  },
  "service-web-dev": {
    title: "Custom Web Development & Website Design Services | The Story Builder",
    desc: "Mobile-first, lightning-fast custom web development live in 7 days. Lead-capture integration, performance optimization, and custom UI/UX.",
  },
  "service-perf-mktg": {
    title: "Performance Marketing & Meta Ads Agency Hyderabad | The Story Builder",
    desc: "ROI-driven Meta & Google Ads campaigns engineered for qualified lead volume and positive ROAS. Conversion tracking & funnel optimization.",
  },
  "service-seo": {
    title: "SEO Agency Hyderabad — Organic Search Growth & Visibility | The Story Builder",
    desc: "Data-driven Technical & Local SEO services in Hyderabad. Improve how your business shows up on Google Search & Maps. Free SEO audit.",
  },
  "service-google-ads": {
    title: "Google Ads Agency Hyderabad — High-ROAS PPC Campaigns | The Story Builder",
    desc: "Precision Google Search Ads, Display & Performance Max management in Hyderabad. Engineered for qualified B2B & local buyer lead generation.",
  },
  "service-smm": {
    title: "Reels Shoot & Edit Production Services | The Story Builder",
    desc: "Professional short-form Reels video production. We shoot and edit high-impact Reels for your business — 4, 6, and 8 Reels packages available.",
  },
  "us-video-editing": {
    title: "Professional Video Editing Services for Businesses & Creators | The Story Builder",
    desc: "Your Content Team, Without Hiring an In-House Editor. High-converting recurring video editing for US coaches, consultants, creators, brands, and agencies.",
  },
  "video-portfolio": {
    title: "Video Shoot & Edit Services Hyderabad — One Crew, One Brief | The Story Builder",
    desc: "Professional video shoot and editing in one package. We plan, shoot, and edit brand films, Reels, product videos, and ad creatives for businesses across India.",
  },
  latestpf: {
    title: "Latest Video Portfolio — One Crew, One Brief | The Story Builder",
    desc: "Explore our latest video production & editing portfolio. Client reels, 3D interactive showcase, before & after grading, and instant quote brief.",
  },
  "service-branding": {
    title: "Brand Strategy & Identity Design Studio | The Story Builder",
    desc: "Command authority with logo suites, typography systems, color palettes, and comprehensive brand guidelines built for modern growth.",
  },
  pricing: {
    title: "Transparent Pricing Plans — Websites, Marketing & Reels | The Story Builder",
    desc: "Clear, predictable packages for web development, Reels shoot & edit, and performance lead generation. Zero hidden fees.",
  },
  contact: {
    title: "Contact Us — Talk to The Story Builder Digital Agency Hyderabad",
    desc: "Get in touch with The Story Builder. Book a free 30-minute strategy call or request a project quote within 24 hours.",
  },
  qa: {
    title: "Project Metro — Tell us what our metro app should solve | The Story Builder",
    desc: "We are building Project Metro, a mobile app for Android and iOS. Share one metro problem you face and what the app should do. Just a first name or nickname.",
  },
  faq: {
    title: "Frequently Asked Questions — Web Development & Marketing | The Story Builder",
    desc: "Got questions about project timelines, pricing, ad spend, or website ownership? Read our transparent FAQ breakdown.",
  },
  "ai-automation-privacy": {
    title: "AI Automation Solutions Privacy Policy & Service Terms | The Story Builder",
    desc: "Privacy Policy and Service Governance for Meta Lead Ads, AI Voice Receptionists, WhatsApp AI Assistants, and Automation Inquiries at The Story Builder.",
  },
  privacy: {
    title: "Privacy Policy | The Story Builder",
    desc: "Our commitment to data protection, tracking transparency, and user privacy rights at The Story Builder.",
  },
  terms: {
    title: "Terms & Conditions | The Story Builder",
    desc: "Official terms and conditions governing project scope, client rights, and services provided by The Story Builder.",
  },
  cookies: {
    title: "Cookie Policy | The Story Builder",
    desc: "Learn how we use cookies, analytics, and tracking technologies to enhance user experience.",
  },
  "opt-out": {
    title: "Stop Using My Data for Ads | The Story Builder",
    desc: "Opt out of ad targeting: add your email or phone to The Story Builder's suppression list for Meta and Google ads.",
  },
  "data-deletion": {
    title: "Data Deletion Request | The Story Builder",
    desc: "How to ask The Story Builder to delete your personal data, including data from Meta (Facebook/Instagram) apps and logins.",
  },
  disclaimer: {
    title: "Disclaimer | The Story Builder",
    desc: "General disclaimer regarding marketing case study metrics, third-party services, and website information.",
  },
  refund: {
    title: "Refund & Cancellation Policy | The Story Builder",
    desc: "Transparent policies governing project deposits, retainers, and refund processing terms.",
  },
  shipping: {
    title: "Shipping & Digital Delivery Policy | The Story Builder",
    desc: "Terms governing 100% electronic digital goods delivery for ebooks and playbooks.",
  },
  blog: {
    title: "Growth Guides & Marketing Resources | The Story Builder",
    desc: "Actionable growth insights, case breakdowns, and performance marketing strategies for founders.",
  },
  "not-found": {
    title: "404 Page Not Found | The Story Builder",
    desc: "The requested page could not be found.",
  },
};

export default function App() {
  const [route, setRoute] = useState(() => {
    if (typeof window !== "undefined") {
      return getRouteFromPath(window.location.pathname);
    }
    return { page: "home", slug: null };
  });

  const [pendingScroll, setPendingScroll] = useState(null);

  const page = route.page;
  const caseSlug = route.slug;

  const navigate = (dest) => {
    if (typeof dest === "string") {
      const parsed = getRouteFromPath(dest);
      setRoute(parsed);
      return;
    }
    if (dest && typeof dest === "object") {
      if (dest.page === "case" && dest.caseSlug) {
        setRoute({ page: "case", slug: dest.caseSlug });
      } else if (dest.page) {
        setRoute(getRouteFromPath(dest.page));
        if (dest.scrollTo) setPendingScroll(dest.scrollTo);
      }
    }
  };

  useEffect(() => {
    captureUTMParams();
    trackPageView();
    startEngagementTimer();
    bindAutoTracking();

    const onPopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const desired = getPathFromRoute(page, caseSlug);
    if (window.location.pathname !== desired && desired !== "/404") {
      // An old or alias URL of the same page is replaced, so Back doesn't bounce.
      const samePage = getRouteFromPath(window.location.pathname).page === page;
      window.history[samePage ? "replaceState" : "pushState"]({}, "", desired + (samePage ? window.location.search + window.location.hash : ""));
    }

    // Dynamic metadata update
    const meta = pageMetadata[page] || pageMetadata.home;
    const title = page === "case" && caseSlug ? `${caseSlug.replace("-", " ").toUpperCase()} Case Study | The Story Builder` : meta.title;
    document.title = title;

    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute("content", meta.desc);

    const canonicalEl = document.querySelector('link[rel="canonical"]');
    if (canonicalEl) canonicalEl.setAttribute("href", `https://thestorybuilder.in${desired}`);

    const robotsEl = document.querySelector('meta[name="robots"]');
    if (robotsEl) robotsEl.setAttribute("content", meta.noindex ? "noindex, nofollow" : "index, follow");

    window.scrollTo({ top: 0, behavior: "smooth" });

    trackEvent("viewed_page", { page, path: desired });
  }, [page, caseSlug]);

  useEffect(() => {
    if (page !== "home" || !pendingScroll) return;
    const id = pendingScroll;
    setPendingScroll(null);
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) window.scrollTo({ top: el.offsetTop - 68, behavior: "smooth" });
    }, 280);
  }, [page, pendingScroll]);

  const pageKey = page === "case" ? `case-${caseSlug}` : page;

  return (
    <div>
      <div className="grain" aria-hidden="true" />
      {page !== "landing" && page !== "us-video-editing" && page !== "video-portfolio" && page !== "latestpf" && page !== "qa" && <Navbar page={page} setPage={navigate} />}

      <AnimatePresence mode="wait">
        {page === "home" && (
          <motion.main key="home" {...pageTransition}>
            <Hero setPage={navigate} />
            <CoreServicesGrid setPage={navigate} />
            <ScrollUnscramble />
            <Stats />
            <TrustedBy />
            <About setPage={navigate} />
            <Services />
            <Process />
            <Projects setPage={navigate} navigate={navigate} />
            <ReelsSection />


            <FAQ setPage={navigate} />
            <CTABanner setPage={navigate} />
          </motion.main>
        )}


        {page === "landing" && (
          <motion.main key="landing" {...pageTransition}>
            <LandingPage />
          </motion.main>
        )}

        {page === "contact" && (
          <motion.div key="contact" {...pageTransition}>
            <ContactPage setPage={navigate} />
          </motion.div>
        )}

        {page === "services" && (
          <motion.div key="services" {...pageTransition}>
            <ServicesPage setPage={navigate} />
          </motion.div>
        )}

        {page === "service-web-dev" && (
          <motion.div key="service-web-dev" {...pageTransition}>
            <WebDevPage setPage={navigate} />
          </motion.div>
        )}

        {page === "service-perf-mktg" && (
          <motion.div key="service-perf-mktg" {...pageTransition}>
            <PerformanceMarketingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "service-seo" && (
          <motion.div key="service-seo" {...pageTransition}>
            <SeoServicesPage setPage={navigate} />
          </motion.div>
        )}

        {page === "service-google-ads" && (
          <motion.div key="service-google-ads" {...pageTransition}>
            <GoogleAdsPage setPage={navigate} />
          </motion.div>
        )}

        {(page === "service-smm" || page === "reels") && (
          <motion.div key="reels" {...pageTransition}>
            <ReelsLandingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "us-video-editing" && (
          <motion.div key="us-video-editing" {...pageTransition}>
            <USVideoEditingLandingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "video-portfolio" && (
          <motion.div key="video-portfolio" {...pageTransition}>
            <VideoPortfolioPage setPage={navigate} />
          </motion.div>
        )}

        {page === "latestpf" && (
          <motion.div key="latestpf" {...pageTransition}>
            <LatestVideoPortfolioPage setPage={navigate} />
          </motion.div>
        )}

        {page === "service-branding" && (
          <motion.div key="service-branding" {...pageTransition}>
            <BrandingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "pricing" && (
          <motion.div key="pricing" {...pageTransition}>
            <PricingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "qa" && (
          <motion.div key="qa" {...pageTransition}>
            <MetroQA />
          </motion.div>
        )}

        {page === "faq" && (
          <motion.div key="faq" {...pageTransition}>
            <FAQPage setPage={navigate} />
          </motion.div>
        )}

        {page === "ai-automation-privacy" && (
          <motion.div key="ai-automation-privacy" {...pageTransition}>
            <AIAutomationPolicyPage setPage={navigate} />
          </motion.div>
        )}

        {page === "privacy" && (
          <motion.div key="privacy" {...pageTransition}>
            <PrivacyPage setPage={navigate} />
          </motion.div>
        )}

        {page === "terms" && (
          <motion.div key="terms" {...pageTransition}>
            <TermsPage setPage={navigate} />
          </motion.div>
        )}

        {page === "cookies" && (
          <motion.div key="cookies" {...pageTransition}>
            <CookiesPage setPage={navigate} />
          </motion.div>
        )}

        {page === "opt-out" && (
          <motion.div key="opt-out" {...pageTransition}>
            <OptOutPage setPage={navigate} />
          </motion.div>
        )}

        {page === "data-deletion" && (
          <motion.div key="data-deletion" {...pageTransition}>
            <DataDeletionPage setPage={navigate} />
          </motion.div>
        )}

        {page === "disclaimer" && (
          <motion.div key="disclaimer" {...pageTransition}>
            <DisclaimerPage setPage={navigate} />
          </motion.div>
        )}

        {page === "refund" && (
          <motion.div key="refund" {...pageTransition}>
            <RefundPage setPage={navigate} />
          </motion.div>
        )}

        {page === "shipping" && (
          <motion.div key="shipping" {...pageTransition}>
            <ShippingPage setPage={navigate} />
          </motion.div>
        )}

        {page === "blog" && (
          <motion.div key="blog" {...pageTransition}>
            <BlogPage setPage={navigate} />
          </motion.div>
        )}

        {page === "store" && (
          <motion.div key="store" {...pageTransition}>
            <StoreFrontPage setPage={navigate} />
          </motion.div>
        )}

        {page === "store-detail" && (
          <motion.div key={`store-detail-${caseSlug}`} {...pageTransition}>
            <EbookDetailPage slug={caseSlug} setPage={navigate} />
          </motion.div>
        )}

        {page === "store-success" && (
          <motion.div key="store-success" {...pageTransition}>
            <StoreSuccessPage setPage={navigate} />
          </motion.div>
        )}

        {page === "store-admin" && (
          <motion.div key="store-admin" {...pageTransition}>
            <AdminDashboard setPage={navigate} />
          </motion.div>
        )}

        {page === "case" && (
          <motion.div key={pageKey} {...pageTransition}>
            <CaseStudy slug={caseSlug} navigate={navigate} />
          </motion.div>
        )}

        {page === "not-found" && (
          <motion.div key="not-found" {...pageTransition}>
            <NotFoundPage setPage={navigate} />
          </motion.div>
        )}
      </AnimatePresence>

      {page !== "landing" && page !== "us-video-editing" && page !== "video-portfolio" && page !== "latestpf" && page !== "qa" && <Footer setPage={navigate} />}

      {/* Ad landing pages hide the big footer; they still need the business details and legal links. */}
      {(page === "landing" || page === "us-video-editing" || page === "video-portfolio" || page === "latestpf") && <LegalStrip setPage={navigate} />}

      {page !== "landing" && page !== "us-video-editing" && page !== "video-portfolio" && page !== "latestpf" && page !== "qa" && <WhatsAppButton />}
      {page !== "landing" && page !== "us-video-editing" && page !== "video-portfolio" && page !== "latestpf" && page !== "qa" && <ExitIntent setPage={navigate} />}
      {page !== "qa" && <CookieConsent setPage={navigate} />}
    </div>
  );
}
