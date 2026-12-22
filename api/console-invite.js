import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { PEOPLE_COLUMNS, TelegramError, botName, linkStarts, loadGroup, sendGroup, sendMornings, sendStep, sendText } from "./_telegram.js";
import { handleUpdate, kittuOff, kittuOn, kittuRepair, secretMatches } from "./_telegram-bot.js";
import { teamTodoList, testForMe } from "./_notes.js";
import { readToken, shareUrl, shareView } from "./_share.js";
import { metaLeadIn, metaLeadUrl, metaSecretOk, waLeadUrl, waSecret, waSecretOk } from "./_leads.js";
import { teamLeads } from "./_team-leads.js";
import { kittuAgent, kittuConfirm } from "./_kittu-agent.js";
import { mcpCreate, mcpHandle, mcpLinks, mcpRevoke } from "./_mcp.js";
import { AREAS, DEFAULTS, LEVELS, effectivePerms, loadPerms } from "./_console-areas.js";
import { hookOk, hookSecret, backupLeads, loadMeta, metaCampaigns, metaConnect, metaHook, metaStatus, signatureOk, waHook, ycOk, ycloudHook, ycloudSignatureOk } from "./_meta.js";

// Console logins: team invites, client logins, and links for creating a password. Also connects the team to Telegram,
// and receives the team's Telegram messages for Kittu. These share one file because Vercel limits how many functions a site can have.

const REDIRECT_TO = "https://thestorybuilder.in/db";
const RESEND_MINUTES = 5;

function getConsoleAdminClient() {
  const url = process.env.CONSOLE_SUPABASE_URL;
  const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

const email = z.string().trim().toLowerCase().max(254).email("Enter a valid email address");
const clientId = z.string().min(1, "Choose a client").max(64);
const id = z.string().uuid();

export const schemas = z.discriminatedUnion("action", [
  // Anyone can ask for a link, but it is only sent to emails on the list.
  z.object({ action: z.literal("request"), email }),
  // Admins only
  z.object({ action: z.literal("login_add"), email, clientId }),
  z.object({ action: z.literal("login_send"), id }),
  z.object({ action: z.literal("login_move"), id, clientId }),
  z.object({ action: z.literal("login_remove"), id }),
  // Team logins: who is an admin or a manager, and whose Telegram is linked. Admins change each other's access.
  z.object({ action: z.literal("team_logins") }),
  z.object({ action: z.literal("login_role"), id, role: z.enum(["admin", "manager"]) }),
  z.object({
    action: z.literal("invite"),
    email,
    name: z.string().trim().min(1).max(200),
    role: z.enum(["admin", "manager", "client"]),
    clientId: clientId.nullish(),
  }),
  // Telegram, for admins and managers. Sending the morning messages now is for admins only.
  ...["tg_link", "tg_check", "tg_test", "tg_unlink"].map((a) => z.object({ action: z.literal(a), personId: z.string().min(1).max(64) })),
  z.object({ action: z.literal("tg_event"), clientId, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), kind: z.enum(["visited", "delivered"]) }),
  z.object({ action: z.literal("tg_morning") }),
  // A client's no-login link, for admins and managers.
  z.object({ action: z.literal("share_link"), clientId }),
  z.object({ action: z.literal("wa_link") }),
  z.object({ action: z.literal("meta_status") }),
  z.object({ action: z.literal("meta_campaigns") }),
  z.object({ action: z.literal("leads_backup") }),
  z.object({ action: z.literal("meta_save"), token: z.string().trim().max(1000).optional(), sheetWebhook: z.string().trim().max(500).optional(), pageId: z.string().trim().max(40).optional(), appSecret: z.string().trim().max(100).optional() }),
  // Everyone's open to-dos (never their notes), for admins.
  z.object({ action: z.literal("team_todos") }),
  // Kittu on Claude: a question (with what the person can see), and their Yes or Cancel to changes it prepared.
  z.object({ action: z.literal("kittu_ask"), question: z.string().trim().min(1, "Ask Kittu a question").max(2000, "That question is too long. Keep it under 2,000 characters."), snapshot: z.string().min(2).max(400000) }),
  z.object({ action: z.literal("kittu_confirm"), id: z.string().uuid(), yes: z.boolean() }),
  // Claude connector (MCP) links: each admin or manager makes and removes their own.
  z.object({ action: z.literal("mcp_links") }),
  z.object({ action: z.literal("mcp_create"), label: z.string().trim().max(60).default("Claude") }),
  z.object({ action: z.literal("mcp_revoke"), id: z.string().uuid() }),
  // What each person may read or change through Claude and Kittu. The admin sets it; everyone can see their own.
  z.object({ action: z.literal("ai_perms") }),
  z.object({ action: z.literal("ai_perms_set"), user_id: z.string().uuid(), perms: z.record(z.enum(["none", "read", "change"])) }),
  // Managers' leads: read and changed through the server, so they only ever get the raw Meta view.
  z.object({ action: z.literal("leads_list") }),
  z.object({ action: z.literal("lead_acts"), id: z.string().uuid() }),
  z.object({ action: z.literal("lead_write"), op: z.enum(["update", "insert", "act"]), ids: z.array(z.string().uuid()).max(200).optional(), fields: z.record(z.any()).optional(), row: z.record(z.any()).optional() }),
  // The team group. Admins connect it; managers can see whether it's connected.
  ...["tg_group_status", "tg_group_link", "tg_group_check", "tg_group_test", "tg_group_unlink"].map((a) => z.object({ action: z.literal(a) })),
  // Kittu answering in Telegram. Admins turn it on or off.
  ...["tg_kittu_status", "tg_kittu_on", "tg_kittu_off"].map((a) => z.object({ action: z.literal(a) })),
  // Each admin or manager connecting their own Telegram, for reminders from their notes.
  ...["me_tg_status", "me_tg_link", "me_tg_unlink", "me_tg_test"].map((a) => z.object({ action: z.literal(a) })),
]);
const TELEGRAM = new Set(["tg_link", "tg_check", "tg_test", "tg_unlink", "tg_event", "tg_morning", "tg_group_status", "tg_group_link", "tg_group_check", "tg_group_test", "tg_group_unlink", "tg_kittu_status", "tg_kittu_on", "tg_kittu_off", "me_tg_status", "me_tg_link", "me_tg_unlink", "me_tg_test"]);
const ADMIN_ONLY = new Set(["tg_morning", "tg_group_link", "tg_group_check", "tg_group_test", "tg_group_unlink", "tg_kittu_on", "tg_kittu_off"]);

