// Documents screens: Overview card, Documents page, client record tab, client portal, agency details and templates.
// index.html passes in (as x) the parts of the console these screens use.
window.SBDocs = function (x) {
'use strict';
const C = window.DocsCore, {sb, esc, toast, client, emptyState, uid, iso, dstr} = x;
const $ = s => document.querySelector(s), PAGE = 50, FRESH = 60000;
const LIST = 'id,title,template_key,client_id,status,shared_with_client,sent_via,sent_at,doc_no,invoice_id,billing,signed_path,created_at,updated_at';
const NOT_SET_UP = ['PGRST204', 'PGRST205', '42P01', '42703'];
const STATUS = {draft: ['Draft', ''], sent: ['Sent', 'info'], signed: ['Signed', 'good']};
const GROUPS = [['client', 'Client'], ['services', 'Services'], ['plan', 'Plan and fee'], ['amounts', 'Agreed amounts'], ['invoice', 'Invoice'], ['receipt', 'Receipt'], ['report', 'Monthly report']];
const AGENCY = [['name', 'Agency name', 'text'], ['address', 'Address', 'text'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['gst', 'GST number', 'text'], ['representative', 'Representative name', 'text'],
  ['fee_monthly', 'Monthly fee', 'number'], ['fee_quarterly', 'Quarterly fee', 'number'], ['fee_half_yearly', 'Half-yearly fee', 'number'], ['fee_annual', 'Annual fee', 'number'],
  ['reschedule_fee', 'Rescheduling fee', 'number'], ['extra_revision_fee', 'Extra revision fee', 'number']];

/* ---------- styles ---------- */
const css = document.createElement('style');
css.textContent = `
.doc-app{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);align-items:start}
.doc-app .panel h3,.doc-card h3{margin:8px 0 0;font:600 11.5px var(--font);color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.doc-tpl{display:flex;flex-direction:column;gap:2px;width:100%;text-align:left;border:1px solid var(--line);background:transparent;border-radius:9px;padding:8px 10px;min-width:0}
.doc-tpl:hover{background:var(--surface2)}
.doc-tpl[aria-current=true]{background:var(--accent-soft);border-color:var(--accent)}
.doc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:8px}
.doc-files{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,270px),1fr));gap:8px}
.doc-file{display:flex;flex-direction:column;justify-content:space-between;gap:8px;border:1px solid var(--line);border-radius:9px;padding:10px;min-width:0}
.doc-file>div{min-width:0;overflow-wrap:anywhere}
.doc-fileacts{display:flex;gap:6px}
.doc-fileacts .btn{flex:1;padding-inline:6px}
.doc-seg{display:none}
.doc-view{display:flex;flex-direction:column;gap:12px}
.doc-view.zoom{overflow-x:auto}
.doc-view.zoom canvas{width:max(220%,1100px);max-width:none}
.doc-view canvas{display:block;width:100%;max-width:900px;margin:0 auto;background:#fff;border:1px solid var(--line);border-radius:6px}
.doc-sheet{overflow:auto;max-height:75vh;border:1px solid var(--line);border-radius:8px;background:#fff;color:#1b1c22;color-scheme:light}
.doc-sheet table{border-collapse:collapse;font-size:12.5px}
.doc-sheet td{border:1px solid #e1e4ea;padding:6px 9px;min-width:56px;max-width:340px;vertical-align:top;white-space:pre-wrap}
.doc-form{display:flex;flex-direction:column;gap:10px}
.doc-form textarea,.doc-code,.doc-text{width:100%;min-height:76px;resize:vertical;font:inherit;color:inherit;background:var(--surface2);border:1px solid var(--line);border-radius:8px;padding:8px 10px}
.doc-code{min-height:380px;font:12.5px/1.5 ui-monospace,Consolas,monospace}
.doc-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.doc-check{display:flex;gap:8px;align-items:center;min-height:30px}
.doc-check input{width:auto;min-height:0}
.doc-item{display:grid;grid-template-columns:minmax(0,1fr) 58px 88px auto;gap:6px}
.doc-item input{width:100%;min-width:0}
.doc-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.doc-bar .chips{flex:1 1 100%}
.doc-banner{display:none;background:var(--accent-soft);border:1px solid var(--accent);border-radius:9px;padding:8px 12px;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.doc-banner.on{display:flex}
.doc-paperwrap{overflow-x:auto;border:1px solid var(--line);border-radius:8px;background:#fff}
.doc-fields{display:flex;flex-wrap:wrap;gap:5px;max-height:260px;overflow-y:auto}
#printRoot{display:none}
@media (max-width:1099px){
  .doc-app.editing .doc-lib{display:none}
  .doc-seg{display:flex;gap:6px;position:sticky;top:calc(61px + env(safe-area-inset-top,0px));z-index:15;background:var(--bg);padding:6px 0;margin:-6px 0}
  .doc-seg .btn{flex:1;min-height:44px;padding-inline:6px;min-width:0}
  .doc-seg .doc-back{flex:0 0 44px}
  .doc-app.editing .doc-formback,.doc-app.editing .doc-acts [data-do=save]{display:none}
  .doc-app[data-view=paper] #docStage>.doc-acts{display:none}
  .doc-app[data-view=send]>#docStage{display:flex}
  .doc-app[data-view=send]>#docStage>:not(.doc-acts):not(#docState){display:none}
  .doc-seg .btn[aria-pressed=true]{background:var(--accent-soft);border-color:var(--accent);color:var(--accent);font-weight:600}
  .doc-app[data-view]>[data-part]{display:none}
  .doc-app[data-view=make]>[data-part=make],.doc-app[data-view=saved]>[data-part=saved],.doc-app[data-view=files]>[data-part=files],
  .doc-app[data-view=form]>[data-part=form],.doc-app[data-view=paper]>[data-part=paper]{display:flex}
}
@media (max-width:860px){.doc-form textarea,.doc-text,.doc-code{font-size:16px}.doc-check{min-height:44px}.doc-check input{width:20px;height:20px}}
@media (max-width:700px){
  .doc-acts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .doc-acts .btn{white-space:normal;min-height:44px}
  .doc-grid.short{grid-template-columns:repeat(2,minmax(0,1fr))}
  .doc-view{margin-inline:-6px}
}
@media (min-width:1100px){.doc-app{grid-template-columns:250px minmax(0,1fr)}.doc-app>.doc-lib{grid-row:1/span 4}.doc-app>*{grid-column:2}.doc-app>.doc-lib{grid-column:1}}
@media (min-width:1500px){.doc-app.editing{grid-template-columns:250px 320px minmax(0,1fr)}.doc-app.editing>*{grid-column:auto;grid-row:auto}}
@media (max-width:420px){.doc-item{grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto}.doc-item input:first-child{grid-column:1/-1}}
.dc-paper{background:#fff;color:#1b1c22;font:12.5px/1.55 'Inter',system-ui,'Segoe UI',Arial,sans-serif;padding:44px 50px;max-width:820px;margin:0 auto;overflow-wrap:break-word;color-scheme:light;user-select:text;-webkit-user-select:text}
.dc-paper:focus-visible{outline-offset:-2px}
.dc-paper .dc-dh{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;border-bottom:3px solid #e55a00;padding-bottom:12px;margin-bottom:18px}
.dc-paper .dc-brand{font:700 20px 'Space Grotesk','Inter',Arial,sans-serif;letter-spacing:.06em;text-transform:uppercase;color:#e55a00}
.dc-paper .dc-dh .dc-brand{min-height:72px;padding:22px 0 22px 86px;background:url(/db/logo-full.png) left center/72px 72px no-repeat;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.dc-paper .dc-dh-r{text-align:right;font-size:11px;color:#5d6572;line-height:1.5}
.dc-paper h1{font:700 26px/1.15 'Space Grotesk','Inter',Arial,sans-serif;margin:6px 0 4px;color:#14141a;letter-spacing:-.01em}
.dc-paper h2{font:600 14px 'Space Grotesk','Inter',Arial,sans-serif;margin:20px 0 8px;color:#e55a00;text-transform:uppercase;letter-spacing:.07em;break-after:avoid}
.dc-paper .dc-lead{font-size:14px;color:#454b57;margin:0 0 14px}
.dc-paper p{margin:0 0 9px}
.dc-paper .dc-small{font-size:11px;color:#5d6572}
.dc-paper .dc-note{background:#fff4ec;border-left:3px solid #e55a00;padding:8px 12px;font-size:12px}
.dc-paper .dc-pre{white-space:pre-wrap}
.dc-paper ul,.dc-paper ol{margin:6px 0 10px;padding-left:20px}
.dc-paper .dc-terms li{margin-bottom:7px;break-inside:avoid}
.dc-paper table{width:100%;border-collapse:collapse;margin:6px 0 10px}
.dc-paper th,.dc-paper td{border:1px solid #e1e4ea;padding:7px 9px;vertical-align:top;text-align:left}
.dc-paper .dc-kv th{width:20%;background:#f5f6f8;color:#454b57;font-weight:600;font-size:11.5px}
.dc-paper .dc-tbl th{background:#e55a00;border-color:#e55a00;color:#fff;font-size:11.5px}
.dc-paper .dc-sel td{background:#fff4ec;font-weight:600}
.dc-paper .dc-r{text-align:right}
.dc-paper .dc-totals{width:48%;margin-left:auto}
.dc-paper .dc-totals td{border:0;border-bottom:1px solid #e1e4ea}
.dc-paper .dc-totals .dc-grand td{font-weight:700;font-size:14px;border-top:2px solid #14141a;border-bottom:0}
.dc-paper .dc-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:8px 0 12px}
.dc-paper .dc-step{border:1px solid #e1e4ea;border-top:3px solid #e55a00;border-radius:6px;padding:8px 10px;display:flex;flex-direction:column;gap:4px;font-size:11.5px}
.dc-paper .dc-sigs{display:grid;grid-template-columns:1.6fr 1fr;gap:28px;margin-top:26px;break-inside:avoid}
.dc-paper .dc-sline{border-bottom:1px solid #1b1c22;height:30px;margin-bottom:5px}
.dc-paper .dc-sig{font-size:11.5px;color:#454b57}
.dc-paper .dc-blank{display:inline-block;min-width:130px;border-bottom:1px solid #9aa1ae;height:1.1em;vertical-align:baseline}
.dc-paper td .dc-blank{display:block;min-width:0;width:100%}
@media screen and (max-width:640px){.dc-paper{padding:22px 18px;min-width:560px}}
@media print{
  @page{size:A4;margin:12mm}
  body.doc-print{background:#fff!important;padding:0!important;margin:0!important;overflow:visible!important}
  body.doc-print>*:not(#printRoot){display:none!important}
  body.doc-print #printRoot{display:block}
  #printRoot .dc-paper{padding:0;max-width:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}
}`;
document.head.appendChild(css);

/* ---------- safe HTML ---------- */
// Every document goes through this each time it is shown, whoever saved it. Only plain text layout is kept.
// Class names get a dc- prefix, so a document can't use the console's own styles.
const CLASSES = ['dh', 'dh-r', 'brand', 'lead', 'kv', 'tbl', 'r', 'small', 'terms', 'steps', 'step', 'note', 'sigs', 'sig', 'sline', 'blank', 'pre', 'totals', 'grand', 'sel'];
const purify = window.DOMPurify && window.DOMPurify(window);
if (purify) purify.addHook('uponSanitizeAttribute', (n, d) => {
  if (d.attrName === 'class') d.attrValue = d.attrValue.split(/\s+/).map(c => c.replace(/^dc-/, '')).filter(c => CLASSES.includes(c)).map(c => 'dc-' + c).join(' ');
});
function clean(html) {
  if (!purify) throw new Error('The document safety check did not load. Reload and try again.');
  return purify.sanitize(String(html || ''), {
    ALLOWED_TAGS: ['h1', 'h2', 'h3', 'p', 'div', 'span', 'b', 'strong', 'i', 'em', 'u', 'br', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
    ALLOWED_ATTR: ['class', 'colspan', 'rowspan'], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false
  });
}

/* ---------- data ---------- */
let D = {status: '', tpls: [], files: [], agency: {}, recent: []}, loading = false, loadedAt = 0;
let E = null; // the open document
let T = null; // the template being edited
let V = null; // the document open in the client portal
let F = null; // the ready-made file being viewed
let libView = 'make', editView = 'form', tplAt = 0; // which part shows on a phone
const filters = {q: '', client: '', status: ''}, lists = {};
const isAdmin = () => x.role() === 'admin', isStaff = () => isAdmin() || x.role() === 'manager';
const isBilling = t => !!t && (t.field_groups || []).some(g => g === 'invoice' || g === 'receipt');
const myTemplates = () => D.tpls.filter(t => (isAdmin() || !isBilling(t)) && !isFileCopy(t));
// Each ready-made file can have a built-in template with the same name, such as file-my-checklist for My_Checklist.pdf.
// That is what Edit opens, so the uploaded file itself never changes.
const isFileCopy = t => !!t && t.is_system && t.key.startsWith('file-');
const baseName = f => f.storage_path.split('/').pop();
const isExcel = f => /\.xlsx$/i.test(f.storage_path);
const copyKey = f => 'file-' + baseName(f).replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
function fileCopy(f) { const t = tplOf(copyKey(f)); return isFileCopy(t) && (isAdmin() || !isBilling(t)) ? t : null; }
const tplOf = key => D.tpls.find(t => t.key === key);

async function load() {
  if (loading) return;
  loading = true; loadedAt = Date.now();
  const first = D.status !== 'ready', full = first || Date.now() - tplAt > 600000;
  try {
    const r = await Promise.all([
      full ? sb.from('document_templates').select('id,key,name,category,description,field_groups,html,is_system').order('category').order('name') : {data: D.tpls},
      full ? sb.from('document_files').select('id,title,category,note,storage_path').order('storage_path') : {data: D.files},
      sb.from('agency_profile').select('*').limit(1),
      sb.from('generated_documents').select(LIST).order('created_at', {ascending: false}).limit(8)
    ]);
    const bad = r.find(q => q.error);
    if (bad) {
      if (NOT_SET_UP.includes(bad.error.code)) D.status = 'setup';
      else if (first) D.status = 'error'; // otherwise keep what was already loaded
    } else if (!r[0].data.length || !r[2].data.length) D.status = 'setup';
    else {
      // If a template was saved while this was loading, keep the saved one.
      D = {status: 'ready', tpls: full ? r[0].data : D.tpls, files: r[1].data, agency: r[2].data[0], recent: r[3].data};
      if (full) tplAt = Date.now();
    }
  } catch (e) {
    if (first) D.status = 'error';
  } finally {
    loading = false;
  }
  if (first || !x.blocked()) x.render();
}
function ensure() { if (isStaff() && Date.now() - loadedAt > FRESH) load(); }

async function api(action, body) {
  const {data} = await sb.auth.getSession();
  if (!data || !data.session) throw new Error('Please log in again.');
  let json;
  try {
    const res = await fetch('/api/console-documents', {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token}, body: JSON.stringify(Object.assign({action}, body))});
    json = await res.json();
  } catch (e) { throw new Error('Couldn\'t reach the server. Check your connection and try again.'); }
  if (!json.ok) throw new Error(json.error || 'Something went wrong. Try again.');
  return json.result;
}

// Lists load 50 at a time, without the document text.
const getList = key => lists[key] || (lists[key] = {rows: [], more: false, at: 0, seq: 0, busy: false, failed: false});
function listQuery(key) {
  let q = sb.from('generated_documents').select(LIST);
  const id = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('portal:')) q = q.eq('client_id', id).eq('shared_with_client', true);
  else if (key.startsWith('client:')) q = q.eq('client_id', id);
  else {
    if (filters.client) q = q.eq('client_id', filters.client);
    if (filters.status) q = q.eq('status', filters.status);
    if (filters.q.trim()) q = q.ilike('title', '%' + filters.q.trim().replace(/[\\%_]/g, '\\$&') + '%');
  }
  return q.order('created_at', {ascending: false}).order('id');
}
async function fetchList(key, more) {
  const l = getList(key), seq = ++l.seq, from = more ? l.rows.length : 0;
  l.busy = true; l.at = Date.now();
  let r;
  try { r = await listQuery(key).range(from, from + PAGE); } catch (e) { r = {error: e}; }
  if (seq !== l.seq) return; // a newer search has replaced this one
  l.busy = false; l.failed = !!r.error && !NOT_SET_UP.includes(r.error.code);
  if (!r.error) {
    // One extra row shows whether there are more.
    const rows = r.data.slice(0, PAGE), seen = new Set(more ? l.rows.map(d => d.id) : []);
    l.rows = (more ? l.rows : []).concat(rows.filter(d => !seen.has(d.id)));
    l.more = r.data.length > PAGE;
  }
  drawList(key);
}
function listBox(key) {
  if (Date.now() - getList(key).at > FRESH) setTimeout(() => { if (Date.now() - getList(key).at > FRESH) fetchList(key); }, 0);
  return '<div data-doclist="' + esc(key) + '">' + listHtml(key) + '</div>';
}
function drawList(key) { document.querySelectorAll('[data-doclist]').forEach(el => { if (el.dataset.doclist === key) el.innerHTML = listHtml(key); }); }
function listHtml(key) {
  const l = getList(key), portal = key.startsWith('portal:');
  if (!l.rows.length) return '<div class="sub">' + (l.failed ? 'Couldn\'t load documents. Check your connection, then reload.' : l.busy || !l.at ? 'Loading…' : portal ? 'Nothing has been shared with you yet.' : key === 'page' && (filters.q || filters.client || filters.status) ? 'No documents match.' : 'No saved documents yet.') + '</div>';
  return '<div class="list">' + l.rows.map(d => docRow(d, portal)).join('') + '</div>' + (l.more ? '<button type="button" class="btn" data-a="doc" data-do="more" data-key="' + esc(key) + '">Load more</button>' : '');
}
const pill = s => '<span class="pill ' + (STATUS[s] || STATUS.draft)[1] + '">' + (STATUS[s] || STATUS.draft)[0] + '</span>';
function docRow(d, portal) {
  const c = client(d.client_id), day = t => dstr(new Date(t).getTime());
  const meta = portal ? day(d.created_at) : [c ? esc(c.name) : 'No client', day(d.created_at), d.sent_via ? 'Sent by ' + esc(d.sent_via) : '', d.shared_with_client ? 'Shared' : ''].filter(Boolean).join(' · ');
  return '<div class="row keep"><div class="grow"><button type="button" class="linkbtn" data-a="doc" data-do="' + (portal ? 'view' : 'open') + '" data-id="' + esc(d.id) + '">' + esc(d.title) + '</button><div class="m">' + meta + '</div></div>' + pill(d.status) + '</div>';
}
// After a change, update the document everywhere it's listed, then reload the lists.
function changed(row) {
  if (row) Object.values(lists).map(l => l.rows).concat([D.recent]).forEach(rows => { const at = rows.findIndex(d => d.id === row.id); if (at > -1) rows[at] = Object.assign({}, rows[at], row); });
  Object.keys(lists).forEach(k => { lists[k].at = 0; drawList(k); });
  loadedAt = 0;
  if (document.querySelector('[data-doclist=page]')) fetchList('page');
}

/* ---------- Overview, library and client record ---------- */
const tplBtn = t => '<button type="button" class="doc-tpl" data-a="doc" data-do="new" data-key="' + esc(t.key) + '" aria-current="' + !!(E && E.key === t.key) + '"><b>' + esc(t.name) + '</b><span class="mini">' + esc(t.description) + '</span></button>';
const fileBtn = (act, label, f) => '<button type="button" class="btn sm" data-a="doc" data-do="' + act + '" data-id="' + esc(f.id) + '" aria-label="' + label + ' ' + esc(f.title) + '">' + label + '</button>';
const fileRow = f => '<div class="doc-file"><div><b>' + esc(f.title) + '</b><div class="mini">' + esc(f.note) + (isExcel(f) ? ' · Excel' : ' · PDF') + '</div></div><div class="doc-fileacts">' +
  fileBtn('fileview', 'View', f) + (fileCopy(f) ? fileBtn('fileedit', 'Edit', f) : '') + fileBtn('file', 'Download', f) + '</div></div>';
const seg = (cur, opts, more) => '<div class="doc-seg" role="group" aria-label="Choose what to show">' + (E ? '<button type="button" class="btn doc-back" data-a="doc" data-do="close" aria-label="All documents">←</button>' : '') + opts.map(o => '<button type="button" class="btn" data-a="doc" data-do="seg" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>').join('') + (more || '') + '</div>';
function notReady() {
  if (D.status === 'setup') return emptyState('Documents is not switched on yet', isAdmin() ? 'In the console project\'s Supabase SQL editor, run <b>console-documents.sql</b>, <b>console-documents-2.sql</b>, then the private <b>console-documents-seed.sql</b>. Then reload this page.' : 'An admin needs to finish setting it up.');
  if (D.status === 'error') return emptyState('Couldn\'t load documents', 'Check your connection and try again.', '<button type="button" class="btn" data-a="reload">Reload</button>');
  return '<div class="sub">Loading documents…</div>';
}
function card() {
  ensure();
  const head = '<div class="panel-h"><h2>Documents</h2><button type="button" class="btn sm" data-a="doc" data-do="page">Open</button></div>';
  if (D.status !== 'ready') return '<div class="panel doc-card">' + head + notReady() + '</div>';
  return '<div class="panel doc-card">' + head + '<h3>Make a document</h3><div class="doc-grid">' + myTemplates().map(tplBtn).join('') + '</div>' +
    '<h3>Recent</h3>' + (D.recent.length ? '<div class="list">' + D.recent.map(d => docRow(d)).join('') + '</div>' : '<div class="sub">Documents you save will show here.</div>') +
    '<h3>Ready-made files</h3><div class="doc-files">' + D.files.map(fileRow).join('') + '</div></div>';
}
function recordTab(c) {
  ensure();
  if (D.status !== 'ready') return notReady();
  return '<div class="doc-grid short">' + myTemplates().map(t => '<button type="button" class="doc-tpl" data-a="doc" data-do="new" data-key="' + esc(t.key) + '" data-client="' + esc(c.id) + '"><b>+ ' + esc(t.name) + '</b></button>').join('') + '</div>' + listBox('client:' + c.id);
}
function page() {
  ensure();
  if (D.status !== 'ready') return notReady();
  if (F) return viewerHtml();
  if (T) return templateEditor();
  const cats = [...new Set(myTemplates().map(t => t.category))];
  const lib = '<aside class="panel doc-lib" data-part="make"><h2>Make a document</h2>' + cats.map(c => '<h3>' + esc(c) + '</h3>' + myTemplates().filter(t => t.category === c).map(tplBtn).join('')).join('') + '</aside>';
  const tools = isAdmin() ? '<div class="acts"><button type="button" class="btn" data-a="doc" data-do="agency">Agency details</button><button type="button" class="btn" data-a="doc" data-do="templates">Templates</button></div>' : '';
  if (E) return '<div class="doc-app editing" data-view="' + editView + '">' + seg(editView, [['form', 'Details'], ['paper', 'Paper'], ['send', 'Actions']], locked() ? '' : '<button type="button" class="btn primary" data-a="doc" data-do="save">Save</button>') + lib +
    '<section class="panel doc-form" id="docForm" data-part="form">' + formHtml() + '</section><section class="panel" id="docStage" data-part="paper">' + stageHtml() + '</section></div>';
  const opt = (v, l, cur) => '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  return '<div class="doc-app" data-view="' + libView + '">' + seg(libView, [['make', 'Make'], ['saved', 'Saved'], ['files', 'Files']]) + lib + '<section class="panel" data-part="saved"><div class="panel-h"><h2>Saved documents</h2>' + tools + '</div><div class="formgrid"><div class="fld"><label for="docQ">Search</label><input id="docQ" type="search" data-df="q" value="' + esc(filters.q) + '" placeholder="Title, client or number"></div>' +
    '<div class="fld"><label for="docC">Client</label><select id="docC" data-df="client">' + opt('', 'All clients', filters.client) + x.state().clients.map(c => opt(c.id, c.name, filters.client)).join('') + '</select></div>' +
    '<div class="fld"><label for="docS">Status</label><select id="docS" data-df="status">' + opt('', 'All', filters.status) + Object.keys(STATUS).map(s => opt(s, STATUS[s][0], filters.status)).join('') + '</select></div></div>' + listBox('page') + '</section>' +
    '<section class="panel" data-part="files"><h2>Ready-made files</h2><div class="sub">Edit opens a copy. The original file stays the same.</div><div class="doc-files">' + D.files.map(fileRow).join('') + '</div></section></div>';
}

/* ---------- viewing a ready-made file ---------- */
// The pages are drawn once and kept in F.el. mounted() puts them back each time the screen is redrawn.
function viewerHtml() {
  const f = F.file;
  return '<div class="panel-h"><button type="button" class="btn sm" data-a="doc" data-do="fileback">← Back</button><div class="acts">' + (fileCopy(f) ? fileBtn('fileedit', 'Edit', f) : '') + fileBtn('file', 'Download', f) + (isExcel(f) ? '' : '<button type="button" class="btn sm" data-a="doc" data-do="zoom" aria-pressed="' + F.el.classList.contains('zoom') + '">' + zoomText() + '</button>') + '</div></div>' +
    '<div class="panel" style="margin-top:12px"><h2>' + esc(f.title) + '</h2>' + (isExcel(f) ? '<div class="sub">Formulas aren\'t calculated here. Download the Excel file to use them.</div>' : '') + '<div id="docViewSlot"></div></div>';
}
const zoomText = () => F.el.classList.contains('zoom') ? 'Zoom out' : 'Zoom in';
function mounted() { const el = $('#docViewSlot'); if (el && F && F.el.parentNode !== el) el.replaceChildren(F.el); }
function closeView() { if (F && F.task) F.task.destroy().catch(() => {}); F = null; }
async function viewFile(id) {
  const file = D.files.find(y => y.id === id);
  if (!file) return;
  closeView();
  const me = F = {file, el: document.createElement('div'), task: null};
  me.el.className = 'doc-view';
  me.el.innerHTML = '<div class="sub" role="status">Opening…</div>';
  x.goTo({portal: 'staff', tab: 'documents', rec: null});
  try {
    const url = await signedUrl(file.storage_path);
    if (!url) throw new Error('missing');
    const res = await fetch(url);
    if (!res.ok) throw new Error('download');
    const data = await res.arrayBuffer();
    if (F !== me) return;
    if (isExcel(file)) {
      const sheets = await C.readXlsx(data);
      if (F === me) me.el.innerHTML = sheets.map(s => '<h3>' + esc(s.name) + '</h3><div class="doc-sheet" tabindex="0" role="region" aria-label="' + esc(s.name) + '">' + C.sheetHtml(s) + '</div>').join('');
    } else await drawPdf(data, me);
  } catch (e) {
    if (F === me) me.el.innerHTML = '<div class="note" role="status">This file can\'t be shown here. Try Download instead.</div>';
  }
}
// The PDF library is served from this site and only loads when someone opens a PDF. It works on phones too.
async function drawPdf(data, me) {
  const at = '/db/vendor/pdfjs-4.10.38/', lib = await import(at + 'pdf.min.mjs');
  if (F !== me) return;
  lib.GlobalWorkerOptions.workerSrc = at + 'pdf.worker.min.mjs';
  // Use the supplied fonts, so a file looks the same on every device. Never run code from inside a PDF.
  me.task = lib.getDocument({data, isEvalSupported: false, useSystemFonts: false, standardFontDataUrl: at + 'fonts/'});
  const pdf = await me.task.promise, count = Math.min(pdf.numPages, 40);
  for (let n = 1; n <= count; n++) {
    if (F !== me) return;
    const pg = await pdf.getPage(n), view = pg.getViewport({scale: 1400 / pg.getViewport({scale: 1}).width}), canvas = document.createElement('canvas');
    canvas.width = Math.floor(view.width); canvas.height = Math.floor(view.height);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', me.file.title + ', page ' + n + ' of ' + pdf.numPages);
    await pg.render({canvasContext: canvas.getContext('2d'), viewport: view}).promise;
    if (F !== me) return;
    if (n === 1) me.el.replaceChildren();
    me.el.append(canvas);
  }
  if (pdf.numPages > count) me.el.insertAdjacentHTML('beforeend', '<div class="note">Only the first ' + count + ' pages are shown. Download the file to see the rest.</div>');
}

/* ---------- the document editor ---------- */
function newData() {
  const a = D.agency, today = iso(Date.now());
  return {doc_date: today, client_name: '', contact: '', phone: '', email: '', address: '', client_gst: '', services: [C.VIDEO], services_custom: '', deliverables: '',
    plan: 'monthly', fee: C.feeFor(a, 'monthly'), start: today, end: '', payment_schedule: '', resched: str(a.reschedule_fee), extra: str(a.extra_revision_fee),
    inv_no: '', inv_date: today, inv_due: iso(Date.now() + 7 * 864e5), items: [{d: '', q: '1', r: ''}], gst_on: false, gst_rate: '18', pay: a.payment_details || '', inv_notes: '',
    rcpt_no: '', rcpt_date: today, rcpt_amount: '', rcpt_mode: 'UPI', rcpt_towards: '', rcpt_balance: '',
    rep_month: new Date().toLocaleDateString('en-IN', {month: 'long', year: 'numeric'}), rep_delivered: '', rep_views: '', rep_likes: '', rep_saves: '', rep_highlights: '', rep_next: ''};
}
const str = v => v == null ? '' : String(v);
const groupsOf = () => (tplOf(E.key) || {}).field_groups || [];
const kind = () => groupsOf().includes('invoice') ? 'invoice' : groupsOf().includes('receipt') ? 'receipt' : '';
const locked = () => E.status === 'signed' || (E.billing && !isAdmin());
const leaveOk = () => !((E && E.unsaved) || (T && T.unsaved)) || window.confirm('You have unsaved changes. Leave without saving them?');

function fillClient(c) {
  const s = E.S, plan = Object.keys(C.PLANS).find(k => C.PLANS[k].m === c.months) || 'once';
  Object.assign(s, {client_name: c.name, contact: c.contact || '', phone: c.phone || '', email: c.email || '', address: c.address || '', services: [C.SERVICE_MAP[c.service] || 'Other'],
    plan, fee: c.fee ? String(c.fee) : C.feeFor(D.agency, plan), start: iso(c.start), end: c.end ? iso(c.end) : ''});
  if (kind() === 'invoice' && !E.invoice_id && s.items.length < 2) s.items = [{d: C.PLANS[plan].label + (c.months ? ' plan: ' : ': ') + s.services.join(', '), q: '1', r: s.fee}];
}
function openNew(key, cid, inv) {
  const t = tplOf(key);
  if (!t || (isBilling(t) && !isAdmin()) || !leaveOk()) return;
  T = null; closeView(); editView = isFileCopy(t) ? 'paper' : 'form';
  E = {id: uid(), key, S: newData(), html: '', title: '', client_id: null, status: 'draft', shared: false, billing: isBilling(t), doc_no: '', invoice_id: null, signed_path: null,
    updated_at: null, sent_via: '', manual: false, unsaved: false, saved: false, rev: 0};
  if (inv) Object.assign(E, {invoice_id: inv.id, linkedNo: inv.no, unsaved: true});
  if (kind() === 'invoice') E.S.inv_no = inv ? inv.no : C.PENDING_NO;
  if (kind() === 'receipt') E.S.rcpt_no = C.PENDING_NO;
  const c = client(cid);
  if (c) { E.client_id = c.id; fillClient(c); }
  if (inv) Object.assign(E.S, {items: [{d: E.S.services.join(', ') || 'Services', q: '1', r: String(inv.amount)}], inv_due: iso(inv.due)});
  regen();
  x.goTo({portal: 'staff', tab: 'documents', rec: null});
}
async function openSaved(id) {
  if (E && E.id === id && !E.unsaved) { closeView(); x.goTo({portal: 'staff', tab: 'documents', rec: null}); return; }
  if (!leaveOk()) return;
  const r = await sb.from('generated_documents').select(LIST + ',data,html').eq('id', id).limit(1);
  if (r.error || !r.data.length) { toast(r.error ? 'Couldn\'t open it. Check your connection and try again.' : 'That document is no longer available.'); return; }
  const d = r.data[0];
  if (D.status !== 'ready') await load();
  T = null; closeView(); editView = 'paper';
  E = {id: d.id, key: d.template_key, S: Object.assign(newData(), d.data), html: clean(d.html), title: d.title, client_id: d.client_id, status: d.status, shared: d.shared_with_client, billing: d.billing,
    doc_no: d.doc_no || '', invoice_id: d.invoice_id, signed_path: d.signed_path, updated_at: d.updated_at, sent_via: d.sent_via, manual: true, unsaved: false, saved: true, rev: 0};
  x.goTo({portal: 'staff', tab: 'documents', rec: null});
}
// A Finance invoice has one document. Open it if it's already there.
async function openInvoice(id) {
  const inv = x.state().invoices.find(i => i.id === id), r = await sb.from('generated_documents').select('id').eq('invoice_id', id).limit(1);
  if (r.error) { toast(NOT_SET_UP.includes(r.error.code) ? 'Documents is not set up yet.' : 'Couldn\'t check this invoice. Try again.'); return; }
  if (r.data.length) return openSaved(r.data[0].id);
  if (D.status !== 'ready') await load();
  const t = tplOf('invoice') || D.tpls.find(y => y.field_groups.includes('invoice'));
  if (!t) { toast('Documents is not set up yet.'); return; }
  openNew(t.key, inv.c, inv);
}

function regen() {
  const t = tplOf(E.key);
  if (!t) return;
  E.html = clean(C.merge(t.html, C.derive(E.S, D.agency)));
  E.manual = false;
  const el = $('#docPaper');
  if (el) el.innerHTML = E.html;
}
function touched() {
  if (locked()) return;
  E.rev++; E.unsaved = true;
  if (!E.manual) regen();
  showState();
}
function showState() {
  const b = $('#docBanner'), s = $('#docState');
  if (b) b.classList.toggle('on', E.manual && !locked() && !!tplOf(E.key) && E.unsaved);
  if (s) s.innerHTML = stateHtml();
}
const stateHtml = () => pill(E.status) + (E.shared ? ' <span class="pill accent">Shared with client</span>' : '') + ' <span class="sub">' + (E.saving ? 'Saving…' : E.unsaved ? 'Not saved' : E.saved ? 'Saved' : 'New') + '</span>';

const input = (k, label, type, extra) => {
  const v = esc(E.S[k]), id = 'dk-' + k, dis = locked() ? ' disabled' : '';
  return '<div class="fld"><label for="' + id + '">' + label + '</label>' + (type === 'area' ? '<textarea id="' + id + '" data-dk="' + k + '"' + dis + '>' + v + '</textarea>'
    : '<input id="' + id + '" type="' + (type || 'text') + '" data-dk="' + k + '" value="' + v + '"' + (extra || '') + dis + '>') + '</div>';
};
const pick = (k, label, opts) => '<div class="fld"><label for="dk-' + k + '">' + label + '</label><select id="dk-' + k + '" data-dk="' + k + '"' + (locked() ? ' disabled' : '') + '>' + opts.map(o => '<option value="' + esc(o[0]) + '"' + (E.S[k] === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></div>';
const two = (...h) => '<div class="doc-two">' + h.join('') + '</div>';
function formHtml() {
  const t = tplOf(E.key), g = groupsOf(), dis = locked() ? ' disabled' : '', n = ' inputmode="decimal"';
  let h = '<div class="panel-h doc-formback"><button type="button" class="btn sm" data-a="doc" data-do="close">← All documents</button></div><h2>' + esc(t ? t.name : E.title) + '</h2>';
  if (E.status === 'signed') h += '<div class="note">This document is signed, so it can\'t be changed. Use Make a copy to start a new version.</div>';
  else if (!t) h += '<div class="note">This template was deleted. You can still edit the paper.</div>';
  else if (isFileCopy(t)) {
    const f = D.files.find(y => copyKey(y) === t.key);
    h += '<div class="note">This is a copy, so the original file stays the same. Click the paper to edit it, then save, download or send it.' +
      (f && isExcel(f) && !E.billing ? ' <b>Formulas don\'t work in this copy.</b> For automatic totals, download the Excel file.' : '') + '</div>';
  }
  h += input('doc_date', 'Document date', 'date');
  if (g.includes('client')) h += '<h3>Client</h3><div class="fld"><label for="dk-pick">Saved client' + (E.billing ? '' : ' (optional)') + '</label><select id="dk-pick" data-dpick' + (E.doc_no || E.invoice_id ? ' disabled' : dis) + '><option value="">' + (E.billing ? 'Choose a client' : 'Type the details below') + '</option>' +
    x.state().clients.map(c => '<option value="' + esc(c.id) + '"' + (E.client_id === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></div>' +
    input('client_name', 'Client or business name') + input('contact', 'Contact person') + two(input('phone', 'Phone / WhatsApp', 'tel'), input('email', 'Email', 'email')) + input('address', 'Address') + (kind() === 'invoice' ? input('client_gst', 'Client GSTIN (optional)') : '');
  if (g.includes('services')) h += '<h3>Services</h3>' + C.SERVICES.map(s => '<label class="doc-check"><input type="checkbox" data-dsvc="' + esc(s) + '"' + (E.S.services.includes(s) ? ' checked' : '') + dis + '> ' + esc(s) + '</label>').join('') + input('services_custom', 'Other services (separate with commas)') + input('deliverables', 'What is included');
  if (g.includes('plan')) h += '<h3>Plan</h3>' + pick('plan', 'Plan', Object.keys(C.PLANS).map(k => [k, C.PLANS[k].label])) + two(input('fee', 'Fee in rupees', 'text', n), input('start', 'Start date', 'date')) + input('end', 'End or delivery date (optional)', 'date');
  if (g.includes('amounts')) h += '<h3>Agreed amounts</h3>' + input('payment_schedule', 'Payment schedule') + two(input('resched', 'Rescheduling fee', 'text', n), input('extra', 'Extra revision fee', 'text', n));
  if (kind() === 'invoice') h += '<h3>Invoice</h3><div class="sub">' + (E.doc_no || E.linkedNo ? 'Number: <b>' + esc(E.doc_no || E.linkedNo) + '</b>' : 'The number is set when you save. Saving also adds this invoice to Invoices.') + '</div>' + two(input('inv_date', 'Invoice date', 'date'), input('inv_due', 'Due date', 'date')) +
    '<div class="mini">Items: description, quantity and rate</div>' + E.S.items.map((r, i) => '<div class="doc-item">' + [['d', 'Description', ''], ['q', 'Quantity', n], ['r', 'Rate', n]].map(f => '<input type="text" data-ditem="' + i + '" data-f="' + f[0] + '" value="' + esc(r[f[0]]) + '" placeholder="' + f[1] + '" aria-label="' + f[1] + ' ' + (i + 1) + '"' + f[2] + dis + '>').join('') +
      '<button type="button" class="btn sm" data-a="doc" data-do="itemdel" data-n="' + i + '" aria-label="Remove item ' + (i + 1) + '"' + dis + '>×</button></div>').join('') + '<div><button type="button" class="btn sm" data-a="doc" data-do="itemadd"' + dis + '>+ Add item</button></div>' +
    '<label class="doc-check"><input type="checkbox" data-dgst' + (E.S.gst_on ? ' checked' : '') + dis + '> Add GST</label>' + (E.S.gst_on ? input('gst_rate', 'GST rate %', 'text', n) : '') + input('pay', 'Payment details', 'area') + input('inv_notes', 'Notes', 'area');
  if (kind() === 'receipt') h += '<h3>Receipt</h3><div class="sub">' + (E.doc_no ? 'Number: <b>' + esc(E.doc_no) + '</b>' : 'The number is set when you save.') + ' A receipt doesn\'t mark the invoice as paid.</div>' + input('rcpt_date', 'Date', 'date') + input('rcpt_amount', 'Amount received', 'text', n) +
    pick('rcpt_mode', 'Payment mode', ['UPI', 'Bank transfer', 'Cash', 'Cheque', 'Card'].map(m => [m, m])) + input('rcpt_towards', 'Towards (such as an invoice number)') + input('rcpt_balance', 'Balance pending (optional)', 'text', n);
  if (g.includes('report')) h += '<h3>Report</h3>' + input('rep_month', 'Month') + input('rep_delivered', 'Work delivered') + two(input('rep_views', 'Total views'), input('rep_likes', 'Likes')) + input('rep_saves', 'Saves') + input('rep_highlights', 'Highlights', 'area') + input('rep_next', 'Improvements and next steps', 'area');
  return h;
}
function stageHtml() {
  const b = (act, label, cls) => '<button type="button" class="btn ' + (cls || '') + '" data-a="doc" data-do="' + act + '">' + label + '</button>', lock = locked();
  const edit = [['bold', '<b>B</b>', 'Bold'], ['italic', '<i>I</i>', 'Italic'], ['underline', '<u>U</u>', 'Underline'], ['insertUnorderedList', 'List', 'Bulleted list'], ['undo', 'Undo', 'Undo']];
  return '<div id="docState" aria-live="polite">' + stateHtml() + '</div><div class="doc-bar doc-acts">' + (lock ? '' : b('save', 'Save', 'primary')) + b('pdf', 'Download PDF') + b('word', 'Download Word') + b('copy', 'Copy text') + b('wa', 'WhatsApp') + b('mail', 'Email') + '</div>' +
    '<div class="doc-bar doc-acts">' + (E.client_id ? b('share', E.shared ? 'Stop sharing' : 'Share to client portal') : '') +
    (E.status === 'signed' ? b('signedopen', 'Open signed copy') + (isAdmin() ? b('unsign', 'Undo signed') : '') : b('sign', 'Upload signed copy')) + (tplOf(E.key) ? b('dup', 'Make a copy') : '') +
    (E.saved && E.status !== 'signed' ? b('del', 'Delete', 'danger') : '') + '</div>' +
    (lock ? '' : '<div class="doc-bar" role="toolbar" aria-label="Format text">' + edit.map(c => '<button type="button" class="btn sm" data-a="doc" data-do="cmd" data-cmd="' + c[0] + '" aria-label="' + c[2] + '">' + c[1] + '</button>').join('') + '<span class="mini">Click the paper to edit it.</span></div>') +
    '<div class="doc-banner' + (E.manual && !lock && tplOf(E.key) && E.unsaved ? ' on' : '') + '" id="docBanner"><span>This paper keeps its saved text and your edits. Changing the fields won\'t change it.</span>' + b('regen', 'Refresh from fields', 'sm') + '</div>' +
    '<div class="doc-paperwrap"><div class="dc-paper" id="docPaper"' + (lock ? '' : ' contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true"') + ' aria-label="Document">' + clean(E.html) + '</div></div>';
}

const numberText = () => E.doc_no || E.linkedNo || C.PENDING_NO;
function titleOf() {
  if (!tplOf(E.key)) return E.title;
  return (tplOf(E.key).name + (E.billing ? ' ' + numberText() : '') + (E.S.client_name.trim() ? ' - ' + E.S.client_name.trim() : '')).slice(0, 200);
}
// Returns true once everything is saved.
async function save() {
  const doc = E;
  if (!doc) return false;
  if (doc.saving) return doc.saving;
  if (locked() || (doc.saved && !doc.unsaved)) return true;
  doc.saving = saveNow(doc).catch(e => { toast('Not saved: ' + e.message); return false; }).finally(() => { doc.saving = null; if (E === doc) showState(); });
  showState();
  return doc.saving;
}
async function saveNow(doc) {
  const rev = doc.rev, html = clean(doc.html), k = kind();
  let total = null;
  if (doc.billing) {
    if (!doc.client_id) throw new Error('choose a saved client first.');
    total = k === 'invoice' ? C.totals(doc.S).total : C.num(doc.S.rcpt_amount);
    if (!(total > 0)) throw new Error('enter an amount above 0.');
    // Compare with what is printed, so the paper and Finance always match.
    const box = document.createElement('div');
    box.innerHTML = html;
    if (!box.textContent.includes(C.inr(total)) || !box.textContent.includes(numberText())) throw new Error('the number or total on the paper doesn\'t match the fields. Use Refresh from fields, then save again.');
  }
  const r = await api('save', {id: doc.id, template_key: doc.key, client_id: doc.client_id, title: titleOf(), data: doc.S, html, updated_at: doc.updated_at, billing: doc.billing, invoice_id: doc.saved ? null : doc.invoice_id, total});
  const first = !doc.saved;
  Object.assign(doc, {saved: true, title: r.title, status: r.status, shared: r.shared_with_client, updated_at: r.updated_at, doc_no: r.doc_no || '', invoice_id: r.invoice_id || null, unsaved: doc.rev !== rev});
  if (doc.billing && doc.doc_no) {
    doc.S[k === 'invoice' ? 'inv_no' : 'rcpt_no'] = doc.doc_no;
    if (doc.html.includes(C.PENDING_NO)) {
      doc.html = doc.html.split(C.PENDING_NO).join(doc.doc_no);
      if (E === doc && $('#docPaper')) $('#docPaper').innerHTML = clean(doc.html);
    }
    if (r.invoice_id) x.setInvoice({id: r.invoice_id, c: doc.client_id, no: doc.doc_no, amount: Number(r.invoice_amount), due: new Date(r.invoice_due).getTime()});
  }
  changed({id: doc.id, title: doc.title, status: doc.status, shared_with_client: doc.shared, updated_at: doc.updated_at});
  if (E === doc) { if (first) x.render(); else redrawStage(); }
  if (!doc.unsaved) toast('Saved');
  return !doc.unsaved;
}
function redrawStage() {
  const el = $('#docStage');
  if (el && !el.contains(document.activeElement)) el.innerHTML = stageHtml(); else showState();
}

// Show the change straight away, and undo it if the save fails.
async function setStatus(action, body, now) {
  const doc = E, before = {status: doc.status, shared: doc.shared, sent_via: doc.sent_via};
  Object.assign(doc, now);
  x.render();
  try {
    const r = await api(action, Object.assign({id: doc.id}, body));
    Object.assign(doc, {status: r.status, shared: r.shared_with_client, sent_via: r.sent_via, signed_path: r.signed_path, updated_at: r.updated_at});
    changed(r);
    if (E === doc) x.render();
    return true;
  } catch (e) {
    Object.assign(doc, before);
    if (E === doc) x.render();
    toast('Not changed: ' + e.message);
    return false;
  }
}

/* ---------- download and send ---------- */
// Load the logo early, so it's ready for PDFs and Word files. A document still downloads if the logo can't load.
const logo = new Image();
logo.src = '/db/logo-full.png';
let logoFile = null;
const logoBytes = () => logoFile || (logoFile = fetch(logo.src).then(r => { if (!r.ok) throw new Error('logo'); return r.arrayBuffer(); }).then(b => new Uint8Array(b)).catch(() => { logoFile = null; return null; }));
const fileName = t => String(t).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Document';
async function printDoc(title, html) {
  await logo.decode().catch(() => {});
  let el = $('#printRoot');
  if (!el) { el = document.createElement('div'); el.id = 'printRoot'; document.body.appendChild(el); }
  el.innerHTML = '<div class="dc-paper">' + clean(html) + '</div>';
  const old = document.title;
  let timer;
  const done = () => { clearTimeout(timer); document.title = old; document.body.classList.remove('doc-print'); window.removeEventListener('afterprint', done); };
  document.title = fileName(title); // suggested name for the PDF
  document.body.classList.add('doc-print');
  window.addEventListener('afterprint', done);
  timer = setTimeout(done, 120000);
  window.print();
}
async function wordDoc(title, html) {
  const png = await logoBytes();
  const el = document.createElement('div');
  el.innerHTML = clean(html);
  x.saveFile(new File([C.docx(el, png)], fileName(title) + '.docx', {type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}), 'Word file downloaded');
}
// The only place documents are sent from. To send PDFs automatically later (WhatsApp Cloud API or email),
// add the document to a sending queue here instead of opening the app.
function deliver(via, doc, win) {
  const a = D.agency, name = doc.title, who = doc.S.contact || doc.S.client_name;
  const text = 'Hi' + (who ? ' ' + who : '') + ',\n\nSharing the ' + name + ' from ' + a.name + '. The PDF is attached.\n\nThank you' + (a.representative ? ',\n' + a.representative : '');
  if (via === 'WhatsApp') {
    const url = 'https://wa.me/' + x.waNumber(doc.S.phone) + '?text=' + encodeURIComponent(text);
    if (win) win.location.href = url; else location.href = url;
  } else location.href = 'mailto:' + encodeURIComponent(doc.S.email.trim()) + '?subject=' + encodeURIComponent(name + ' | ' + a.name) + '&body=' + encodeURIComponent(text);
}
async function sendDoc(via) {
  // Open the tab during the tap, or the browser may block it.
  const win = via === 'WhatsApp' ? window.open('', '_blank') : null;
  if (win) win.opener = null;
  if (!await save()) { if (win) win.close(); return; }
  const doc = E;
  deliver(via, doc, win);
  toast('Attach the PDF before you send it.');
  if (await setStatus('sent', {via}, {status: doc.status === 'signed' ? 'signed' : 'sent', sent_via: via})) x.note('sent ' + doc.title + ' by ' + via, doc.client_id);
}
async function signedUrl(path, download) {
  const {data, error} = await sb.storage.from('documents').createSignedUrl(path, 60, download ? {download} : undefined);
  if (error || !data) { toast('That file isn\'t available. Check that it was uploaded to the documents bucket.'); return ''; }
  return data.signedUrl;
}
const TYPES = {'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
function chooseSigned() {
  const doc = E, el = document.createElement('input');
  el.type = 'file'; el.accept = Object.keys(TYPES).join(); el.hidden = true;
  el.addEventListener('cancel', () => el.remove());
  el.addEventListener('change', async () => {
    const f = el.files[0];
    el.remove();
    if (!f || E !== doc) return;
    if (!TYPES[f.type]) { toast('Choose a PDF, JPG, PNG or WebP file'); return; }
    if (!f.size || f.size > 10485760) { toast('Choose a file smaller than 10 MB'); return; }
    if (!await save()) return;
    toast('Uploading the signed copy…');
    const path = 'signed/' + doc.id + '/' + uid() + '.' + TYPES[f.type];
    const {error} = await sb.storage.from('documents').upload(path, f, {contentType: f.type, upsert: false});
    if (error) { toast('Couldn\'t upload the signed copy. Try again.'); return; }
    if (E !== doc) { toast('The document was closed, so it wasn\'t marked as signed. Open it and upload again.'); return; }
    if (await setStatus('signed', {path, updated_at: doc.updated_at}, {status: 'signed'})) { x.note('added the signed copy of ' + doc.title, doc.client_id); toast('Marked as signed'); }
  });
  document.body.appendChild(el);
  el.click();
}

/* ---------- client portal ---------- */
function portal(c) {
  if (V && V.cid !== c.id) V = null;
  if (V) return '<div><button type="button" class="btn sm" data-a="doc" data-do="viewback">← Documents</button></div><div class="panel"><div class="panel-h"><h2>' + esc(V.title) + '</h2><div class="acts"><button type="button" class="btn primary" data-a="doc" data-do="viewpdf">Download PDF</button><button type="button" class="btn" data-a="doc" data-do="viewword">Download Word</button></div></div><div class="doc-paperwrap"><div class="dc-paper">' + clean(V.html) + '</div></div></div>';
  return '<div class="panel"><h2>Your documents</h2>' + listBox('portal:' + c.id) + '</div>';
}
async function view(id) {
  const cid = x.pane().client, r = await sb.from('generated_documents').select('id,title,html').eq('id', id).eq('client_id', cid).eq('shared_with_client', true).limit(1);
  if (r.error || !r.data.length) { toast(r.error ? 'Couldn\'t open it. Check your connection and try again.' : 'This document is no longer shared.'); fetchList('portal:' + cid); return; }
  V = {cid, title: r.data[0].title, html: r.data[0].html};
  x.render(); window.scrollTo(0, 0);
}

/* ---------- agency details (admins only) ---------- */
function agencySide(p) {
  return '<div class="sub">These details fill new documents. Saved documents don\'t change. Anything left empty prints as a blank line.</div><div class="formgrid">' + AGENCY.map(f => x.fld(p, f[1], 'ag_' + f[0], f[2])).join('') + '</div>' +
    '<div class="fld"><label for="agPay">Payment details (UPI or bank)</label><textarea id="agPay" class="doc-text" data-draft="ag_payment_details">' + esc(x.drafts.ag_payment_details) + '</textarea></div>';
}
async function saveAgency() {
  const btn = $('#sideFoot [type=submit]'), agency = {};
  AGENCY.map(f => f[0]).concat('payment_details').forEach(k => { agency[k] = str(x.drafts['ag_' + k]).trim(); });
  if (btn) btn.disabled = true;
  try {
    const old = D.agency;
    D.agency = await api('agency', {agency});
    x.closeOverlay();
    // Update the open document only if it has never been saved, and keep anything already typed.
    if (E && !E.saved && !E.saving) {
      [['pay', 'payment_details'], ['resched', 'reschedule_fee'], ['extra', 'extra_revision_fee']].forEach(([k, a]) => { if (E.S[k] === str(old[a])) E.S[k] = str(D.agency[a]); });
      if (E.S.fee === C.feeFor(old, E.S.plan)) E.S.fee = C.feeFor(D.agency, E.S.plan);
      if (!E.manual) regen();
    }
    x.render(); toast('Agency details saved');
  } catch (e) {
    toast('Not saved: ' + e.message);
    if (btn && btn.isConnected) btn.disabled = false;
  }
}

/* ---------- templates (admins only) ---------- */
function editTemplate(t, copy) {
  if (!leaveOk()) return;
  E = null;
  T = {id: copy ? null : t.id, key: copy || !t.key ? '' : t.key, name: copy ? t.name + ' (copy)' : t.name, category: t.category, description: t.description, field_groups: t.field_groups.slice(), html: t.html, is_system: !copy && !!t.is_system, unsaved: !!copy};
  x.render(); window.scrollTo(0, 0);
}
const templatePreview = () => {
  const bad = C.checkTemplate(T.html);
  return bad ? '<div class="note">' + esc(bad) + '</div>' : '<div class="doc-paperwrap"><div class="dc-paper">' + clean(C.merge(T.html, C.derive(Object.assign(newData(), {client_name: 'Sample Client'}), D.agency))) + '</div></div>';
};
function templateEditor() {
  if (!isAdmin()) { T = null; return page(); }
  const back = '<div class="doc-bar"><button type="button" class="btn sm" data-a="doc" data-do="close">← All documents</button>';
  if (T.list) return back + '<button type="button" class="btn sm primary" data-a="doc" data-do="tnew">+ New template</button></div><div class="panel"><h2>Templates</h2><div class="list">' + D.tpls.map(t => '<div class="row keep"><div class="grow"><div class="t">' + esc(t.name) + '</div><div class="m">' + esc(t.category) + ' · ' + (t.is_system ? 'Built in' : 'Custom') + '</div></div>' +
    '<button type="button" class="btn sm" data-a="doc" data-do="tedit" data-key="' + esc(t.key) + '">Edit</button><button type="button" class="btn sm" data-a="doc" data-do="tcopy" data-key="' + esc(t.key) + '">Duplicate</button></div>').join('') + '</div></div>';
  const f = (k, l) => '<div class="fld"><label for="tk-' + k + '">' + l + '</label><input id="tk-' + k + '" type="text" data-tk="' + k + '" value="' + esc(T[k]) + '"></div>';
  return back + '<button type="button" class="btn sm" data-a="doc" data-do="templates">Templates</button><button type="button" class="btn sm primary" data-a="doc" data-do="tsave">Save template</button>' + (T.id && !T.is_system ? '<button type="button" class="btn sm danger" data-a="doc" data-do="tdel">Delete</button>' : '') + '</div>' +
    '<div class="panel"><h2>' + (T.id ? 'Edit template' : 'New template') + '</h2><div class="sub">Changes apply to new documents. Saved documents keep their text.</div><div class="formgrid">' + f('name', 'Name') + f('category', 'Category') + f('description', 'Description') + '</div>' +
    '<h3>Form sections' + (T.is_system ? ' (fixed for built-in templates)' : '') + '</h3><div class="doc-bar">' + GROUPS.map(g => '<label class="doc-check"><input type="checkbox" data-tg="' + g[0] + '"' + (T.field_groups.includes(g[0]) ? ' checked' : '') + (T.is_system ? ' disabled' : '') + '> ' + g[1] + '</label>').join('') + '</div></div>' +
    '<div class="cols"><div class="panel"><label for="tk-html"><b>Template HTML</b></label><textarea id="tk-html" class="doc-code" data-tk="html" spellcheck="false">' + esc(T.html) + '</textarea>' +
    '<div class="mini">Click a field to add it. Use {{#field}}…{{/field}} for text shown only when the field is filled, and {{^field}}…{{/field}} when it\'s empty.</div><div class="doc-fields">' +
    C.FIELDS.map(k => '<button type="button" class="btn sm" data-a="doc" data-do="tfield" data-key="' + k + '">' + k + '</button>').join('') + '</div></div><div class="panel"><b>Preview</b><div id="tplPreview">' + templatePreview() + '</div></div></div>';
}
async function saveTemplate() {
  const t = T, bad = C.checkTemplate(t.html);
  if (bad) { toast(bad); return; }
  if (t.saving) return;
  t.saving = true;
  if (!t.key) t.key = ((t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 45) || 'template') + '-' + uid().slice(0, 6));
  const sent = JSON.stringify([t.name, t.category, t.description, t.field_groups, t.html]);
  try {
    const row = await api('template_save', {id: t.id, template: {key: t.key, name: t.name, category: t.category, description: t.description, field_groups: t.field_groups, html: t.html}});
    const at = D.tpls.findIndex(y => y.id === row.id);
    if (at > -1) D.tpls[at] = row; else D.tpls.push(row);
    t.id = row.id;
    t.unsaved = sent !== JSON.stringify([t.name, t.category, t.description, t.field_groups, t.html]);
    toast('Template saved');
    if (T === t && !t.unsaved) x.render();
  } catch (e) { toast('Not saved: ' + e.message); } finally { t.saving = false; }
}

/* ---------- buttons and typing ---------- */
const act = {
  page: () => { closeView(); x.goTo({portal: 'staff', tab: 'documents', rec: null}); },
  seg: d => {
    if (E) editView = d.v; else libView = d.v;
    const app = $('.doc-app');
    app.dataset.view = d.v;
    app.querySelectorAll('[data-do=seg]').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === d.v));
    window.scrollTo(0, 0);
  },
  zoom: () => {
    const on = F.el.classList.toggle('zoom'), b = $('#panes [data-do=zoom]');
    b.textContent = zoomText(); b.setAttribute('aria-pressed', on);
  },
  fileview: d => viewFile(d.id),
  fileback: () => { closeView(); x.render(); window.scrollTo(0, 0); },
  fileedit: d => { const f = D.files.find(y => y.id === d.id), t = f && fileCopy(f); if (t) openNew(t.key); },
  new: d => openNew(d.key, d.client),
  open: d => openSaved(d.id),
  invoice: d => openInvoice(d.id),
  more: d => { if (!getList(d.key).busy) fetchList(d.key, true); },
  close: () => { if (leaveOk()) { if (E && E.saved) libView = 'saved'; E = T = null; x.render(); window.scrollTo(0, 0); } },
  save, regen: () => { E.rev++; E.unsaved = true; regen(); showState(); toast('Refreshed from fields'); },
  cmd: d => { const el = $('#docPaper'); if (document.activeElement !== el) el.focus(); document.execCommand('styleWithCSS', false, false); document.execCommand(d.cmd, false, null); },
  itemadd: () => { if (locked() || E.S.items.length >= 50) return; E.S.items.push({d: '', q: '1', r: ''}); $('#docForm').innerHTML = formHtml(); touched(); },
  itemdel: d => { if (locked()) return; E.S.items.splice(+d.n, 1); if (!E.S.items.length) E.S.items.push({d: '', q: '1', r: ''}); $('#docForm').innerHTML = formHtml(); touched(); },
  pdf: async () => { if (await save()) { toast('Choose Save as PDF in the print window'); printDoc(E.title, E.html); } },
  word: async () => { if (await save()) wordDoc(E.title, E.html); },
  copy: async () => { try { await navigator.clipboard.writeText($('#docPaper').innerText); toast('Text copied'); } catch (e) { toast('Couldn\'t copy. Select the text on the paper and copy it.'); } },
  wa: () => sendDoc('WhatsApp'),
  mail: () => sendDoc('Email'),
  share: async () => {
    const on = !E.shared;
    if (on && !await save()) return;
    if (!E.saved) return;
    const doc = E;
    if (await setStatus('share', {shared: on}, {shared: on})) { x.note((on ? 'shared ' : 'stopped sharing ') + doc.title, doc.client_id); toast(on ? 'Shared to the client portal' : 'No longer shared'); }
  },
  sign: chooseSigned,
  signedopen: async () => {
    const win = window.open('', '_blank');
    if (win) win.opener = null;
    const url = await signedUrl(E.signed_path);
    if (!url) { if (win) win.close(); } else if (win) win.location.href = url; else location.href = url;
  },
  unsign: async () => { if (window.confirm('Undo signed? The document will become a draft, and its signed copy will be unlinked.')) { const doc = E; if (await setStatus('unsign', {}, {status: 'draft'})) x.note('undid the signed status of ' + doc.title, doc.client_id); } },
  dup: () => {
    const from = E;
    if (!leaveOk()) return;
    from.unsaved = false;
    openNew(from.key, null);
    if (E === from) return;
    E.S = Object.assign(newData(), JSON.parse(JSON.stringify(from.S)), {inv_no: kind() === 'invoice' ? C.PENDING_NO : '', rcpt_no: kind() === 'receipt' ? C.PENDING_NO : ''});
    Object.assign(E, {client_id: from.client_id, unsaved: true});
    // Numbered documents need a new number, so their paper is made again from the fields.
    if (E.billing) regen(); else Object.assign(E, {html: from.html, manual: true});
    x.render(); toast('Copy ready. Save it when you\'re done.');
  },
  del: async () => {
    const doc = E;
    if (doc.saving || !window.confirm('Delete "' + doc.title + '"? This cannot be undone.' + (doc.invoice_id ? ' Its Finance invoice will be kept.' : ''))) return;
    try {
      await api('delete', {id: doc.id});
      D.recent = D.recent.filter(d => d.id !== doc.id);
      Object.values(lists).forEach(l => { l.rows = l.rows.filter(d => d.id !== doc.id); });
      if (E === doc) E = null;
      x.note('deleted ' + doc.title, doc.client_id);
      changed(); x.render(); toast('Document deleted');
    } catch (e) { toast('Not deleted: ' + e.message); }
  },
  file: async d => {
    const f = D.files.find(y => y.id === d.id), url = f && await signedUrl(f.storage_path, baseName(f));
    if (!url) return;
    const a = document.createElement('a');
    a.href = url; document.body.appendChild(a); a.click(); a.remove();
  },
  view: d => view(d.id),
  viewback: () => { V = null; x.render(); },
  viewpdf: () => printDoc(V.title, V.html),
  viewword: () => wordDoc(V.title, V.html),
  agency: () => {
    AGENCY.map(f => f[0]).concat('payment_details').forEach(k => { x.drafts['ag_' + k] = str(D.agency[k]); });
    x.openSide({kind: 'agency', id: 'agency'});
  },
  templates: () => { if (!leaveOk()) return; E = null; T = {list: true}; x.render(); },
  tnew: () => editTemplate({name: '', category: 'Custom', description: '', field_groups: ['client'], html: '<div class="dh"><div class="brand">{{agency_name}}</div><div class="dh-r">{{agency_address}}</div></div>\n<h1>New document</h1>\n<p>For {{client_name}}</p>\n'}),
  tedit: d => editTemplate(tplOf(d.key)),
  tcopy: d => editTemplate(tplOf(d.key), true),
  tsave: saveTemplate,
  tdel: async () => {
    const t = T;
    if (!window.confirm('Delete the template "' + t.name + '"? Documents made with it will be kept.')) return;
    try { await api('template_delete', {id: t.id}); D.tpls = D.tpls.filter(y => y.id !== t.id); T = {list: true}; x.render(); toast('Template deleted'); } catch (e) { toast('Not deleted: ' + e.message); }
  },
  tfield: d => {
    const el = $('#tk-html'), tag = C.RAW_FIELDS.includes(d.key) ? '{{{' + d.key + '}}}' : '{{' + d.key + '}}';
    el.focus(); el.setRangeText(tag, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', {bubbles: true}));
  }
};
// Keep the selected text when a formatting button is clicked.
document.addEventListener('mousedown', e => { if (e.target.closest('[data-do=cmd]')) e.preventDefault(); });
let searchTimer = 0, previewTimer = 0;
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset || {};
  if (el.id === 'docPaper' && E) { E.html = el.innerHTML; E.manual = true; E.rev++; E.unsaved = true; showState(); }
  else if (d.df) { filters[d.df] = el.value; clearTimeout(searchTimer); searchTimer = setTimeout(() => fetchList('page'), d.df === 'q' ? 300 : 0); }
  else if (T && d.tk) { T[d.tk] = el.value; T.unsaved = true; if (d.tk === 'html') { clearTimeout(previewTimer); previewTimer = setTimeout(() => { if (T && $('#tplPreview')) $('#tplPreview').innerHTML = templatePreview(); }, 250); } }
  else if (T && d.tg) { T.field_groups = GROUPS.map(g => g[0]).filter(g => g === d.tg ? el.checked : T.field_groups.includes(g)); T.unsaved = true; }
  else if (!E || locked()) return;
  else if (d.dk) {
    E.S[d.dk] = el.value;
    if (d.dk === 'plan') { const c = client(E.client_id); E.S.fee = c && c.fee && c.months === C.PLANS[el.value].m ? String(c.fee) : C.feeFor(D.agency, el.value); E.S.end = ''; redrawForm('#dk-plan'); }
    touched();
  } else if (d.ditem !== undefined) { E.S.items[+d.ditem][d.f] = el.value; touched(); }
  else if (d.dsvc) { E.S.services = C.SERVICES.filter(s => s === d.dsvc ? el.checked : E.S.services.includes(s)); touched(); }
  else if (d.dgst !== undefined) { E.S.gst_on = el.checked; redrawForm('[data-dgst]'); touched(); }
  else if (d.dpick !== undefined) {
    const c = client(el.value);
    E.client_id = c ? c.id : null;
    if (c) fillClient(c);
    redrawForm('#dk-pick'); touched(); redrawStage();
  }
});
function redrawForm(focus) { $('#docForm').innerHTML = formHtml(); const el = $('#docForm ' + focus); if (el) el.focus({preventScroll: true}); }
// Pasted text is cleaned too. Dropping things onto the paper is blocked.
document.addEventListener('paste', e => {
  const el = e.target.closest && e.target.closest('#docPaper');
  if (!el || !e.clipboardData) return;
  e.preventDefault();
  const html = e.clipboardData.getData('text/html');
  if (html) document.execCommand('insertHTML', false, clean(html)); else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
});
document.addEventListener('drop', e => { if (e.target.closest && e.target.closest('#docPaper')) e.preventDefault(); });
window.addEventListener('beforeunload', e => { if ((E && E.unsaved) || (T && T.unsaved)) { e.preventDefault(); e.returnValue = ''; } });

return {
  card, page, recordTab, portal, agencySide, saveAgency, mounted,
  run: d => { const f = act[d.do]; if (f) Promise.resolve(f(d)).catch(e => toast((e && e.message) || 'Something went wrong. Try again.')); }
};
};
