import { describe, expect, it } from "vitest";
import { classify } from "@/lib/shared/lifeos/activity";

const safari = (title: string) => classify({ app: "Safari", title, domain: null });

describe("Safari has no web extension, so the page title has to say which site it is", () => {
  it("knows the distracting sites by how they title their pages", () => {
    for (const title of ["Instagram", "(3) Instagram", "Sam (@sam) • Instagram photos and videos", "Instagram • Messages", "(12) Facebook", "Marketplace | Facebook", "Reddit - The heart of the internet", "Best boots for rain : r/hiking", "TikTok - Make Your Day", "Home / X"])
      expect(safari(title), title).toBe("distraction");
  });
  it("counts video sites as entertainment", () => {
    for (const title of ["YouTube", "(2) Funny cats - YouTube", "Netflix", "streamer - Twitch"]) expect(safari(title), title).toBe("entertainment");
  });
  it("does not mistake a page that only mentions them", () => {
    for (const title of ["Instagram - Google Search", "How Facebook scaled its database", "reddit api - Stack Overflow", "Why I quit YouTube and started coding", "Mac OS - X server notes"])
      expect(["distraction", "entertainment"], title).not.toContain(safari(title));
  });
  it("still treats a tutorial as learning", () => expect(safari("React tutorial for beginners - YouTube")).toBe("learning"));
  it("only applies to browsers", () => expect(classify({ app: "Notes", title: "Instagram", domain: null })).not.toBe("distraction"));
});
