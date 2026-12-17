import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const { leadBuckets, leadDigest } = await import("../api/_leads.js");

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
