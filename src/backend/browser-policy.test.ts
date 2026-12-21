import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: {
    getVersion: () => "0.0.0-test",
    getPreferredSystemLanguages: () => ["en-US"],
    getLocale: () => "en-US",
  },
}));

describe("browser navigation policy", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("keeps agent normalizeBrowserUrl on http(s) only", async () => {
    const { normalizeBrowserUrl } = await import("./browser-policy");
    expect(normalizeBrowserUrl("example.com")).toBe("https://example.com/");
    expect(() => normalizeBrowserUrl("chrome://settings")).toThrow();
    expect(() => normalizeBrowserUrl("chrome-extension://abcdef/popup.html")).toThrow();
  });

  it("blocks chrome:// and chrome-extension: for agents", async () => {
    const { isBlockedAgentBrowserUrl } = await import("./browser-policy");
    expect(isBlockedAgentBrowserUrl("chrome://extensions")).toBe(true);
    expect(isBlockedAgentBrowserUrl("chrome-extension://id/page.html")).toBe(true);
    expect(isBlockedAgentBrowserUrl("https://example.com")).toBe(false);
  });

  it("allows chrome-extension: only on the managed main-url path", async () => {
    const { isAllowedMainUrl, isAllowedManagedMainUrl, isChromeExtensionUrl, isChromeInternalUrl } = await import(
      "./browser-policy"
    );
    expect(isChromeExtensionUrl("chrome-extension://id/page.html")).toBe(true);
    expect(isChromeInternalUrl("chrome://version")).toBe(true);
    expect(isAllowedMainUrl("chrome-extension://id/page.html")).toBe(false);
    expect(isAllowedManagedMainUrl("chrome-extension://id/page.html")).toBe(true);
    expect(isAllowedManagedMainUrl("https://example.com")).toBe(true);
    expect(isAllowedManagedMainUrl("chrome://settings")).toBe(false);
  });
});
