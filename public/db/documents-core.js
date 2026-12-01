// Documents: filling templates, checking them, and making Word files.
// Nothing here touches the page or the database, so tests can run it on its own.
(function (root) {
'use strict';

const PENDING_NO = '[Number set when saved]'; // console-documents-2.sql replaces this exact text with the real number
const BLANK = '<span class="dc-blank"></span>';
const VIDEO = 'Video content (reels)';
const SERVICES = [VIDEO, 'Website', 'Social media management', 'Ads / Meta ads', 'Branding / design', 'Other'];
const SERVICE_MAP = {'Video content': VIDEO, Website: 'Website', 'Social media': 'Social media management', Ads: 'Ads / Meta ads', Branding: 'Branding / design', Other: 'Other'};
const PLANS = {monthly: {label: 'Monthly', dur: '1 month', m: 1}, quarterly: {label: 'Quarterly', dur: '3 months', m: 3}, half: {label: 'Half-yearly', dur: '6 months', m: 6},
  annual: {label: 'Annual', dur: '12 months', m: 12}, once: {label: 'One-time project', dur: 'Until delivery', m: 0}};
const FEE_KEYS = {monthly: 'fee_monthly', quarterly: 'fee_quarterly', half: 'fee_half_yearly', annual: 'fee_annual'};

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const str = v => v == null ? '' : String(v);
function inr(v) {
  if (v === '' || v == null || !isFinite(Number(v))) return '';
  const n = Number(v);
  return '₹' + n.toLocaleString('en-IN', {minimumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0, maximumFractionDigits: 2});
}
function fdate(s) {
  const d = s ? new Date(s + 'T00:00:00') : null;
  return d && !isNaN(d) ? d.toLocaleDateString('en-IN', {day: 'numeric', month: 'long', year: 'numeric'}) : '';
}

/* ---------- filling templates ---------- */
// Works through the template once, so text typed by someone is never treated as a template field.
function merge(html, d) {
  const has = k => { const v = d[k]; return !(v === undefined || v === null || v === '' || v === false); };
  const block = /\{\{([#^])(\w+)\}\}((?:(?!\{\{[#^]\w+\}\})[\s\S])*?)\{\{\/\2\}\}/g;
  for (let before = null; before !== html;) { before = html; html = html.replace(block, (m, t, k, inner) => (t === '#') === has(k) ? inner : ''); }
  return html.replace(/\{\{\{(\w+)\}\}\}|\{\{(\w+)\}\}/g, (m, raw, k) => raw ? (has(raw) ? String(d[raw]) : BLANK) : has(k) ? esc(d[k]) : BLANK);
}

function totals(s) {
  const sub = round2((s.items || []).reduce((t, r) => t + num(r.q) * num(r.r), 0));
  const gst = s.gst_on ? round2(sub * num(s.gst_rate) / 100) : 0;
  return {sub, gst, total: round2(sub + gst)};
}
const feeFor = (a, plan) => FEE_KEYS[plan] ? str(a[FEE_KEYS[plan]]) : '';

// Turns the form (s) and agency details (a) into the values a template can use.
function derive(s, a) {
  const p = PLANS[s.plan] || PLANS.monthly, t = totals(s);
  const list = (s.services || []).concat(str(s.services_custom).split(/[\n,]+/).map(x => x.trim()).filter(Boolean));
  const fee = k => num(feeFor(a, k)), m = fee('monthly');
  const row = k => {
    const f = fee(k), n = PLANS[k].m, save = n > 1 && f && m ? n * m - f : 0, on = s.plan === k;
    return '<tr class="' + (on ? 'sel' : '') + '"><td>' + PLANS[k].label + (on ? ' (selected)' : '') + '</td><td>' + PLANS[k].dur + '</td><td class="r">' +
      (f ? inr(f) + (k === 'monthly' ? ' per month' : '') : 'Ask us') + '</td><td>' + (save > 0 ? inr(save) : '') + '</td></tr>';
  };
  const items = (s.items || []).filter(r => r.d || r.r);
  return {
    agency_name: a.name, agency_address: a.address, agency_contact: [a.phone, a.email].filter(Boolean).join(' · '), agency_phone: a.phone, agency_email: a.email,
    agency_gst: a.gst, agency_rep: a.representative,
    doc_date: fdate(s.doc_date), client_name: s.client_name, contact: s.contact, phone: s.phone, email: s.email, address: s.address, client_gst: s.client_gst,
    services_html: list.length ? '<ul>' + list.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '', service_names: list.join(', '),
    video: (s.services || []).includes(VIDEO) ? '1' : '', deliverables: s.deliverables,
    plan_label: p.label, duration: p.m ? p.dur + (s.end ? ' (until ' + fdate(s.end) + ')' : '') : (s.end ? 'Until ' + fdate(s.end) : p.dur),
    fee_fmt: inr(s.fee), start_date: fdate(s.start), end_date: fdate(s.end), payment_schedule: s.payment_schedule, resched_fmt: inr(s.resched), extra_fmt: inr(s.extra),
    plans_html: '<table class="tbl"><tr><th>Plan</th><th>Duration</th><th class="r">Fee</th><th>You save</th></tr>' + ['monthly', 'quarterly', 'half', 'annual'].map(row).join('') + '</table>',
    inv_no: s.inv_no, inv_date_fmt: fdate(s.inv_date), inv_due_fmt: fdate(s.inv_due),
    items_html: '<table class="tbl"><tr><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>' +
      (items.map(r => '<tr><td>' + esc(r.d) + '</td><td class="r">' + esc(r.q) + '</td><td class="r">' + inr(r.r) + '</td><td class="r">' + inr(round2(num(r.q) * num(r.r))) + '</td></tr>').join('') ||
        '<tr><td>' + BLANK + '</td><td class="r"></td><td class="r"></td><td class="r"></td></tr>') + '</table>',
    gst_on: s.gst_on ? '1' : '', gst_rate: s.gst_rate, subtotal_fmt: inr(t.sub), gst_fmt: inr(t.gst), total_fmt: inr(t.total), pay_details: s.pay, inv_notes: s.inv_notes,
    rcpt_no: s.rcpt_no, rcpt_date_fmt: fdate(s.rcpt_date), rcpt_amount_fmt: inr(s.rcpt_amount), rcpt_mode: s.rcpt_mode, rcpt_towards: s.rcpt_towards,
    rcpt_balance: num(s.rcpt_balance) > 0 ? '1' : '', rcpt_balance_fmt: inr(s.rcpt_balance),
    rep_month: s.rep_month, rep_delivered: s.rep_delivered, rep_views: s.rep_views, rep_likes: s.rep_likes, rep_saves: s.rep_saves, rep_highlights: s.rep_highlights, rep_next: s.rep_next
  };
}
const FIELDS = Object.keys(derive({items: [], services: []}, {}));
const RAW_FIELDS = FIELDS.filter(k => k.endsWith('_html'));

// Returns a problem to fix, or '' if the template is fine.
function checkTemplate(html) {
  const open = [], tag = /\{\{\{(\w+)\}\}\}|\{\{([#^/]?)(\w+)\}\}/g;
  for (let m; (m = tag.exec(html));) {
    const k = m[1] || m[3];
    if (!FIELDS.includes(k)) return 'Unknown field: ' + k;
    if (m[1] && !RAW_FIELDS.includes(k)) return 'Use {{' + k + '}} with two brackets, not three';
    if (!m[1] && !m[2] && RAW_FIELDS.includes(k)) return 'Use {{{' + k + '}}} with three brackets';
    if (m[2] === '/') { if (open.pop() !== k) return 'This block doesn\'t match: {{/' + k + '}}'; }
    else if (m[2]) open.push(k);
  }
  if (open.length) return 'This block isn\'t closed: ' + open.pop();
  if (/\{\{|\}\}/.test(html.replace(tag, ''))) return 'There is an incomplete {{field}}';
  return '';
}

/* ---------- Word (.docx) ---------- */
const xml = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const BLOCKS = ['P', 'DIV', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'TABLE'];

// Turns the cleaned paper into Word's format. Anything unfamiliar is kept as normal text.
// The logo is 1.9 cm wide. Word measures pictures in EMUs (360,000 to a centimetre).
const LOGO_RUN = '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="684000" cy="684000"/><wp:docPr id="1" name="Logo" descr="Logo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="684000" cy="684000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
function wordBody(paper, hasLogo) {
  let logoLeft = hasLogo; // only the first heading gets the logo
  const lists = []; // each numbered list needs its own numbering, so it starts at 1
  const cls = (n, c) => !!(n.classList && n.classList.contains('dc-' + c));
  const run = (inner, f) => '<w:r>' + (f.b || f.i || f.u || f.small || f.accent ? '<w:rPr>' + (f.b ? '<w:b/>' : '') + (f.i ? '<w:i/>' : '') + (f.accent ? '<w:color w:val="E55A00"/>' : '') +
    (f.small ? '<w:sz w:val="17"/>' : '') + (f.u ? '<w:u w:val="single"/>' : '') + '</w:rPr>' : '') + inner + '</w:r>';
  function runs(n, f) {
    if (n.nodeType === 3) {
      const lines = f.pre ? n.data.split(/\r?\n/) : [n.data.replace(/\s+/g, ' ')];
      return lines.map((t, i) => (i ? run('<w:br/>', f) : '') + (t ? run('<w:t xml:space="preserve">' + xml(t) + '</w:t>', f) : '')).join('');
    }
    if (n.nodeType !== 1) return '';
    if (n.tagName === 'BR') return run('<w:br/>', f);
    if (cls(n, 'blank')) return run('<w:t>____________________</w:t>', f);
    const t = n.tagName, g = Object.assign({}, f, {b: f.b || t === 'B' || t === 'STRONG', i: f.i || t === 'I' || t === 'EM', u: f.u || t === 'U'});
    return [...n.childNodes].map(x => runs(x, g)).join('');
  }
  const para = (inner, o) => {
    const pr = (o.style ? '<w:pStyle w:val="' + o.style + '"/>' : '') + (o.list ? '<w:numPr><w:ilvl w:val="' + o.level + '"/><w:numId w:val="' + o.list + '"/></w:numPr>' : '') +
      (o.line ? '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="1B1C22"/></w:pBdr>' : '') + (o.right ? '<w:jc w:val="right"/>' : '');
    return '<w:p>' + (pr ? '<w:pPr>' + pr + '</w:pPr>' : '') + inner + '</w:p>';
  };
  function table(rows, o) {
    const cols = Math.max(1, ...rows.map(r => r.reduce((n, c) => n + c.span, 0))), width = Math.floor(9600 / cols);
    const edge = o.border ? 'w:val="single" w:sz="4" w:space="0" w:color="D5D9E0"' : 'w:val="nil"';
    return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(e => '<w:' + e + ' ' + edge + '/>').join('') +
      '</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + ('<w:gridCol w:w="' + width + '"/>').repeat(cols) + '</w:tblGrid>' +
      rows.filter(r => r.length).map(r => '<w:tr><w:trPr><w:cantSplit/></w:trPr>' + r.map(c => '<w:tc><w:tcPr><w:tcW w:w="' + width * c.span + '" w:type="dxa"/>' + (c.span > 1 ? '<w:gridSpan w:val="' + c.span + '"/>' : '') +
        (c.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + c.fill + '"/>' : '') + '</w:tcPr>' + c.body + '</w:tc>').join('') + '</w:tr>').join('') + '</w:tbl>' + para('', {});
  }
  // Word needs every cell to end with a paragraph.
  const cell = (n, f, o) => { const body = blocks(n, f, o || {}); return body.endsWith('</w:p>') ? body : body + para('', {}); };
  function blocks(parent, f, o) {
    let out = '', inline = '';
    const flush = () => { if (inline.replace(/<w:t xml:space="preserve"> <\/w:t>/g, '').includes('<w:t') || inline.includes('<w:br/>')) out += para(inline, o); inline = ''; };
    for (const n of parent.childNodes) {
      if (n.nodeType !== 1 || !BLOCKS.includes(n.tagName)) {
        if (n.nodeType === 1 && n.querySelector(BLOCKS.join())) { flush(); out += blocks(n, f, o); } else inline += runs(n, f);
        continue;
      }
      flush();
      const t = n.tagName, kids = [...n.children];
      const g = Object.assign({}, f, {small: f.small || cls(n, 'small') || cls(n, 'dh-r'), pre: f.pre || cls(n, 'pre'), b: f.b || cls(n, 'brand') || cls(n, 'grand'), accent: f.accent || cls(n, 'brand')});
      if (t === 'UL' || t === 'OL') out += list(n, g, o, o.level == null ? 0 : Math.min(o.level + 1, 2));
      else if (t === 'TABLE') out += table([...n.rows].map(r => [...r.cells].map(c => {
        const head = c.tagName === 'TH', orange = head && cls(n, 'tbl');
        return {span: Math.min(Math.max(1, c.colSpan || 1), 12), fill: orange ? 'FFE3D1' : head ? 'F5F6F8' : cls(r, 'sel') ? 'FFF4EC' : '',
          body: cell(c, Object.assign({}, g, {b: g.b || head || cls(r, 'grand') || cls(r, 'sel')}), {right: cls(c, 'r')})};
      })), {border: true});
      else if ((cls(n, 'dh') || cls(n, 'steps') || cls(n, 'sigs')) && kids.length)
        out += table([kids.map(k => ({span: 1, fill: '', body: (logoLeft && cls(n, 'dh') && cls(k, 'brand') ? (logoLeft = false, para(LOGO_RUN, {})) : '') + cell(k, Object.assign({}, g, {small: g.small || cls(k, 'dh-r'), b: g.b || cls(k, 'brand'), accent: g.accent || cls(k, 'brand')}), {right: cls(k, 'dh-r')})}))], {border: cls(n, 'steps')});
      else if (cls(n, 'sline')) out += para('', {line: true});
      else if (/^H[123]$/.test(t)) out += para(runs(n, g), {style: 'Heading' + t[1]});
      else out += blocks(n, g, o);
    }
    flush();
    return out;
  }
  function list(n, f, o, level) {
    let nid = 1;
    if (n.tagName === 'OL') { nid = lists.length + 2; lists.push(nid); }
    return [...n.childNodes].map(li => li.nodeType === 1 ? (li.tagName === 'LI' ? blocks(li, f, {list: nid, level}) : blocks(li, f, o)) : '').join('');
  }
  return {body: blocks(paper, {}, {}), lists};
}

// png is the logo's bytes. Leave it out for a file with no logo.
function docx(paper, png) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const {body, lists} = wordBody(paper, !!png);
  const PICTURES = ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
  const levels = fmt => [0, 1, 2].map(l => '<w:lvl w:ilvl="' + l + '"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + (fmt === 'bullet' ? '•' : '%' + (l + 1) + '.') +
    '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (l + 1) * 420 + '" w:hanging="320"/></w:pPr></w:lvl>').join('');
  const heading = (n, size, color) => '<w:style w:type="paragraph" w:styleId="Heading' + n + '"><w:name w:val="heading ' + n + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="' +
    (n - 1) + '"/></w:pPr><w:rPr><w:b/><w:color w:val="' + color + '"/><w:sz w:val="' + size + '"/></w:rPr></w:style>';
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zip(Object.assign({
    '[Content_Types].xml': H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="' + type +
      'document.main+xml"/><Override PartName="/word/styles.xml" ContentType="' + type + 'styles+xml"/><Override PartName="/word/numbering.xml" ContentType="' + type + 'numbering+xml"/></Types>',
    '_rels/.rels': H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/styles" Target="styles.xml"/><Relationship Id="rId2" Type="' + rel + '/numbering" Target="numbering.xml"/>' + (png ? '<Relationship Id="rId3" Type="' + rel + '/image" Target="media/logo.png"/>' : '') + '</Relationships>',
    'word/document.xml': H + '<w:document ' + W + PICTURES + '><w:body>' + (body || '<w:p/>') + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1130" w:bottom="1000" w:left="1130" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>',
    'word/styles.xml': H + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Nirmala UI"/><w:sz w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' + heading(1, 40, '14141A') + heading(2, 24, 'E55A00') + heading(3, 22, '14141A') + '</w:styles>',
    'word/numbering.xml': H + '<w:numbering ' + W + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' + levels('bullet') + '</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>' + levels('decimal') +
      '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' + lists.map(n => '<w:num w:numId="' + n + '"><w:abstractNumId w:val="1"/>' +
      [0, 1, 2].map(l => '<w:lvlOverride w:ilvl="' + l + '"><w:startOverride w:val="1"/></w:lvlOverride>').join('') + '</w:num>').join('') + '</w:numbering>'
  }, png ? {'word/media/logo.png': png} : {}));
}

// A simple zip writer with no compression. Document files are small.
const CRC = Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(files) {
  const te = new TextEncoder(), parts = [], dir = [];
  let at = 0, dirSize = 0;
  const rec = (size, fields) => { const b = new Uint8Array(size), v = new DataView(b.buffer); fields.forEach(([o, n, x]) => n === 4 ? v.setUint32(o, x, true) : v.setUint16(o, x, true)); return b; };
  const names = Object.keys(files);
  names.forEach(name => {
    const nm = te.encode(name), data = typeof files[name] === 'string' ? te.encode(files[name]) : files[name], crc = crc32(data), n = data.length;
    const head = rec(30, [[0, 4, 0x04034b50], [4, 2, 20], [6, 2, 0x800], [12, 2, 0x21], [14, 4, crc], [18, 4, n], [22, 4, n], [26, 2, nm.length]]);
    const entry = rec(46, [[0, 4, 0x02014b50], [4, 2, 20], [6, 2, 20], [8, 2, 0x800], [14, 2, 0x21], [16, 4, crc], [20, 4, n], [24, 4, n], [28, 2, nm.length], [42, 4, at]]);
    parts.push(head, nm, data); dir.push(entry, nm);
    at += 30 + nm.length + n; dirSize += 46 + nm.length;
  });
  const all = parts.concat(dir, [rec(22, [[0, 4, 0x06054b50], [8, 2, names.length], [10, 2, names.length], [12, 4, dirSize], [16, 4, at]])]);
  const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
  let o = 0;
  all.forEach(b => { out.set(b, o); o += b.length; });
  return out;
}

/* ---------- reading Excel (.xlsx) ---------- */
// Reads what each cell shows, for viewing. It doesn't calculate formulas, so a formula with no saved result is blank.
async function unzip(buf, want) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), td = new TextDecoder(), out = {};
  let end = b.length - 22, left = 30000000; // the most text it will unpack
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not an Excel file');
  for (let i = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = td.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!want(name)) continue;
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), data = b.subarray(start, start + size);
    if (method !== 0 && method !== 8) throw new Error('This file can\'t be read');
    const reader = (method ? new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')) : new Blob([data]).stream()).getReader(), dec = new TextDecoder();
    let text = '';
    for (let r; !(r = await reader.read()).done;) {
      if ((left -= r.value.length) < 0) { reader.cancel(); throw new Error('This file is too large to view'); }
      text += dec.decode(r.value, {stream: true});
    }
    out[name] = text + dec.decode();
  }
  return out;
}
const unxml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (m, e) => {
  if (e[0] !== '#') return {lt: '<', gt: '>', quot: '"', apos: "'", amp: '&'}[e.toLowerCase()];
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
const attr = (tag, k) => { const m = tag.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"')); return m ? unxml(m[1]) : ''; };
const texts = s => [...s.replace(/<rPh[\s>][\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('');
const cellAt = ref => { const m = /^([A-Z]+)(\d+)$/.exec(ref) || ['', 'A', '1']; return [Number(m[2]) - 1, [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1]; };

async function readXlsx(buf) {
  const MAX_ROWS = 500, MAX_COLS = 40;
  const z = await unzip(buf, n => /^xl\/(workbook|styles|sharedStrings)\.xml$|^xl\/_rels\/workbook\.xml\.rels$|^xl\/worksheets\/[^/]+\.xml$/.test(n));
  const shared = [...(z['xl/sharedStrings.xml'] || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const styles = z['xl/styles.xml'] || '', custom = {};
  for (const m of styles.matchAll(/<numFmt\s[^>]*>/g)) custom[attr(m[0], 'numFmtId')] = attr(m[0], 'formatCode');
  const isDate = [...((styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/) || [''])[0]).matchAll(/<xf\s[^>]*>/g)].map(m => {
    const id = attr(m[0], 'numFmtId');
    return (Number(id) >= 14 && Number(id) <= 17) || Number(id) === 22 || /[dy]/i.test((custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  });
  const files = {};
  for (const m of (z['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\s[^>]*>/g)) files[attr(m[0], 'Id')] = attr(m[0], 'Target').replace(/^\/?(xl\/)?/, 'xl/');
  return [...(z['xl/workbook.xml'] || '').matchAll(/<sheet\s[^>]*>/g)].filter(m => !/hidden/i.test(attr(m[0], 'state'))).map(m => {
    const xmlText = z[files[attr(m[0], 'r:id')]] || '', grid = [], merged = {}, covered = new Set();
    let rows = 0, cols = 0;
    for (const c of xmlText.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const [r, col] = cellAt(attr(c[1], 'r')), type = attr(c[1], 't'), body = c[2] || '';
      if (r >= MAX_ROWS || col >= MAX_COLS) continue;
      const raw = (body.match(/<v[^>]*>([\s\S]*?)<\/v>/) || ['', ''])[1];
      let v = type === 'inlineStr' ? texts(body) : type === 's' ? shared[Number(raw)] || '' : type === 'b' ? (raw === '1' ? 'TRUE' : raw ? 'FALSE' : '') : unxml(raw);
      if (v && (!type || type === 'n') && isFinite(Number(v)))
        v = isDate[Number(attr(c[1], 's')) || 0] ? new Date(Math.round((Number(v) - 25569) * 864e5)).toLocaleDateString('en-IN', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}) : Number(v).toLocaleString('en-IN', {maximumFractionDigits: 6});
      if (v === '') continue;
      (grid[r] = grid[r] || [])[col] = v;
      rows = Math.max(rows, r + 1); cols = Math.max(cols, col + 1);
    }
    for (const t of xmlText.matchAll(/<mergeCell\s[^>]*>/g)) {
      const [a, b] = attr(t[0], 'ref').split(':').map(cellAt);
      if (!b || a[0] >= rows || a[1] >= cols) continue;
      const toRow = Math.min(b[0], rows - 1), toCol = Math.min(b[1], cols - 1);
      merged[a.join()] = [toRow - a[0] + 1, toCol - a[1] + 1];
      for (let r = a[0]; r <= toRow; r++) for (let c = a[1]; c <= toCol; c++) if (r !== a[0] || c !== a[1]) covered.add(r + ',' + c);
    }
    return {name: attr(m[0], 'name'), rows: Array.from({length: rows}, (_, r) => Array.from({length: cols}, (_x, c) => {
      const k = r + ',' + c, s = merged[k] || [1, 1];
      return covered.has(k) ? null : {v: (grid[r] || [])[c] || '', rowspan: s[0], colspan: s[1]};
    }))};
  });
}
const sheetHtml = s => '<table>' + s.rows.map(r => '<tr>' + r.map(c => c ? '<td' + (c.colspan > 1 ? ' colspan="' + c.colspan + '"' : '') + (c.rowspan > 1 ? ' rowspan="' + c.rowspan + '"' : '') + '>' + esc(c.v) + '</td>' : '').join('') + '</tr>').join('') + '</table>';

root.DocsCore = {readXlsx, sheetHtml, PENDING_NO, VIDEO, SERVICES, SERVICE_MAP, PLANS, FIELDS, RAW_FIELDS, esc, inr, num, totals, feeFor, derive, merge, checkTemplate, docx};
})(typeof window === 'undefined' ? globalThis : window);
