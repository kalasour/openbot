// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildDetectedStream, detectMediaKind, MDM_MEDIA_PER_TAB_CAP, MdmTabMediaStore } from "./mdm-media-detection";

describe("mdm media detection", () => {
  it("detects HLS, DASH and media files from URL and mime", () => {
    expect(detectMediaKind("https://cdn.example/a.m3u8")).toBe("hls");
    expect(detectMediaKind("https://cdn.example/a.mpd")).toBe("dash");
    expect(detectMediaKind("https://cdn.example/a", "application/vnd.apple.mpegurl")).toBe("hls");
    expect(detectMediaKind("https://cdn.example/a", "application/dash+xml")).toBe("dash");
    expect(detectMediaKind("https://cdn.example/a.mp4", "video/mp4")).toBe("video");
    expect(detectMediaKind("https://cdn.example/a.mp3")).toBe("audio");
    expect(detectMediaKind("https://cdn.example/page.html")).toBeNull();
  });

  it("sets sourcePage when the stream comes from an embedded frame", () => {
    const stream = buildDetectedStream({
      url: "https://player.example/master.m3u8",
      mime: "application/vnd.apple.mpegurl",
      frameUrl: "https://player.example/embed",
      pageUrl: "https://site.example/watch",
      title: "Watch",
    });
    expect(stream).toMatchObject({
      kind: "hls",
      url: "https://player.example/master.m3u8",
      frameUrl: "https://player.example/embed",
      pageUrl: "https://site.example/watch",
      sourcePage: "https://site.example/watch",
    });
  });

  it("deduplicates streams per tab and caps the list", () => {
    const store = new MdmTabMediaStore();
    const base = {
      frameUrl: "https://site.example/",
      pageUrl: "https://site.example/",
      referrer: "",
      title: "Site",
      mime: "application/vnd.apple.mpegurl",
      kind: "hls" as const,
    };
    expect(store.note("tab-1", { ...base, url: "https://cdn.example/1.m3u8" })).toBe(true);
    expect(store.note("tab-1", { ...base, url: "https://cdn.example/1.m3u8" })).toBe(false);
    expect(store.list("tab-1")).toHaveLength(1);

    for (let index = 0; index < MDM_MEDIA_PER_TAB_CAP + 5; index += 1) {
      store.note("tab-2", { ...base, url: `https://cdn.example/${index}.m3u8` });
    }
    expect(store.list("tab-2")).toHaveLength(MDM_MEDIA_PER_TAB_CAP);

    store.clear("tab-1");
    expect(store.list("tab-1")).toEqual([]);
  });
});
