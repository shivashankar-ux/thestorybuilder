// Kittu on Telegram: answers the team's questions, shows each person their list, and marks a month's shoot as done.
// Telegram sends each new message to the server (a webhook), with a secret header, so nobody else can pretend to be Telegram.
// This file starts with "_", so Vercel doesn't count it as a separate function.
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { KITTU_RULES, KittuError, askGemini } from "./_kittu.js";
import {
  BEFORE_SHOOT, PEOPLE_COLUMNS, SHOOTS, VIDEO, botName, call, dayKey, dayParts, firstName, indiaToday, isMonthly, keyOf, linkStart,
  loadGroup, loadWork, monthAdd, monthName, monthWork, reels, rows, sendStep, startOf, visitDate,
} from "./_telegram.js";

const DAY = 864e5;
export const WEBHOOK_URL = "https://www.thestorybuilder.in/api/console-invite";

/* ---------- the webhook's secret ---------- */
// Made from the bot token, so there's nothing extra to set up. A new token makes a new secret.
export const webhookSecret = (token) => createHash("sha256").update("tsb-telegram-webhook:" + token).digest("hex");
export function secretMatches(got, token) {
  const a = Buffer.from(String(got || "")), b = Buffer.from(webhookSecret(token));
  return !!token && a.length === b.length && timingSafeEqual(a, b);
}
export const COMMANDS = [
  { command: "kittu", description: "Ask Kittu a question" },
  { command: "today", description: "Your list for today" },
  { command: "tomorrow", description: "Tomorrow's shoots" },
  { command: "visited", description: "Mark a shoot as done" },
  { command: "help", description: "What I can do" },
];
// Turns Kittu on: Telegram starts sending messages to the server.
export async function kittuOn(fetchFn, token) {
  await call(fetchFn, token, "setWebhook", { url: WEBHOOK_URL, secret_token: webhookSecret(token), allowed_updates: ["message", "callback_query"], max_connections: 10 });
  await call(fetchFn, token, "setMyCommands", { commands: COMMANDS }).catch(() => {});
  return { on: true, problem: "" };
}
export async function kittuOff(fetchFn, token) {
  await call(fetchFn, token, "deleteWebhook", {});
  return { on: false, problem: "" };
}
export async function kittuStatus(fetchFn, token, now = Date.now()) {
  const info = await call(fetchFn, token, "getWebhookInfo", {});
  const on = info.url === WEBHOOK_URL;
  // Only a recent problem is shown.
  const recent = on && info.last_error_date && now / 1000 - info.last_error_date < DAY / 1000;
  return { on, problem: recent ? String(info.last_error_message || "Telegram couldn't reach the server.").slice(0, 200) : "" };
}

