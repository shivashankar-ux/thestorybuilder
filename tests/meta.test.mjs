// Meta → Leads: lead forms and Messenger / Instagram messages, straight from Meta's webhook.
// The database, Meta, Telegram and the Google Sheet are pretend.
import test from "node:test";
import assert from "node:assert/strict";
import { hookOk, hookSecret, metaConnect, metaHook } from "../api/_meta.js";

const NOW = Date.UTC(2026, 11, 17, 6, 0); // 11:30 AM in India

function fakeDb(tables) {
  const from = (name) => {
    const f = [];
    let op = null, rows = null, fields = null;
    const api = {
      select: () => api, limit: () => api,
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      gte: (k, v) => { f.push((r) => String(r[k]) >= String(v)); return api; },
      is: (k, v) => { f.push((r) => (r[k] ?? null) === v); return api; },
      insert: (r) => { op = "insert"; rows = [].concat(r).map((x, i) => ({ id: name + "-" + (tables[name].length + i), created_at: new Date(NOW).toISOString(), ...x })); return api; },
      update: (x) => { op = "update"; fields = x; return api; },
      upsert: (x) => { op = "upsert"; rows = [x]; return api; },
      then: (ok) => {
        const t = (tables[name] = tables[name] || []);
        if (op === "insert") { t.push(...rows); return Promise.resolve({ data: rows, error: null }).then(ok); }
        if (op === "upsert") { const i = t.findIndex((x) => x.id === rows[0].id); if (i >= 0) Object.assign(t[i], rows[0]); else t.push({ ...rows[0] }); return Promise.resolve({ data: null, error: null }).then(ok); }
        const found = t.filter((r) => f.every((g) => g(r)));
        if (op === "update") found.forEach((r) => Object.assign(r, fields));
        return Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok);
      },
    };
    return api;
  };
  return { from };
}
const world = () => ({
  console_meta: [{ id: 1, page_id: "PAGE1", page_name: "The Story Builder", page_token: "PT", ig_id: "IG1", ig_username: "thestorybuilder", sheet_webhook: "https://script.google.com/macros/s/X/exec" }],
  console_leads: [], console_lead_activity: [], clients: [{ id: "c1", name: "Icons", phone: "9000022222" }],
  profiles: [{ id: "adm", role: "admin", name: "Shiva" }], console_login_telegram: [{ user_id: "adm", chat_id: "900" }],
});
// Meta's Graph API, Telegram and the sheet, answering like the real ones.
function fakeNet({ profiles = {} } = {}) {
  const tg = [], sheet = [], graph = [];
  const fetchFn = async (url, opts = {}) => {
    const reply = (j, status = 200) => ({ ok: status < 400, status, json: async () => j });
    if (url.startsWith("https://api.telegram.org/")) { tg.push(JSON.parse(opts.body)); return reply({ ok: true, result: {} }); }
    if (url.startsWith("https://script.google.com/")) { sheet.push(JSON.parse(opts.body)); return reply({ ok: true }); }
    const u = new URL(url), path = u.pathname.replace(/^\/v[\d.]+\//, "");
    graph.push(path);
    if (path === "LEAD1") return reply({ id: "LEAD1", created_time: "2026-12-17T06:00:00+0000", platform: "ig", ad_name: "Reels Dec", campaign_name: "December leads", form_id: "FORM1",
      field_data: [{ name: "full_name", values: ["Asha Rao"] }, { name: "phone_number", values: ["+919000011111"] }, { name: "city", values: ["Kondapur"] }, { name: "what_do_you_need?", values: ["4 reels a month"] }] });
    if (path === "FORM1") return reply({ name: "Free shoot form" });
    if (profiles[path]) return reply(profiles[path]);
    return reply({ error: { message: "Unsupported get request", code: 100 } }, 400);
  };
  return { fetchFn, tg, sheet, graph };
}
const dm = (object, from, text, extra = {}) => ({ object, entry: [{ id: object === "instagram" ? "IG1" : "PAGE1", messaging: [{ sender: { id: from }, recipient: { id: "PAGE1" }, timestamp: NOW, message: { mid: "m" + from, text, ...extra.message }, ...extra.ev }] }] });

test("the webhook link and Meta's check use a secret only this server knows", () => {
  assert.ok(hookOk(hookSecret("KEY"), "KEY"));
  assert.ok(!hookOk("guess", "KEY"));
  assert.ok(!hookOk(hookSecret(""), ""));
});

test("a lead form: fetched from Meta, added to Leads with every answer, a row in the sheet, and Kittu tells the admin", async () => {
  const t = world(), net = fakeNet();
  const r = await metaHook(fakeDb(t), "BOT", net.fetchFn, { object: "page", entry: [{ id: "PAGE1", changes: [{ field: "leadgen", value: { leadgen_id: "LEAD1", form_id: "FORM1", page_id: "PAGE1" } }] }] }, { now: NOW });
  assert.deepEqual(r, { forms: 1, messages: 0 });
  const l = t.console_leads[0];
  assert.equal(l.name, "Asha Rao");
  assert.equal(l.phone, "919000011111");
  assert.equal(l.source, "Instagram");
  assert.equal(l.location, "Kondapur");
  assert.match(l.last_note, /Free shoot form/);
  assert.match(l.last_note, /What do you need\?: 4 reels a month/);
  assert.equal(net.sheet.length, 1);
  assert.deepEqual([net.sheet[0].name, net.sheet[0].phone, net.sheet[0].city, net.sheet[0].campaign, net.sheet[0].form, net.sheet[0].lead_id, net.sheet[0].category], ["Asha Rao", "919000011111", "Kondapur", "December leads", "Free shoot form", "LEAD1", "Sales"]);
  assert.equal(l.category, "Sales");
  assert.equal(l.campaign, "December leads");
  assert.equal(l.form_name, "Free shoot form");
  assert.match(net.tg[0].text, /New Instagram lead: Asha Rao/);
  assert.ok(t.console_meta[0].last_event_at);
});

test("someone messages from an ad on Instagram: a lead without a phone, known by their Instagram id; later messages go on the timeline", async () => {
  const t = world(), net = fakeNet({ profiles: { IGU1: { name: "Ravi Kumar", username: "ravi.fit" } } }), db = fakeDb(t);
  await metaHook(db, "BOT", net.fetchFn, dm("instagram", "IGU1", "Hi, how much for reels?", { message: { referral: { source: "ADS", ad_id: "AD9", ads_context_data: { ad_title: "Reels that sell" } } } }), { now: NOW });
  const l = t.console_leads[0];
  assert.equal(l.contact_ref, "ig:IGU1");
  assert.equal(l.phone, null);
  assert.equal(l.name, "Ravi Kumar");
  assert.equal(l.source, "Instagram");
  assert.match(l.last_note, /From your ad “Reels that sell”/);
  assert.match(net.tg[0].text, /New Instagram DM lead: Ravi Kumar/);
  assert.equal(net.tg[0].reply_markup.inline_keyboard[0][0].url, "https://business.facebook.com/latest/inbox/all");
  assert.equal(net.sheet[0].platform, "Instagram DM");
  // They write again with their number: it's saved on the lead, and no second lead is made.
  await metaHook(db, "BOT", net.fetchFn, dm("instagram", "IGU1", "My number is 98765 43210"), { now: NOW + 1000 });
  assert.equal(t.console_leads.length, 1);
  assert.equal(t.console_leads[0].phone, "919876543210");
  assert.ok(t.console_lead_activity.some((a) => /My number is/.test(a.what_they_said)));
});

test("the Page's own replies, and messages from senders Meta doesn't know, never make leads", async () => {
  const t = world(), net = fakeNet(), db = fakeDb(t);
  await metaHook(db, "BOT", net.fetchFn, dm("page", "PAGE1", "Thanks for writing!"), { now: NOW });
  await metaHook(db, "BOT", net.fetchFn, dm("page", "PSID9", "hello", { message: { is_echo: true } }), { now: NOW });
  await metaHook(db, "BOT", net.fetchFn, dm("page", "FAKE1", "spam"), { now: NOW });
  assert.equal(t.console_leads.length, 0);
  assert.equal(net.tg.length, 0);
});

test("nothing happens before Meta is connected", async () => {
  const t = world();
  t.console_meta = [];
  assert.deepEqual(await metaHook(fakeDb(t), "BOT", fakeNet().fetchFn, dm("page", "X", "hi"), { now: NOW }), { skipped: "not connected" });
});

test("connecting: the key finds the Page and its Instagram, and the app is subscribed to leads and messages", async () => {
  const t = world();
  t.console_meta = [];
  const calls = [];
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url), path = u.pathname.replace(/^\/v[\d.]+\//, "");
    calls.push([opts.method || "GET", path, opts.body || u.search]);
    if (path === "me/accounts") return { json: async () => ({ data: [{ id: "PAGE1", name: "The Story Builder", access_token: "PT", instagram_business_account: { id: "IG1", username: "thestorybuilder" } }] }) };
    if (path === "PAGE1/subscribed_apps") return { json: async () => ({ success: true }) };
    return { json: async () => ({ error: { message: "no", code: 100 } }) };
  };
  const st = await metaConnect(fakeDb(t), fetchFn, { token: "SYSTEM", key: "KEY" });
  assert.equal(st.connected, true);
  assert.equal(st.page, "The Story Builder");
  assert.equal(st.instagram, "thestorybuilder");
  assert.equal(st.verifyToken, hookSecret("KEY"));
  assert.ok(!("page_token" in st), "the Page key is never sent back to the browser");
  const sub = calls.find((c) => c[1] === "PAGE1/subscribed_apps");
  assert.equal(sub[0], "POST");
  assert.match(sub[2], /subscribed_fields=leadgen%2Cmessages/);
  assert.equal(t.console_meta[0].page_token, "PT");
  assert.equal(t.console_meta[0].system_token, "SYSTEM", "the System User key is kept on the server for ad lookups");
  await assert.rejects(metaConnect(fakeDb(t), fetchFn, { sheetWebhook: "https://evil.example.com/x", key: "KEY" }), /script\.google\.com/);
});