export class UserError extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}
const TEAM_LOGIN = "That email already has a team login, so it can't be used for a client.";
const notSetUp = (error) => ["42P01", "PGRST205", "PGRST204", "42703"].includes(error?.code);

function check({ data, error }) {
  if (!error) return data;
  if (notSetUp(error)) throw new UserError("Client logins isn't set up yet. Run console-client-logins.sql first.", 503);
  if (error.code === "23503") throw new UserError("That client no longer exists.");
  if (error.code === "23505") throw new UserError("That email is already on the list.");
  if (error.code === "23514") throw new UserError("Enter a valid email address", 400);
  if (error.code === "P0001") throw new UserError(error.message);
  throw error;
}

const readLink = (data) => ({ user: data.user, link: data.properties.action_link });

// Returns the account for this email with a link to set a new password, or null if there is no account.
async function findAccount(sb, address) {
  const { data, error } = await sb.auth.admin.generateLink({ type: "recovery", email: address, options: { redirectTo: REDIRECT_TO } });
  if (!error) return readLink(data);
  if (error.code === "user_not_found" || error.status === 404 || /not found/i.test(error.message || "")) return null;
  throw error;
}
async function newAccount(sb, address) {
  const { data, error } = await sb.auth.admin.generateLink({ type: "invite", email: address, options: { redirectTo: REDIRECT_TO } });
  if (error) throw error;
  return readLink(data);
}
async function getProfile(sb, userId) {
  return check(await sb.from("profiles").select("id,role,client_id").eq("id", userId).limit(1))[0] || null;
}
async function removeAccount(sb, userId) {
  const { error } = await sb.auth.admin.deleteUser(userId);
  if (error && error.status !== 404) throw error;
}

// Makes sure this email has an account for its client, then returns a link for creating a password.
export async function prepareLogin(sb, row) {
  let account = await findAccount(sb, row.email);
  if (account) {
    const profile = await getProfile(sb, account.user.id);
    if (profile && profile.role !== "client") throw new UserError(TEAM_LOGIN);
    if (!profile) {
      // Nobody gave this account access, so someone else may have made it and know its password.
      // Start again, so only the person who owns the email can choose one.
      await removeAccount(sb, account.user.id);
      account = null;
    }
  }
  if (!account) account = await newAccount(sb, row.email);
  check(await sb.from("client_logins").update({ user_id: account.user.id }).eq("id", row.id));
  check(await sb.from("profiles").upsert({ id: account.user.id, email: row.email, role: "client", client_id: row.client_id }));
  return account.link;
}

async function sendLogin(sb, row, deliver) {
  const link = await prepareLogin(sb, row);
  const client = check(await sb.from("clients").select("name").eq("id", row.client_id).limit(1))[0];
  const emailed = await deliver(row.email, {
    link,
    heading: "Create your password",
    intro: `You can now see your ${client?.name ? client.name + " " : ""}dashboard. Use the button below to create your password.`,
  });
  check(await sb.from("client_logins").update({ last_sent_at: emailed ? new Date().toISOString() : null }).eq("id", row.id));
  // If the email wasn't sent, an admin can send the link another way.
  return emailed ? { id: row.id, emailed } : { id: row.id, emailed, link };
}

const findRow = async (sb, column, value) =>
  check(await sb.from("client_logins").select("id,email,client_id,user_id").eq(column, value).limit(1))[0] || null;
async function needRow(sb, rowId) {
  const row = await findRow(sb, "id", rowId);
  if (!row) throw new UserError("That login was already removed. Reload and check.");
  return row;
}

export async function addLogin(sb, address, client, deliver) {
  const old = await findRow(sb, "email", address);
  if (old && String(old.client_id) !== client) throw new UserError("That email is already linked to another client. To move it, use Change client.");
  // Adding the same email to the same client again just sends a new link.
  if (old) return sendLogin(sb, old, deliver);

  const account = await findAccount(sb, address);
  const profile = account && (await getProfile(sb, account.user.id));
  if (profile && profile.role !== "client") throw new UserError(TEAM_LOGIN);
  const [row] = check(await sb.from("client_logins").insert({ email: address, client_id: client }).select("id,email,client_id,user_id"));
  try {
    return await sendLogin(sb, row, deliver);
  } catch (err) {
    // Don't leave a login that is only half set up.
    await sb.from("client_logins").delete().eq("id", row.id);
    throw err;
  }
}

export async function removeLogin(sb, rowId) {
  const row = await needRow(sb, rowId);
  const account = row.user_id ? { id: row.user_id } : (await findAccount(sb, row.email))?.user;
  const profile = account && (await getProfile(sb, account.id));
  // This also removes their client profile, so their access ends here.
  check(await sb.from("client_logins").delete().eq("id", row.id));
  // Delete the account too, so the old password stops working. Never delete a team account.
  if (account && (!profile || profile.role === "client")) {
    await removeAccount(sb, account.id).catch((err) => console.error("console-invite: account not deleted:", err?.code || err?.status));
  }
  return { id: row.id };
}

// "First time here?" on the login page. The reply is always the same, so it can't show who is on the list.
export async function requestLink(sb, address, deliver) {
  const before = new Date(Date.now() - RESEND_MINUTES * 60000).toISOString();
  // This checks the list and the time limit in one step, so repeated requests can't send lots of emails.
  const rows = check(
    await sb
      .from("client_logins")
      .update({ last_sent_at: new Date().toISOString() })
      .eq("email", address)
      .or(`last_sent_at.is.null,last_sent_at.lt.${before}`)
      .select("id,email,client_id,user_id")
  );
  if (rows.length) await sendLogin(sb, rows[0], deliver);
}

