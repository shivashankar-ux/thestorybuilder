// Telegram messages for the team: a morning summary for each person, and a message when a month's step changes.
// The month rules here match the console page (public/db/index.html), and tests/telegram.test.mjs checks they agree.
// This file starts with "_", so Vercel doesn't count it as a separate function.

const DAY = 864e5;
const VIDEO = ["Reel", "Video"];
const BEFORE_SHOOT = ["idea", "script_drafted", "script_sent", "script_approved"];
const EDITING = ["editing", "edit_sent", "edit_approved"];

/* ---------- months (calendar dates, as the console shows them in India) ---------- */
const pad = (n) => String(n).padStart(2, "0");
// Today's date in India, as {y, m, d}.
export function indiaToday(now = Date.now()) {
  const t = new Date(now + 330 * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
const keyOf = ({ y, m }) => y + "-" + pad(m);
export const monthAdd = (key, n) => {
  const [y, m] = key.split("-").map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1);
};
export const monthName = (key) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
};
const parseDay = (s) => {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
};
// 31 Jan + 1 month = end of February, like the console.
function addMonths(day, n) {
  const target = new Date(Date.UTC(day.y, day.m - 1 + n, 1)), last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return { y: target.getUTCFullYear(), m: target.getUTCMonth() + 1, d: Math.min(day.d, last) };
}
const isRetainer = (c) => Number(c.months) > 0;
export const reelRate = (c) => (!isRetainer(c) ? 0 : c.reels_per_month != null ? Number(c.reels_per_month) : c.service === "Video content" ? 4 : 0);
// The calendar months a plan covers. A plan from 27 Nov to 27 Dec is for December only.
export function planMonths(c) {
  const start = parseDay(c.start_date);
  if (!isRetainer(c) || !start) return [];
  const end = parseDay(c.end_date) || addMonths(start, Number(c.months));
  const first = monthAdd(keyOf(start), start.d <= 15 ? 0 : 1), lastRaw = monthAdd(keyOf(end), end.d > 15 ? 0 : -1);
  const last = lastRaw < first ? first : lastRaw, out = [];
  for (let k = first; k <= last && out.length < 240; k = monthAdd(k, 1)) out.push(k);
  return out;
}
export function reelTarget(c, key) {
  const saved = c.reel_plan && c.reel_plan[key];
  return saved != null ? Number(saved) || 0 : c.status === "Active" && planMonths(c).includes(key) ? reelRate(c) : 0;
}
export const isMonthly = (c) => reelRate(c) > 0 || Object.values(c.reel_plan || {}).some((n) => n > 0);

// A client's reels for one month: how many are planned, delivered, being edited, shot and waiting, and not shot.
// One visit covers the whole month, so once any reel is shot, every reel that isn't further on counts as shot.
export function monthWork(c, items, key) {
  const rs = items.filter((r) => r.client_id === c.id && r.month === key && VIDEO.includes(r.type));
  const total = Math.max(reelTarget(c, key), rs.length), visited = rs.some((r) => !BEFORE_SHOOT.includes(r.stage));
  const n = { done: 0, edit: 0, seen: 0, visit: 0 };
  rs.forEach((r) => { n[r.stage === "posted" ? "done" : EDITING.includes(r.stage) ? "edit" : r.stage === "shot" || visited ? "seen" : "visit"]++; });
  n[visited ? "seen" : "visit"] += total - rs.length;
  const step = n.edit ? "edit" : n.seen ? "seen" : n.visit ? "visit" : "done";
  return { total, visited, n, step };
}

/* ---------- messages ---------- */
const bullet = (rows) => rows.map((r) => "• " + r).join("\n");
const reels = (n) => n + (n === 1 ? " reel" : " reels");

// The morning message for one person, by their job. Nothing to say means no message.
export function morningMessage(person, data, now = Date.now()) {
  const today = indiaToday(now), cur = keyOf(today), months = [monthAdd(cur, -2), monthAdd(cur, -1), cur];
  const active = data.clients.filter((c) => c.status === "Active");
  const monthly = active.filter(isMonthly);
  const work = (key) => monthly.map((c) => ({ c, key, w: monthWork(c, data.items, key) })).filter((x) => x.w.total);
  const thisMonth = work(cur), recent = months.flatMap(work);
  const label = (x) => x.c.name + (x.key === cur ? "" : " (" + monthName(x.key) + ")");
  const toVisit = thisMonth.filter((x) => !x.w.visited);
  const toEdit = recent.filter((x) => x.w.n.seen + x.w.n.edit > 0 && x.w.visited);
  const job = String(person.job || "");
  const parts = [];
  if (job === "Videographer" || job === "Manager" || job === "Other") {
    if (toVisit.length) parts.push("📍 Shoots to do in " + monthName(cur) + ":\n" + bullet(toVisit.map((x) => x.c.name + " (" + reels(x.w.total) + ")")));
  }
  if (job === "Editor" || job === "Manager" || job === "Other") {
    if (toEdit.length) parts.push("✂️ Editing:\n" + bullet(toEdit.map((x) => label(x) + ": " + [x.w.n.seen ? x.w.n.seen + " shot, waiting to be edited" : "", x.w.n.edit ? x.w.n.edit + " being edited" : ""].filter(Boolean).join(", "))));
  }
  if (job === "Planner" || job === "Manager" || job === "Other") {
    const names = new Set(active.map((c) => c.id)), scripts = data.items.filter((r) => names.has(r.client_id) && ["idea", "script_drafted"].includes(r.stage) && (!r.month || r.month <= monthAdd(cur, 1)));
    if (scripts.length) parts.push("📝 Scripts to write:\n" + bullet(scripts.slice(0, 15).map((r) => r.title + " (" + (active.find((c) => c.id === r.client_id) || {}).name + ")")));
  }
  if (job === "Manager" || job === "Other") {
    const late = data.items.filter((r) => ["script_sent", "edit_sent"].includes(r.stage) && r.sent_at && new Date(r.sent_at).getTime() + 2 * DAY < now && active.some((c) => c.id === r.client_id));
    if (late.length) parts.push("⏰ Approvals overdue:\n" + bullet(late.map((r) => r.title + " (" + active.find((c) => c.id === r.client_id).name + ")")));
    const sum = (k) => thisMonth.reduce((s, x) => s + x.w.n[k], 0), total = thisMonth.reduce((s, x) => s + x.w.total, 0);
    if (total) parts.push("📊 " + monthName(cur) + ": " + sum("done") + "/" + total + " reels delivered" + (sum("edit") ? ", " + sum("edit") + " being edited" : "") + ".");
  }
  if (!parts.length) return null;
  const first = String(person.name || "").trim().split(/\s+/)[0];
  return "Good morning" + (first ? ", " + first : "") + " 👋\n\n" + parts.join("\n\n") + "\n\nOpen the console: https://thestorybuilder.in/db";
}

