// Meta → Leads, without any middleman: Facebook and Instagram lead forms, and people who message the Page or
// Instagram (often after tapping an ad). Meta sends each one to /api/console-invite?fb=<secret> (a webhook).
// - A lead form: the lead is fetched from Meta with the Page's key, so only real leads get in.
// - A message: the sender's name is fetched from Meta too; a forged message has no real sender and is dropped.
// Each new lead goes into Leads, a row into the Google Sheet (through its Apps Script link), and Kittu tells the admin.
// The connection (Page, its key, the sheet link) is in console_meta, which only the server can read.
// This file starts with "_", so Vercel doesn't count it as a separate function.
import { createHash, timingSafeEqual } from "node:crypto";
import { ACTIVE, INBOX, addLead, cleanPhone, leadCategory, leadOwner, metaLeadFields, metaLeadIn } from "./_leads.js";
import { call, htmlText } from "./_telegram.js";

const GRAPH = "https://graph.facebook.com/v23.0/";
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
const HOUR = 36e5;

export const hookSecret = (key) => createHash("sha256").update("tsb-meta-webhook:" + String(key || "")).digest("hex").slice(0, 40);
export const hookUrl = (key) => "https://www.thestorybuilder.in/api/console-invite?fb=" + hookSecret(key);
export function hookOk(got, key) {
  const a = Buffer.from(String(got || "")), b = Buffer.from(hookSecret(key));
  return !!key && a.length === b.length && timingSafeEqual(a, b);
}

export async function graph(fetchFn, path, token, { method = "GET", params = {} } = {}) {
  const q = new URLSearchParams({ ...params, access_token: token });
  const res = await fetchFn(GRAPH + path + (method === "GET" ? "?" + q : ""), {
    method, signal: AbortSignal.timeout(15000),
    ...(method === "GET" ? {} : { headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: q.toString() }),
  });
  const json = await res.json().catch(() => ({}));
  if (json.error) {
    const err = new Error(json.error.message || "Meta said no");
    err.meta = json.error.code;
    throw err;
  }
  return json;
}

export async function loadMeta(sb) {
  const { data, error } = await sb.from("console_meta").select("*").eq("id", 1).limit(1);
  if (error) {
    if (NOT_SET_UP.includes(error.code)) return { notSetUp: true };
    throw error;
  }
  return (data && data[0]) || {};
}
const saveMeta = (sb, fields) => sb.from("console_meta").upsert({ id: 1, ...fields });

// What the console shows admins. The Page key is never sent back.
export async function metaStatus(sb, key) {
  const m = await loadMeta(sb);
  return {
    setUp: !m.notSetUp, connected: !!m.page_token, page: m.page_name || null, instagram: m.ig_username || null, sheet: !!m.sheet_webhook,
    lastEvent: m.last_event_at || null, lastError: m.last_error || null, callbackUrl: hookUrl(key), verifyToken: hookSecret(key),
  };
}