async function inviteTeam(sb, input, deliver) {
  const found = await findAccount(sb, input.email);
  const profile = found && (await getProfile(sb, found.user.id));
  // Inviting someone again must never change their role.
  if (profile && profile.role !== input.role) throw new UserError(`That email already has a login with the ${profile.role} role, so nothing was changed.`);
  if (found && !profile) await removeAccount(sb, found.user.id);
  const account = profile ? found : await newAccount(sb, input.email);
  if (!profile) {
    check(
      await sb.from("profiles").upsert({ id: account.user.id, email: input.email, role: input.role, client_id: input.role === "client" ? input.clientId : null })
    );
  } else if (input.role === "client" && String(profile.client_id) !== String(input.clientId)) {
    throw new UserError("That email is already linked to another client.");
  }
  const emailed = await deliver(input.email, {
    link: account.link,
    heading: "Set your password",
    intro: `Hi ${input.name}, you've been given access as ${input.role === "client" ? "a client" : "a team member"}. Use the button below to set your password.`,
  });
  return emailed ? { emailed } : { emailed, link: account.link };
}

// Everyone with an admin or manager login. Telegram shows whose chat is linked on the Notes page,
// and which team member on the Team page uses the same Telegram.
async function teamLogins(sb, me) {
  const profs = check(await sb.from("profiles").select("*")).filter((p) => ["admin", "manager"].includes(String(p.role)));
  const tg = await sb.from("console_login_telegram").select("user_id,chat_id");
  const ppl = await sb.from("people").select("id,name,telegram_chat_id");
  const chats = new Map((tg.error ? [] : tg.data || []).filter((r) => r.chat_id).map((r) => [r.user_id, String(r.chat_id)]));
  const byChat = new Map((ppl.error ? [] : ppl.data || []).filter((p) => p.telegram_chat_id).map((p) => [String(p.telegram_chat_id), p]));
  const logins = profs.map((p) => {
    const chat = chats.get(p.id), person = chat && byChat.get(chat);
    return { id: p.id, email: String(p.email || ""), name: String(p.name || p.full_name || ""), role: String(p.role), you: p.id === me, telegram: !!chat, person: person ? { id: person.id, name: person.name } : null };
  }).sort((a, b) => b.you - a.you || (a.role === "admin" ? 0 : 1) - (b.role === "admin" ? 0 : 1) || a.email.localeCompare(b.email));
  return { logins, telegramReadable: !tg.error };
}

// You can't change your own access, so there is always at least one admin.
async function setRole(sb, id, role, me) {
  if (id === me) throw new UserError("You can't change your own access. Ask another admin to do it.", 400);
  const profile = await getProfile(sb, id);
  if (!profile || !["admin", "manager"].includes(String(profile.role))) throw new UserError("That login isn't on the team any more.", 404);
  if (profile.role !== role) check(await sb.from("profiles").update({ role }).eq("id", id));
  return { id, role };
}

