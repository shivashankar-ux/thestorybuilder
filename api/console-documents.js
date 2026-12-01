import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

// Everything here runs as the signed-in user, so the database access rules always apply.
// This uses the same public key as the console page. It never uses the service-role key.
const PUBLIC_URL = "https://dvazqcphiyeqetbhkozn.supabase.co";
const PUBLIC_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR2YXpxY3BoaXllcWV0Ymhrb3puIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3NzgyNDMsImV4cCI6MjExMTM1NDI0M30.uVz0238oD_qifK_qmRHge_No3bOcqMP8EJn9HPcHrLs";

const DOC_COLUMNS =
  "id,title,template_key,client_id,status,shared_with_client,sent_via,sent_at,doc_no,invoice_id,billing,signed_path,signed_at,created_at,updated_at";

const text = (max = 500) => z.string().max(max).default("");
const date = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Enter a valid date").default("");
// Numbers come from text boxes. An empty box is allowed.
const amount = z
  .union([z.string().trim(), z.number()])
  .transform((v) => String(v))
  .refine((v) => v === "" || (/^\d{1,10}(\.\d{1,4})?$/.test(v) && Number(v) < 1e10), "Enter amounts as plain numbers, such as 1500")
  .default("");
const id = z.string().min(1).max(64);
const stamp = z.string().min(10).max(40);

export const dataSchema = z.object({
  doc_date: date, client_name: text(200), contact: text(200), phone: text(40), email: text(200), address: text(1000), client_gst: text(40),
  services: z.array(z.string().max(100)).max(20).default([]), services_custom: text(500), deliverables: text(1000),
  plan: z.enum(["monthly", "quarterly", "half", "annual", "once"]).default("monthly"),
  fee: amount, start: date, end: date, payment_schedule: text(500), resched: amount, extra: amount,
  inv_no: text(60), inv_date: date, inv_due: date,
  items: z.array(z.object({ d: text(500), q: amount, r: amount })).max(50).default([]),
  gst_on: z.boolean().default(false),
  gst_rate: amount.refine((v) => v === "" || Number(v) <= 100, "GST can't be more than 100%"),
  pay: text(2000), inv_notes: text(2000),
  rcpt_no: text(60), rcpt_date: date, rcpt_amount: amount, rcpt_mode: text(40), rcpt_towards: text(300), rcpt_balance: amount,
  rep_month: text(60), rep_delivered: text(300), rep_views: text(60), rep_likes: text(60), rep_saves: text(60), rep_highlights: text(5000), rep_next: text(5000),
});

const groups = z.enum(["client", "services", "plan", "amounts", "invoice", "receipt", "report"]);
const fee = amount.transform((v) => (v === "" ? null : Number(v)));
const blankable = (max) => z.string().trim().max(max).transform((v) => v || null);

export const schemas = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    id: z.string().uuid(),
    template_key: z.string().min(1).max(60),
    client_id: id.nullable(),
    title: z.string().trim().min(1).max(200),
    data: dataSchema,
    html: z.string().min(1).max(500000),
    updated_at: stamp.nullable(),
    billing: z.boolean(),
    invoice_id: id.nullable(),
    total: z.number().nonnegative().lt(1e10).nullable(),
  }),
  z.object({ action: z.literal("sent"), id: z.string().uuid(), via: z.enum(["WhatsApp", "Email"]) }),
  z.object({ action: z.literal("share"), id: z.string().uuid(), shared: z.boolean() }),
  z.object({
    action: z.literal("signed"),
    id: z.string().uuid(),
    path: z.string().regex(/^signed\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/),
    updated_at: stamp,
  }),
  z.object({ action: z.literal("unsign"), id: z.string().uuid() }),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }),
  z.object({
    action: z.literal("agency"),
    agency: z.object({
      name: z.string().trim().min(1, "Enter the agency name").max(200),
      address: blankable(500), phone: blankable(40), email: blankable(200), gst: blankable(40), representative: blankable(200),
      payment_details: blankable(2000),
      fee_monthly: fee, fee_quarterly: fee, fee_half_yearly: fee, fee_annual: fee, reschedule_fee: fee, extra_revision_fee: fee,
    }),
  }),
  z.object({
    action: z.literal("template_save"),
    id: z.string().uuid().nullable(),
    template: z.object({
      key: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,59}$/),
      name: z.string().trim().min(1, "Enter a template name").max(120),
      category: z.string().trim().min(1, "Enter a category").max(80),
      description: z.string().trim().max(500),
      field_groups: z.array(groups).max(7).refine((g) => !(g.includes("invoice") && g.includes("receipt")), "Choose Invoice or Receipt, not both"),
      html: z.string().min(1, "The template is empty").max(200000),
    }),
  }),
  z.object({ action: z.literal("template_delete"), id: z.string().uuid() }),
]);

