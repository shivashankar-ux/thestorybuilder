import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { leadBuckets, leadDigest, leadTelegram } = await import("../api/_leads.js");

// The console's own lead helpers, taken from the page so the test checks the real code.
const page = fs.readFileSync(new URL("../public/db/index.html", import.meta.url), "utf8");
const grab = (start) => { const i = page.indexOf(start); return page.slice(i, page.indexOf("\n}", i) + 2); };
const line = (start) => { const i = page.indexOf(start); return page.slice(i, page.indexOf("\n", i)); };
const { crmPhone, crmWa } = new Function(
  [line("const CRM_TPL="), page.slice(page.indexOf("const CRM_TPL="), page.indexOf("const CRM_FU=")), grab("function crmPhone"), line("const crmFirst="), grab("function crmWa"), "return { crmPhone, crmWa };"].slice(1).join("\n"),
)();

const H = 36e5, DAY = 24 * H;
const NOW = Date.UTC(2026, 11, 16, 6, 0); // 11:30 AM in India
const lead = (o) => ({ id: o.id || "x", name: "Ravi", business_name: "Ravi Gym", phone: "919876543210", status: "Contacted", created_at: new Date(NOW - 20 * DAY).toISOString(), last_contacted_at: new Date(NOW - DAY).toISOString(), ...o });

test("phone numbers are cleaned the same way every time", () => {
  assert.equal(crmPhone("98765 43210"), "919876543210");
  assert.equal(crmPhone("+91 98765-43210"), "919876543210");
  assert.equal(crmPhone("(098765) 43210"), "919876543210");
  assert.equal(crmPhone("00919876543210"), "919876543210");
  assert.equal(crmPhone("+1 415 555 0100"), "14155550100");
});

test("WhatsApp opens the chat with that lead, message ready", () => {
  const url = crmWa({ name: "Ravi Kumar", phone: crmPhone("98765 43210") }, "no_answer");
  assert.ok(url.startsWith("https://wa.me/919876543210?text="));
  assert.equal(decodeURIComponent(url.split("text=")[1]), "Hi Ravi, I tried calling you. Please let me know a good time to talk.");
});

test("the 9 AM email sorts leads into overdue, due today, overdue 2+ days and quiet for 7 days", () => {
  const b = leadBuckets([
    lead({ id: "late3", next_follow_up_at: new Date(NOW - 3 * DAY).toISOString() }),
    lead({ id: "late1h", next_follow_up_at: new Date(NOW - H).toISOString() }),
    lead({ id: "today", next_follow_up_at: new Date(NOW + 4 * H).toISOString() }),
    lead({ id: "tomorrow", next_follow_up_at: new Date(NOW + DAY).toISOString() }),
    lead({ id: "quiet", next_follow_up_at: new Date(NOW + 2 * DAY).toISOString(), last_contacted_at: new Date(NOW - 9 * DAY).toISOString() }),
    lead({ id: "won", status: "Won", next_follow_up_at: new Date(NOW - 5 * DAY).toISOString() }),
  ], NOW);
  assert.deepEqual(b.overdue.map((l) => l.id), ["late3", "late1h"]);
  assert.deepEqual(b.dueToday.map((l) => l.id), ["today"]);
  assert.deepEqual(b.late.map((l) => l.id), ["late3"]);
  assert.deepEqual(b.stale.map((l) => l.id), ["quiet"]);
});