export async function runAdmin(sb, input, deliver, me = null) {
  switch (input.action) {
    case "team_logins":
      return teamLogins(sb, me);
    case "login_role":
      return setRole(sb, input.id, input.role, me);
    case "login_add":
      return addLogin(sb, input.email, input.clientId, deliver);
    case "login_send":
      return sendLogin(sb, await needRow(sb, input.id), deliver);
    case "login_move": {
      const row = await needRow(sb, input.id);
      // The database moves their profile to the new client at the same time.
      check(await sb.from("client_logins").update({ client_id: input.clientId }).eq("id", row.id));
      return { id: row.id };
    }
    case "login_remove":
      return removeLogin(sb, input.id);
    case "invite": {
      if (input.role === "client") {
        if (!input.clientId) throw new UserError("Choose a client", 400);
        const probe = await sb.from("client_logins").select("id").limit(1);
        if (!notSetUp(probe.error)) {
          check(probe);
          return addLogin(sb, input.email, input.clientId, deliver);
        }
        // Before the SQL is run, client invites work the old way.
      }
      return inviteTeam(sb, input, deliver);
    }
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Telegram actions. The bot token stays on the server.
export async function runTelegram(sb, input, { token, fetchFn = globalThis.fetch, now = Date.now(), userId = null } = {}) {
  if (!token) throw new UserError("Telegram isn't set up yet. An admin needs to add TELEGRAM_BOT_TOKEN in Vercel.", 503);
  try {
    if (input.action.startsWith("me_tg_")) {
      if (!userId) throw new UserError("Please log in again.", 401);
      const mine = () => sb.from("console_login_telegram");
      const got = await mine().select("user_id,chat_id,code,code_at").eq("user_id", userId).limit(1);
      if (got.error && ["42P01", "PGRST205", "PGRST204", "42703"].includes(got.error.code)) throw new UserError("Notes aren't set up yet. An admin needs to run console-notes.sql in Supabase.", 503);
      if (got.error) throw got.error;
      const row = (got.data && got.data[0]) || null;
      if (input.action === "me_tg_status") return { connected: !!(row && row.chat_id) };
      if (input.action === "me_tg_test") {
        if (!(row && row.chat_id)) throw new UserError("Connect your Telegram first (Notes → Connect my Telegram).", 400);
        // Kittu is reconnected first, in case the bot key was changed.
        await kittuRepair(fetchFn, token, now).catch(() => {});
        const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
        return await testForMe(sb, token, fetchFn, { userId, now, gemini: key ? { key, fetch: globalThis.fetch } : null });
      }
      if (input.action === "me_tg_unlink") {
        if (row) { const { error } = await mine().update({ chat_id: null, code: null, code_at: null }).eq("user_id", userId); if (error) throw error; }
        return { connected: false };
      }
      // The same link for 6 days, so a Start that was already sent still matches.
      const fresh = row && row.code && row.code_at && now - new Date(row.code_at).getTime() < 6 * 864e5;
      const code = fresh ? row.code : randomBytes(12).toString("hex");
      if (!fresh) { const { error } = await mine().upsert({ user_id: userId, chat_id: row ? row.chat_id : null, code, code_at: new Date(now).toISOString() }); if (error) throw error; }
      return { link: "https://t.me/" + (await botName(fetchFn, token)) + "?start=" + code };
    }
    if (input.action === "tg_morning") return await sendMornings(sb, token, fetchFn, now);
    if (input.action === "tg_event") return await sendStep(sb, token, fetchFn, input);
    if (input.action === "tg_kittu_status") return await kittuRepair(fetchFn, token, now);
    if (input.action === "tg_kittu_on") return await kittuOn(fetchFn, token);
    if (input.action === "tg_kittu_off") return await kittuOff(fetchFn, token);
    if (input.action.startsWith("tg_group_")) {
      const group = await loadGroup(sb);
      if (!group) throw new UserError("The team group isn't set up yet. An admin needs to run console-telegram-2.sql in Supabase.", 503);
      const status = (g) => ({ connected: !!g.telegram_group_id, title: g.telegram_group_id ? g.telegram_group_title || "Team group" : "" });
      const saveG = async (fields) => { const { error } = await sb.from("agency_profile").update(fields).eq("id", 1); if (error) throw error; };
      switch (input.action) {
        case "tg_group_status":
          return status(group);
        case "tg_group_link": {
          const fresh = group.telegram_group_code && group.telegram_group_code_at && now - new Date(group.telegram_group_code_at).getTime() < 6 * 864e5;
          const code = fresh ? group.telegram_group_code : randomBytes(12).toString("hex");
          if (!fresh) await saveG({ telegram_group_code: code, telegram_group_code_at: new Date(now).toISOString() });
          return { link: "https://t.me/" + (await botName(fetchFn, token)) + "?startgroup=" + code };
        }
        case "tg_group_check":
          await linkStarts(sb, token, fetchFn, now);
          return status(await loadGroup(sb));
        case "tg_group_test":
          if (!group.telegram_group_id) throw new UserError("The team group isn't connected yet.");
          try {
            await sendGroup(sb, token, fetchFn, group, "✅ Test message from Story Builder Console. The team group is working.");
          } catch (err) {
            if (!err.blocked) throw err;
            throw new UserError("The bot was removed from the group, so it's disconnected. Connect the group again.");
          }
          return { sent: true };
        case "tg_group_unlink":
          await saveG({ telegram_group_id: null, telegram_group_title: null, telegram_group_code: null, telegram_group_code_at: null });
          return { connected: false, title: "" };
      }
    }
    const read = async () => {
      const { data, error } = await sb.from("people").select(PEOPLE_COLUMNS).eq("id", input.personId).limit(1);
      if (error && ["42P01", "PGRST205", "PGRST204", "42703"].includes(error.code)) throw new UserError("Telegram isn't set up yet. An admin needs to run console-telegram.sql in Supabase.", 503);
      if (error) throw error;
      if (!data || !data[0]) throw new UserError("This team member isn't saved in the database. Refresh the page and add them again.", 404);
      return data[0];
    };
    const save = async (fields) => { const { error } = await sb.from("people").update(fields).eq("id", input.personId); if (error) throw error; };
    const person = await read();
    switch (input.action) {
      case "tg_link": {
        // The link works for 7 days, until the person presses Start. Opening it again within 6 days gives the same link,
        // so a Start that was already sent still matches.
        const fresh = person.telegram_code && person.telegram_code_at && now - new Date(person.telegram_code_at).getTime() < 6 * 864e5;
        const code = fresh ? person.telegram_code : randomBytes(12).toString("hex");
        if (!fresh) await save({ telegram_code: code, telegram_code_at: new Date(now).toISOString() });
        return { link: "https://t.me/" + (await botName(fetchFn, token)) + "?start=" + code };
      }
      case "tg_check":
        // Also links the team group, if its Start arrived.
        await linkStarts(sb, token, fetchFn, now);
        return { connected: !!(await read()).telegram_chat_id };
      case "tg_test": {
        if (!person.telegram_chat_id) throw new UserError(person.name + " isn't connected yet.");
        try {
          await sendText(fetchFn, token, person.telegram_chat_id, "✅ Test message from Story Builder Console. Telegram is working.");
        } catch (err) {
          if (!err.blocked) throw err;
          await save({ telegram_chat_id: null });
          throw new UserError(person.name + " has stopped the bot in Telegram, so they're disconnected. Connect them again.");
        }
        return { sent: true };
      }
      case "tg_unlink":
        await save({ telegram_chat_id: null, telegram_code: null, telegram_code_at: null });
        return { connected: false };
    }
  } catch (err) {
    if (err instanceof TelegramError) throw new UserError(err.message, err.status);
    if (err && err.telegram) throw new UserError(err.telegram === 401 || err.telegram === 404 ? "Telegram didn't accept the bot token. An admin needs to check TELEGRAM_BOT_TOKEN in Vercel." : "Telegram didn't answer. Try again in a moment.", 503);
    throw err;
  }
}

export function emailHtml({ link, heading, intro }) {
  const url = escapeHtml(link);
  return `
    <div style="font-family: Arial, sans-serif; padding: 24px; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #eee; border-radius: 8px;">
      <img src="https://thestorybuilder.in/logo.png" alt="The Story Builder" width="88" height="88" style="display: block; margin: 0 auto 16px;">
      <h2 style="color: #16181d; text-align: center;">${escapeHtml(heading)}</h2>
      <p>${escapeHtml(intro)}</p>
      <div style="margin: 28px 0; text-align: center;">
        <a href="${url}" style="background-color: #e55a00; color: white; padding: 14px 28px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">${escapeHtml(heading)}</a>
      </div>
      <p style="font-size: 13px; color: #666;">This link is only for you. It works once and expires soon. If it has expired, go to ${REDIRECT_TO}, enter your email and choose Forgot password. If you're a client, you can also choose First time here.</p>
      <p style="font-size: 13px; color: #666; word-break: break-all;">If the button doesn't work, copy this link into your browser:<br>${url}</p>
      <p style="font-size: 13px; color: #666;">If you weren't expecting this email, you can ignore it.</p>
    </div>`;
}

// Returns true only if the mail server accepts the email.
async function sendEmail(to, message) {
  const user = process.env.SMTP_EMAIL;
  const pass = process.env.SMTP_PASSWORD;
  if (!user || !pass) return false;
  try {
    const nodemailer = (await import("nodemailer")).default;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT) || 465,
      secure: true,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: `"The Story Builder" <${user}>`,
      to,
      subject: `${message.heading} | The Story Builder`,
      html: emailHtml(message),
    });
    return true;
  } catch (err) {
    console.error("console-invite: email not sent:", err?.code || err?.name);
    return false;
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A message from Telegram for Kittu. It always gets "ok", so Telegram doesn't keep sending it again.
async function telegramWebhook(req, res) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!secretMatches(req.headers["x-telegram-bot-api-secret-token"], token)) return res.status(401).json({ ok: false });
  const sb = getConsoleAdminClient();
  if (sb) {
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    try {
      await handleUpdate(sb, token, globalThis.fetch, req.body, { gemini: key ? { key, fetch: globalThis.fetch } : null, claude: process.env.ANTHROPIC_API_KEY ? new Anthropic({ timeout: 45 * 1000, maxRetries: 1 }) : null });
    } catch (err) {
      // Only the kind of problem is logged, never the messages.
      console.error("telegram webhook failed:", err?.code || err?.telegram || err?.name);
    }
  }
  return res.status(200).json({ ok: true });
}

