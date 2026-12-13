import { createHmac, timingSafeEqual } from "node:crypto";

// Client links: each client gets one fixed link, thestorybuilder.in/v/<token>, that opens their videos month by month
// without a login. The token is the client's id plus a signature made with the server's Supabase key, so nobody can
// guess another client's link, and no database change is needed. Served through /api/console-invite, because Vercel
// limits how many functions a site can have.

const SITE = "https://thestorybuilder.in";
const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64url");
const unb64 = (s) => Buffer.from(String(s), "base64url").toString("utf8");

function sign(clientId) {
  const key = process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("CONSOLE_SUPABASE_SERVICE_ROLE_KEY is not set");
  return createHmac("sha256", key).update("client-link:v1:" + clientId).digest("base64url").slice(0, 22);
}

export function shareToken(clientId) {
  return b64(clientId) + "." + sign(clientId);
}

export function shareUrl(clientId) {
  return SITE + "/v/" + shareToken(clientId);
}

// The client id in a valid token, or null.
export function readToken(token) {
  const m = /^([A-Za-z0-9_-]{1,100})\.([A-Za-z0-9_-]{22})$/.exec(String(token || ""));
  if (!m) return null;
  const clientId = unb64(m[1]);
  if (!clientId || clientId.length > 64) return null;
  const want = Buffer.from(sign(clientId));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) ? clientId : null;
}

const driveId = (u) => {
  const m = String(u || "").match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|(?:open|uc)\?(?:[^#]*&)?id=)([\w-]{10,})/);
  return m ? m[1] : "";
};
const igLink = (u) => (/^https:\/\/(www\.)?instagram\.com\/\S+$/.test(u || "") ? u : "");

// Same rule as the logged-in client dashboard: a video shows once it is sent for review, and can be downloaded once Delivered.
const WATCH = new Set(["edit_sent", "edit_approved", "posted"]);
const status = (stage) => (stage === "posted" ? "delivered" : WATCH.has(stage) ? "ready" : "progress");

// What the client link shows: name, and each reel with its month, status and links. Nothing about money or the team.
export async function shareView(sb, clientId) {
  const c = await sb.from("clients").select("id,name,contact,service").eq("id", clientId).maybeSingle();
  if (c.error) throw c.error;
  if (!c.data) return null;
  let items = await sb.from("content_items").select("id,title,type,stage,month,video_link,post_link").eq("client_id", clientId).order("id");
  // Before console-videos.sql or console-months.sql is run, those columns don't exist yet.
  if (items.error && ["42703", "PGRST204"].includes(items.error.code)) {
    items = await sb.from("content_items").select("id,title,type,stage").eq("client_id", clientId).order("id");
  }
  if (items.error) throw items.error;
  return {
    client: { name: c.data.name, contact: c.data.contact || "", service: c.data.service || "" },
    reels: (items.data || []).map((r) => {
      const s = status(r.stage), id = WATCH.has(r.stage) ? driveId(r.video_link) : "";
      return {
        id: r.id,
        title: r.title || "Reel",
        type: r.type || "",
        month: /^\d{4}-\d{2}$/.test(r.month || "") ? r.month : "",
        status: s,
        watch: id ? "https://drive.google.com/file/d/" + id + "/preview" : "",
        download: id && s === "delivered" ? "https://drive.google.com/uc?export=download&id=" + id : "",
        instagram: igLink(r.post_link),
      };
    }),
  };
}