// Connects the Page: from a System User key (or a Page key), finds the Page and its Instagram account,
// keeps the Page's key, and asks Meta to send its lead forms and messages here.
export async function metaConnect(sb, fetchFn, { token, sheetWebhook, pageId, key }) {
  const m = await loadMeta(sb);
  if (m.notSetUp) throw Object.assign(new Error("Run supabase/console-leads-meta.sql in the console's Supabase first."), { user: true });
  const fields = {};
  if (sheetWebhook !== undefined) {
    const u = String(sheetWebhook || "").trim();
    if (u && !/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) throw Object.assign(new Error("The sheet link should start with https://script.google.com/"), { user: true });
    fields.sheet_webhook = u || null;
  }
  if (token) {
    const t = String(token).trim();
    let pages = [];
    try {
      pages = (await graph(fetchFn, "me/accounts", t, { params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" } })).data || [];
    } catch (err) {
      if (err.meta === 190) throw Object.assign(new Error("Meta says this key isn't valid or has expired. Make a new one and paste it again."), { user: true });
    }
    // The key may itself be a Page key.
    if (!pages.length) {
      try {
        const me = await graph(fetchFn, "me", t, { params: { fields: "id,name,instagram_business_account{id,username}" } });
        pages = [{ ...me, access_token: t }];
      } catch (err) {
        throw Object.assign(new Error("This key can't see any Facebook Page. Give it the Page (and the permissions in the steps), then try again."), { user: true });
      }
    }
    const page = (pageId && pages.find((p) => p.id === String(pageId))) || pages[0];
    if (!page || !page.access_token) throw Object.assign(new Error("No Page found for this key."), { user: true });
    try {
      await graph(fetchFn, page.id + "/subscribed_apps", page.access_token, { method: "POST", params: { subscribed_fields: "leadgen,messages,messaging_postbacks,messaging_referrals" } });
    } catch (err) {
      throw Object.assign(new Error("Meta didn't let the app listen to the Page: " + err.message + ". Check the key's permissions (pages_manage_metadata, leads_retrieval, pages_messaging)."), { user: true });
    }
    const ig = page.instagram_business_account || {};
    Object.assign(fields, { page_id: page.id, page_name: page.name || null, page_token: page.access_token, ig_id: ig.id || null, ig_username: ig.username || null, connected_at: new Date().toISOString(), last_error: null });
  }
  if (Object.keys(fields).length) {
    const { error } = await saveMeta(sb, fields);
    if (error) throw error;
  }
  return metaStatus(sb, key);
}

// One row for the Google Sheet, through its Apps Script link.
async function sheetRow(fetchFn, url, row) {
  if (!url) return false;
  try {
    const res = await fetchFn(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(row), redirect: "follow", signal: AbortSignal.timeout(15000) });
    return res.ok;
  } catch {
    return false;
  }
}
const istDate = (t) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// A lead form was filled in: fetch it from Meta, add it to Leads and the sheet.
async function onLeadForm(sb, bot, fetchFn, m, v, now) {
  let lead;
  try {
    lead = await graph(fetchFn, String(v.leadgen_id), m.page_token, { params: { fields: "created_time,field_data,ad_id,ad_name,adset_name,campaign_name,form_id,platform,is_organic" } });
  } catch {
    lead = await graph(fetchFn, String(v.leadgen_id), m.page_token, { params: { fields: "created_time,field_data,form_id" } });
  }
  let formName = "";
  if (lead.form_id || v.form_id) formName = await graph(fetchFn, String(lead.form_id || v.form_id), m.page_token, { params: { fields: "name" } }).then((f) => f.name || "", () => "");
  const body = { field_data: lead.field_data || [], platform: lead.platform || "", campaign_name: lead.campaign_name || "", ad_name: lead.ad_name || "", form_name: formName, lead_id: lead.id || v.leadgen_id };
  const f = metaLeadFields(body);
  const r = await metaLeadIn(sb, bot, fetchFn, body, { now });
  await sheetRow(fetchFn, m.sheet_webhook, {
    date: istDate(lead.created_time ? new Date(lead.created_time).getTime() : now), name: f.name || "", phone: f.phone || "", email: f.email || "", city: f.location || "",
    platform: f.source, campaign: f.campaign || "", ad: f.ad || "", form: f.form || "", answers: f.answers.join("\n"), lead_id: String(body.lead_id), category: f.category,
  });
  return r;
}

// Someone messaged the Page or Instagram. A new person becomes a lead; a lead writing again goes on its timeline.
async function onMessage(sb, bot, fetchFn, m, ev, ig, now) {
  const msg = ev.message || {}, from = ev.sender && String(ev.sender.id);
  if (!from || msg.is_echo || from === String(m.page_id) || from === String(m.ig_id)) return null;
  const referral = ev.referral || msg.referral || (ev.postback && ev.postback.referral) || null;
  const text = String(msg.text || (ev.postback && ev.postback.title) || (msg.attachments ? "[" + (msg.attachments[0] && msg.attachments[0].type || "attachment") + "]" : "")).trim().slice(0, 1500);
  if (!text && !referral) return null;
  const ref = (ig ? "ig:" : "fb:") + from, source = ig ? "Instagram" : "Facebook", where = ig ? "Instagram DM" : "Messenger";
  const fromAd = referral && referral.source === "ADS" ? "From your ad" + (referral.ads_context_data && referral.ads_context_data.ad_title ? " “" + referral.ads_context_data.ad_title + "”" : referral.ad_id ? " (ad " + referral.ad_id + ")" : "") : "";
  const phoneInText = cleanPhone((text.match(/\+?\d[\d\s\-().]{8,}\d/) || [])[0]);

  const { data: found } = await sb.from("console_leads").select("*").eq("contact_ref", ref).limit(1);
  const known = found && found[0];
  if (known) {
    if (phoneInText && !known.phone) await sb.from("console_leads").update({ phone: phoneInText }).eq("id", known.id);
    if (ACTIVE.includes(known.status) && text) {
      const { data: lastIn } = await sb.from("console_lead_activity").select("created_at").eq("lead_id", known.id).eq("created_by_name", where).gte("created_at", new Date(now - 3 * HOUR).toISOString()).limit(1);
      // At most one note every 3 hours (the chat itself is in the Meta inbox), but a message with their number is always kept.
      if (!lastIn || !lastIn.length || (phoneInText && !known.phone)) await sb.from("console_lead_activity").insert({ lead_id: known.id, type: "Note", created_by_name: where, what_they_said: "They wrote on " + where + ": " + text });
    }
    return { noted: 1 };
  }
  // A real sender has a profile on Meta; a forged one doesn't, and is dropped here.
  let profile;
  try {
    profile = await graph(fetchFn, from, m.page_token, { params: { fields: ig ? "name,username" : "first_name,last_name,name" } });
  } catch {
    return { dropped: "no profile" };
  }
  const name = profile.name || [profile.first_name, profile.last_name].filter(Boolean).join(" ") || (profile.username ? "@" + profile.username : "");
  const owner = await leadOwner(sb);
  if (!owner) return null;
  const note = [fromAd, text && "They wrote: " + text].filter(Boolean).join("\n");
  const adTitle = referral && referral.ads_context_data && referral.ads_context_data.ad_title || "";
  const category = leadCategory(adTitle);
  const r = await addLead(sb, { name, phone: phoneInText, note, source, by: { id: owner.id, name: where }, now, how: "First message on " + where, extra: { contact_ref: ref, category, ad_name: adTitle } });
  if (r.existing) {
    // Their number is already a lead: link this chat to it.
    await sb.from("console_leads").update({ contact_ref: ref }).eq("id", r.existing.id).is("contact_ref", null);
    return { noted: 1 };
  }
  if (!r.lead) return null;
  if (bot && owner.chatId) {
    await call(fetchFn, bot, "sendMessage", {
      chat_id: owner.chatId, parse_mode: "HTML", disable_web_page_preview: true,
      text: "💬 <b>New " + where + " lead" + (category !== "Sales" ? " [" + htmlText(category) + "]" : "") + ": " + htmlText(name || "someone") + "</b>" + (fromAd ? "\n🎯 " + htmlText(fromAd) : "") + (text ? "\n“" + htmlText(text.slice(0, 500)) + "”" : "") + (phoneInText ? "\n📞 +" + phoneInText : ""),
      reply_markup: { inline_keyboard: [[{ text: "💬 Reply in Meta inbox", url: INBOX }, { text: "Open in console", url: "https://thestorybuilder.in/db" }]] },
    }).catch(() => {});
  }
  await sheetRow(fetchFn, m.sheet_webhook, { date: istDate(now), name, phone: phoneInText || "", email: "", city: "", platform: where, campaign: "", ad: fromAd, form: "", answers: text, lead_id: ref, category });
  return { added: 1 };
}

// Everything Meta sends to the webhook.
export async function metaHook(sb, bot, fetchFn, body, { now = Date.now() } = {}) {
  const m = await loadMeta(sb);
  if (m.notSetUp || !m.page_token) return { skipped: "not connected" };
  const b = body && typeof body === "object" ? body : {}, ig = b.object === "instagram";
  if (!["page", "instagram"].includes(b.object)) return { skipped: "other" };
  const out = { forms: 0, messages: 0 };
  let lastError = null;
  for (const entry of b.entry || []) {
    for (const ch of entry.changes || []) {
      if (ch.field !== "leadgen" || !ch.value || !ch.value.leadgen_id) continue;
      try { await onLeadForm(sb, bot, fetchFn, m, ch.value, now); out.forms++; } catch (err) { lastError = "lead form: " + String(err.message || err).slice(0, 200); }
    }
    for (const ev of entry.messaging || []) {
      try { const r = await onMessage(sb, bot, fetchFn, m, ev, ig, now); if (r && (r.added || r.noted)) out.messages++; } catch (err) { lastError = "message: " + String(err.message || err).slice(0, 200); }
    }
  }
  await saveMeta(sb, { last_event_at: new Date(now).toISOString(), ...(lastError ? { last_error: lastError } : out.forms || out.messages ? { last_error: null } : {}) });
  return out;
}