// The body exactly as Meta sent it, to check Meta's signature. If the platform has already read it, the parsed body is used.
async function rawJson(req) {
  if (Buffer.isBuffer(req.rawBody)) return { raw: req.rawBody, body: JSON.parse(req.rawBody.toString("utf8") || "{}") };
  if (typeof req.on === "function" && !req.readableEnded && req.readable !== false) {
    const raw = await new Promise((resolve) => {
      const parts = [];
      const done = () => resolve(Buffer.concat(parts));
      const timer = setTimeout(done, 3000);
      req.on("data", (c) => parts.push(Buffer.from(c)));
      req.on("end", () => { clearTimeout(timer); done(); });
      req.on("error", () => { clearTimeout(timer); done(); });
    });
    if (raw.length) {
      try { return { raw, body: JSON.parse(raw.toString("utf8")) }; } catch { return { raw, body: {} }; }
    }
  }
  return { raw: null, body: typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {} };
}
// From Meta itself, with the App secret saved: the signature must match, or it's thrown away.
async function signedByMeta(sb, req, raw, body) {
  const m = await loadMeta(sb).catch(() => ({}));
  if (!m || !m.app_secret) return true;
  if (signatureOk(raw, body, req.headers["x-hub-signature-256"], m.app_secret)) return true;
  await sb.from("console_meta").upsert({ id: 1, last_error: "A message to the webhook didn't carry Meta's signature, so it was ignored. If this keeps happening, check the App secret." }).then(() => {}, () => {});
  return false;
}

