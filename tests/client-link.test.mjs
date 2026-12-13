import test from "node:test";
import assert from "node:assert/strict";

process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY = "test-key";
const { shareToken, shareUrl, readToken, shareView } = await import("../api/_share.js");

test("a client link opens only its own client", () => {
  const t = shareToken("client-42");
  assert.equal(readToken(t), "client-42");
  assert.match(shareUrl("client-42"), /^https:\/\/thestorybuilder\.in\/v\/[\w-]+\.[\w-]{22}$/);
  // Swapping in another client's id with the same signature fails.
  const [, sig] = t.split(".");
  assert.equal(readToken(Buffer.from("client-43").toString("base64url") + "." + sig), null);
  assert.equal(readToken(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A")), null);
  assert.equal(readToken(""), null);
  assert.equal(readToken("../../etc"), null);
});

test("a link made with another key does not work", () => {
  const t = shareToken("client-42");
  process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY = "other-key";
  assert.equal(readToken(t), null);
  process.env.CONSOLE_SUPABASE_SERVICE_ROLE_KEY = "test-key";
});

function fakeSb(client, items) {
  return {
    from(table) {
      const q = {
        select() { return q; }, eq() { return q; }, order() { return Promise.resolve({ data: items, error: null }); },
        maybeSingle() { return Promise.resolve({ data: client, error: null }); },
      };
      return q;
    },
  };
}

test("the client sees a video once its link is added, downloads once delivered, and no other details", async () => {
  const drive = "https://drive.google.com/file/d/abcdefghijk123/view";
  const v = await shareView(fakeSb({ id: "c1", name: "Cafe Rio", contact: "Ravi Kumar", service: "Video content", fee: 50000 }, [
    { id: 1, title: "Menu reel", stage: "editing", month: "2026-07", video_link: drive, post_link: null },
    { id: 2, title: "Chef reel", stage: "edit_sent", month: "2026-07", video_link: drive },
    { id: 3, title: "Launch reel", stage: "posted", month: "2026-08", video_link: drive, post_link: "https://www.instagram.com/reel/xyz/" },
    { id: 4, title: "Old reel", stage: "posted", month: null, video_link: "https://example.com/x" },
  ]), "c1");
  assert.deepEqual(v.client, { name: "Cafe Rio", contact: "Ravi Kumar", service: "Video content" });
  const [a, b, c, d] = v.reels;
  assert.equal(a.status, "ready"); assert.match(a.watch, /\/preview$/); assert.equal(a.download, "");
  assert.equal(b.status, "ready"); assert.match(b.watch, /\/preview$/); assert.equal(b.download, "");
  assert.equal(c.status, "delivered"); assert.match(c.download, /export=download/); assert.equal(c.month, "2026-08");
  assert.equal(c.instagram, "https://www.instagram.com/reel/xyz/");
  assert.equal(c.drive, "https://drive.google.com/file/d/abcdefghijk123/view");
  assert.equal(d.month, ""); assert.equal(d.watch, ""); assert.equal(d.status, "delivered");
  assert.ok(!JSON.stringify(v).includes("50000"));
});

test("an unknown client gives no view", async () => {
  assert.equal(await shareView(fakeSb(null, []), "gone"), null);
});