/* ----- campaigns, email-only leads, WhatsApp ads and Meta's signature ----- */
const { signatureOk, waHook, adInfo, metaStatus } = await import("../api/_meta.js");
const { createHmac } = await import("node:crypto");
const { waSecret } = await import("../api/_leads.js");

// Meta's Graph API that knows one ad (7007, in campaign 555 "Diwali Gyms") and only answers the System User key.
function adNet() {
  const net = fakeNet(), inner = net.fetchFn;
  net.fetchFn = async (url, opts = {}) => {
    if (!url.startsWith("https://graph.facebook.com/")) return inner(url, opts);
    const u = new URL(url), path = u.pathname.replace(/^\/v[\d.]+\//, ""), tok = u.searchParams.get("access_token");
    const reply = (j, status = 200) => ({ ok: status < 400, status, json: async () => j });
    if (path === "7007") { net.graph.push(path + "@" + tok); return tok === "SYS" ? reply({ id: "AD7", name: "Gym reel v2", campaign: { id: "555", name: "Diwali Gyms" } }) : reply({ error: { message: "ads_read needed", code: 200 } }, 400); }
    return inner(url, opts);
  };
  return net;
}
const waMsg = (from, text, referral) => ({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: {
  messaging_product: "whatsapp", contacts: [{ wa_id: from, profile: { name: "Kiran" } }], messages: [{ from, id: "wamid.1", type: "text", text: { body: text }, ...(referral ? { referral } : {}) }] } }] }] });

