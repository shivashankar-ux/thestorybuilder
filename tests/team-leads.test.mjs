// Managers and leads: they see every lead, but only as Meta sent it; never the names saved in the console
// and never the owner's numbers. Each person contacts leads from their own WhatsApp.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { teamLead, teamLeads, maskText, hiddenNumbers, BUSINESS_WA } from "../api/_team-leads.js";
import { metaLeadIn, metaRawOf, metaLeadFields } from "../api/_leads.js";

const NOW = Date.UTC(2026, 11, 18, 6, 0);
const PERSONAL = "+919000000001";

function fakeDb(tables) {
  const from = (name) => {
    const f = [];
    let op = null, rows = null, fields = null;
    const api = {
      select: () => api, limit: () => api, order: () => api,
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      in: (k, vs) => { f.push((r) => vs.map(String).includes(String(r[k]))); return api; },
      gte: () => api, is: () => api,
      insert: (r) => { op = "insert"; rows = [].concat(r).map((x, i) => ({ id: x.id || name + "-" + ((tables[name] || []).length + i), created_at: new Date(NOW).toISOString(), ...x })); return api; },
      update: (x) => { op = "update"; fields = x; return api; },
      then: (ok) => {
        const t = (tables[name] = tables[name] || []);
        if (op === "insert") { t.push(...rows); return Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(ok); }
        const found = t.filter((r) => f.every((g) => g(r)));
        if (op === "update") found.forEach((r) => Object.assign(r, fields));
        return Promise.resolve({ data: found.map((r) => ({ ...r })), error: null }).then(ok);
      },
    };
    return api;
  };
  return { from };
}

const metaRaw = {
  lead_id: "1203", created_time: "2026-12-17T06:00:00+0000", campaign_name: "TSB Video Hyd", campaign_id: "555", adset_name: "Hyd 25-45", ad_name: "Reel v2", form_name: "Free shoot form", platform: "ig",
  field_data: [{ name: "full_name", values: ["Chinnaiah K"] }, { name: "phone_number", values: ["+919948049490"] }, { name: "what_do_you_need?", values: ["Call me on 8341928526 or " + PERSONAL] }],
};
const world = () => ({
  profiles: [{ id: "adm", role: "admin" }, { id: "mgr", role: "manager" }],
  console_user_settings: [{ user_id: "adm", whatsapp_number: "+918341928526", personal_number: PERSONAL }],
  console_leads: [
    // From a Meta form; the owner renamed it from their WhatsApp contacts.
    { id: "a", name: "Chinna", business_name: "Interior business", phone: "919948049490", status: "Contacted", source: "Instagram", created_by: "adm", assigned_to: "adm", created_at: "2026-12-17T06:00:00Z",
      last_note: "Sent the website", meta_raw: metaRaw, campaign: "TSB Video Hyd", requirement: "What do you need?: 4 reels" },
    // Imported from the owner's contacts: no Meta data.
    { id: "b", name: "Ibrahim (Gym, Tolichowki)", business_name: null, phone: "918340068752", status: "New", source: "WhatsApp", created_by: "adm", assigned_to: "adm", created_at: "2026-12-16T06:00:00Z", location: "Tolichowki" },
    // The owner's own business number saved as a lead by mistake.
    { id: "c", name: "Me", phone: "918341928526", status: "New", source: "Other", created_by: "adm", assigned_to: "adm", created_at: "2026-12-15T06:00:00Z" },
    // Added by the manager.
    { id: "d", name: "Ravi", business_name: "Ravi Gym", phone: "919876543210", status: "New", source: "Call", created_by: "mgr", assigned_to: "mgr", created_at: "2026-12-14T06:00:00Z" },
  ],
  console_lead_activity: [{ id: "x1", lead_id: "a", type: "Note", what_they_said: "Chinna called back on " + PERSONAL, created_by: "adm", created_by_name: "Shiva", created_at: "2026-12-17T07:00:00Z" }],
});
const ME = { id: "mgr", name: "Heena" };

test("the owner's numbers: the business number and every number an admin saved are hidden, in any format", async () => {
  const hidden = await hiddenNumbers(fakeDb(world()));
  assert.ok(hidden.has("8341928526") && hidden.has("9000000001"));
  assert.equal(maskText("call +91 83419 28526 or 9000000001, or 99480 49490", hidden), "call [hidden] or [hidden], or 99480 49490");
  assert.equal(BUSINESS_WA, "918341928526");
});

