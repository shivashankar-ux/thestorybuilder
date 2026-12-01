import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

// Console logins: team invites, client logins, and links for creating a password.
// These share one file because Vercel limits how many functions a site can have.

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
  z.object({
    action: z.literal("invite"),
    email,
    name: z.string().trim().min(1).max(200),
    role: z.enum(["manager", "client"]),
    clientId: clientId.nullish(),
  }),
]);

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

export async function runAdmin(sb, input, deliver) {
  switch (input.action) {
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

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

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
    if (caller?.role !== "admin") return res.status(403).json({ ok: false, error: "Only admins can manage logins." });

    return res.status(200).json({ ok: true, ...(await runAdmin(sb, input, sendEmail)) });
  } catch (err) {
    if (err instanceof UserError) return res.status(err.status).json({ ok: false, error: err.message });
    console.error("console-invite failed:", input.action, err?.code || err?.status || err?.name);
    return res.status(500).json({ ok: false, error: "Something went wrong. Try again." });
  }
}
