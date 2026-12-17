/**
 * Meta leads → Google Sheet ("Story Builder – Meta Leads").
 *
 * Paste this into Extensions → Apps Script of the sheet
 * https://docs.google.com/spreadsheets/d/1EimdTR3fSQ85sOFguS8g1SuiEC5_MnHX-Kd-VhK3vnM
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone),
 * and paste the /exec URL into the console: Leads → Import → Connect Meta → Google Sheet link.
 *
 * The console sends one row for each new lead from a Facebook or Instagram form or message, and from WhatsApp.
 * Every lead goes into "All leads", into a tab for its category ("Sales", "Hiring", or the
 * [Category] at the start of the form name), and into a tab named after its ad campaign.
 * Tabs are made the first time they're needed. A campaign keeps its tab even if it's renamed in Meta
 * (the tab is remembered by the campaign's id). The same Lead ID is never written twice in a tab.
 *
 * The console also sends a full backup of its Leads (after every change, and every hour in the day):
 * "Console backup" has one row for each lead with its status, follow-up and last note, updated in place.
 * People who were added by hand are also put in "All leads", their category and their campaign's tab.
 * A lead deleted in the console keeps its row here and is marked "Deleted".
 *
 * After pasting a new version: Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.
 * The /exec link stays the same.
 */
var SHEET_ID = "1EimdTR3fSQ85sOFguS8g1SuiEC5_MnHX-Kd-VhK3vnM";
var HEADERS = ["Date", "Name", "Phone", "Email", "City", "Platform", "Campaign", "Ad", "Form", "Answers", "Lead ID", "Category", "Campaign ID"];
var RESERVED = { "all leads": 1, "leads": 1, "console backup": 1 };

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var ss = SpreadsheetApp.openById(SHEET_ID);
    if (d.backup) return out({ ok: true, backup: backup(ss, d.leads || []) });
    var id = String(d.lead_id || "");
    var category = String(d.category || "Sales").replace(/[\[\]*?:\/\\]/g, "").slice(0, 40) || "Sales";
    // Text only: a value starting with = + - @ is kept as text, never run as a formula.
    var safe = function (v) { v = String(v == null ? "" : v); return /^[=+\-@]/.test(v) ? "'" + v : v; };
    var row = [d.date, d.name, "", d.email, d.city, d.platform, d.campaign, d.ad, d.form, d.answers, id, category, d.campaign_id].map(safe);
    row[2] = d.phone ? "'+" + String(d.phone).replace(/\D/g, "") : "";
    var all = ss.getSheetByName("All leads") || ss.getSheetByName("Leads") || ss.getSheets()[0];
    if (all.getName() !== "All leads") all.setName("All leads");
    var added = addTo(all, row, id);
    if (category !== "All leads") addTo(ss.getSheetByName(category) || ss.insertSheet(category), row, id);
    var camp = campaignTab(d.campaign, d.campaign_id);
    if (camp && camp !== category) addTo(ss.getSheetByName(camp) || ss.insertSheet(camp), row, id);
    return out({ ok: true, duplicate: !added });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

var BACKUP_TAB = "Console backup";
var BACKUP = [["Name", "name"], ["Business", "business"], ["Phone", "phone"], ["Status", "status"], ["Campaign", "campaign"], ["Follow up", "follow_up"], ["Last note", "note"],
  ["What they need", "need"], ["Business type", "business_type"], ["City", "city"], ["Email", "email"], ["Source", "source"], ["Priority", "priority"], ["Last contacted", "last_contacted"],
  ["Lost reason", "lost_reason"], ["Category", "category"], ["Form", "form"], ["Ad", "ad"], ["Added", "added"], ["Last changed", "updated"], ["In console", "here"], ["Console ID", "id"]];

function text(v) { v = String(v == null ? "" : v); return /^[=+\-@]/.test(v) ? "'" + v : v; }
function digits(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }

// Every lead in the console, one row each. A lead's row is found by its Console ID and updated; nothing is ever removed.
function backup(ss, leads) {
  var sh = ss.getSheetByName(BACKUP_TAB) || ss.insertSheet(BACKUP_TAB), w = BACKUP.length;
  var head = BACKUP.map(function (c) { return c[0]; });
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, w).setValues([head]).setFontWeight("bold").setBackground("#facc15"); sh.setFrozenRows(1); }
  var last = sh.getLastRow(), old = last > 1 ? sh.getRange(2, 1, last - 1, w).getDisplayValues() : [], at = {};
  old.forEach(function (r, i) { at[String(r[w - 1])] = i; });
  var now = {}, rows = old.map(function (r) { r = r.map(text); r[2] = r[2] ? "'+" + digits(r[2]) : ""; return r; });
  leads.forEach(function (l) {
    now[l.id] = 1;
    l.here = "Yes";
    var r = BACKUP.map(function (c) { return c[1] === "phone" ? (l.phone ? "'+" + digits(l.phone) : "") : text(l[c[1]]); });
    if (l.id in at) rows[at[l.id]] = r; else { at[l.id] = rows.length; rows.push(r); }
  });
  rows.forEach(function (r) { if (!now[String(r[w - 1])]) r[w - 2] = "Deleted"; });
  if (rows.length) {
    if (sh.getMaxRows() < rows.length + 1) sh.insertRowsAfter(sh.getMaxRows(), rows.length + 1 - sh.getMaxRows());
    sh.getRange(2, 1, rows.length, w).setValues(rows);
  }
  fillTabs(ss, leads);
  return leads.length;
}

// Puts each lead with a phone in "All leads", its category and its campaign's tab, unless that number (or the lead) is already there.
function fillTabs(ss, leads) {
  var want = {};
  var add = function (tab, l) { if (tab) (want[tab] = want[tab] || []).push(l); };
  leads.forEach(function (l) {
    if (!digits(l.phone)) return;
    var category = String(l.category || "Sales").replace(/[\[\]*?:\/\\]/g, "").slice(0, 40) || "Sales";
    add("All leads", l);
    if (category !== "All leads") add(category, l);
    var camp = campaignTab(l.campaign, l.campaign_id);
    if (camp && camp !== category && camp !== BACKUP_TAB) add(camp, l);
  });
  Object.keys(want).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name), n = HEADERS.length;
    if (sh.getLastRow() === 0) { sh.getRange(1, 1, 1, n).setValues([HEADERS]).setFontWeight("bold").setBackground("#facc15"); sh.setFrozenRows(1); }
    var last = sh.getLastRow(), seen = {};
    if (last > 1) sh.getRange(2, 1, last - 1, 11).getValues().forEach(function (r) { seen["p" + digits(r[2])] = 1; seen["i" + r[10]] = 1; });
    var rows = [];
    want[name].forEach(function (l) {
      var p = "p" + digits(l.phone), i = "iconsole:" + l.id;
      if (seen[p] || seen[i]) return;
      seen[p] = seen[i] = 1;
      var who = [l.name, l.business].filter(String).filter(function (x) { return x; }).join(" - ");
      var r = [l.added, who, "", l.email, l.city, l.source, l.campaign, l.ad, l.form, l.need, "console:" + l.id, l.category, l.campaign_id].map(text);
      r[2] = "'+" + digits(l.phone);
      if (l.campaign_id) r[12] = "'" + digits(l.campaign_id);
      rows.push(r);
    });
    if (!rows.length) return;
    if (sh.getMaxRows() < last + rows.length) sh.insertRowsAfter(sh.getMaxRows(), last + rows.length - sh.getMaxRows());
    sh.getRange(last + 1, 1, rows.length, n).setValues(rows);
  });
}

// The tab for a campaign: its name without characters a tab can't have, at most 80 characters.
// With a campaign id, the first name it had is kept, so a renamed campaign stays in one tab.
function campaignTab(name, campaignId) {
  var clean = String(name || "").replace(/[\[\]*?:\/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim();
  var cid = /^[0-9]{1,40}$/.test(String(campaignId || "")) ? "campaign:" + campaignId : "";
  var props = PropertiesService.getScriptProperties();
  if (cid) {
    var known = props.getProperty(cid);
    if (known) return known;
  }
  if (!clean || RESERVED[clean.toLowerCase()]) return "";
  if (cid) props.setProperty(cid, clean);
  return clean;
}

// Adds the row unless this Lead ID is already in the tab. A new tab gets the headers first.
function addTo(sh, row, id) {
  if (sh.getLastRow() === 0) {
    sh.appendRow(HEADERS);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold").setBackground("#facc15");
    sh.setFrozenRows(1);
  }
  if (sh.getRange(1, 12).getValue() === "") sh.getRange(1, 12).setValue("Category").setFontWeight("bold").setBackground("#facc15");
  if (sh.getRange(1, 13).getValue() === "") sh.getRange(1, 13).setValue("Campaign ID").setFontWeight("bold").setBackground("#facc15");
  var last = sh.getLastRow();
  if (id && last > 1) {
    var ids = sh.getRange(2, 11, last - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return false;
  }
  sh.appendRow(row);
  return true;
}

function doGet() {
  return out({ ok: true, service: "meta-leads" });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
