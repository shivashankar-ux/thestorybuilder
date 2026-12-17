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
  await assert.rejects(metaConnect(fakeDb(t), fetchFn, { sheetWebhook: "https://evil.example.com/x", key: "KEY" }), /script\.google\.com/);
});