test("a manager's lead list: every lead, raw Meta fields only, no saved names and none of the owner's numbers", async () => {
  const t = world();
  const { leads } = await teamLeads(fakeDb(t), { action: "leads_list" }, ME);
  assert.equal(leads.length, t.console_leads.length, "the same leads the owner has");
  const json = JSON.stringify(leads);
  for (const secret of ["Chinna\"", "Interior business", "Ibrahim", "Tolichowki", "8341928526", "9000000001"]) assert.ok(!json.includes(secret), "must not contain " + secret);
  const a = leads.find((l) => l.id === "a");
  assert.equal(a.name, "Chinnaiah K", "the name as it came in the Meta form");
  assert.equal(a.business_name, null);
  assert.equal(a.phone, "919948049490");
  assert.deepEqual([a.meta.lead_id, a.meta.created_time, a.meta.campaign_name, a.meta.adset_name, a.meta.ad_name, a.meta.form_name, a.meta.platform], ["1203", "2026-12-17T06:00:00+0000", "TSB Video Hyd", "Hyd 25-45", "Reel v2", "Free shoot form", "ig"]);
  assert.deepEqual(a.meta.field_data[2], { name: "what_do_you_need?", values: ["Call me on [hidden] or [hidden]"] });
  const b = leads.find((l) => l.id === "b");
  assert.deepEqual([b.name, b.phone, b.source, b.location], [null, "918340068752", "WhatsApp", null], "not from Meta: number, source and date only");
  assert.equal(leads.find((l) => l.id === "c").phone, null, "the owner's number is never a lead's number for a manager");
  const d = leads.find((l) => l.id === "d");
  assert.deepEqual([d.name, d.business_name], ["Ravi", "Ravi Gym"], "a lead the manager added keeps what they typed");
});

test("a manager's timeline has the owner's numbers hidden", async () => {
  const { acts } = await teamLeads(fakeDb(world()), { action: "lead_acts", id: "a" }, ME);
  assert.equal(acts[0].what_they_said, "Chinna called back on [hidden]");
});

test("managers change status and notes on any lead, but who a lead is only on leads they added", async () => {
  const t = world(), db = fakeDb(t);
  const r = await teamLeads(db, { action: "lead_write", op: "update", ids: ["a", "d"], fields: { status: "Interested", name: "Hacked", phone: "911111111111" } }, ME);
  const a = t.console_leads.find((l) => l.id === "a"), d = t.console_leads.find((l) => l.id === "d");
  assert.deepEqual([a.status, a.name, a.phone], ["Interested", "Chinna", "919948049490"]);
  assert.deepEqual([d.status, d.name], ["Interested", "Hacked"]);
  assert.ok(!JSON.stringify(r).includes("Chinna\""), "the answer is the raw view too");
  await assert.rejects(teamLeads(db, { action: "lead_write", op: "update", ids: ["a"], fields: { status: "Hired" } }, ME), /status/);
  const n = await teamLeads(db, { action: "lead_write", op: "act", row: { lead_id: "a", type: "Call", outcome: "Answered", what_they_said: "Wants 4 reels", created_by: "adm" } }, ME);
  assert.equal(t.console_lead_activity.at(-1).created_by, "mgr", "a note is always theirs");
  assert.equal(t.console_lead_activity.at(-1).created_by_name, "Heena");
  assert.equal(n.acts[0].what_they_said, "Wants 4 reels");
  const add = await teamLeads(db, { action: "lead_write", op: "insert", row: { name: "New one", phone: "919000022222", status: "New", assigned_to: "adm" } }, ME);
  assert.equal(t.console_leads.at(-1).assigned_to, "mgr");
  assert.equal(add.leads[0].name, "New one");
});

test("Meta's raw lead is kept on every new form lead, with ad set, form, platform and every answer", async () => {
  const body = { field_data: [{ name: "full_name", values: ["Asha"] }, { name: "phone_number", values: ["+919000011111"] }], platform: "ig", campaign_name: "Dec", campaign_id: "77", adset_name: "Hyd", ad_name: "Reel", form_name: "Form A", lead_id: "999", created_time: "2026-12-17T06:00:00+0000" };
  const raw = metaRawOf(body, metaLeadFields(body), NOW);
  assert.deepEqual([raw.lead_id, raw.adset_name, raw.form_name, raw.platform, raw.campaign_name, raw.field_data.length], ["999", "Hyd", "Form A", "ig", "Dec", 2]);
  const t = { ...world(), console_leads: [], clients: [], console_login_telegram: [] };
  await metaLeadIn(fakeDb(t), null, async () => ({ json: async () => ({}) }), body, { now: NOW });
  assert.equal(t.console_leads[0].meta_raw.adset_name, "Hyd");
  // Make's simple format becomes field_data too.
  assert.deepEqual(metaRawOf({ name: "Ravi", phone: "98765 43210", campaign: "X" }, metaLeadFields({ name: "Ravi", phone: "98765 43210", campaign: "X" }), NOW).field_data, [{ name: "name", values: ["Ravi"] }, { name: "phone", values: ["98765 43210"] }]);
});

