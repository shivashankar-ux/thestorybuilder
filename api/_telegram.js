// Telegram messages for the team: a morning summary for each person, and a message when a month's step changes.
// The month rules here match the console page (public/db/index.html), and tests/telegram.test.mjs checks they agree.
// This file starts with "_", so Vercel doesn't count it as a separate function.

const DAY = 864e5;
export const VIDEO = ["Reel", "Video"];
export const BEFORE_SHOOT = ["idea", "script_drafted", "script_sent", "script_approved"];
const EDITING = ["editing", "edit_sent", "edit_approved"];

/* ---------- months (calendar dates, as the console shows them in India) ---------- */
const pad = (n) => String(n).padStart(2, "0");
// Today's date in India, as {y, m, d}.
export function indiaToday(now = Date.now()) {
  const t = new Date(now + 330 * 60000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}
export const keyOf = ({ y, m }) => y + "-" + pad(m);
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
export const reels = (n) => n + (n === 1 ? " reel" : " reels");
export const dayKey = ({ y, m, d }) => y + "-" + pad(m) + "-" + pad(d);
const shortDay = (s) => { const p = parseDay(s); return p ? new Date(Date.UTC(p.y, p.m - 1, p.d)).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) : ""; };
const tomorrowOf = (t) => { const x = new Date(Date.UTC(t.y, t.m - 1, t.d + 1)); return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() }; };
export const visitDate = (c, key) => { const v = c.visit_dates && c.visit_dates[key]; return parseDay(v) ? String(v).slice(0, 10) : null; };
// Why a month's shoot is pending, as written on the client's Overview.
export const visitReason = (c, key) => { const v = c.visit_reasons && c.visit_reasons[key]; return typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null; };
// The day's shoots for this month: planned today (done or not), missed and with no date. Each has its reason, if one was written.
export function shootStatus(data, now = Date.now()) {
  const today = indiaToday(now), cur = keyOf(today), todayKey = dayKey(today);
  const rows = data.clients.filter((c) => c.status === "Active" && isMonthly(c))
    .map((c) => ({ c, w: monthWork(c, data.items, cur), date: visitDate(c, cur), reason: visitReason(c, cur) })).filter((x) => x.w.total);
  const planned = rows.filter((x) => x.date === todayKey);
  return {
    cur, todayKey, rows,
    todayDone: planned.filter((x) => x.w.visited), todayOpen: planned.filter((x) => !x.w.visited),
    missed: rows.filter((x) => !x.w.visited && x.date && x.date < todayKey), noDate: rows.filter((x) => !x.w.visited && !x.date),
  };
}
const why = (x) => (x.reason ? " · reason: " + x.reason : " · no reason written yet");
// What the whole team should see at the top of a check-in. Plain text lines.
export function teamTop(data, now = Date.now(), slot = "morning") {
  const s = shootStatus(data, now), out = [];
  const pending = s.todayOpen.map((x) => x.c.name + " (shoot today)" + why(x)).concat(s.missed.map((x) => x.c.name + " (planned " + shortDay(x.date) + ", missed)" + why(x)));
  const sum = (k) => s.rows.reduce((t, x) => t + x.w.n[k], 0), total = s.rows.reduce((t, x) => t + x.w.total, 0);
  const progress = total ? "📊 " + monthName(s.cur) + ": " + sum("done") + "/" + total + " reels delivered" + (sum("edit") ? ", " + sum("edit") + " being edited" : "") + "." : "";
  if (slot === "midday") {
    const planned = s.todayDone.map((x) => x.c.name + " ✅ done").concat(s.todayOpen.map((x) => x.c.name + " ⏳ not marked done yet"));
    if (planned.length) out.push("🎥 Today's shoots:\n" + bullet(planned));
    if (progress && (planned.length || s.missed.length)) out.push(progress);
  }
  if (slot === "afternoon") {
    if (pending.length) out.push("⏳ Still pending:\n" + bullet(pending));
    else if (s.todayDone.length) out.push("✅ All of today's shoots are done.");
  }
  if (slot === "evening") {
    const acts = (data.activity || []).filter((a) => typeof a.text === "string"), name = (id) => (data.clients.find((c) => c.id === id) || {}).name;
    const shot = [...new Set(acts.filter((a) => /^visited for /.test(a.text)).map((a) => name(a.client_id)).filter(Boolean))];
    const delivered = acts.reduce((t, a) => { const m = a.text.match(/^delivered (\d+) reels? /); return t + (m ? Number(m[1]) : 0); }, 0);
    if (shot.length || delivered || pending.length || s.todayDone.length) {
      out.push("📋 Today's summary:\n" + bullet([
        shot.length ? "Shoots done: " + shot.join(", ") : "No shoots were marked done today",
        delivered ? "Reels delivered: " + delivered : "",
      ].filter(Boolean)) + (pending.length ? "\n\n⏳ Still pending:\n" + bullet(pending) : ""));
    }
    // The 9 PM wrap-up also says what's left for tomorrow.
    const tomorrowKey = dayKey(tomorrowOf(indiaToday(now))), tmr = s.rows.filter((x) => !x.w.visited && x.date === tomorrowKey);
    const left = [
      ...tmr.map((x) => "Shoot: " + x.c.name + " (" + reels(x.w.total) + ")"),
      sum("seen") ? reels(sum("seen")) + " shot, waiting to be edited" : "",
      sum("edit") ? reels(sum("edit")) + " being edited" : "",
      s.noDate.length ? "Plan visit dates: " + s.noDate.map((x) => x.c.name).join(", ") : "",
    ].filter(Boolean);
    if (left.length) out.push("📅 For tomorrow:\n" + bullet(left));
    if (progress) out.push(progress);
  }
  return out;
}
export const SHOOTS = ["Videographer", "Manager", "Admin", "Other"], MANAGE = ["Manager", "Admin", "Other"];

