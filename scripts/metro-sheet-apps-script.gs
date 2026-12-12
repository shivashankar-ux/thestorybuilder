/**
 * Project Metro: thestorybuilder.in/qa → Google Sheet
 *
 * Paste this into Extensions → Apps Script of the sheet
 * https://docs.google.com/spreadsheets/d/1buIfzsOUFs81GZY6_BiG5JqnJufbqm8JCd5jrc3xNuE
 * then Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone),
 * and put the /exec URL in Vercel as METRO_SHEET_WEBHOOK_URL.
 *
 * Duplicates: the same name sending the same thought (ignoring case, spaces and
 * punctuation) is not written twice; the site tells the person it already has it.
 */
var SHEET_ID = "1buIfzsOUFs81GZY6_BiG5JqnJufbqm8JCd5jrc3xNuE";
var HEADERS = ["Submitted (IST)", "Name", "Type", "Line / station", "Problem or suggestion", "Idea / more detail", "How often", "Ref"];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var ss = SpreadsheetApp.openById(SHEET_ID);
    var sh = ss.getSheets()[0];
    if (sh.getLastRow() === 0) {
      sh.appendRow(HEADERS);
      sh.getRange(1, 1, 1, HEADERS.length).setFontWeight("bold").setBackground("#111827").setFontColor("#ffffff");
      sh.setFrozenRows(1);
    }

    var key = norm(d.name) + "|" + norm(d.problem) + "|" + norm(d.idea);
    var last = sh.getLastRow();
    if (last > 1) {
      var rows = sh.getRange(2, 2, last - 1, 5).getValues(); // Name … If someone solved this
      for (var i = 0; i < rows.length; i++) {
        if (norm(rows[i][0]) + "|" + norm(rows[i][3]) + "|" + norm(rows[i][4]) === key) {
          return out({ ok: true, duplicate: true });
        }
      }
    }

    sh.appendRow([
      d.submitted_ist || "",
      d.name || "",
      d.topic || "",
      d.where || "",
      d.problem || "",
      d.idea || "",
      d.frequency || "",
      d.ref || "",
    ]);
    return out({ ok: true, duplicate: false });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return out({ ok: true, service: "project-metro" });
}

function norm(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9ऀ-෿]+/g, "");
}

function out(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