test("each person gets only their leads; the admin gets everyone's; Won leads are never sent", async () => {
  const leads = [
    lead({ id: "a", name: "Asha", assigned_to: "mgr", next_follow_up_at: new Date(NOW - H).toISOString(), last_note: "Call after lunch" }),
    lead({ id: "b", name: "Bala", assigned_to: "adm", next_follow_up_at: new Date(NOW + H).toISOString() }),
  ];
  const sb = { from: (t) => ({ select: () => ({ in: async () => (t === "console_leads" ? { data: leads } : { data: [{ id: "adm", role: "admin", email: "a@x", name: "Shiva" }, { id: "mgr", role: "manager", email: "m@x", name: "Heena" }] }) }) }) };
  const mails = [];
  const r = await leadDigest(sb, { now: NOW, sendMail: async (to, subject, html) => { mails.push({ to, subject, html }); return true; } });
  assert.deepEqual(r, { sent: 2 });
  const heena = mails.find((m) => m.to === "m@x"), shiva = mails.find((m) => m.to === "a@x");
  assert.match(heena.subject, /0 due, 1 overdue/);
  assert.match(heena.html, /Asha/);
  assert.match(heena.html, /Last time: Call after lunch/);
  assert.match(heena.html, /tel:\+919876543210/);
  assert.doesNotMatch(heena.html, /Bala/, "a manager never sees someone else's lead");
  assert.match(shiva.html, /Asha/);
  assert.match(shiva.html, /Bala/);
  assert.match(shiva.html, /Heena/, "the admin sees whose lead it is");
});

test("the lead email skips cleanly when Leads isn't set up yet", async () => {
  const sb = { from: () => ({ select: () => ({ in: async () => ({ error: { code: "42P01" } }) }) }) };
  assert.deepEqual(await leadDigest(sb, { now: NOW, sendMail: async () => true }), { sent: 0, reason: "leads not set up" });
});

// A pretend database and Telegram for Kittu's lead reminders.
function kittuWorld(leads) {
  const tables = {
    console_leads: { data: leads },
    console_login_telegram: { data: [{ user_id: "adm", chat_id: "100" }, { user_id: "emp", chat_id: "200" }] },
    profiles: { data: [{ id: "adm", role: "admin", name: "Shiva" }, { id: "emp", role: "employee", name: "Heena" }] },
  };
  const q = (t) => { const r = Promise.resolve(tables[t]); r.in = async () => tables[t]; return r; };
  const sb = { from: (t) => ({ select: () => q(t) }) };
  const sent = [];
  const fetchFn = async (url, o) => { sent.push(JSON.parse(o.body)); return { json: async () => ({ ok: true, result: {} }) }; };
  return { sb, sent, fetchFn };
}
// A lead from a Meta form: managers see the name as Meta sent it.
const fromMeta = (n) => ({ meta_raw: { platform: "fb", field_data: [{ name: "full_name", values: [n] }] } });
const IST = (h, m = 0) => Date.UTC(2026, 11, 16, h, m) - 330 * 60000; // that time on the clock in India

test("Kittu sends a lead on Telegram in the hour its follow-up comes, with the note, to the person it's assigned to", async () => {
  const now = IST(15, 0) + 20000;
  const w = kittuWorld([
    lead({ ...fromMeta("Asha R"), id: "due", name: "Asha", assigned_to: "emp", priority: "Warm", next_follow_up_at: new Date(IST(14, 30)).toISOString(), last_note: "Wants a quote for 4 reels", follow_up_reason: "Send the proposal" }),
    lead({ id: "later", name: "Bala", assigned_to: "emp", priority: "Warm", next_follow_up_at: new Date(IST(15, 30)).toISOString() }),
    lead({ id: "won", name: "Chitra", assigned_to: "emp", status: "Won", next_follow_up_at: new Date(IST(14, 30)).toISOString() }),
  ]);
  const r = await leadTelegram(w.sb, "T", w.fetchFn, { now, full: false });
  assert.deepEqual(r, { sent: 1 });
  const m = w.sent[0];
  assert.equal(m.chat_id, "200");
  assert.match(m.text, /🟡 <b>Follow up: Asha R<\/b>/, "a manager sees the name Meta sent, not the one saved in the console");
  assert.doesNotMatch(m.text, /Ravi Gym/);
  assert.match(m.text, /Last time: Wants a quote for 4 reels/);
  assert.match(m.text, /Why: Send the proposal/);
  assert.match(m.text, /\+919876543210/);
  assert.ok(m.reply_markup.inline_keyboard[0][0].url.startsWith("https://wa.me/919876543210?text="));
});