// What one person needs to hear, by their job. slot is "morning" or "evening". Each part is plain text.
export function dayParts(person, data, now = Date.now(), slot = "morning") {
  const today = indiaToday(now), cur = keyOf(today), todayKey = dayKey(today), tomorrowKey = dayKey(tomorrowOf(today));
  const active = data.clients.filter((c) => c.status === "Active"), monthly = active.filter(isMonthly);
  const work = (key) => monthly.map((c) => ({ c, key, w: monthWork(c, data.items, key) })).filter((x) => x.w.total);
  const thisMonth = work(cur), toVisit = thisMonth.filter((x) => !x.w.visited).map((x) => ({ ...x, date: visitDate(x.c, cur) }));
  const job = String(person.job || ""), parts = [];
  const shoot = (x) => x.c.name + " (" + reels(x.w.total) + ")";
  if (slot === "evening") {
    const tomorrow = toVisit.filter((x) => x.date === tomorrowKey);
    if (SHOOTS.includes(job) && tomorrow.length) parts.push("🌙 Tomorrow's shoots:\n" + bullet(tomorrow.map(shoot)));
    return parts;
  }
  if (slot === "midday" || slot === "afternoon") {
    const s = shootStatus(data, now);
    if (job === "Videographer" && s.todayOpen.length) parts.push("🎥 When today's shoot is done, send /visited:\n" + bullet(s.todayOpen.map(shoot)));
    if (slot === "afternoon" && MANAGE.includes(job)) {
      const noReason = s.todayOpen.concat(s.missed).filter((x) => !x.reason);
      if (noReason.length) parts.push("✍️ Please write why " + (noReason.length === 1 ? "this is" : "these are") + " pending (client → Overview → Reason):\n" + bullet(noReason.map((x) => x.c.name)));
      const late = data.items.filter((r) => ["script_sent", "edit_sent"].includes(r.stage) && r.sent_at && new Date(r.sent_at).getTime() + 2 * DAY < now && active.some((c) => c.id === r.client_id));
      if (late.length) parts.push("⏰ Approvals overdue:\n" + bullet(late.map((r) => r.title + " (" + active.find((c) => c.id === r.client_id).name + ")")));
    }
    return parts;
  }
  if (SHOOTS.includes(job)) {
    const now0 = toVisit.filter((x) => x.date === todayKey), rest = toVisit.filter((x) => x.date !== todayKey);
    if (now0.length) parts.push("🎥 Today's shoots:\n" + bullet(now0.map(shoot)));
    if (rest.length) parts.push("📍 Still to visit in " + monthName(cur) + ":\n" + bullet(rest.map((x) => shoot(x) + (x.date ? (x.date < todayKey ? " · missed, planned " : " · ") + shortDay(x.date) : " · no date yet"))));
  }
  if (MANAGE.includes(job)) {
    const noDate = toVisit.filter((x) => !x.date), missed = toVisit.filter((x) => x.date && x.date < todayKey);
    const crew = (data.people || []).filter((p) => p.job === "Videographer").map((p) => p.name).join(" or ");
    if (noDate.length) parts.push("📅 No visit date yet. Please plan " + (noDate.length === 1 ? "it" : "them") + (crew ? " and tell " + crew : "") + ":\n" + bullet(noDate.map((x) => x.c.name)));
    if (missed.length) parts.push("⚠️ Missed visits (date passed, not marked Visited):\n" + bullet(missed.map((x) => x.c.name + " · planned " + shortDay(x.date))));
  }
  if (job === "Editor" || MANAGE.includes(job)) {
    const recent = [monthAdd(cur, -2), monthAdd(cur, -1), cur].flatMap(work), label = (x) => x.c.name + (x.key === cur ? "" : " (" + monthName(x.key) + ")");
    const toEdit = recent.filter((x) => x.w.n.seen + x.w.n.edit > 0 && x.w.visited);
    if (toEdit.length) parts.push("✂️ Editing:\n" + bullet(toEdit.map((x) => label(x) + ": " + [x.w.n.seen ? x.w.n.seen + " shot, waiting to be edited" : "", x.w.n.edit ? x.w.n.edit + " being edited" : ""].filter(Boolean).join(", "))));
  }
  if (job === "Planner" || MANAGE.includes(job)) {
    const ids = new Set(active.map((c) => c.id)), scripts = data.items.filter((r) => ids.has(r.client_id) && ["idea", "script_drafted"].includes(r.stage) && (!r.month || r.month <= monthAdd(cur, 1)));
    if (scripts.length) parts.push("📝 Scripts to write:\n" + bullet(scripts.slice(0, 15).map((r) => r.title + " (" + active.find((c) => c.id === r.client_id).name + ")")));
  }
  if (MANAGE.includes(job)) {
    const late = data.items.filter((r) => ["script_sent", "edit_sent"].includes(r.stage) && r.sent_at && new Date(r.sent_at).getTime() + 2 * DAY < now && active.some((c) => c.id === r.client_id));
    if (late.length) parts.push("⏰ Approvals overdue:\n" + bullet(late.map((r) => r.title + " (" + active.find((c) => c.id === r.client_id).name + ")")));
    const sum = (k) => thisMonth.reduce((s, x) => s + x.w.n[k], 0), total = thisMonth.reduce((s, x) => s + x.w.total, 0);
    if (total) parts.push("📊 " + monthName(cur) + ": " + sum("done") + "/" + total + " reels delivered" + (sum("edit") ? ", " + sum("edit") + " being edited" : "") + ".");
  }
  return parts;
}
export const firstName = (p) => String(p.name || "").trim().split(/\s+/)[0];
const LINK = "Open the console: https://thestorybuilder.in/db";
// A private message for one person. Nothing to say means no message.
// The check-in's name from the time in India: 10 AM, 1 PM, 4 PM, 7 PM, and the 9 PM wrap-up.
export function checkinLabel(now = Date.now()) {
  const e = new Date(now + 330 * 60000).getUTCHours();
  return (e % 12 || 12) + (e < 12 ? " AM" : " PM");
}
const hello = (slot, now) => (slot === "morning" ? ["Good morning", "👋"] : slot === "evening" ? ["Day wrap-up", "🌙"] : [checkinLabel(now) + " check-in", "⏰"]);
export function morningMessage(person, data, now = Date.now(), slot = "morning") {
  // Managers also get the team's summary for the check-in.
  const parts = (MANAGE.includes(String(person.job || "")) ? teamTop(data, now, slot) : []).concat(dayParts(person, data, now, slot));
  if (!parts.length) return null;
  const [hi, icon] = hello(slot, now);
  return hi + (firstName(person) ? ", " + firstName(person) : "") + " " + icon + "\n\n" + parts.join("\n\n") + "\n\n" + LINK;
}
// In the team group, each person is mentioned, so Telegram notifies them. The text is HTML.
export const htmlText = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
export const mention = (p) => (p.telegram_chat_id && /^\d+$/.test(String(p.telegram_chat_id)) ? '<a href="tg://user?id=' + p.telegram_chat_id + '">' + htmlText(p.name) + "</a>" : "<b>" + htmlText(p.name) + "</b>");
export function groupMessage(data, now = Date.now(), slot = "morning") {
  // People with the same list are mentioned together, so it isn't repeated.
  const blocks = [];
  for (const p of data.people || []) {
    const text = dayParts(p, data, now, slot).join("\n\n");
    if (!text) continue;
    const same = blocks.find((b) => b.text === text);
    if (same) same.people.push(p); else blocks.push({ text, people: [p] });
  }
  const top = teamTop(data, now, slot);
  if (!blocks.length && !top.length) return null;
  const [hi, icon] = hello(slot, now);
  // During the day, each check-in in the group asks the team for an update.
  const ask = slot === "midday" || slot === "afternoon" ? ["🙋 Team, how's the work going? Reply here with a quick update, starting with Kittu, like: Kittu, Icons edit 2 of 4 done."] : [];
  return [hi + ", team " + icon, ...top.map(htmlText), ...blocks.map((b) => b.people.map(mention).join(", ") + "\n" + htmlText(b.text)), ...ask.map(htmlText), htmlText(LINK)].join("\n\n");
}

