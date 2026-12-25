// @vitest-environment node
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { macAppHostFallbacks, nativeMessagingHostDirs, resolveMdmHostPath } from "./mdm-host-discovery";

describe("mdm host discovery", () => {
  it("lists the Chrome NativeMessagingHosts folders for macOS and Linux", () => {
    const mac = nativeMessagingHostDirs("darwin", "/Users/test");
    expect(mac[0]).toBe("/Users/test/Library/Application Support/Google/Chrome/NativeMessagingHosts");
    expect(mac).toContain("/Library/Google/Chrome/NativeMessagingHosts");

    const linux = nativeMessagingHostDirs("linux", "/home/test");
    expect(linux[0]).toBe("/home/test/.config/google-chrome/NativeMessagingHosts");
    expect(linux).toContain("/etc/opt/chrome/native-messaging-hosts");
  });

  it("prefers a custom host path and the environment override when executable", () => {
    const found = resolveMdmHostPath({
      hostPath: "/custom/mdm-nmhost",
      envPath: "/env/mdm-nmhost",
      platform: "linux",
      home: "/home/test",
      executable: (path) => path === "/custom/mdm-nmhost",
      readManifestPath: () => "/manifest/mdm-nmhost",
    });
    expect(found).toBe("/custom/mdm-nmhost");

    const fromEnv = resolveMdmHostPath({
      hostPath: null,
      envPath: "/env/mdm-nmhost",
      platform: "linux",
      home: "/home/test",
      executable: (path) => path === "/env/mdm-nmhost",
      readManifestPath: () => null,
    });
    expect(fromEnv).toBe("/env/mdm-nmhost");
  });

  it("reads the path from a native messaging host manifest", () => {
    const found = resolveMdmHostPath({
      hostPath: null,
      envPath: null,
      platform: "darwin",
      home: "/Users/test",
      executable: (path) => path === "/Apps/mdm-nmhost",
      readManifestPath: (manifestPath) =>
        manifestPath.endsWith("com.misterdownloadmanager.host.json") ? "/Apps/mdm-nmhost" : null,
    });
    expect(found).toBe("/Apps/mdm-nmhost");
  });

  it("falls back to the Mister Download Manager app binary on macOS", () => {
    const fallbacks = macAppHostFallbacks("/Users/test");
    expect(fallbacks[0]).toBe("/Applications/Mister Download Manager.app/Contents/MacOS/mdm-nmhost");
    expect(fallbacks[1]).toBe(
      join("/Users/test", "Applications", "Mister Download Manager.app", "Contents", "MacOS", "mdm-nmhost"),
    );

    const found = resolveMdmHostPath({
      hostPath: null,
      envPath: null,
      platform: "darwin",
      home: "/Users/test",
      executable: (path) => path === fallbacks[0],
      readManifestPath: () => null,
    });
    expect(found).toBe(fallbacks[0]);
  });
});
