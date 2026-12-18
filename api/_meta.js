// Meta → Leads, without any middleman: Facebook and Instagram lead forms, and people who message the Page or
// Instagram (often after tapping an ad). Meta sends each one to /api/console-invite?fb=<secret> (a webhook).
// - A lead form: the lead is fetched from Meta with the Page's key, so only real leads get in.
// - A message: the sender's name is fetched from Meta too; a forged message has no real sender and is dropped.
// Each new lead goes into Leads, a row into the Google Sheet (through its Apps Script link), and Kittu tells the admin.
// The connection (Page, its key, the sheet link) is in console_meta, which only the server can read.
// This file starts with "_", so Vercel doesn't count it as a separate function.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { ACTIVE, INBOX, addLead, cleanPhone, leadCategory, leadOwner, metaLeadFields, metaLeadIn, waLeadIn, waLeadUrl, waSecret } from "./_leads.js";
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

// Meta signs everything it sends with the app's secret (X-Hub-Signature-256). raw is the body exactly as it came;
// when only the parsed body is at hand, it is written back the way Meta writes JSON (with \/ and \u escapes).
export function signatureOk(raw, body, header, secret) {
  const got = String(header || "").replace(/^sha256=/, "");
  if (!secret || !/^[0-9a-f]{64}$/i.test(got)) return false;
  const tries = [];
  if (raw && raw.length) tries.push(raw);
  else if (body && typeof body === "object") {
    const plain = JSON.stringify(body), uni = (s) => s.replace(/[\u007f-\uffff]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
    tries.push(plain, plain.replace(/\//g, "\\/"), uni(plain), uni(plain).replace(/\//g, "\\/"));
  }
  const want = Buffer.from(got.toLowerCase(), "hex");
  return tries.some((t) => { const h = createHmac("sha256", secret).update(t).digest(); return h.length === want.length && timingSafeEqual(h, want); });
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

// What the console shows admins. The keys and the app secret are never sent back.
export async function metaStatus(sb, key) {
  const m = await loadMeta(sb);
  return {
    setUp: !m.notSetUp, connected: !!m.page_token, page: m.page_name || null, instagram: m.ig_username || null, sheet: !!m.sheet_webhook,
    adsKey: !!m.system_token, appSecret: !!m.app_secret, newColumns: "app_secret" in m || !m.id,
    lastEvent: m.last_event_at || null, lastError: m.last_error || null, callbackUrl: hookUrl(key), verifyToken: hookSecret(key),
    waCallbackUrl: waLeadUrl(key), waVerifyToken: waSecret(key), waLastEvent: m.wa_last_event_at || null,
    ycloudUrl: ycUrl(key), ycloudSecretSet: !!process.env.YCLOUD_WEBHOOK_SECRET,
  };
}

// An ad's name and its campaign, from Meta (needs ads_read). The Page key usually can't read ads,
// so the System User key (kept only here, on the server) is tried first.
export async function adInfo(fetchFn, m, adId) {
  if (!/^[0-9]{1,40}$/.test(String(adId || ""))) return null;
  for (const t of [m.system_token, m.page_token].filter(Boolean)) {
    try {
      const a = await graph(fetchFn, String(adId), t, { params: { fields: "name,campaign{id,name}" } });
      return { ad_id: String(adId), ad_name: a.name || "", campaign_id: (a.campaign && a.campaign.id) || "", campaign_name: (a.campaign && a.campaign.name) || "" };
    } catch { /* try the next key */ }
  }
  return null;
}

// The backup of Leads in the Google Sheet: every lead, however it was added, with its status, notes and follow-up.
// The sheet's script updates each lead's own row in "Console backup" and adds missing people to the tabs. It never deletes a row.
const istTime = (v) => (v ? new Date(v).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
export async function backupLeads(sb, fetchFn) {
  const m = await loadMeta(sb);
  if (m.notSetUp || !m.sheet_webhook) return { backup: false, reason: "no sheet" };
  const { data, error } = await sb.from("console_leads").select("*").limit(5000);
  if (error) throw error;
  const leads = (data || []).slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).map((l) => ({
    id: l.id, name: l.name, business: l.business_name, phone: l.phone, email: l.email, status: l.status, campaign: l.campaign, campaign_id: l.campaign_id,
    source: l.source, business_type: l.business_type, city: l.location, need: l.requirement, priority: l.priority,
    follow_up: ["Won", "Lost"].includes(l.status) ? "" : istTime(l.next_follow_up_at), note: l.last_note, last_contacted: istTime(l.last_contacted_at), lost_reason: l.lost_reason,
    category: l.category || "Sales", form: l.form_name, ad: l.ad_name, added: istTime(l.created_at), updated: istTime(l.updated_at),
  }));
  let ok = false;
  if (leads.length) {
    try {
      const res = await fetchFn(m.sheet_webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ backup: true, leads }), redirect: "follow", signal: AbortSignal.timeout(50000) });
      const j = await res.json();
      ok = j.ok === true && j.backup === leads.length;
    } catch { ok = false; }
  } else ok = true;
  const note = "The Google Sheet backup didn't work. Check the Google Sheet link.";
  if (!ok && m.last_error !== note) await saveMeta(sb, { last_error: note });
  if (ok && m.last_error === note) await saveMeta(sb, { last_error: null });
  return { backup: ok, leads: leads.length };
}

// The ad campaigns run in Meta, with their numbers for all time (needs ads_read), for Leads → Campaigns.
// Only reads: nothing in the ad account is changed. Meta's own count of people (chats started or forms sent) is in results.
const NO_CENTS = ["JPY", "KRW", "VND", "CLP", "ISK", "IDR", "COP", "TWD", "HUF", "CRC", "PYG"];
export function campaignRow(c, account = {}) {
  const i = (c.insights && c.insights.data && c.insights.data[0]) || {};
  const act = (t) => { const a = (i.actions || []).find((x) => x.action_type === t); return a ? Number(a.value) || 0 : 0; };
  // Meta also counts some WhatsApp chats as leads, so the two are never added up: a form campaign counts its forms, any other its chats.
  const isForm = ((c.adsets && c.adsets.data) || []).some((s) => ["LEAD_GENERATION", "QUALITY_LEAD"].includes(s.optimization_goal) && (!s.destination_type || s.destination_type === "ON_AD"));
  const forms = isForm ? act("onsite_conversion.lead_grouped") || act("leadgen_grouped") : 0, chats = isForm ? 0 : act("onsite_conversion.messaging_conversation_started_7d");
  const unit = NO_CENTS.includes(account.currency) ? 1 : 100, results = chats + forms, spend = Number(i.spend) || 0;
  const ended = c.stop_time && new Date(c.stop_time).getTime() < Date.now();
  return {
    id: String(c.id), name: c.name || "", account: account.name || "", currency: account.currency || "INR",
    status: c.effective_status === "ACTIVE" ? (ended ? "Ended" : "Running") : c.effective_status === "WITH_ISSUES" ? "Has a problem" : c.effective_status === "IN_PROCESS" ? "Starting" : "Off",
    start: c.start_time || c.created_time || null, stop: c.stop_time || null, updated: c.updated_time || c.created_time || null,
    daily: c.daily_budget ? Number(c.daily_budget) / unit : null, lifetime: c.lifetime_budget && Number(c.lifetime_budget) ? Number(c.lifetime_budget) / unit : null,
    spend, reach: Number(i.reach) || 0, impressions: Number(i.impressions) || 0, clicks: Number(i.inline_link_clicks) || 0,
    chats, forms, results, cost: results ? spend / results : null,
  };
}
export async function metaCampaigns(sb, fetchFn) {
  const m = await loadMeta(sb);
  if (m.notSetUp || !m.system_token) return { adsKey: false, campaigns: [] };
  const accounts = (await graph(fetchFn, "me/adaccounts", m.system_token, { params: { fields: "id,name,currency", limit: "25" } })).data || [];
  const lists = await Promise.all(accounts.map(async (a) => {
    const out = [];
    let after = "";
    for (let page = 0; page < 5; page++) {
      const r = await graph(fetchFn, a.id + "/campaigns", m.system_token, { params: {
        fields: "id,name,effective_status,created_time,updated_time,start_time,stop_time,daily_budget,lifetime_budget,adsets.limit(25){optimization_goal,destination_type},insights.date_preset(maximum){spend,reach,impressions,inline_link_clicks,actions}",
        limit: "50", ...(after ? { after } : {}),
      } });
      out.push(...(r.data || []).map((c) => campaignRow(c, a)));
      after = r.paging && r.paging.next && r.paging.cursors && r.paging.cursors.after;
      if (!after) break;
    }
    return out;
  }));
  return { adsKey: true, accounts: accounts.length, campaigns: lists.flat() };
}

// Connects the Page: from a System User key (or a Page key), finds the Page and its Instagram account,
// keeps the Page's key, and asks Meta to send its lead forms and messages here.
export async function metaConnect(sb, fetchFn, { token, sheetWebhook, pageId, appSecret, key }) {
  const m = await loadMeta(sb);
  if (m.notSetUp) throw Object.assign(new Error("Run supabase/console-leads-meta.sql in the console's Supabase first."), { user: true });
  const fields = {};
  if (appSecret !== undefined) {
    const s = String(appSecret || "").trim();
    if (s && !/^[0-9a-f]{32}$/i.test(s)) throw Object.assign(new Error("The App secret is 32 letters and numbers (Meta app → App settings → Basic → App secret → Show)."), { user: true });
    fields.app_secret = s || null;
  }
  if (sheetWebhook !== undefined) {
    const u = String(sheetWebhook || "").trim();
    if (u && !/^https:\/\/script\.google(usercontent)?\.com\//.test(u)) throw Object.assign(new Error("The sheet link should start with https://script.google.com/"), { user: true });
    fields.sheet_webhook = u || null;
  }
  if (token) {
    const t = String(token).trim();
    let pages = [], systemKey = false;
    try {
      pages = (await graph(fetchFn, "me/accounts", t, { params: { fields: "id,name,access_token,instagram_business_account{id,username}", limit: "50" } })).data || [];
    } catch (err) {
      if (err.meta === 190) throw Object.assign(new Error("Meta says this key isn't valid or has expired. Make a new one and paste it again."), { user: true });
    }
    systemKey = pages.length > 0;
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
    // The System User key itself is kept too (server only): it can read which ad and campaign a message came from.
    if (systemKey) fields.system_token = t;
  }
  if (Object.keys(fields).length) {
    let { error } = await saveMeta(sb, fields);
    if (error && ["PGRST204", "42703"].includes(error.code) && ("system_token" in fields || "app_secret" in fields)) {
      if ("app_secret" in fields) throw Object.assign(new Error("Run supabase/console-leads-meta.sql again in the console's Supabase (it adds the place for the App secret), then save."), { user: true });
      delete fields.system_token;
      ({ error } = await saveMeta(sb, fields));
    }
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
    lead = await graph(fetchFn, String(v.leadgen_id), m.page_token, { params: { fields: "created_time,field_data,ad_id,ad_name,adset_name,campaign_id,campaign_name,form_id,platform,is_organic" } });
  } catch {
    lead = await graph(fetchFn, String(v.leadgen_id), m.page_token, { params: { fields: "created_time,field_data,form_id" } });
  }
  let formName = "";
  if (lead.form_id || v.form_id) formName = await graph(fetchFn, String(lead.form_id || v.form_id), m.page_token, { params: { fields: "name" } }).then((f) => f.name || "", () => "");
  const adId = String(lead.ad_id || v.ad_id || "");
  // Meta leaves out the ad's names for some leads; then they're looked up from the ad.
  const ad = adId && !(lead.campaign_name && lead.campaign_id) ? await adInfo(fetchFn, m, adId) : null;
  const body = {
    field_data: lead.field_data || [], platform: lead.platform || "", campaign_name: lead.campaign_name || (ad && ad.campaign_name) || "", campaign_id: lead.campaign_id || (ad && ad.campaign_id) || "",
    ad_name: lead.ad_name || (ad && ad.ad_name) || "", ad_id: adId, form_name: formName, lead_id: lead.id || v.leadgen_id,
    created_time: lead.created_time || "", adset_name: lead.adset_name || "", form_id: lead.form_id || v.form_id || "", is_organic: lead.is_organic,
  };
  const f = metaLeadFields(body);
  const r = await metaLeadIn(sb, bot, fetchFn, body, { now });
  await sheetRow(fetchFn, m.sheet_webhook, {
    date: istDate(lead.created_time ? new Date(lead.created_time).getTime() : now), name: f.name || "", phone: f.phone || "", email: f.email || "", city: f.location || "",
    platform: f.source, campaign: f.campaign || "", campaign_id: f.campaign_id || "", ad: f.ad || "", form: f.form || "", answers: f.answers.join("\n"), lead_id: String(body.lead_id), category: f.category,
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
  const ad = referral && referral.ad_id ? await adInfo(fetchFn, m, referral.ad_id) : null;
  const campaign = (ad && ad.campaign_name) || "", adName = (ad && ad.ad_name) || adTitle;
  const category = leadCategory(campaign, adName, adTitle);
  const r = await addLead(sb, { name, phone: phoneInText, note: note + (campaign ? "\nCampaign: " + campaign : ""), source, by: { id: owner.id, name: where }, now, how: "First message on " + where,
    extra: { contact_ref: ref, category, campaign, campaign_id: (ad && ad.campaign_id) || "", ad_id: (referral && /^[0-9]{1,40}$/.test(String(referral.ad_id || "")) && String(referral.ad_id)) || "", ad_name: adName,
      // What Meta sent, as it came: their profile name and the message.
      meta_raw: { platform: ig ? "instagram" : "messenger", created_time: new Date(now).toISOString(), campaign_name: campaign, campaign_id: (ad && ad.campaign_id) || "", ad_name: adName, ad_id: String((referral && referral.ad_id) || ""), headline: adTitle,
        field_data: [["profile_name", name], ["message", text]].filter((x) => x[1]).map(([n, v]) => ({ name: n, values: [v] })) } } });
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
  await sheetRow(fetchFn, m.sheet_webhook, { date: istDate(now), name, phone: phoneInText || "", email: "", city: "", platform: where, campaign, campaign_id: (ad && ad.campaign_id) || "", ad: adName || fromAd, form: "", answers: text, lead_id: ref, category });
  return { added: 1 };
}

// WhatsApp: messages to the business number, straight from Meta (or from Make, in its simple form).
// A message from a click-to-WhatsApp ad carries the ad's id; its ad and campaign names are looked up.
export async function waHook(sb, bot, fetchFn, body, { now = Date.now() } = {}) {
  const m = await loadMeta(sb);
  const meta = m.notSetUp ? {} : m;
  const r = await waLeadIn(sb, bot, fetchFn, body, {
    now, adLookup: (id) => adInfo(fetchFn, meta, id),
    sheet: (row) => sheetRow(fetchFn, meta.sheet_webhook, { date: istDate(now), email: "", city: "", form: "", ...row }),
  });
  if (!m.notSetUp && body && body.object === "whatsapp_business_account") await saveMeta(sb, { wa_last_event_at: new Date(now).toISOString() }).then(() => {}, () => {});
  return r;
}

/* ----- YCloud: WhatsApp messages passed on by YCloud (a WhatsApp partner) ----- */
// Its own secret link, like the others; and YCloud signs each call with the endpoint's secret (YCLOUD_WEBHOOK_SECRET in Vercel).
export const ycSecret = (key) => createHash("sha256").update("tsb-ycloud-leads:" + String(key || "")).digest("hex").slice(0, 40);
export const ycUrl = (key) => "https://www.thestorybuilder.in/api/console-invite?yc=" + ycSecret(key);
export function ycOk(got, key) {
  const a = Buffer.from(String(got || "")), b = Buffer.from(ycSecret(key));
  return !!key && a.length === b.length && timingSafeEqual(a, b);
}
// YCloud-Signature: t=<unix seconds>,s=<hex HMAC-SHA256 of "<t>.<raw body>">, with the secret as it is (whsec_…).
// Calls older or newer than 5 minutes are refused, so an old call can't be replayed.
export function ycloudSignatureOk(raw, header, secret, now = Date.now()) {
  if (!secret || !raw || !raw.length) return false;
  const parts = String(header || "").split(",").map((p) => p.trim().split("="));
  const t = (parts.find((p) => p[0] === "t") || [])[1];
  const sigs = parts.filter((p) => p[0] === "s" && /^[0-9a-f]{64}$/i.test(p[1] || "")).map((p) => Buffer.from(p[1].toLowerCase(), "hex"));
  if (!/^[0-9]{1,12}$/.test(t || "") || !sigs.length || Math.abs(now / 1000 - Number(t)) > 300) return false;
  const want = createHmac("sha256", secret).update(Buffer.concat([Buffer.from(t + "."), Buffer.from(raw)])).digest();
  return sigs.some((s) => s.length === want.length && timingSafeEqual(s, want));
}
const YC_SKIP = ["system", "reaction", "unsupported", "errors"];
// Only a new message from a customer counts: echoes (whatsapp.smb.message.echoes), old chat history (whatsapp.smb.history)
// and status updates (whatsapp.message.updated) are other event types and are left out, and so is a message older than a day.
export function ycloudToMeta(ev, now = Date.now()) {
  const e = ev && typeof ev === "object" ? ev : {};
  if (e.type !== "whatsapp.inbound_message.received" || !e.whatsappInboundMessage) return null;
  const m = e.whatsappInboundMessage, sent = Date.parse(m.sendTime || e.createTime || "");
  if (!m.from || YC_SKIP.includes(m.type) || m.groupId || (sent && now - sent > 24 * HOUR)) return null;
  const msg = { from: String(m.from).replace(/\D/g, ""), id: m.wamid || m.id, type: m.type || "text" };
  for (const k of ["text", "button", "interactive"]) if (m[k]) msg[k] = m[k];
  if (m.referral) msg.referral = m.referral;
  return { object: "whatsapp_business_account", via: "ycloud", entry: [{ id: m.wabaId || "", changes: [{ field: "messages", value: { contacts: [{ wa_id: msg.from, profile: { name: (m.customerProfile && m.customerProfile.name) || "" } }], messages: [msg] } }] }] };
}
export async function ycloudHook(sb, bot, fetchFn, ev, { now = Date.now() } = {}) {
  const body = ycloudToMeta(ev, now);
  if (!body) return { skipped: String((ev && ev.type) || "other").slice(0, 60) };
  return waHook(sb, bot, fetchFn, body, { now });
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