/* ---------- what Kittu can see ---------- */
const STEP = { visit: "To visit", seen: "Visited", edit: "Under editing", done: "Delivered" };
const STAGE = {
  idea: "Idea", script_drafted: "Draft ready", script_sent: "Sent for approval", script_approved: "Approved to produce",
  shot: "Shot", editing: "Editing", edit_sent: "Edit sent", edit_approved: "Edit approved", posted: "Delivered",
};
// The team's work, without money or client contact details. Telegram is for the whole team, not just admins.
export function teamSnapshot(person, data, now = Date.now()) {
  const today = indiaToday(now), cur = keyOf(today), todayKey = dayKey(today);
  const tomorrow = new Date(Date.UTC(today.y, today.m - 1, today.d + 1)), tomorrowKey = tomorrow.toISOString().slice(0, 10);
  const people = data.people || [], pname = (id) => (people.find((p) => p.id === id) || {}).name || null;
  const byId = new Map(data.clients.map((c) => [c.id, c])), cname = (id) => (byId.get(id) || {}).name || null;
  const active = data.clients.filter((c) => c.status === "Active");
  const monthly = active.filter(isMonthly).map((c) => ({ c, w: monthWork(c, data.items, cur), date: visitDate(c, cur) })).filter((x) => x.w.total);
  const togo = monthly.filter((x) => !x.w.visited), sum = (k) => monthly.reduce((s, x) => s + x.w.n[k], 0);
  const waiting = data.items.filter((r) => byId.has(r.client_id) && ["script_sent", "edit_sent"].includes(r.stage));
  return JSON.stringify({
    today: todayKey + " (" + new Date(Date.UTC(today.y, today.m - 1, today.d)).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" }) + ")",
    this_month: cur,
    asked_by: { name: person.name, job: person.job },
    facts: {
      note: "Worked out by the console, matching its screens. Use these as they are.",
      your_list_today: dayParts(person, data, now),
      this_month: {
        month: monthName(cur),
        shoots_to_go: { count: togo.length, clients: togo.map((x) => ({ client: x.c.name, reels: x.w.total, visit_date: x.date, missed: !!x.date && x.date < todayKey })) },
        shoots_today: togo.filter((x) => x.date === todayKey).map((x) => x.c.name),
        shoots_tomorrow: togo.filter((x) => x.date === tomorrowKey).map((x) => x.c.name),
        shoots_done: { count: monthly.length - togo.length, clients: monthly.filter((x) => x.w.visited).map((x) => x.c.name) },
        reels: { planned: monthly.reduce((s, x) => s + x.w.total, 0), delivered: sum("done"), under_editing: sum("edit"), shot_waiting_for_editing: sum("seen"), not_shot_yet: sum("visit") },
        each_client: monthly.map((x) => ({ client: x.c.name, delivered: x.w.n.done + "/" + x.w.total, step_client_sees: STEP[x.w.step] })),
      },
      approvals_waiting: waiting.map((r) => ({
        title: r.title, client: cname(r.client_id), what: r.stage === "script_sent" ? "script" : "edit",
        sent: r.sent_at ? String(r.sent_at).slice(0, 10) : null, overdue: !!r.sent_at && new Date(r.sent_at).getTime() + 2 * DAY < now,
      })),
    },
    clients: data.clients.map((c) => {
      const o = { name: c.name, status: c.status, service: c.service, plan_ends: c.end_date ? String(c.end_date).slice(0, 10) : null };
      if (isMonthly(c)) {
        o.months = [-2, -1, 0, 1].map((n) => monthAdd(cur, n)).map((m) => {
          const w = monthWork(c, data.items, m);
          return w.total ? { month: m, reels_planned: w.total, delivered: w.n.done, under_editing: w.n.edit, shot_waiting_for_editing: w.n.seen, not_shot_yet: w.n.visit, visit: w.visited ? "done" : "not done yet", visit_date: visitDate(c, m), step_client_sees: STEP[w.step] } : null;
        }).filter(Boolean);
      }
      return o;
    }),
    content: data.items.filter((r) => byId.has(r.client_id) && (r.stage !== "posted" || !r.month || r.month >= monthAdd(cur, -3))).slice(0, 800).map((r) => ({
      title: r.title, client: cname(r.client_id), type: r.type, month: r.month, stage: STAGE[r.stage] || r.stage,
      production_date: r.shoot_date ? String(r.shoot_date).slice(0, 10) : null,
      planner: pname(r.planner_id), videographer: pname(r.shooter_id), editor: pname(r.editor_id),
    })),
    team: people.map((p) => ({ name: p.name, job: p.job })),
  });
}
const TELEGRAM_RULES = `

You are answering in Telegram, for one person on the team (named in "asked_by"). They may not be an admin or manager.
- Keep it short: a few lines. Telegram shows plain text, so don't use Markdown, ** or # or tables. Use "• " for lists.
- "your_list_today" is exactly what this person's morning message shows today.
- This data has no money, payments, invoices, leads or client contact details. If asked about those, say to check the console.
- You can't change anything. To mark a month's shoot as done, they can send /visited. For anything else, say where in the console to do it.`;
// Gemini sometimes uses Markdown anyway. Telegram would show the stars, so they're taken out.
export const plainText = (s) => String(s).replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^(\s*)[*-]\s+/gm, "$1• ").trim();