test("a lead that needs attention (Hot, overdue or quiet for 7 days) comes flagged red", async () => {
  const now = IST(15, 0) + 20000;
  const w = kittuWorld([lead({ name: "Asha", assigned_to: "emp", priority: "Hot", next_follow_up_at: new Date(IST(14, 10)).toISOString() })]);
  await leadTelegram(w.sb, "T", w.fetchFn, { now });
  assert.match(w.sent[0].text, /^🔴/);
  assert.match(w.sent[0].text, /Needs attention/);
});

test("10 AM: each person gets their list, the admin gets everyone's; overdue leads keep coming until Won or Lost", async () => {
  const now = IST(10, 0) + 20000;
  const w = kittuWorld([
    lead({ ...fromMeta("Asha R"), name: "Asha", assigned_to: "emp", next_follow_up_at: new Date(now - 3 * DAY).toISOString(), last_note: "Call after Diwali" }),
    lead({ name: "Bala", assigned_to: "adm", next_follow_up_at: new Date(now + 3 * H).toISOString() }),
    lead({ name: "Lost one", assigned_to: "emp", status: "Lost", next_follow_up_at: new Date(now - DAY).toISOString() }),
  ]);
  await leadTelegram(w.sb, "T", w.fetchFn, { now, full: true });
  const heena = w.sent.find((m) => m.chat_id === "200").text, shiva = w.sent.find((m) => m.chat_id === "100").text;
  assert.match(heena, /🔴 Overdue \(1\)/);
  assert.match(heena, /🔴 <b>Asha R<\/b>/);
  assert.match(heena, /3 days overdue/);
  assert.match(heena, /Call after Diwali/);
  assert.doesNotMatch(heena, /Bala|Lost one/);
  assert.match(shiva, /Asha · Ravi Gym<\/b> · Heena/, "the admin sees whose lead it is");
  assert.match(shiva, /Due today \(1\)/);
});

test("7 PM: overdue leads nobody contacted today are sent again; ones contacted today are not", async () => {
  const now = IST(19, 0) + 20000;
  const w = kittuWorld([
    lead({ ...fromMeta("Asha"), name: "Asha", assigned_to: "emp", next_follow_up_at: new Date(now - 5 * H).toISOString() }),
    lead({ ...fromMeta("Bala"), name: "Bala", assigned_to: "emp", next_follow_up_at: new Date(now - 5 * H).toISOString(), last_contacted_at: new Date(now - H).toISOString() }),
  ]);
  await leadTelegram(w.sb, "T", w.fetchFn, { now, full: true });
  const heena = w.sent.find((m) => m.chat_id === "200").text;
  assert.match(heena, /Still pending today \(1\)/);
  assert.match(heena, /Asha/);
  assert.doesNotMatch(heena, /Bala/);
});

test("contacts shared from the phone (.vcf), Google Contacts (.csv) or pasted numbers all import cleanly", () => {
  const crmParseContacts = new Function([grab("function crmPhone"), grab("function crmParseContacts"), "return crmParseContacts"].join("\n"))();
  assert.deepEqual(crmParseContacts("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ravi Gym\r\nitem1.TEL;type=CELL:+91 98765 43210\r\nEND:VCARD\r\nBEGIN:VCARD\r\nN:Kumar;Asha;;;\r\nTEL;TYPE=CELL:090000 11111\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN:No number\r\nEND:VCARD"),
    [{ name: "Ravi Gym", phone: "919876543210" }, { name: "Asha Kumar", phone: "919000011111" }]);
  assert.deepEqual(crmParseContacts("First Name,Middle Name,Last Name,Phone 1 - Type,Phone 1 - Value\nRavi,,Gym,Mobile,+91 98765 43210"),
    [{ name: "Ravi Gym", phone: "919876543210" }]);
  assert.deepEqual(crmParseContacts("Ravi Gym 98765 43210\nAsha Salon, +91 90000 11111\nhello\n98765 43210"),
    [{ name: "Ravi Gym", phone: "919876543210" }, { name: "Asha Salon", phone: "919000011111" }], "the same number twice comes in once");
});