class UserError extends Error {}

function check({ data, error }) {
  if (error) throw error;
  return data;
}
// The access rules hide rows instead of giving an error, so no row back means nothing changed.
function changed(result) {
  const rows = check(result);
  if (!rows || !rows.length) throw new UserError("Nothing was changed. You may not have access, or it was changed or deleted. Open it again and check.");
  return rows[0];
}

export async function run(sb, userId, input) {
  const docs = () => sb.from("generated_documents");
  switch (input.action) {
    case "save": {
      const { action, billing, invoice_id, total, updated_at, ...doc } = input;
      if (billing) return check(await sb.rpc("console_save_billing", { p: { ...doc, updated_at, invoice_id, total } }));
      const { id: docId, template_key, ...content } = doc;
      if (updated_at) {
        return changed(await docs().update(content).eq("id", docId).eq("updated_at", updated_at).select(DOC_COLUMNS));
      }
      const added = await docs().insert({ id: docId, template_key, ...content }).select(DOC_COLUMNS);
      if (added.error?.code !== "23505") return changed(added);
      // The first try worked, but its reply was lost. Update that document instead of adding another.
      return changed(
        await docs().update(content).eq("id", docId).eq("template_key", template_key).eq("created_by", userId).select(DOC_COLUMNS)
      );
    }
    case "sent": {
      const sent = { sent_via: input.via, sent_at: new Date().toISOString() };
      // A signed document stays signed when it's sent again.
      const first = check(await docs().update({ ...sent, status: "sent" }).eq("id", input.id).neq("status", "signed").select(DOC_COLUMNS));
      return first.length ? first[0] : changed(await docs().update(sent).eq("id", input.id).eq("status", "signed").select(DOC_COLUMNS));
    }
    case "share":
      return changed(await docs().update({ shared_with_client: input.shared }).eq("id", input.id).select(DOC_COLUMNS));
    case "signed":
      return changed(
        await docs().update({ status: "signed", signed_path: input.path }).eq("id", input.id).eq("updated_at", input.updated_at).select(DOC_COLUMNS)
      );
    case "unsign":
      return changed(await docs().update({ status: "draft" }).eq("id", input.id).eq("status", "signed").select(DOC_COLUMNS));
    case "delete":
      return changed(await docs().delete().eq("id", input.id).select("id"));
    case "agency":
      return changed(await sb.from("agency_profile").update(input.agency).eq("id", 1).select("*"));
    case "template_save": {
      const { key, ...rest } = input.template;
      const table = sb.from("document_templates");
      return changed(
        input.id ? await table.update(rest).eq("id", input.id).select("*") : await table.insert({ key, ...rest }).select("*")
      );
    }
    case "template_delete":
      return changed(await sb.from("document_templates").delete().eq("id", input.id).select("id"));
  }
}

export function explain(err) {
  if (err instanceof UserError) return [409, err.message];
  // Messages written in our own SQL are safe to show.
  if (err?.code === "P0001") return [409, err.message];
  if (err?.code === "42501") return [403, "You don't have access to do that."];
  if (err?.code === "23505") return [409, "That already exists."];
  if (["23514", "22P02", "22003", "22007", "22008", "23503"].includes(err?.code)) return [400, "Some details aren't valid. Check them and try again."];
  if (["PGRST202", "PGRST204", "PGRST205", "42P01", "42703"].includes(err?.code)) return [503, "Documents isn't set up yet. An admin needs to run the SQL files."];
  return [500, "Something went wrong. Try again."];
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return res.status(401).json({ ok: false, error: "Please log in again." });

  const parsed = schemas.safeParse(req.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const custom = issue && (issue.code === "custom" || /^(Enter|Choose|GST|The )/.test(issue.message));
    return res.status(400).json({ ok: false, error: custom ? issue.message : "Some details aren't valid or are too long. Check them and try again." });
  }

  try {
    const sb = createClient(PUBLIC_URL, PUBLIC_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ ok: false, error: "Please log in again." });
    return res.status(200).json({ ok: true, result: await run(sb, data.user.id, parsed.data) });
  } catch (err) {
    const [status, message] = explain(err);
    // Only log the action name, never document contents.
    if (status === 500) console.error("console-documents failed:", parsed.data.action, err?.code || err?.name);
    return res.status(status).json({ ok: false, error: message });
  }
}
