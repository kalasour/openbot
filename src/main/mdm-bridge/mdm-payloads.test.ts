// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  buildFileHandoffMessage,
  buildVideoHandoffMessage,
  formatCookieHeader,
  isAcceptedHostReply,
  MDM_BRIDGE_BRANDS,
  MDM_BRIDGE_VERSION,
  shouldSkipDownloadUrl,
  stampMdmMessage,
} from "./mdm-payloads";

describe("mdm payloads", () => {
  it("skips blob, data, file and Telegram Web streams", () => {
    expect(shouldSkipDownloadUrl("blob:https://example/1")).toBe(true);
    expect(shouldSkipDownloadUrl("data:text/plain,hi")).toBe(true);
    expect(shouldSkipDownloadUrl("file:///tmp/a")).toBe(true);
    expect(shouldSkipDownloadUrl("https://web.telegram.org/k/d/1")).toBe(true);
    expect(shouldSkipDownloadUrl("https://cdn.example/file.zip")).toBe(false);
  });

  it("formats cookies and stamps OpenBot brands and version", () => {
    expect(
      formatCookieHeader([
        { name: "a", value: "1" },
        { name: "b", value: "2" },
      ]),
    ).toBe("a=1; b=2");
    const stamped = stampMdmMessage({ rules: true }, "OpenBot/1");
    expect(stamped).toEqual({
      rules: true,
      userAgent: "OpenBot/1",
      brands: [...MDM_BRIDGE_BRANDS],
      v: MDM_BRIDGE_VERSION,
    });
  });

  it("builds a file handoff without explicit for automatic capture", () => {
    const message = buildFileHandoffMessage({
      url: "https://cdn.example/a.zip",
      finalUrl: "https://cdn.example/a-final.zip",
      referrer: "https://site.example/page",
      pageUrl: "https://site.example/page",
      filename: "a.zip",
      size: 12,
      mime: "application/zip",
      title: "Page",
      private: true,
      cookies: "sid=1",
    });
    expect(message).toMatchObject({
      url: "https://cdn.example/a.zip",
      finalUrl: "https://cdn.example/a-final.zip",
      pageUrl: "https://site.example/page",
      filename: "a.zip",
      size: 12,
      mime: "application/zip",
      title: "Page",
      private: true,
      cookies: "sid=1",
    });
    expect(message.explicit).toBeUndefined();
  });

  it("builds an explicit video handoff with sourcePage for embeds", () => {
    const message = buildVideoHandoffMessage({
      url: "https://player.example/master.m3u8",
      frameUrl: "https://player.example/embed",
      pageUrl: "https://site.example/watch",
      referrer: "https://site.example/watch",
      title: "Watch",
      mime: "application/vnd.apple.mpegurl",
      kind: "hls",
      sourcePage: "https://site.example/watch",
    });
    expect(message).toEqual({
      video: true,
      explicit: true,
      url: "https://player.example/embed",
      src: "https://player.example/master.m3u8",
      title: "Watch",
      referrer: "https://site.example/watch",
      sourcePage: "https://site.example/watch",
    });
  });

  it("accepts only ok replies from the host", () => {
    expect(isAcceptedHostReply({ ok: true })).toBe(true);
    expect(isAcceptedHostReply({ ok: false, why: "options" })).toBe(false);
    expect(isAcceptedHostReply(null)).toBe(false);
  });
});
