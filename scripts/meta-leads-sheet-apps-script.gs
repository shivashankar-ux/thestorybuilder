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
 * After pasting a new version: Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy.
 * The /exec link stays the same.
 */
var SHEET_ID = "1EimdTR3fSQ85sOFguS8g1SuiEC5_MnHX-Kd-VhK3vnM";
var HEADERS = ["Date", "Name", "Phone", "Email", "City", "Platform", "Campaign", "Ad", "Form", "Answers", "Lead ID", "Category", "Campaign ID"];
var RESERVED = { "all leads": 1, "leads": 1 };

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var ss = SpreadsheetApp.openById(SHEET_ID);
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
