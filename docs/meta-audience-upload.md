# Uploading a customer list to Meta (Custom Audience)

Do this **every time** before you upload a list of leads to Meta Ads Manager, for our own ads or a client's.
It removes everyone who opted out or asked for deletion, and everyone without a recorded consent.

## 1. Export three tabs from the leads Google Sheet as CSV

In Google Sheets: **File → Download → Comma-separated values (.csv)**, once per tab:

| Tab | Saved as |
|---|---|
| Leads (the tab the website writes enquiries to) | `leads.csv` |
| `suppression_list` | `suppression_list.csv` |
| `deletion_request` | `deletion_request.csv` |

Keep these files out of the git repo and delete them after the upload.

## 2. Run the cleaner

From the project folder:

```
npm run audience:clean -- --leads leads.csv --suppression suppression_list.csv --suppression deletion_request.csv
```

It writes `meta-audience.csv` and prints how many rows it removed and why:

- **suppressed**: email *or* phone matches the suppression list or a deletion request (both are normalised first: lowercase email, phone as `91XXXXXXXXXX`)
- **no consent**: the lead has no `consent = TRUE` (leads from before December 2026 have no consent column, so they are left out)
- **no email/phone**, **duplicates**, and placeholder emails such as `video-lead@thestorybuilder.in`

Options:

- `--hash`: output SHA-256 hashed values. Not needed for a manual upload, because Ads Manager hashes in your browser before uploading.
- `--include-without-consent`: also keep leads without a consent record. **Don't use this for our own ads.** Use it only for a client list where the client confirms in writing that they collected consent.
- `--out other-name.csv`: choose the output file name.

The tool refuses to run without at least one `--suppression` file, so the opt-out check can't be skipped by accident.

## 3. Upload to Meta

Ads Manager → **Audiences → Create audience → Custom audience → Customer list**.
Accept the Customer List Custom Audiences Terms if asked, upload `meta-audience.csv`, and check that the columns are mapped as
`email → Email`, `phone → Phone number`, `fn → First name`, `ln → Last name`, `country → Country`.
Meta needs about 100 matched people before an audience can be used.

## 4. When someone opts out or asks for deletion later

1. Their request arrives in Telegram and in the `suppression_list` or `deletion_request` tab.
2. **Deletion requests:** delete their rows from the Leads tab, the Telegram chat and email; reply to them within 30 days.
3. Re-run steps 1–3 and **replace** each existing customer-list audience with the new file (Audience → Edit → Replace customers), so they are removed from audiences already in Meta. Do this within 7 days of the request (the opt-out page promises 7 days).

## For client lists (agency work)

The client is the Data Fiduciary for their customers. Before uploading their list, get written confirmation that the
people agreed to being contacted and shown ads, and run the same cleaner with the client's own suppression list.
Never upload lists that contain health, financial or ID data, and never build audiences from sensitive categories.

## Google Apps Script: send opt-outs and deletions to their own tabs

The website sends privacy requests to the same `GOOGLE_SHEET_WEBHOOK_URL` as leads, with a `sheet` field set to
`suppression_list` or `deletion_request`. Lead rows now also carry `consent`, `consent_text_version`,
`consent_timestamp_ist`, `page_url`, `form_name`, `event_id` and `marketing_cookie_consent`.

Paste this at the **top** of your existing `doPost(e)` in the Apps Script project. It adds any new columns automatically:

```js
// --- The Story Builder: privacy requests & consent columns ---
var __data = JSON.parse(e.postData.contents);
if (__data.sheet === 'suppression_list' || __data.sheet === 'deletion_request') {
  tsbAppend_(__data.sheet, __data);
  if (__data.sheet === 'deletion_request') tsbAppend_('suppression_list', __data); // deletion also stops ads
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
// --- end ---
```

…and add this function below `doPost`:

```js
function tsbAppend_(tabName, data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(tabName) || ss.insertSheet(tabName);
  var headers = sh.getLastRow() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
  Object.keys(data).forEach(function (k) {
    if (headers.indexOf(k) === -1) { headers.push(k); sh.getRange(1, headers.length).setValue(k); }
  });
  sh.appendRow(headers.map(function (h) { return data[h] === undefined ? '' : data[h]; }));
}
```

If your current script writes leads into fixed columns, you can also replace its lead-writing line with
`tsbAppend_('Leads', __data);` (use your real leads tab name) so the consent columns are stored too.
Then **Deploy → Manage deployments → Edit → New version**, so the live URL uses the new code.