// Kittu can take a while to think.
export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // Claude's connector (MCP): the secret link (or a Bearer header) says whose console it is.
  if (req.query && req.query.mcp !== undefined) {
    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Use POST." } }); }
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(500).json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Server misconfigured." } });
    const token = String(req.query.mcp || "") || String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    try {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "null") : req.body;
      const [status, out] = await mcpHandle(sb, token, body);
      return out === null ? res.status(status).end() : res.status(status).json(out);
    } catch (err) {
      console.error("mcp failed:", err?.code || err?.name);
      return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Couldn't read the request." } });
    }
  }
  // A health check for Kittu: is Telegram delivering messages here? It also reconnects Kittu if messages are stuck.
  // It shows no keys, chats or messages: only whether things are connected and what Telegram reported.
  if (req.method === "GET" && req.query && req.query.kittu === "check") {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return res.status(200).json({ ok: false, problem: "TELEGRAM_BOT_TOKEN is not set in Vercel" });
    try {
      const me = await botName(globalThis.fetch, token).catch(() => "");
      const before = await kittuRepair(globalThis.fetch, token, Date.now());
      // A dry run: "/help" from a connected team member. Replies are caught here, never sent; only what happened is shown.
      let dry = null;
      const sb = getConsoleAdminClient();
      // Can the server read each table? Only yes/no and a count, never what's in them.
      const access = {};
      if (sb) for (const t of ["agency_profile", "console_notes", "console_login_telegram", "people"]) {
        const r = await sb.from(t).select("*", { count: "exact", head: true });
        access[t] = r.error ? "no (" + r.error.code + ")" : "yes";
      }
      if (sb && access.console_login_telegram === "yes") {
        const l = await sb.from("console_login_telegram").select("chat_id");
        access.logins_linked_to_telegram = (l.data || []).filter((x) => x.chat_id).length;
      }
      if (req.query.try === "1" && sb) {
        const got = await sb.from("people").select("telegram_chat_id");
        const chat = ((got.data || []).find((p) => /^\d+$/.test(String(p.telegram_chat_id || ""))) || {}).telegram_chat_id;
        const caught = [];
        const fake = async (url, opts) => {
          const method = String(url).split("/").pop();
          if (["sendMessage", "sendChatAction", "editMessageText", "answerCallbackQuery"].includes(method)) { caught.push(method); return { status: 200, ok: true, json: async () => ({ ok: true, result: { message_id: 1 } }) }; }
          return globalThis.fetch(url, opts);
        };
        const text = String(req.query.text || "/help").slice(0, 100);
        try {
          const r = await handleUpdate(sb, token, fake, { update_id: Math.floor(Math.random() * 1e9), message: { message_id: 1, text, chat: { id: Number(chat || 1), type: "private" }, from: { id: Number(chat || 1), first_name: "Test" } } }, { gemini: null });
          dry = { person: !!chat, result: r, replies: caught };
        } catch (err) {
          dry = { person: !!chat, replies: caught, error: String(err?.code || err?.telegram || err?.name || "") + ": " + String(err?.message || "").slice(0, 200) };
        }
      }
      return res.status(200).json({ ok: true, bot: me || "the key in Vercel doesn't work", kittu: before, gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY), supabase: !!sb, access, ...(dry ? { dry } : {}) });
    } catch (err) {
      return res.status(200).json({ ok: false, problem: String(err?.telegram || err?.message || err?.name || "failed").slice(0, 200) });
    }
  }
  // Meta checks the webhook link once, when it's added in the Meta app: it must answer with Meta's challenge.
  if (req.method === "GET" && req.query && req.query.fb !== undefined) {
    const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
    if (!hookOk(req.query.fb, key) || req.query["hub.mode"] !== "subscribe" || req.query["hub.verify_token"] !== hookSecret(key)) return res.status(403).send("no");
    res.setHeader("Content-Type", "text/plain");
    return res.status(200).send(String(req.query["hub.challenge"] || ""));
  }
  // The same check for the WhatsApp webhook.
  if (req.method === "GET" && req.query && req.query.wa !== undefined) {
    const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
    if (!waSecretOk(req.query.wa, key) || req.query["hub.mode"] !== "subscribe" || req.query["hub.verify_token"] !== waSecret(key)) return res.status(403).send("no");
    res.setHeader("Content-Type", "text/plain");
    return res.status(200).send(String(req.query["hub.challenge"] || ""));
  }
  // A client opening their no-login link (thestorybuilder.in/v/<token>).
  if (req.method === "GET" && req.query && req.query.share) {
    const cid = readToken(req.query.share);
    if (!cid) return res.status(404).json({ ok: false, error: "This link isn't valid. Ask The Story Builder for your link." });
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(500).json({ ok: false, error: "Something went wrong. Try again later." });
    try {
      const view = await shareView(sb, cid);
      if (!view) return res.status(404).json({ ok: false, error: "This link is no longer active. Ask The Story Builder for a new one." });
      // Vercel's edge keeps a copy for 15 seconds, so the page opens fast; new videos show within about 15 seconds.
      res.setHeader("Cache-Control", "public, max-age=0, s-maxage=15, stale-while-revalidate=300");
      return res.status(200).json({ ok: true, ...view });
    } catch (err) {
      console.error("client link failed:", err?.code || err?.name);
      return res.status(500).json({ ok: false, error: "Something went wrong. Try again in a minute." });
    }
  }
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });
  if (req.headers["x-telegram-bot-api-secret-token"] !== undefined) return telegramWebhook(req, res);
  // Meta itself: lead forms and messages to the Page or Instagram. Meta always gets a 200, so it doesn't keep resending.
  if (req.query && req.query.fb !== undefined) {
    if (!hookOk(req.query.fb, process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY)) return res.status(403).json({ ok: false });
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(200).json({ ok: false });
    try {
      const { raw, body } = await rawJson(req);
      if (!(await signedByMeta(sb, req, raw, body))) return res.status(200).json({ ok: false });
      return res.status(200).json({ ok: true, ...(await metaHook(sb, process.env.TELEGRAM_BOT_TOKEN, globalThis.fetch, body, { now: Date.now() })) });
    } catch (err) {
      console.error("meta webhook failed:", err?.code || err?.meta || err?.name);
      return res.status(200).json({ ok: false });
    }
  }
  // WhatsApp through YCloud: only signed calls (YCLOUD_WEBHOOK_SECRET), and only new customer messages.
  // Anything that isn't one gets a 200 so YCloud doesn't keep resending it.
  if (req.query && req.query.yc !== undefined) {
    if (!ycOk(req.query.yc, process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY)) return res.status(403).json({ ok: false });
    const secret = process.env.YCLOUD_WEBHOOK_SECRET;
    if (!secret) return res.status(503).json({ ok: false, error: "YCLOUD_WEBHOOK_SECRET is not set" });
    const { raw, body } = await rawJson(req).catch(() => ({ raw: null, body: {} }));
    // Normally the body arrives untouched; if the platform has already read it, the compact JSON YCloud sends is rebuilt.
    const bytes = raw && raw.length ? raw : Buffer.from(JSON.stringify(body || {}));
    if (!ycloudSignatureOk(bytes, req.headers["ycloud-signature"], secret)) return res.status(401).json({ ok: false });
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(500).json({ ok: false });
    try {
      return res.status(200).json({ ok: true, ...(await ycloudHook(sb, process.env.TELEGRAM_BOT_TOKEN, globalThis.fetch, body, { now: Date.now() })) });
    } catch (err) {
      console.error("ycloud lead failed:", err?.code || err?.name);
      return res.status(500).json({ ok: false });
    }
  }
  // Facebook and Instagram lead forms, passed on by Make.com: each one becomes a lead, with every answer.
  if (req.query && req.query.meta !== undefined) {
    if (!metaSecretOk(req.query.meta, process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY)) return res.status(403).json({ ok: false });
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(500).json({ ok: false });
    try {
      return res.status(200).json({ ok: true, ...(await metaLeadIn(sb, process.env.TELEGRAM_BOT_TOKEN, globalThis.fetch, req.body, { now: Date.now() })) });
    } catch (err) {
      console.error("meta lead failed:", err?.code || err?.name);
      return res.status(500).json({ ok: false });
    }
  }
  // WhatsApp messages, straight from Meta's WhatsApp webhook (or passed on by Make.com): a new number becomes a lead,
  // with the ad and campaign when they tapped a click-to-WhatsApp ad. The link is shown to admins in Leads → Import.
  if (req.query && req.query.wa !== undefined) {
    if (!waSecretOk(req.query.wa, process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY)) return res.status(403).json({ ok: false });
    const sb = getConsoleAdminClient();
    if (!sb) return res.status(500).json({ ok: false });
    let fromMeta = false;
    try {
      const { raw, body } = await rawJson(req);
      fromMeta = body && body.object === "whatsapp_business_account";
      if (fromMeta && !(await signedByMeta(sb, req, raw, body))) return res.status(200).json({ ok: false });
      return res.status(200).json({ ok: true, ...(await waHook(sb, process.env.TELEGRAM_BOT_TOKEN, globalThis.fetch, body, { now: Date.now() })) });
    } catch (err) {
      console.error("whatsapp lead failed:", err?.code || err?.name);
      // Meta gets a 200 so it doesn't keep resending; Make sees the failure.
      return res.status(fromMeta ? 200 : 500).json({ ok: false });
    }
  }

  // Older console pages that are still open send team invites without an action.
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const parsed = schemas.safeParse(body.action ? body : { ...body, action: "invite" });
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || "";
    return res.status(400).json({ ok: false, error: /^(Enter|Choose)/.test(message) ? message : "Some details are missing or aren't valid." });
  }
  const input = parsed.data;

  const sb = getConsoleAdminClient();
  if (!sb) return res.status(500).json({ ok: false, error: "Server misconfigured: console Supabase env vars not set." });

  if (input.action === "request") {
    const started = Date.now();
    try {
      await requestLink(sb, input.email, sendEmail);
    } catch (err) {
      console.error("console-invite request failed:", err?.code || err?.status || err?.name);
    }
    // Hold quick replies for a moment, so the timing says less about who is on the list.
    await wait(Math.max(0, 3000 - (Date.now() - started)));
    return res.status(200).json({ ok: true });
  }

  try {
    const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return res.status(401).json({ ok: false, error: "Please log in again." });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ ok: false, error: "Please log in again." });
    const caller = await getProfile(sb, data.user.id);
    if (input.action === "ai_perms" || input.action === "ai_perms_set") {
      if (!["admin", "manager", "employee"].includes(caller?.role)) return res.status(403).json({ ok: false, error: "Only the team can use Claude." });
      const areas = Object.fromEntries(Object.entries(AREAS).map(([k, a]) => [k, { label: a.label, readOnly: !!a.readOnly }]));
      if (caller.role !== "admin") {
        if (input.action === "ai_perms_set") return res.status(403).json({ ok: false, error: "Only the admin can change permissions." });
        const me = await loadPerms(sb, { id: data.user.id, role: caller.role });
        return res.status(200).json({ ok: true, areas, mine: me.perms });
      }
      try {
        if (input.action === "ai_perms_set") {
          const { data: who } = await sb.from("profiles").select("id,role").eq("id", input.user_id).limit(1);
          if (!who || !who[0] || !["manager", "employee"].includes(who[0].role)) return res.status(400).json({ ok: false, error: "Choose a manager or team member." });
          const perms = Object.fromEntries(Object.entries(input.perms).filter(([k, v]) => AREAS[k] && LEVELS.includes(v)));
          const r = await sb.from("console_ai_permissions").upsert({ user_id: input.user_id, perms, updated_by: data.user.id, updated_at: new Date().toISOString() });
          if (r.error) throw r.error;
          return res.status(200).json({ ok: true, perms: effectivePerms(who[0].role, perms) });
        }
        const { data: profs } = await sb.from("profiles").select("id,role").in("role", ["manager", "employee"]);
        const ids = (profs || []).map((x) => x.id);
        const [{ data: saved }, { data: sets }] = ids.length ? await Promise.all([
          sb.from("console_ai_permissions").select("user_id,perms").in("user_id", ids), sb.from("console_user_settings").select("user_id,display_name").in("user_id", ids)]) : [{ data: [] }, { data: [] }];
        const people = [];
        for (const pr of profs || []) {
          const u = await sb.auth.admin.getUserById(pr.id).then((x) => x.data && x.data.user, () => null);
          const mine = (saved || []).find((x) => x.user_id === pr.id), name = ((sets || []).find((x) => x.user_id === pr.id) || {}).display_name;
          people.push({ id: pr.id, role: pr.role, name: name || String((u && u.email) || "Team").split("@")[0], email: (u && u.email) || null, perms: effectivePerms(pr.role, mine && mine.perms), custom: !!mine });
        }
        return res.status(200).json({ ok: true, areas, defaults: DEFAULTS, people });
      } catch (err) {
        if (["42P01", "PGRST205"].includes(err?.code)) return res.status(503).json({ ok: false, error: "Run supabase/console-ai-permissions.sql once in the console's Supabase first." });
        throw err;
      }
    }
    if (["mcp_links", "mcp_create", "mcp_revoke"].includes(input.action)) {
      if (!["admin", "manager", "employee"].includes(caller?.role)) return res.status(403).json({ ok: false, error: "Only the team can connect Claude." });
      const me = { id: data.user.id };
      try {
        if (input.action === "mcp_create") {
          const { links } = await mcpLinks(sb, me);
          if (links.length >= 5) return res.status(400).json({ ok: false, error: "You already have 5 links. Remove one first." });
          return res.status(200).json({ ok: true, ...(await mcpCreate(sb, me, input.label)) });
        }
        return res.status(200).json({ ok: true, ...(input.action === "mcp_revoke" ? await mcpRevoke(sb, me, input.id) : await mcpLinks(sb, me)) });
      } catch (err) {
        if (["42P01", "PGRST205"].includes(err?.code)) return res.status(503).json({ ok: false, error: "Run supabase/console-kittu-claude.sql once in the console's Supabase first." });
        throw err;
      }
    }
    if (input.action === "kittu_ask" || input.action === "kittu_confirm") {
      if (!["admin", "manager", "employee"].includes(caller?.role)) return res.status(403).json({ ok: false, error: "Only the team can use Kittu." });
      const { data: mine } = await sb.from("console_user_settings").select("display_name").eq("user_id", data.user.id).limit(1);
      const me = { id: data.user.id, role: caller.role, name: (mine && mine[0] && mine[0].display_name) || String(data.user.email || "Team").split("@")[0] };
      if (input.action === "kittu_confirm") return res.status(200).json({ ok: true, ...(await kittuConfirm(sb, me, input.id, input.yes)) });
      if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ ok: false, error: "Kittu isn't connected to Claude yet. An admin needs to add ANTHROPIC_API_KEY in Vercel." });
      try {
        return res.status(200).json({ ok: true, ...(await kittuAgent(sb, new Anthropic({ timeout: 50 * 1000, maxRetries: 1 }), me, input)) });
      } catch (err) {
        console.error("kittu failed:", err?.status || err?.code || err?.name, String(err?.message || "").slice(0, 400));
        const busy = err instanceof Anthropic.RateLimitError || err instanceof Anthropic.APIConnectionError || err instanceof Anthropic.InternalServerError;
        const key = err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError;
        return res.status(503).json({ ok: false, error: key ? "Kittu can't connect to Claude. An admin needs to check ANTHROPIC_API_KEY in Vercel." : busy ? "Kittu is busy right now. Try again in a minute." : err instanceof Anthropic.BadRequestError ? "Kittu couldn't answer. If this keeps happening, check the Claude account has credit." : "Kittu couldn't answer right now. Try again." });
      }
    }
    if (["leads_list", "lead_acts", "lead_write"].includes(input.action)) {
      if (!["manager", "employee"].includes(caller?.role)) return res.status(403).json({ ok: false, error: caller?.role === "admin" ? "Admins use Leads directly." : "Only the team can see leads." });
      if (input.action === "lead_write" && input.op === "update" && !(input.ids || []).length) return res.status(400).json({ ok: false, error: "Choose a lead." });
      const { data: mine } = await sb.from("console_user_settings").select("display_name").eq("user_id", data.user.id).limit(1);
      const me = { id: data.user.id, name: (mine && mine[0] && mine[0].display_name) || String(data.user.email || "Team").split("@")[0] };
      try {
        return res.status(200).json({ ok: true, ...(await teamLeads(sb, input, me)) });
      } catch (err) {
        if (err.user) return res.status(err.status || 400).json({ ok: false, error: err.message });
        throw err;
      }
    }
    if (input.action === "team_todos") {
      if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can see the team's to-dos." });
      const { data: notes, error: ne } = await sb.from("console_notes").select("id,owner_id,day,checks,client_id,updated_at,created_at");
      if (ne) throw ne;
      const names = {}, roles = {};
      const ids = [...new Set((notes || []).map((n) => n.owner_id))];
      if (ids.length) {
        const { data: profs } = await sb.from("profiles").select("*").in("id", ids);
        for (const p of profs || []) { names[p.id] = String(p.name || p.full_name || (p.email || "").split("@")[0] || "Someone"); roles[p.id] = p.role; }
      }
      const { data: clients } = await sb.from("clients").select("id,name");
      const clientName = (cid) => ((clients || []).find((c) => String(c.id) === String(cid)) || {}).name || null;
      const team = teamTodoList(notes || [], names, { except: data.user.id, clientName, now: Date.now() }).map((p) => ({ ...p, role: roles[p.id] || "" }));
      return res.status(200).json({ ok: true, team });
    }
    if (input.action === "meta_status" || input.action === "meta_save") {
      if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can connect Meta." });
      const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
      try {
        const st = input.action === "meta_status" ? await metaStatus(sb, key) : await metaConnect(sb, globalThis.fetch, { token: input.token, sheetWebhook: input.sheetWebhook, pageId: input.pageId, appSecret: input.appSecret, key });
        return res.status(200).json({ ok: true, ...st });
      } catch (err) {
        if (err.user) return res.status(400).json({ ok: false, error: err.message });
        throw err;
      }
    }
    // After someone changes a lead in the console. Nothing about the leads is sent back.
    if (input.action === "leads_backup") {
      if (!["admin", "manager"].includes(caller?.role)) return res.status(403).json({ ok: false, error: "Only the team can do that." });
      const b = await backupLeads(sb, globalThis.fetch);
      return res.status(200).json({ ok: true, backup: b.backup });
    }
    if (input.action === "meta_campaigns") {
      if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can see the ad campaigns." });
      try {
        return res.status(200).json({ ok: true, ...(await metaCampaigns(sb, globalThis.fetch)) });
      } catch (err) {
        console.error("meta campaigns failed:", err?.meta || err?.code || err?.name);
        return res.status(502).json({ ok: false, error: err?.meta === 190 ? "Meta says the key has expired. Paste a new one in Import → Connect Meta." : "Meta didn't send the campaigns. Try again in a minute." });
      }
    }
    if (input.action === "wa_link") {
      if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can see this link." });
      return res.status(200).json({ ok: true, url: waLeadUrl(process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY), metaUrl: metaLeadUrl(process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY) });
    }
    if (input.action === "share_link") {
      if (!["admin", "manager"].includes(caller?.role)) return res.status(403).json({ ok: false, error: "Only admins and managers can do that." });
      return res.status(200).json({ ok: true, url: shareUrl(input.clientId) });
    }
    if (TELEGRAM.has(input.action)) {
      const allowed = ADMIN_ONLY.has(input.action) ? ["admin"] : ["admin", "manager"];
      if (!allowed.includes(caller?.role)) return res.status(403).json({ ok: false, error: ADMIN_ONLY.has(input.action) ? "Only admins can do that." : "Only admins and managers can do that." });
      return res.status(200).json({ ok: true, ...(await runTelegram(sb, input, { token: process.env.TELEGRAM_BOT_TOKEN, userId: data.user.id })) });
    }
    if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can manage logins." });

    return res.status(200).json({ ok: true, ...(await runAdmin(sb, input, sendEmail, data.user.id)) });
  } catch (err) {
    if (err instanceof UserError) return res.status(err.status).json({ ok: false, error: err.message });
    console.error("console-invite failed:", input.action, err?.code || err?.status || err?.name);
    return res.status(500).json({ ok: false, error: "Something went wrong. Try again." });
  }
}