test("Meta's signature: the real body with the App secret passes; a changed body or a wrong secret doesn't", () => {
  const body = { object: "page", entry: [{ id: "1", changes: [{ field: "leadgen", value: { leadgen_id: "9", note: "https://x.y/z café" } }] }] };
  // Meta writes JSON with \/ and \u escapes.
  const metaText = JSON.stringify(body).replace(/\//g, "\\/").replace(/[\u007f-￿]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
  const sig = "sha256=" + createHmac("sha256", "s3cret").update(metaText).digest("hex");
  assert.ok(signatureOk(Buffer.from(metaText), body, sig, "s3cret"), "raw body");
  assert.ok(signatureOk(null, body, sig, "s3cret"), "parsed body, written back the way Meta writes it");
  assert.ok(!signatureOk(null, { ...body, object: "instagram" }, sig, "s3cret"));
  assert.ok(!signatureOk(Buffer.from(metaText), body, sig, "other"));
  assert.ok(!signatureOk(Buffer.from(metaText), body, "", "s3cret"));
});

test("a lead form without a phone is kept by its email, with the campaign looked up from the ad; the same email again isn't a second lead", async () => {
  const t = world(), net = adNet(), db = fakeDb(t);
  t.console_meta[0].system_token = "SYS";
  const fetchFn = net.fetchFn;
  const lead = (id) => ({ object: "page", entry: [{ id: "PAGE1", changes: [{ field: "leadgen", value: { leadgen_id: id, form_id: "FORM1" } }] }] });
  const f2 = async (url, opts) => url.includes("/LEAD2?") ? { ok: true, json: async () => ({ id: "LEAD2", platform: "fb", ad_id: "7007", form_id: "FORM1", field_data: [{ name: "full_name", values: ["Meena"] }, { name: "email", values: ["Meena@Example.com"] }] }) } : fetchFn(url, opts);
  await metaHook(db, "BOT", f2, lead("LEAD2"), { now: NOW });
  assert.equal(t.console_leads.length, 1);
  const l = t.console_leads[0];
  assert.equal(l.phone, null);
  assert.equal(l.email, "meena@example.com");
  assert.equal(l.campaign, "Diwali Gyms");
  assert.equal(l.campaign_id, "555");
  assert.equal(l.ad_id, "7007");
  assert.equal(net.sheet[0].campaign, "Diwali Gyms");
  assert.equal(net.sheet[0].campaign_id, "555");
  await metaHook(db, "BOT", f2, lead("LEAD2"), { now: NOW + 1000 });
  assert.equal(t.console_leads.length, 1, "no duplicate for the same email");
  assert.ok(t.console_lead_activity.some((a) => /form again/.test(a.what_they_said)));
});

test("WhatsApp from a click-to-WhatsApp ad: the ad id is looked up for the ad and campaign, saved on the lead and sent to the sheet", async () => {
  const t = world(), net = adNet(), db = fakeDb(t);
  t.console_meta[0].system_token = "SYS";
  const fetchFn = net.fetchFn;
  const r = await waHook(db, "BOT", fetchFn, waMsg("919811122233", "Price for gym reels?", { source_type: "ad", source_id: "7007", headline: "Reels for gyms", source_url: "https://fb.me/x" }), { now: NOW });
  assert.equal(r.added, 1);
  const l = t.console_leads[0];
  assert.deepEqual([l.phone, l.source, l.campaign, l.campaign_id, l.ad_id, l.ad_name], ["919811122233", "WhatsApp", "Diwali Gyms", "555", "7007", "Gym reel v2"]);
  assert.match(l.last_note, /From your ad “Reels for gyms” \(campaign “Diwali Gyms”\)/);
  assert.equal(net.sheet.length, 1);
  assert.deepEqual([net.sheet[0].platform, net.sheet[0].campaign, net.sheet[0].campaign_id, net.sheet[0].lead_id], ["WhatsApp", "Diwali Gyms", "555", "wa:919811122233"]);
  assert.match(net.tg[0].text, /🎯 From your ad/);
  assert.ok(t.console_meta[0].wa_last_event_at);
});

test("WhatsApp ad lookup fails (no ads_read): the lead is still saved, with the ad's headline", async () => {
  const t = world(), net = adNet(), db = fakeDb(t); // no System User key, and the Page key can't read ads
  const r = await waHook(db, "BOT", net.fetchFn, waMsg("919800000001", "hi", { source_type: "ad", source_id: "7007", headline: "We're hiring editors" }), { now: NOW });
  assert.equal(r.added, 1);
  const l = t.console_leads[0];
  assert.equal(l.ad_name, "We're hiring editors");
  assert.equal(l.ad_id, "7007");
  assert.ok(!l.campaign);
  assert.equal(l.category, "Hiring");
});

test("Messenger from an ad: the campaign comes from referral.ad_id", async () => {
  const t = world(), net = adNet(), db = fakeDb(t);
  t.console_meta[0].system_token = "SYS";
  const fetchFn = async (url, opts) => url.includes("/PSID5?") ? { ok: true, json: async () => ({ name: "Arun" }) } : net.fetchFn(url, opts);
  await metaHook(db, "BOT", fetchFn, dm("page", "PSID5", "Interested", { message: { referral: { source: "ADS", ad_id: "7007", ads_context_data: { ad_title: "Reels" } } } }), { now: NOW });
  const l = t.console_leads[0];
  assert.deepEqual([l.contact_ref, l.campaign, l.campaign_id, l.ad_name], ["fb:PSID5", "Diwali Gyms", "555", "Gym reel v2"]);
  assert.equal(net.sheet[0].campaign, "Diwali Gyms");
});

test("the WhatsApp webhook's Callback URL and Verify token are shown to admins; keys never are", async () => {
  const t = world();
  Object.assign(t.console_meta[0], { system_token: "SYS", app_secret: "a".repeat(32) });
  const st = await metaStatus(fakeDb(t), "KEY");
  assert.match(st.waCallbackUrl, /console-invite\?wa=/);
  assert.equal(st.waVerifyToken, waSecret("KEY"));
  assert.equal(st.adsKey, true);
  assert.equal(st.appSecret, true);
  assert.ok(!JSON.stringify(st).includes("SYS") && !JSON.stringify(st).includes("a".repeat(32)));
});

/* ----- YCloud ----- */
const { ycloudSignatureOk, ycloudHook, ycloudToMeta, ycOk, ycSecret } = await import("../api/_meta.js");
const ycEvent = (o = {}, m = {}) => ({ id: "evt_1", type: "whatsapp.inbound_message.received", apiVersion: "v2", createTime: new Date(NOW).toISOString(), ...o,
  whatsappInboundMessage: { id: "msg1", wamid: "wamid.A", wabaId: "WABA", from: "+919822211100", to: "+918341928526", sendTime: new Date(NOW - 5000).toISOString(), type: "text", customerProfile: { name: "Sunil" }, text: { body: "Rates for reels?" }, ...m } });

test("YCloud's signature: t.<raw body> signed with the endpoint secret; a changed body, wrong secret or old timestamp is refused", () => {
  const raw = Buffer.from(JSON.stringify(ycEvent())), t = Math.floor(NOW / 1000);
  const sig = (secret, ts = t, body = raw) => "t=" + ts + ",s=" + createHmac("sha256", secret).update(ts + "." + body).digest("hex");
  assert.ok(ycloudSignatureOk(raw, sig("whsec_abc"), "whsec_abc", NOW));
  assert.ok(ycloudSignatureOk(raw, sig("whsec_abc") + ",s=" + "0".repeat(64), "whsec_abc", NOW), "several s= values");
  assert.ok(!ycloudSignatureOk(Buffer.from(raw.toString().replace("Sunil", "Sunny")), sig("whsec_abc"), "whsec_abc", NOW));
  assert.ok(!ycloudSignatureOk(raw, sig("whsec_other"), "whsec_abc", NOW));
  assert.ok(!ycloudSignatureOk(raw, sig("whsec_abc", t - 600), "whsec_abc", NOW), "older than 5 minutes");
  assert.ok(!ycloudSignatureOk(raw, "", "whsec_abc", NOW));
  assert.ok(!ycloudSignatureOk(raw, sig("whsec_abc"), "", NOW));
  assert.ok(ycOk(ycSecret("KEY"), "KEY") && !ycOk(waSecret("KEY"), "KEY"), "its own link, not the WhatsApp one");
});

test("YCloud: a message from a click-to-WhatsApp ad becomes a lead with the ad's campaign, a sheet row and a Kittu message; a resend is not a second lead", async () => {
  const t = world(), net = adNet(), db = fakeDb(t);
  t.console_meta[0].system_token = "SYS";
  const ev = ycEvent({}, { referral: { source_type: "ad", source_id: "7007", headline: "Reels for gyms", source_url: "https://fb.me/x" } });
  assert.equal((await ycloudHook(db, "BOT", net.fetchFn, ev, { now: NOW })).added, 1);
  const l = t.console_leads[0];
  assert.deepEqual([l.name, l.phone, l.source, l.campaign, l.campaign_id, l.ad_id], ["Sunil", "919822211100", "WhatsApp", "Diwali Gyms", "555", "7007"]);
  assert.match(l.last_note, /Rates for reels\?/);
  assert.equal(net.sheet[0].campaign, "Diwali Gyms");
  assert.match(net.tg[0].text, /New WhatsApp lead/);
  await ycloudHook(db, "BOT", net.fetchFn, ev, { now: NOW + 1000 });
  assert.equal(t.console_leads.length, 1, "no duplicate lead");
});

test("YCloud: echoes, old chat history, status updates, reactions and old messages are ignored", async () => {
  const t = world(), net = adNet(), db = fakeDb(t);
  for (const ev of [
    { type: "whatsapp.smb.message.echoes", whatsappMessage: { from: "+918341928526", to: "+919822211100", text: { body: "Hi from us" } } },
    { type: "whatsapp.smb.history", whatsappInboundMessage: ycEvent().whatsappInboundMessage },
    { type: "whatsapp.message.updated", whatsappMessage: { status: "read" } },
    ycEvent({}, { type: "reaction", text: undefined }),
    ycEvent({}, { sendTime: new Date(NOW - 3 * 24 * 36e5).toISOString() }),
  ]) await ycloudHook(db, "BOT", net.fetchFn, ev, { now: NOW });
  assert.equal(t.console_leads.length, 0);
  assert.equal(net.tg.length, 0);
  assert.equal(ycloudToMeta({ type: "whatsapp.inbound_message.received" }), null);
});

test("the YCloud URL is shown in the Connect WhatsApp box", async () => {
  const st = await metaStatus(fakeDb(world()), "KEY");
  assert.match(st.ycloudUrl, /console-invite\?yc=/);
  assert.equal(typeof st.ycloudSecretSet, "boolean");
});

// ---- the campaigns run in Meta, for Leads → Campaigns ----
const { metaCampaigns } = await import("../api/_meta.js");
test("campaigns come from Meta with what they cost and brought, page by page", async () => {
  const t = world();
  t.console_meta[0].system_token = "SYS";
  const asked = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    asked.push(u);
    const j = u.pathname.endsWith("/me/adaccounts") ? { data: [{ id: "act_1", name: "AdACC", currency: "INR" }] }
      : !u.searchParams.get("after") ? { data: [{ id: "11", name: "Relaunch", effective_status: "ACTIVE", start_time: "2026-12-16T07:00:00+0000", stop_time: "2099-12-18T08:30:00+0000", updated_time: "2026-12-17T07:00:00+0000", daily_budget: "25000",
        insights: { data: [{ spend: "507.34", reach: "3000", impressions: "4000", inline_link_clicks: "90", actions: [{ action_type: "link_click", value: "90" }, { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "34" }, { action_type: "onsite_conversion.lead_grouped", value: "14" }] }] } }], paging: { next: "x", cursors: { after: "A" } } }
      : { data: [{ id: "12", name: "Forms", effective_status: "PAUSED", created_time: "2026-12-01T07:00:00+0000", adsets: { data: [{ optimization_goal: "LEAD_GENERATION", destination_type: "ON_AD" }] }, insights: { data: [{ spend: "100", actions: [{ action_type: "onsite_conversion.lead_grouped", value: "4" }, { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "1" }] }] } }] };
    return { ok: true, status: 200, json: async () => j };
  };
  const r = await metaCampaigns(fakeDb(t), fetchFn);
  assert.equal(r.campaigns.length, 2);
  const [a, b] = r.campaigns;
  assert.deepEqual([a.id, a.status, a.daily, a.spend, a.chats, a.forms, a.results], ["11", "Running", 250, 507.34, 34, 0, 34]);
  assert.equal(a.cost.toFixed(2), "14.92");
  assert.deepEqual([b.status, b.forms, b.chats, b.results, b.cost, b.start], ["Off", 4, 0, 4, 25, "2026-12-01T07:00:00+0000"]);
  assert.ok(!JSON.stringify(r).includes("SYS"), "the key never leaves the server");
});
test("without an ads key the Campaigns tab is told so, and Meta isn't asked", async () => {
  const r = await metaCampaigns(fakeDb(world()), async () => { throw new Error("should not be called"); });
  assert.deepEqual(r, { adsKey: false, campaigns: [] });
});