/* ----- the console: who can open WhatsApp, and from where ----- */
const page = fs.readFileSync(new URL("../public/db/index.html", import.meta.url), "utf8");
const line = (start) => { const i = page.indexOf(start); return page.slice(i, page.indexOf("\n", i)); };
const grab = (start) => { const i = page.indexOf(start); return page.slice(i, page.indexOf("\n}", i) + 2); };
function consoleWa(role, settings, ua) {
  return new Function("authProfile", "mySet", "navigator", "esc", "crmFirst",
    [line("const CRM_BIZ_WA="), line("const crmMyWa="), line("const crmWaApp="), line("const crmWaBlocked="), line("const CRM_WA_NEED="), grab("function crmWaGo"), line("const crmWaTab="), grab("function crmWaLink"), "return { crmWaLink, crmWaBlocked, crmMyWa, CRM_WA_NEED };"].join("\n"))(
    { id: role, role }, settings, { userAgent: ua, maxTouchPoints: 0 }, (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;"), () => "Asha");
}
const LEAD = { id: "L1", phone: "919948049490" };
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131", ANDROID = "Mozilla/5.0 (Linux; Android 14)", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";

test("the owner taps WhatsApp: the lead's chat opens from the business WhatsApp (WhatsApp Business on Android)", () => {
  const c = consoleWa("admin", {}, ANDROID);
  assert.equal(c.crmMyWa(), "+918341928526");
  const html = c.crmWaLink(LEAD, "crm-ib wa", "WA", "WhatsApp Asha");
  assert.match(html, /intent:\/\/send\/\?phone=919948049490#Intent;scheme=whatsapp;package=com\.whatsapp\.w4b;/);
  assert.ok(!/phone=918341928526/.test(html), "never a chat with the business number itself");
  assert.match(consoleWa("admin", {}, IPHONE).crmWaLink(LEAD, "x", "WA", "x"), /href="https:\/\/wa\.me\/919948049490"/);
});

test("on a computer the owner's WhatsApp opens WhatsApp Web in Chrome, always in the same tab; a manager's opens the WhatsApp app", () => {
  const own = consoleWa("admin", {}, DESKTOP).crmWaLink(LEAD, "x", "WA", "x");
  assert.match(own, /href="https:\/\/web\.whatsapp\.com\/send\?phone=919948049490" target="tsb-whatsapp"/);
  const mgr = consoleWa("manager", { whatsapp_number: "+919811122233" }, DESKTOP).crmWaLink(LEAD, "x", "WA", "x");
  assert.match(mgr, /href="whatsapp:\/\/send\?phone=919948049490"/);
  assert.ok(!/target=/.test(mgr));
});

test("a manager with a saved number opens the lead's chat in their own WhatsApp; without one it's blocked with the message", () => {
  const ok = consoleWa("manager", { whatsapp_number: "+919811122233" }, ANDROID);
  assert.equal(ok.crmMyWa(), "+919811122233");
  assert.match(ok.crmWaLink(LEAD, "x", "WA", "x"), /phone=919948049490#Intent;scheme=whatsapp;package=com\.whatsapp;/);
  const none = consoleWa("manager", {}, ANDROID);
  assert.ok(none.crmWaBlocked());
  const html = none.crmWaLink(LEAD, "x", "WA", "x");
  assert.match(html, /data-a="crmwaneed"/);
  assert.ok(!/href=/.test(html), "no link at all");
  assert.equal(none.CRM_WA_NEED, "Please add your WhatsApp number in Dashboard > Console before contacting leads.");
});

test("Profile: WhatsApp numbers must be in +country format; Indian numbers are tidied", () => {
  const { myE164, MY_E164 } = new Function([line("function myE164"), line("const MY_E164="), "return { myE164, MY_E164 };"].join("\n"))();
  assert.equal(myE164("+91 98765 43210"), "+919876543210");
  assert.equal(myE164("098765 43210"), "+919876543210");
  assert.equal(myE164("9876543210"), "+919876543210");
  assert.ok(MY_E164.test(myE164("+44 20 7946 0958")));
  for (const bad of ["12345", "+0123456789", "abc"]) assert.ok(!MY_E164.test(myE164(bad)), bad);
  const sql = fs.readFileSync(new URL("../supabase/console-team-whatsapp.sql", import.meta.url), "utf8");
  assert.match(sql, /whatsapp_number ~ '\^\\\+\[1-9\]\[0-9\]\{7,14\}\$'/, "the database checks the format too");
  assert.match(sql, /using \(user_id = \(select auth\.uid\(\)\)\)/, "each person only sees and changes their own");
});