test("WhatsApp messages from Make.com: a new number becomes a lead and Kittu tells the admin; echoes are ignored", async () => {
  const { waMessagesIn, waLeadIn, waSecret, waSecretOk } = await import("../api/_leads.js");
  // Meta's own format, with an echo of a message the business sent.
  const meta = { entry: [{ changes: [
    { field: "messages", value: { contacts: [{ wa_id: "919876543210", profile: { name: "Ravi" } }], messages: [{ from: "919876543210", type: "text", text: { body: "Hi, price for reels?" } }] } },
    { field: "smb_message_echoes", value: { message_echoes: [{ from: "918341928526", to: "919876543210", text: { body: "Hello!" } }] } },
  ] }] };
  assert.deepEqual(waMessagesIn(meta), [{ phone: "919876543210", name: "Ravi", text: "Hi, price for reels?" }]);
  assert.deepEqual(waMessagesIn({ phone: "98765 43210", name: "Ravi", text: "Hi" }), [{ phone: "919876543210", name: "Ravi", text: "Hi" }]);
  assert.ok(waSecretOk(waSecret("KEY"), "KEY"));
  assert.ok(!waSecretOk("wrong", "KEY"));
  assert.ok(!waSecretOk(waSecret(""), ""));

  const tables = {
    console_leads: [{ id: "old", phone: "919000011111", name: "Asha", status: "Interested" }],
    console_lead_activity: [], clients: [{ id: "c1", name: "Icons", phone: "9000022222" }],
    profiles: [{ id: "adm", role: "admin", name: "Shiva" }], console_login_telegram: [{ user_id: "adm", chat_id: "900" }],
  };
  const from = (name) => {
    const f = [];
    let op = null, rows = null;
    const api = {
      select: () => api, limit: () => api,
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      gte: (k, v) => { f.push((r) => String(r[k]) >= String(v)); return api; },
      insert: (r) => { op = "insert"; rows = [].concat(r).map((x, i) => ({ id: x.id || name + tables[name].length + i, created_at: new Date(NOW).toISOString(), ...x })); return api; },
      then: (ok) => { if (op === "insert") { tables[name].push(...rows); return Promise.resolve({ data: rows, error: null }).then(ok); } return Promise.resolve({ data: tables[name].filter((r) => f.every((g) => g(r))), error: null }).then(ok); },
    };
    return api;
  };
  const sent = [];
  const fetchFn = async (url, o) => { sent.push(JSON.parse(o.body)); return { json: async () => ({ ok: true, result: {} }) }; };
  const r = await waLeadIn({ from }, "T", fetchFn, { entry: [{ changes: [{ field: "messages", value: {
    contacts: [{ wa_id: "919876543210", profile: { name: "Ravi" } }],
    messages: [{ from: "919876543210", type: "text", text: { body: "Hi, price for reels?" } }, { from: "919000011111", type: "text", text: { body: "Any update?" } }, { from: "919000022222", type: "text", text: { body: "Reel 3 looks good" } }],
  } }] }] }, { now: NOW });
  assert.deepEqual(r, { added: 1, noted: 1 });
  const ravi = tables.console_leads.find((l) => l.phone === "919876543210");
  assert.equal(ravi.source, "WhatsApp");
  assert.equal(ravi.assigned_to, "adm");
  assert.equal(ravi.last_note, "They wrote: Hi, price for reels?");
  assert.equal(tables.console_leads.length, 2, "the client's message doesn't make a lead");
  assert.match(sent[0].text, /New WhatsApp lead: Ravi/);
  assert.equal(sent[0].chat_id, "900");
  assert.ok(tables.console_lead_activity.some((a) => a.lead_id === "old" && /Any update\?/.test(a.what_they_said)), "an open lead's new message goes on its timeline");
  // The same lead writing again within 3 hours doesn't fill the timeline.
  await waLeadIn({ from }, "T", fetchFn, { phone: "919000011111", text: "Hello?" }, { now: NOW });
  assert.equal(tables.console_lead_activity.filter((a) => a.lead_id === "old").length, 1);
});

