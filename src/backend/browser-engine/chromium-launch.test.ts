import { describe, expect, it } from "vitest";
import { buildChromiumLaunchArgs, chromiumProfileKey } from "./chromium-launch";

describe("managed Chromium launch flags", () => {
  it("loads only the listed unpacked extensions", () => {
    const args = buildChromiumLaunchArgs({
      executablePath: "/tmp/chrome",
      userDataDir: "/tmp/profile",
      debuggingPort: 9333,
      extensionPaths: ["/ext/one", "/ext/two"],
    });
    expect(args).toContain("--load-extension=/ext/one,/ext/two");
    expect(args).toContain("--disable-extensions-except=/ext/one,/ext/two");
    expect(args).toContain("--remote-debugging-port=9333");
    expect(args).toContain("--remote-debugging-address=127.0.0.1");
    expect(args).toContain("--user-data-dir=/tmp/profile");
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
