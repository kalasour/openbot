import { describe, expect, it } from "vitest";
import {
  buildChromiumLaunchArgs,
  chromiumProfileKey,
  MANAGED_CHROMIUM_WINDOW_HEIGHT,
  MANAGED_CHROMIUM_WINDOW_WIDTH,
} from "./chromium-launch";

describe("managed Chromium launch flags", () => {
  it("always runs headless so no separate OS window opens", () => {
    const args = buildChromiumLaunchArgs({
      executablePath: "/tmp/chrome",
      userDataDir: "/tmp/profile",
      debuggingPort: 9333,
      extensionPaths: [],
    });
    expect(args).toContain("--headless=new");
    expect(args.some((arg) => arg === "--headless" || arg.startsWith("--headless="))).toBe(true);
    expect(args.filter((arg) => arg === "--headless=new")).toHaveLength(1);
  });

  it("matches the built-in browser panel viewport and keeps the process local", () => {
    const args = buildChromiumLaunchArgs({
      executablePath: "/tmp/chrome",
      userDataDir: "/tmp/profile",
      debuggingPort: 9333,
      extensionPaths: [],
    });
    expect(args).toContain(`--window-size=${MANAGED_CHROMIUM_WINDOW_WIDTH},${MANAGED_CHROMIUM_WINDOW_HEIGHT}`);
    expect(args).toContain("--hide-scrollbars");
    expect(args).toContain("--disable-background-timer-throttling");
    expect(args).toContain("--no-first-run");
    expect(args).toContain("--no-default-browser-check");
    expect(args).toContain("--remote-debugging-port=9333");
    expect(args).toContain("--remote-debugging-address=127.0.0.1");
    expect(args).toContain("--user-data-dir=/tmp/profile");
  });

  it("loads only the listed unpacked extensions", () => {
    const args = buildChromiumLaunchArgs({
      executablePath: "/tmp/chrome",
      userDataDir: "/tmp/profile",
      debuggingPort: 9333,
      extensionPaths: ["/ext/one", "/ext/two"],
    });
    expect(args).toContain("--load-extension=/ext/one,/ext/two");
    expect(args).toContain("--disable-extensions-except=/ext/one,/ext/two");
    expect(args).toContain("--headless=new");
  });

  it("disables extensions when none are configured", () => {
    const args = buildChromiumLaunchArgs({
      executablePath: "/tmp/chrome",
      userDataDir: "/tmp/profile",
      debuggingPort: 9333,
      extensionPaths: [],
    });
    expect(args).toContain("--disable-extensions");
    expect(args.some((arg) => arg.startsWith("--load-extension="))).toBe(false);
  });

  it("isolates shared, agent and named profiles", () => {
    expect(chromiumProfileKey(undefined)).toBe("shared");
    expect(chromiumProfileKey({ kind: "agent", key: "abc" })).toBe("agent-abc");
    expect(chromiumProfileKey({ kind: "profile", profileId: "p1" })).toBe("profile-p1");
  });
});