// ---- the Google Sheet backup: the server part and the sheet's own script, run against a pretend sheet ----
const { backupLeads } = await import("../api/_meta.js");
const fsMod = await import("node:fs");
const vm = await import("node:vm");
function pretendSheet() {
  const tabs = {}, props = {};
  const show = (v) => (v == null ? "" : String(v).replace(/^'/, ""));
  const tab = (name) => {
    const g = [];
    const sh = {
      g, getName: () => name, setName: () => {}, getLastRow: () => g.length, getMaxRows: () => 1000, getMaxColumns: () => 26, setFrozenRows: () => {}, appendRow: (r) => g.push(r.map(show)),
      getRange: (r, c, h = 1, w = 1) => {
        const read = () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (g[r - 1 + i] || [])[c - 1 + j] ?? ""));
        const me = { getValues: read, getDisplayValues: read, getValue: () => read()[0][0], setFontWeight: () => me, setBackground: () => me, setValue: (v) => { g[r - 1][c - 1] = show(v); return me; },
          setValues: (v) => { assert.equal(v.length, h); v.forEach((row, i) => { assert.equal(row.length, w); g[r - 1 + i] = g[r - 1 + i] || []; row.forEach((x, j) => { g[r - 1 + i][c - 1 + j] = show(x); }); }); return me; } };
        return me;
      },
    };
    return sh;
  };
  const ss = { getSheetByName: (n) => tabs[n] || null, insertSheet: (n) => (tabs[n] = tab(n)), getSheets: () => Object.values(tabs) };
  const ctx = { SpreadsheetApp: { openById: () => ss }, LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: (t) => ({ setMimeType: () => t }) } };
  vm.createContext(ctx);
  vm.runInContext(fsMod.readFileSync(new URL("../scripts/meta-leads-sheet-apps-script.gs", import.meta.url), "utf8"), ctx);
  ss.insertSheet("All leads");
  return { tabs, post: (o) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(o) } })), fetchFn: async (u, o) => ({ ok: true, json: async () => JSON.parse(ctx.doPost({ postData: { contents: o.body } })) }) };
}
test("the backup keeps every lead once, updates its status in place and never deletes a row", async () => {
  const t = world(), s = pretendSheet(), at = new Date(NOW).toISOString();
  // A lead form lead is already in the sheet from the moment it arrived.
  s.post({ date: "17 Dec", name: "Asha", phone: "919000011111", campaign: "Relaunch", campaign_id: "11", lead_id: "FB1", category: "Sales" });
  t.console_leads = [
    { id: "a", name: "Asha", phone: "919000011111", status: "New", campaign: "Relaunch", campaign_id: "11", source: "Facebook", created_at: at, next_follow_up_at: at },
    { id: "b", name: "Bala", business_name: "Bala Gym", phone: "919000022222", status: "New", campaign: "Relaunch", source: "WhatsApp", last_note: "=HYPERLINK(1)", created_at: at },
  ];
  assert.deepEqual(await backupLeads(fakeDb(t), s.fetchFn), { backup: true, leads: 2 });
  const rows = (n) => s.tabs[n].g.slice(1);
  assert.deepEqual(rows("Relaunch").map((r) => r[1]), ["Asha", "Bala - Bala Gym"], "the form lead isn't written twice");
  assert.equal(rows("All leads").length, 2);
  t.console_leads[1].status = "Contacted";
  await backupLeads(fakeDb(t), s.fetchFn);
  const head = s.tabs["Console backup"].g[0], col = (r, h) => r[head.indexOf(h)];
  assert.deepEqual(rows("Console backup").map((r) => [col(r, "Name"), col(r, "Phone"), col(r, "Status"), col(r, "In console")]), [["Asha", "+919000011111", "New", "Yes"], ["Bala", "+919000022222", "Contacted", "Yes"]]);
  assert.equal(rows("Relaunch").length, 2);
  t.console_leads.shift();
  await backupLeads(fakeDb(t), s.fetchFn);
  assert.deepEqual(rows("Console backup").map((r) => col(r, "In console")), ["Deleted", "Yes"], "a lead deleted in the console stays in the backup");
});
test("a sheet that doesn't answer properly is reported, and clears once it works", async () => {
  const t = world();
  t.console_leads = [{ id: "a", name: "Asha", phone: "919000011111", status: "New", created_at: new Date(NOW).toISOString() }];
  assert.equal((await backupLeads(fakeDb(t), async () => ({ ok: true, json: async () => ({ ok: true, duplicate: true }) }))).backup, false, "the old script doesn't count as a backup");
  assert.match(t.console_meta[0].last_error, /Google Sheet backup/);
  assert.equal((await backupLeads(fakeDb(t), pretendSheet().fetchFn)).backup, true);
  assert.equal(t.console_meta[0].last_error, null);
});