test("Facebook / Instagram lead forms from Make.com: every answer is kept, the admin hears about it, repeats go on the timeline", async () => {
  const { metaLeadIn, metaLeadFields, metaSecret, metaSecretOk, waSecret } = await import("../api/_leads.js");
  assert.ok(metaSecretOk(metaSecret("KEY"), "KEY"));
  assert.ok(!metaSecretOk(waSecret("KEY"), "KEY"), "the WhatsApp link can't post Meta leads");
  const f = metaLeadFields({ field_data: [{ name: "full_name", values: ["Ravi K"] }, { name: "phone_number", values: ["+91 98765 43210"] }, { name: "what_is_your_budget?", values: ["20-30k"] }], platform: "ig", form_name: "Reels offer", created_time: "2026-12-17" });
  assert.equal(f.name, "Ravi K");
  assert.equal(f.phone, "919876543210");
  assert.equal(f.source, "Instagram");
  assert.deepEqual(f.answers, ["What is your budget?: 20-30k"]);

  const tables = { console_leads: [], console_lead_activity: [], clients: [], profiles: [{ id: "adm", role: "admin", name: "Shiva" }], console_login_telegram: [{ user_id: "adm", chat_id: "900" }] };
  let failLocation = true;
  const from = (name) => {
    const f = [];
    let rows = null;
    const api = {
      select: () => api, limit: () => api,
      eq: (k, v) => { f.push((r) => String(r[k]) === String(v)); return api; },
      insert: (r) => { rows = [].concat(r).map((x, i) => ({ id: name + tables[name].length + i, ...x })); return api; },
      then: (ok) => {
        if (rows) {
          // The first time, the database doesn't have the location column yet.
          if (name === "console_leads" && failLocation && rows[0].location) { failLocation = false; return Promise.resolve({ data: null, error: { code: "PGRST204", message: "location" } }).then(ok); }
          tables[name].push(...rows); return Promise.resolve({ data: rows, error: null }).then(ok);
        }
        return Promise.resolve({ data: tables[name].filter((r) => f.every((g) => g(r))), error: null }).then(ok);
      },
    };
    return api;
  };
  const sent = [];
  const fetchFn = async (url, o) => { sent.push(JSON.parse(o.body)); return { json: async () => ({ ok: true, result: {} }) }; };
  const form = { name: "Asha", phone: "9000011111", email: "asha@x.in", city: "Kondapur", platform: "fb", form_name: "Free shoot", campaign_name: "Dec leads", "Type of business": "Salon", "When can we call?": "Evening" };
  assert.deepEqual(await metaLeadIn({ from }, "T", fetchFn, form, { now: NOW }), { added: 1 });
  const l = tables.console_leads[0];
  assert.equal(l.source, "Facebook");
  assert.equal(l.name, "Asha");
  assert.equal(l.location, undefined, "saved without location when the column isn't there yet");
  assert.match(l.last_note, /Free shoot/);
  assert.match(l.last_note, /Email: asha@x\.in/);
  assert.match(l.last_note, /When can we call\?: Evening/);
  assert.match(sent[0].text, /New Facebook lead: Asha/);
  assert.match(sent[0].text, /Kondapur/);
  // The same person again: no second lead, the answers go on the timeline.
  assert.deepEqual(await metaLeadIn({ from }, "T", fetchFn, form, { now: NOW }), { added: 0, existing: true });
  assert.equal(tables.console_leads.length, 1);
  assert.ok(tables.console_lead_activity.some((a) => /form again/.test(a.what_they_said)));
  // No phone, but an email: kept by the email.
  assert.deepEqual(await metaLeadIn({ from }, "T", fetchFn, { name: "No Phone", email: "N@x.in" }, { now: NOW }), { added: 1 });
  assert.equal(tables.console_leads.at(-1).email, "n@x.in");
  assert.equal(tables.console_leads.at(-1).phone, null);
  // Neither: the admin is still told.
  assert.deepEqual(await metaLeadIn({ from }, "T", fetchFn, { name: "Nobody" }, { now: NOW }), { added: 0, reason: "no phone" });
  assert.match(sent.at(-1).text, /without a phone number or email: Nobody/);
});