// The message when a month's step changes, for each job that should hear about it.
// The step is checked again from the database, so a message is only sent when it's true.
export function stepMessages(kind, c, items, key) {
  const w = monthWork(c, items, key), when = monthName(key);
  if (kind === "visited" && w.visited) {
    const ready = w.n.seen;
    return [
      { jobs: ["Editor"], text: "🎬 " + c.name + ": " + when + " shoot done." + (ready ? " " + reels(ready) + " ready to edit." : "") },
      { jobs: ["Manager", "Other"], text: "📍 " + c.name + ": " + when + " shoot done (" + reels(w.total) + ")." },
    ];
  }
  if (kind === "delivered" && w.total && w.step === "done") {
    return [{ jobs: ["Manager", "Other"], text: "✅ " + c.name + ": all " + reels(w.total) + " for " + when + " delivered." }];
  }
  return [];
}

/* ---------- reading the console data (with the server's own key) ---------- */
export class TelegramError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
function rows({ data, error }) {
  if (error && NOT_SET_UP.includes(error.code)) throw new TelegramError("Telegram isn't set up yet. An admin needs to run console-telegram.sql in Supabase.", 503);
  if (error) throw error;
  return data || [];
}
export const PEOPLE_COLUMNS = "id,name,job,telegram_chat_id,telegram_code,telegram_code_at";
async function loadWork(sb, clientId) {
  let items = sb.from("content_items").select("client_id,month,type,stage,title,sent_at");
  let clients = sb.from("clients").select("id,name,status,service,months,start_date,end_date,reels_per_month,reel_plan");
  if (clientId) { items = items.eq("client_id", clientId); clients = clients.eq("id", clientId); }
  const [c, i, p] = await Promise.all([clients, items, sb.from("people").select(PEOPLE_COLUMNS).not("telegram_chat_id", "is", null)]);
  return { clients: rows(c), items: rows(i), people: rows(p) };
}
// Sends one message to each person. A person who stopped the bot is disconnected.
async function deliver(sb, token, fetchFn, jobs) {
  let sent = 0;
  for (const { person, text } of jobs) {
    try {
      await sendText(fetchFn, token, person.telegram_chat_id, text);
      sent++;
    } catch (err) {
      if (err.blocked) await sb.from("people").update({ telegram_chat_id: null }).eq("id", person.id);
      console.error("telegram send failed:", err.telegram || err.name);
    }
  }
  return sent;
}
export async function sendMornings(sb, token, fetchFn, now = Date.now()) {
  const data = await loadWork(sb);
  const jobs = data.people.map((person) => ({ person, text: morningMessage(person, data, now) })).filter((j) => j.text);
  return { people: data.people.length, sent: await deliver(sb, token, fetchFn, jobs) };
}
export async function sendStep(sb, token, fetchFn, { clientId, month, kind }) {
  const data = await loadWork(sb, clientId), c = data.clients[0];
  if (!c) return { sent: 0 };
  const jobs = [];
  for (const msg of stepMessages(kind, c, data.items, month)) for (const person of data.people) if (msg.jobs.includes(person.job)) jobs.push({ person, text: msg.text });
  return { sent: await deliver(sb, token, fetchFn, jobs) };
}

/* ---------- Telegram ---------- */
async function call(fetchFn, token, method, body) {
  const res = await fetchFn("https://api.telegram.org/bot" + token + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(15000),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) {
    const err = new Error("Telegram " + method + " failed");
    err.telegram = json.error_code || res.status;
    err.blocked = json.error_code === 403;
    throw err;
  }
  return json.result;
}
export const sendText = (fetchFn, token, chatId, text) => call(fetchFn, token, "sendMessage", { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true });
export const botName = async (fetchFn, token) => (await call(fetchFn, token, "getMe")).username;
// People press Start in the bot, which sends "/start <code>". This finds those messages and returns who to link.
// Messages that were read are cleared, so each is handled once.
export async function readStarts(fetchFn, token) {
  const updates = await call(fetchFn, token, "getUpdates", { timeout: 0, allowed_updates: ["message"] });
  const starts = [];
  for (const u of updates) {
    const m = u.message, code = m && typeof m.text === "string" && m.text.match(/^\/start\s+([a-f0-9]{24})$/);
    if (code && m.chat && m.chat.type === "private") starts.push({ code: code[1], chatId: String(m.chat.id) });
  }
  if (updates.length) await call(fetchFn, token, "getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0 });
  return starts;
}
