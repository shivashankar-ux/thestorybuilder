#!/usr/bin/env node
// Prepares a leads export for a Meta Customer List Custom Audience upload.
//
//   npm run audience:clean -- --leads leads.csv --suppression suppression_list.csv [--suppression deletion_request.csv]
//                            [--out meta-audience.csv] [--hash] [--include-without-consent]
//
// It removes everyone on the suppression list (matched on normalised email OR phone),
// everyone without a recorded consent=true (unless --include-without-consent),
// placeholder emails and duplicates, then writes a CSV with Meta's column names.
// See docs/meta-audience-upload.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeEmail, normalizePhone, splitName, sha256 } from "../api/_lead.js";

/** Small RFC 4180 CSV parser: quoted fields, commas and newlines inside quotes, BOM. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const s = String(text).replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v !== "")) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export function toCsv(rows, columns) {
  const esc = (v) => (/[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [columns.join(","), ...rows.map((r) => columns.map((c) => esc(r[c] ?? "")).join(","))].join("\n") + "\n";
}

const pick = (row, re) => {
  const key = Object.keys(row).find((k) => re.test(k));
  return key ? row[key] : "";
};
const EMAIL_COL = /^(e-?mail|email_address|em)$|email/;
const PHONE_COL = /^(phone|ph|mobile|whatsapp)|phone|mobile|whatsapp/;
const NAME_COL = /^(name|full_?name)$/;
const CONSENT_COL = /^consent$/;
const PLACEHOLDER_EMAIL = /@thestorybuilder\.in$/i;

const readEmail = (row) => {
  const e = normalizeEmail(pick(row, EMAIL_COL));
  return PLACEHOLDER_EMAIL.test(e) ? "" : e;
};
const readPhone = (row) => normalizePhone(pick(row, PHONE_COL));
const consentGiven = (v) => /^(true|yes|y|1|✅)$/i.test(String(v).trim());

/**
 * Returns { rows, stats }. rows have Meta's columns: email, phone, fn, ln, country.
 */
export function cleanAudience({ leads, suppression = [], includeWithoutConsent = false, hash = false }) {
  const blockedEmails = new Set();
  const blockedPhones = new Set();
  for (const s of suppression) {
    const e = readEmail(s);
    const p = readPhone(s);
    if (e) blockedEmails.add(e);
    if (p) blockedPhones.add(p);
  }

  const stats = { total: leads.length, suppressed: 0, noConsent: 0, noContact: 0, duplicates: 0, kept: 0, consentColumnMissing: false };
  const hasConsentColumn = leads.some((r) => Object.keys(r).some((k) => CONSENT_COL.test(k)));
  stats.consentColumnMissing = !hasConsentColumn;

  const seen = new Set();
  const rows = [];
  for (const lead of leads) {
    const email = readEmail(lead);
    const phone = readPhone(lead);
    if (!email && !phone) { stats.noContact++; continue; }
    if ((email && blockedEmails.has(email)) || (phone && blockedPhones.has(phone))) { stats.suppressed++; continue; }
    if (!includeWithoutConsent && !consentGiven(pick(lead, CONSENT_COL))) { stats.noConsent++; continue; }
    const key = email || "p:" + phone;
    if (seen.has(key) || (phone && seen.has("p:" + phone))) { stats.duplicates++; continue; }
    seen.add(key);
    if (phone) seen.add("p:" + phone);

    const { fn, ln } = splitName(pick(lead, NAME_COL));
    const out = { email, phone, fn, ln, country: "in" };
    if (hash) for (const k of Object.keys(out)) out[k] = out[k] ? sha256(out[k]) : "";
    rows.push(out);
  }
  stats.kept = rows.length;
  return { rows, stats };
}

function parseArgs(argv) {
  const a = { suppression: [], out: "meta-audience.csv", hash: false, includeWithoutConsent: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--leads") a.leads = argv[++i];
    else if (k === "--suppression") a.suppression.push(argv[++i]);
    else if (k === "--out") a.out = argv[++i];
    else if (k === "--hash") a.hash = true;
    else if (k === "--include-without-consent") a.includeWithoutConsent = true;
    else if (k === "--help" || k === "-h") a.help = true;
  }
  return a;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.leads) {
    console.log("Usage: npm run audience:clean -- --leads leads.csv --suppression suppression_list.csv [--suppression deletion_request.csv] [--out meta-audience.csv] [--hash] [--include-without-consent]");
    process.exit(args.help ? 0 : 1);
  }
  if (!args.suppression.length) {
    console.error("Refusing to run without --suppression: export the suppression_list tab first (it may be empty, but it must be checked).");
    process.exit(1);
  }
  const leads = parseCsv(fs.readFileSync(args.leads, "utf8"));
  const suppression = args.suppression.flatMap((f) => parseCsv(fs.readFileSync(f, "utf8")));
  const { rows, stats } = cleanAudience({ leads, suppression, includeWithoutConsent: args.includeWithoutConsent, hash: args.hash });
  fs.writeFileSync(args.out, toCsv(rows, ["email", "phone", "fn", "ln", "country"]));

  console.log(`Leads read:            ${stats.total}`);
  console.log(`Removed, suppressed:   ${stats.suppressed}`);
  console.log(`Removed, no consent:   ${stats.noConsent}${stats.consentColumnMissing ? "  (no 'consent' column found in the leads file)" : ""}`);
  console.log(`Removed, no email/phone: ${stats.noContact}`);
  console.log(`Removed, duplicates:   ${stats.duplicates}`);
  console.log(`Ready for Meta:        ${stats.kept}  → ${path.resolve(args.out)}${args.hash ? " (SHA-256 hashed)" : ""}`);
  if (stats.kept < 100) console.log("Note: Meta needs at least 100 matched people before an audience can be used.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