// The message when a month's step changes, for each job that should hear about it.
// The step is checked again from the database, so a message is only sent when it's true.
export function stepMessages(kind, c, items, key) {
  const w = monthWork(c, items, key), when = monthName(key);
  if (kind === "visited" && w.visited) {
    const ready = w.n.seen;
    return [
      { jobs: ["Editor"], text: "🎬 " + c.name + ": " + when + " shoot done." + (ready ? " " + reels(ready) + " ready to edit." : "") },
      { jobs: MANAGE, text: "📍 " + c.name + ": " + when + " shoot done (" + reels(w.total) + ")." },
    ];
  }
  if (kind === "delivered" && w.total && w.step === "done") {
    return [{ jobs: MANAGE, text: "✅ " + c.name + ": all " + reels(w.total) + " for " + when + " delivered." }];
  }
  return [];
}
// The same news for the team group, mentioning the people it's for.
export function stepGroupMessage(kind, c, items, key, people) {
  const msgs = stepMessages(kind, c, items, key);
  if (!msgs.length) return null;
  const main = msgs[msgs.length > 1 ? 0 : 0], who = people.filter((p) => main.jobs.includes(p.job));
  return htmlText(main.text) + (who.length ? " " + who.map(mention).join(", ") : "");
}

/* ---------- reading the console data (with the server's own key) ---------- */
export class TelegramError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
const NOT_SET_UP = ["42P01", "PGRST205", "PGRST204", "42703"];
export function rows({ data, error }) {
  if (error && NOT_SET_UP.includes(error.code)) throw new TelegramError("Telegram isn't set up yet. An admin needs to run console-telegram.sql in Supabase.", 503);
  if (error) throw error;
  return data || [];
}
export const PEOPLE_COLUMNS = "id,name,job,telegram_chat_id,telegram_code,telegram_code_at";
const CLIENT_COLUMNS = "id,name,status,service,months,start_date,end_date,reels_per_month,reel_plan";
export async function loadWork(sb, clientId, { activitySince = null } = {}) {
  const q = (cols) => { let x = sb.from("clients").select(cols); if (clientId) x = x.eq("id", clientId); return x; };
  let items = sb.from("content_items").select("id,client_id,month,type,stage,title,sent_at,shoot_date,planner_id,shooter_id,editor_id");
  if (clientId) items = items.eq("client_id", clientId);
  const [c, i, p] = await Promise.all([q(CLIENT_COLUMNS + ",visit_dates,visit_reasons"), items, sb.from("people").select(PEOPLE_COLUMNS)]);
  // Before console-telegram-2.sql and console-notes.sql are run there are no visit dates or reasons, and everything else still works.
  let clients;
  if (!c.error || c.error.code !== "42703") clients = rows(c);
  else {
    const d = await q(CLIENT_COLUMNS + ",visit_dates");
    clients = d.error && d.error.code === "42703" ? rows(await q(CLIENT_COLUMNS)) : rows(d);
  }
  const out = { clients, items: rows(i), people: rows(p) };
  // What happened since a time, for the day's summary. If it can't be read, the summary just leaves it out.
  if (activitySince) {
    const a = await sb.from("activity_log").select("text,client_id,created_at").gte("created_at", new Date(activitySince).toISOString());
    out.activity = a.error ? [] : a.data || [];
  }
  return out;
}
// The team group, if one is connected.
export async function loadGroup(sb) {
  const { data, error } = await sb.from("agency_profile").select("telegram_group_id,telegram_group_title,telegram_group_code,telegram_group_code_at").eq("id", 1).limit(1);
  if (error && NOT_SET_UP.includes(error.code)) return null;
  // If the server isn't allowed to read it (console-server-access.sql not run yet), Kittu still answers, as if there's no group.
  if (error && error.code === "42501") { console.error("team group: no access to agency_profile"); return null; }
  if (error) throw error;
  return (data && data[0]) || null;
}
const saveGroup = (sb, fields) => sb.from("agency_profile").update(fields).eq("id", 1);
// Sends to the group. If Telegram moved the group to a new id, the new id is saved and used.
export async function sendGroup(sb, token, fetchFn, group, text) {
  try {
    await sendText(fetchFn, token, group.telegram_group_id, text, true);
  } catch (err) {
    if (err.migrate) {
      await saveGroup(sb, { telegram_group_id: String(err.migrate) });
      await sendText(fetchFn, token, String(err.migrate), text, true);
      return;
    }
    if (err.blocked) await saveGroup(sb, { telegram_group_id: null, telegram_group_title: null });
    throw err;
  }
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
// The morning or evening messages. With a team group they go there, otherwise to each person.
// Midnight in India, as a time.
export const indiaMidnight = (now = Date.now()) => { const t = indiaToday(now); return Date.UTC(t.y, t.m - 1, t.d) - 330 * 60000; };
// Which check-in it is, from the time in India. 10 AM is the morning one,
// 1 PM midday, 4 and 7 PM afternoon, and 9 PM the wrap-up of the day.
export function slotAt(now = Date.now()) {
  const h = new Date(now + 330 * 60000).getUTCHours();
  return h < 12 ? "morning" : h < 16 ? "midday" : h < 21 ? "afternoon" : "evening";
}
// The team's check-ins: 4 a day (10 AM, 1 PM, 4 PM, 7 PM), and the wrap-up at 9 PM, in India.
// The timer still runs every hour, but in other hours only reminders set for that time are sent.
export const CHECKIN_HOURS = [10, 13, 16, 19, 21];
export const isCheckinHour = (now = Date.now()) => CHECKIN_HOURS.includes(new Date(now + 330 * 60000).getUTCHours());
export async function sendMornings(sb, token, fetchFn, now = Date.now(), slot = "morning") {
  const [data, group] = await Promise.all([loadWork(sb, null, { activitySince: slot === "evening" ? indiaMidnight(now) : null }), loadGroup(sb)]);
  if (group && group.telegram_group_id) {
    const text = groupMessage(data, now, slot);
    if (!text) return { group: true, sent: 0 };
    await sendGroup(sb, token, fetchFn, group, text);
    return { group: true, sent: 1 };
  }
  const connected = data.people.filter((p) => p.telegram_chat_id);
  const jobs = connected.map((person) => ({ person, text: morningMessage(person, data, now, slot) })).filter((j) => j.text);
  return { people: connected.length, sent: await deliver(sb, token, fetchFn, jobs) };
}
export async function sendStep(sb, token, fetchFn, { clientId, month, kind }) {
  const [data, group] = await Promise.all([loadWork(sb, clientId), loadGroup(sb)]), c = data.clients[0];
  if (!c) return { sent: 0 };
  if (group && group.telegram_group_id) {
    const text = stepGroupMessage(kind, c, data.items, month, data.people);
    if (!text) return { group: true, sent: 0 };
    await sendGroup(sb, token, fetchFn, group, text);
    return { group: true, sent: 1 };
  }
  const jobs = [];
  for (const msg of stepMessages(kind, c, data.items, month)) for (const person of data.people) if (person.telegram_chat_id && msg.jobs.includes(person.job)) jobs.push({ person, text: msg.text });
  return { sent: await deliver(sb, token, fetchFn, jobs) };
}

/* ---------- Telegram ---------- */
export async function call(fetchFn, token, method, body) {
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
    err.migrate = json.parameters && json.parameters.migrate_to_chat_id;
    throw err;
  }
  return json.result;
}
export const sendText = (fetchFn, token, chatId, text, html = false) =>
  call(fetchFn, token, "sendMessage", { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true, ...(html ? { parse_mode: "HTML" } : {}) });