/* ---------- marking a shoot as done ---------- */
// The same as Visited in the console: the month's reels that aren't shot yet move to Shot, and missing reels are added.
// Scripts waiting for the client's approval stay where they are.
const ITEM_KEYS = ["month", "id", "client_id", "title", "type", "stage", "rev", "sent_at", "shoot_date", "views", "likes", "saves", "note", "reminded", "shifted", "planner_id", "shooter_id", "editor_id"];
const pick = (r) => Object.fromEntries(ITEM_KEYS.map((k) => [k, r[k] === undefined ? null : r[k]]));
export async function markVisited(sb, clientId, month, person, now = Date.now()) {
  const data = await loadWork(sb, clientId), c = data.clients[0];
  if (!c) return { text: "That client no longer exists." };
  const w = monthWork(c, data.items, month), when = monthName(month);
  if (!w.total) return { text: c.name + " has no reels planned for " + when + "." };
  if (w.visited) return { text: "✅ " + c.name + ": the " + when + " visit is already marked done." };
  const full = rows(await sb.from("content_items").select("*").eq("client_id", c.id)).filter((r) => r.month === month && VIDEO.includes(r.type));
  const move = full.filter((r) => BEFORE_SHOOT.includes(r.stage) && r.stage !== "script_sent").map((r) => ({ ...pick(r), stage: "shot" }));
  const first = (job) => (data.people.find((p) => p.job === job) || {}).id || null;
  const short = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5) - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
  const added = Array.from({ length: Math.max(0, w.total - full.length) }, (_, k) => ({
    month, id: randomUUID(), client_id: c.id, title: "Reel " + (full.length + k + 1) + " (" + short + ")", type: "Reel", stage: "shot", rev: 0, sent_at: null, shoot_date: null,
    views: 0, likes: 0, saves: 0, note: null, reminded: 0, shifted: false, planner_id: first("Planner"), shooter_id: first("Videographer"), editor_id: first("Editor"),
  }));
  const all = move.concat(added);
  if (!all.length) return { text: "Every script for " + c.name + " is waiting for the client's approval. Record an approval in the console first." };
  // All the reels are saved together, so all of them change or none do.
  const { error } = await sb.from("content_items").upsert(all);
  if (error) throw error;
  const n = reels(all.length);
  await sb.from("activity_log").insert({ id: randomUUID(), who: person.name, text: "visited for " + when + ": " + n + " shot", client_id: c.id, client_visible: true, created_at: new Date(now).toISOString() }).then(() => {}, () => {});
  return { done: true, text: "✅ " + c.name + ": " + when + " visit done. " + n + " moved to Shot. Marked by " + person.name + "." };
}

/* ---------- messages from Telegram ---------- */
const recent = new Set();
let botCache = null;
async function botUsername(fetchFn, token) {
  if (!botCache || botCache.token !== token) botCache = { token, name: await botName(fetchFn, token) };
  return botCache.name;
}
const HELP = (group) =>
  "I'm Kittu, The Story Builder team's assistant 🤖\n\n" +
  (group ? "• /kittu and your question, like: /kittu which shoots are left this month?\n• Or reply to one of my messages, or start with \"Kittu\"\n" : "• Ask me anything about your work, like: which shoots are left this month?\n") +
  "• /today: your list for today\n• /tomorrow: tomorrow's shoots\n• /visited: mark a shoot as done\n\nI can see clients, reels, shoots, editing and approvals. Money and client contacts stay in the console.";
const UNKNOWN = "I only work with The Story Builder team. If you're on the team, ask an admin to connect your Telegram on the console's Team page.";

async function personOf(sb, userId) {
  const found = rows(await sb.from("people").select(PEOPLE_COLUMNS).eq("telegram_chat_id", String(userId)).limit(1));
  return found[0] || null;
}
// The month's shoots still to do, as buttons.
function visitButtons(data, now) {
  const today = indiaToday(now), cur = keyOf(today), todayKey = dayKey(today);
  const list = data.clients.filter((c) => c.status === "Active" && isMonthly(c) && String(c.id).length <= 48)
    .map((c) => ({ c, w: monthWork(c, data.items, cur), date: visitDate(c, cur) })).filter((x) => x.w.total && !x.w.visited)
    .sort((a, b) => (a.date === todayKey ? -1 : 0) - (b.date === todayKey ? -1 : 0) || (a.date || "9").localeCompare(b.date || "9"));
  return { cur, buttons: list.slice(0, 30).map((x) => [{ text: x.c.name + " (" + reels(x.w.total) + ")" + (x.date === todayKey ? " · today" : ""), callback_data: "v|" + x.c.id + "|" + cur }]) };
}

