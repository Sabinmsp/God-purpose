import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchActivity } from "@/lib/server/lifeos/activitywatch";

afterEach(() => vi.unstubAllGlobals());

describe("reading ActivityWatch", () => {
  it("reads every bucket of a kind, so a renamed computer does not hide today's data", async () => {
    const event = { timestamp: "2026-12-18T03:00:00Z", duration: 120, data: { app: "Code", title: "", status: "not-afk" } };
    vi.stubGlobal("fetch", async (url: string) => {
      const path = new URL(url).pathname;
      const body = path.endsWith("/buckets/")
        ? { "aw-watcher-window_old-name": {}, "aw-watcher-afk_old-name": {}, "aw-watcher-window_new-name": {}, "aw-watcher-afk_new-name": {} }
        : path.includes("new-name") ? [event] : []; // the old name's buckets hold nothing for today
      return new Response(JSON.stringify(body));
    });
    const r = await fetchActivity({ start: new Date("2026-12-18T00:00:00Z"), end: new Date("2026-12-18T04:00:00Z") });
    expect(r.windows.map((w) => w.app)).toEqual(["Code"]);
    expect(r.sources).toEqual({ window: true, afk: true, web: false });
  });
});