// Kittu's notes messages, made easy to read in Telegram: names and headings in bold, a line under each person.
// The text is escaped first, so it's always safe to send as HTML.
const HEADING = /^(?:\p{Extended_Pictographic}|☑️|⏳|⏰)/u;
export const pretty = (text) => String(text).slice(0, 3500).split("\n").map((line) => {
  const t = line.trim(), safe = htmlText(line);
  if (!t || t.startsWith("•") || t.startsWith("http") || t.length > 70 || !HEADING.test(t)) return safe;
  return t.startsWith("👤") ? "<b>" + safe + "</b>\n┈┈┈┈┈┈┈┈┈┈" : "<b>" + safe + "</b>";
}).join("\n");
export const botName = async (fetchFn, token) => (await call(fetchFn, token, "getMe")).username;
// People press Start in the bot, and groups add it with a link. Both send "/start <code>".
// This reads those messages and returns them. Messages that were read are cleared, so each is handled once.
// A "/start <code>" message, or null.
export function startOf(m) {
  const code = m && typeof m.text === "string" && m.text.match(/^\/start(?:@\w+)?\s+([a-f0-9]{24})$/);
  return code && m.chat && ["private", "group", "supergroup"].includes(m.chat.type) ? { code: code[1], chatId: String(m.chat.id), type: m.chat.type, title: m.chat.title || "" } : null;
}
export async function readStarts(fetchFn, token) {
  let updates;
  try {
    updates = await call(fetchFn, token, "getUpdates", { timeout: 0, allowed_updates: ["message"] });
  } catch (err) {
    // Kittu is on, so Telegram sends messages to the server straight away, and Starts are linked there.
    if (err.telegram === 409) return [];
    throw err;
  }
  const starts = updates.map((u) => startOf(u.message)).filter(Boolean);
  if (updates.length) await call(fetchFn, token, "getUpdates", { offset: updates[updates.length - 1].update_id + 1, timeout: 0 });
  return starts;
}
// Links the people and the group whose Start messages arrived. A code works for 7 days.
export async function linkStarts(sb, token, fetchFn, now = Date.now()) {
  for (const st of await readStarts(fetchFn, token)) await linkStart(sb, token, fetchFn, st, now);
}
// Links one person or the group, and says hello. Returns what was linked, or "" if the code didn't match.
export async function linkStart(sb, token, fetchFn, st, now = Date.now()) {
  const fresh = (at) => at && now - new Date(at).getTime() <= 7 * DAY;
  if (st.type === "private") {
    const { data } = await sb.from("people").select("id,name,telegram_code_at").eq("telegram_code", st.code).limit(1);
    const p = data && data[0];
    if (!p) {
      // An admin or manager connecting their own Telegram from the Notes page.
      const got = await sb.from("console_login_telegram").select("user_id,code_at").eq("code", st.code).limit(1);
      const login = !got.error && got.data && got.data[0];
      if (!login || !fresh(login.code_at)) return "";
      await sb.from("console_login_telegram").update({ chat_id: st.chatId, code: null, code_at: null }).eq("user_id", login.user_id);
      await sendText(fetchFn, token, st.chatId, "Hi! You're connected 👋 I'll send you reminders from your notes here, at 10 AM, 1 PM, 4 PM and 7 PM, with a review of your day at 9 PM.\n\nTo add a note from Telegram, start a message with \"note:\", or send me a photo or a voice message. Ask me anything about your work, too.").catch(() => {});
      return "login";
    }
    if (!fresh(p.telegram_code_at)) return "";
    await sb.from("people").update({ telegram_chat_id: st.chatId, telegram_code: null, telegram_code_at: null }).eq("id", p.id);
    const first = firstName(p);
    await sendText(fetchFn, token, st.chatId, "Hi" + (first ? " " + first : "") + "! You're connected to The Story Builder. You'll get your list here every morning, and a message when a shoot is done or reels are delivered.\n\nYou can also ask me about your work, like \"what are my shoots this week?\". Send /help to see what I can do.").catch(() => {});
    return "person";
  }
  const g = await loadGroup(sb);
  if (!g || g.telegram_group_code !== st.code || !fresh(g.telegram_group_code_at)) return "";
  await saveGroup(sb, { telegram_group_id: st.chatId, telegram_group_title: st.title.slice(0, 120) || "Team group", telegram_group_code: null, telegram_group_code_at: null });
  await sendText(fetchFn, token, st.chatId, "Hi team 👋 I'm The Story Builder bot. I'll check in here at 10 AM, 1 PM, 4 PM and 7 PM, with a wrap-up of the day at 9 PM, and mention you when something is for you. Connect each person on the console's Team page, so I can mention them.\n\nAsk me anything with /kittu, like: /kittu which shoots are left this month?").catch(() => {});
  return "group";
}
