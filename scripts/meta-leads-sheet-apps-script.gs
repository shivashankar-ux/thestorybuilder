/**
 * Meta leads → Google Sheet ("Story Builder – Meta Leads").
 *
 * Paste this into Extensions → Apps Script of the sheet
 * https://docs.google.com/spreadsheets/d/1EimdTR3fSQ85sOFguS8g1SuiEC5_MnHX-Kd-VhK3vnM
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone),
 * and paste the /exec URL into the console: Leads → Import → Connect Meta → Google Sheet link.
 *
 * The console sends one row for each new lead from a Facebook or Instagram form or message.
 * The same Lead ID is never written twice.
 */
var SHEET_ID = "1EimdTR3fSQ85sOFguS8g1SuiEC5_MnHX-Kd-VhK3vnM";
var HEADERS = ["Date", "Name", "Phone", "Email", "City", "Platform", "Campaign", "Ad", "Form", "Answers", "Lead ID"];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var ss = SpreadsheetApp.openById(SHEET_ID);
    var sh = ss.getSheetByName("Leads") || ss.getSheets()[0];
    if (sh.getLastRow() === 0) {
      sh.appendRow(HEADERS);
      sh.setFrozenRows(1);
    }
    var id = String(d.lead_id || "");
    var last = sh.getLastRow();
    if (id && last > 1) {
      var ids = sh.getRange(2, 11, last - 1, 1).getValues();
      for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === id) return out({ ok: true, duplicate: true });
    }
    // Text only: a value starting with = + - @ is kept as text, never run as a formula.
    var safe = function (v) { v = String(v == null ? "" : v); return /^[=+\-@]/.test(v) ? "'" + v : v; };
    sh.appendRow([d.date, d.name, d.phone ? "'+" + String(d.phone).replace(/\D/g, "") : "", d.email, d.city, d.platform, d.campaign, d.ad, d.form, d.answers, id].map(function (v, i) { return i === 2 ? v : safe(v); }));
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return out({ ok: true, service: "meta-leads" });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
