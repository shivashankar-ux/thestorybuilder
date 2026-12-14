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

// A video shows as soon as the team adds its Drive link, and can be downloaded once the reel is Delivered.
const status = (stage, hasVideo) => (stage === "posted" ? "delivered" : hasVideo ? "ready" : "progress");

// What the client link shows: name, and each reel with its month, status and links. Nothing about money or the team.
export async function shareView(sb, clientId) {
  const c = await sb.from("clients").select("id,name,contact,service").eq("id", clientId).maybeSingle();
  if (c.error) throw c.error;
  if (!c.data) return null;
  // Before console-videos.sql (links) or console-months.sql (month) is run, those columns don't exist yet.
  let items;
  for (const cols of ["id,title,type,stage,month,video_link,post_link", "id,title,type,stage,month", "id,title,type,stage"]) {
    items = await sb.from("content_items").select(cols).eq("client_id", clientId).order("id");
    if (!items.error || !["42703", "PGRST204"].includes(items.error.code)) break;
  }
  if (items.error) throw items.error;
  return {
    client: { name: c.data.name, contact: c.data.contact || "", service: c.data.service || "" },
    reels: (items.data || []).map((r) => {
      const id = driveId(r.video_link), s = status(r.stage, !!id);
      return {
        id: r.id,
        title: String(r.title || "Reel").replace(/\s*\((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}\)\s*$/i, "") || "Reel",
        type: r.type || "",
        month: /^\d{4}-\d{2}$/.test(r.month || "") ? r.month : "",
        status: s,
        watch: id ? "https://drive.google.com/file/d/" + id + "/preview" : "",
        thumb: id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w480" : "",
        drive: id ? "https://drive.google.com/file/d/" + id + "/view" : "",
        download: id && s === "delivered" ? "https://drive.google.com/uc?export=download&id=" + id : "",
        instagram: igLink(r.post_link),
      };
    }),
  };
}