test("leads are sorted by the kind of ad: hiring ads are Hiring, a [Category] in the form name wins, the rest are Sales", async () => {
  const { leadCategory, metaLeadFields } = await import("../api/_leads.js");
  assert.equal(leadCategory("Hiring – Video editor"), "Hiring");
  assert.equal(leadCategory("Free shoot offer", "We are hiring editors"), "Hiring");
  assert.equal(leadCategory("Careers form"), "Hiring");
  assert.equal(leadCategory("Internship 2027"), "Hiring");
  assert.equal(leadCategory("[Partnership] Brand collab", "Hiring push"), "Partnership");
  assert.equal(leadCategory("Free shoot offer", "Dec leads"), "Sales");
  assert.equal(leadCategory(), "Sales");
  assert.equal(metaLeadFields({ phone: "9000011111", form_name: "Video editor job" }).category, "Hiring");
});

test("Campaigns: leads are grouped by campaign id, so a renamed campaign stays one card; leads without one are under No campaign", () => {
  const at = (d) => new Date(NOW - d * DAY).toISOString();
  const leadsIn = [
    { id: 1, campaign: "Diwali Gyms", campaign_id: "555", status: "New", created_at: at(5) },
    { id: 2, campaign: "Diwali Gyms (renamed)", campaign_id: "555", status: "Won", created_at: at(1) },
    { id: 3, campaign: "Hand typed", status: "Contacted", created_at: at(2) },
    { id: 4, status: "New", created_at: at(3) },
  ];
  const cs = new Function("crm", "crmIn", line("function crmCampKey") + "\n" + grab("function crmCamps") + "\nreturn crmCamps();")({ all: leadsIn }, () => leadsIn);
  assert.deepEqual(cs.map((c) => [c.name, c.total, c.fresh, c.talked, c.won]), [["Diwali Gyms (renamed)", 2, 1, 1, 1], ["Hand typed", 1, 0, 1, 0], ["No campaign", 1, 1, 0, 0]]);
  const key = new Function(line("function crmCampKey") + "\nreturn crmCampKey;")();
  assert.equal(key({ campaign: " Hand Typed " }), "n:hand typed");
  const id = new Function("crm", line("function crmCampId") + "\nreturn crmCampId;")({ all: leadsIn });
  assert.equal(id("diwali gyms (renamed)"), "555");
  assert.equal(id("Something new"), null);
});

test("every Meta campaign is listed, newest first, with exactly its own leads", () => {
  const at = new Date(NOW).toISOString(), L = (id, o) => ({ id, status: "New", created_at: at, ...o });
  const all = [L("a", { campaign_id: "11", campaign: "Old name" }), L("b", { campaign: "relaunch " }), L("c", { campaign: "Twin" }), L("d", {}), L("e", { campaign_id: "12", campaign: "Forms" })];
  const list = [{ id: "12", name: "Forms", updated: "2026-12-01", start: "2026-12-01" }, { id: "11", name: "Relaunch", updated: "2026-12-17", start: "2026-11-01" }, { id: "13", name: "Twin", updated: "2026-12-10", start: "2026-12-10" }, { id: "14", name: "Twin", updated: "2026-12-09", start: "2026-12-09" }];
  const crm = { all, ads: { list } };
  const rows = () => new Function("crm", "crmIn", [line("function crmCampKey"), grab("function crmCamps()"), grab("function crmCampRows"), "return crmCampRows();"].join("\n"))(crm, () => all);
  const key = new Function(line("function crmCampKey") + "\nreturn crmCampKey;")();
  const mine = (r) => all.filter((l) => r.keys.includes(key(l))).map((l) => l.id);
  const r = rows();
  assert.deepEqual(r.filter((c) => c.ad).map((c) => c.id), ["11", "13", "14", "12"]);
  assert.deepEqual(mine(r[0]), ["a", "b"], "by id, and by exact name when only one campaign has it");
  assert.equal(r[0].total, 2);
  assert.equal(r[0].name, "Relaunch", "the name Meta has now");
  assert.deepEqual(mine(r.find((c) => c.id === "13")), [], "a name two campaigns share is never guessed");
  assert.equal(r.reduce((n, c) => n + c.total, 0), all.length, "no lead is lost or counted twice");
  assert.equal(r.at(-1).name, "No campaign");
});