// Handles one update from Telegram. Never throws for a bad message; problems are told to the person.
export async function handleUpdate(sb, token, fetchFn, u, { now = Date.now(), gemini = null } = {}) {
  if (!u || typeof u.update_id !== "number") return { skip: "bad" };
  // Telegram can send the same update again if the server was slow. Each one is handled once.
  if (recent.has(u.update_id)) return { skip: "repeat" };
  recent.add(u.update_id);
  if (recent.size > 500) recent.delete(recent.values().next().value);
  if (u.callback_query) return onButton(sb, token, fetchFn, u.callback_query, now);

  const m = u.message;
  if (!m || typeof m.text !== "string" || !m.chat || !m.from || m.from.is_bot) return { skip: "not text" };
  const st = startOf(m);
  if (st) return { linked: await linkStart(sb, token, fetchFn, st, now) };

  const priv = m.chat.type === "private";
  if (!priv) {
    const group = await loadGroup(sb);
    if (!group || String(group.telegram_group_id) !== String(m.chat.id)) return { skip: "other chat" };
  }
  const bot = await botUsername(fetchFn, token), text = m.text.trim();
  const say = (t, extra = {}) => call(fetchFn, token, "sendMessage", {
    chat_id: m.chat.id, text: String(t).slice(0, 4000), disable_web_page_preview: true,
    ...(priv ? {} : { reply_parameters: { message_id: m.message_id, allow_sending_without_reply: true } }), ...extra,
  });

  // What was asked: a command, or (in the group) a message for Kittu.
  const cmd = text.match(/^\/([a-z]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i);
  let name = "", question = "";
  if (cmd) {
    if (cmd[2] && cmd[2].toLowerCase() !== bot.toLowerCase()) return { skip: "other bot" };
    name = cmd[1].toLowerCase();
    question = (cmd[3] || "").trim();
  } else if (priv) {
    question = text;
  } else {
    const mention = new RegExp("@" + bot + "\\b", "i"), toBot = m.reply_to_message && m.reply_to_message.from && m.reply_to_message.from.username === bot;
    const called = text.match(/^(?:hey\s+|hi\s+|ok\s+)?kittu\b[\s,:!.-]*/i);
    if (!mention.test(text) && !toBot && !called) return { skip: "not for Kittu" };
    question = (called ? text.slice(called[0].length) : text).replace(mention, "").trim();
  }
  if (name && !["kittu", "ask", "today", "tomorrow", "visited", "help", "start"].includes(name)) {
    if (!priv && !cmd[2]) return { skip: "other command" };
    name = "help";
  }

  const person = await personOf(sb, m.from.id);
  if (!person) {
    await say(priv ? "Hi! " + UNKNOWN : "Hi " + String(m.from.first_name || "there").slice(0, 40) + "! I don't know who you are yet. " + UNKNOWN);
    return { unknown: true };
  }
  const first = firstName(person);
  if (name === "help" || name === "start" || (!name && !question)) {
    await say(HELP(!priv));
    return { help: true };
  }
  if (name === "today") {
    const parts = dayParts(person, await loadWork(sb), now);
    await say(parts.length ? "Your list for today, " + first + ":\n\n" + parts.join("\n\n") : "Nothing on your list today, " + first + " 🎉");
    return { today: true };
  }
  if (name === "tomorrow") {
    const parts = dayParts({ job: "Videographer" }, await loadWork(sb), now, "evening");
    await say(parts.length ? parts.join("\n\n") : "No shoots planned for tomorrow.");
    return { tomorrow: true };
  }
  if (name === "visited") {
    if (!SHOOTS.includes(person.job)) {
      await say("Only videographers and managers can mark a shoot as done.");
      return { visited: false };
    }
    const { cur, buttons } = visitButtons(await loadWork(sb), now);
    await say(buttons.length ? "Which shoot is done? (" + monthName(cur) + ")" : "Every shoot for " + monthName(cur) + " is already done ✅", buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {});
    return { visited: buttons.length };
  }

  // A question for Kittu.
  if (!question) {
    await say("Ask me a question after /kittu, like: /kittu which shoots are left this month?");
    return { help: true };
  }
  if (!gemini) {
    await say("Kittu isn't set up for Telegram yet. An admin needs to add the Gemini API key in Vercel.");
    return { asked: false };
  }
  call(fetchFn, token, "sendChatAction", { chat_id: m.chat.id, action: "typing" }).catch(() => {});
  // A reply to one of Kittu's answers carries on from it.
  const before = m.reply_to_message && m.reply_to_message.from && m.reply_to_message.from.username === bot && typeof m.reply_to_message.text === "string" ? m.reply_to_message.text.slice(0, 3000) : "";
  const content = (before ? "Your earlier answer was:\n" + before + "\n\nMy question: " : "") + question.slice(0, 2000);
  let answer;
  try {
    const g = await askGemini(gemini, KITTU_RULES + TELEGRAM_RULES + "\n\nConsole data (JSON):\n" + teamSnapshot(person, await loadWork(sb), now), [{ role: "user", content }]);
    answer = g.refused ? "Sorry, I can't help with that one. Try asking another way." : plainText(g.text || "") || "Sorry, I couldn't find an answer. Try asking another way.";
  } catch (err) {
    if (!(err instanceof KittuError)) throw err;
    answer = err.message;
  }
  await say(answer);
  return { asked: true };
}

async function onButton(sb, token, fetchFn, q, now) {
  const msg = q.message, answer = (text) => call(fetchFn, token, "answerCallbackQuery", { callback_query_id: q.id, ...(text ? { text, show_alert: true } : {}) }).catch(() => {});
  const edit = (text, buttons) => (msg ? call(fetchFn, token, "editMessageText", { chat_id: msg.chat.id, message_id: msg.message_id, text, ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}) }).catch(() => {}) : null);
  const [kind, clientId, month] = String(q.data || "").split("|");
  if (!msg || !msg.chat || !q.from) { await answer(); return { skip: "no message" }; }
  // Buttons only work in a private chat or the team group.
  if (msg.chat.type !== "private") {
    const group = await loadGroup(sb);
    if (!group || String(group.telegram_group_id) !== String(msg.chat.id)) { await answer(); return { skip: "other chat" }; }
  }
  const person = await personOf(sb, q.from.id);
  if (!person || !SHOOTS.includes(person.job)) {
    await answer(person ? "Only videographers and managers can mark a shoot as done." : UNKNOWN);
    return { allowed: false };
  }
  if (kind === "vn") {
    await edit("Okay, nothing changed.");
    { await answer(); return { cancelled: true }; }
  }
  if (!["v", "vy"].includes(kind) || !clientId || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month || "")) { await answer(); return { skip: "bad button" }; }
  const data = await loadWork(sb, clientId), c = data.clients[0];
  if (!c) {
    await edit("That client no longer exists.");
    { await answer(); return { done: false }; }
  }
  if (kind === "v") {
    const w = monthWork(c, data.items, month);
    await edit("Mark the " + monthName(month) + " visit for " + c.name + " (" + reels(w.total) + ") as done?\nReels that aren't shot yet move to Shot, and the client sees Visited.",
      [[{ text: "✅ Yes, visit done", callback_data: "vy|" + c.id + "|" + month }, { text: "Cancel", callback_data: "vn" }]]);
    { await answer(); return { asked: true }; }
  }
  let result;
  try {
    result = await markVisited(sb, c.id, month, person, now);
  } catch (err) {
    console.error("telegram visit failed:", err?.code || err?.name);
    result = { text: "Couldn't save that. Mark the visit in the console instead." };
  }
  await edit(result.text);
  await answer();
  // The usual news: the editor hears the shoot is done.
  if (result.done) await sendStep(sb, token, fetchFn, { clientId: c.id, month, kind: "visited" }).catch(() => {});
  return { done: !!result.done };
}
