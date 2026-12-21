import { describe, expect, it } from "vitest";
import { parseExtensionManifestJson, permissionsFromManifest } from "./extension-manifest";

describe("extension manifest parsing", () => {
  it("reads MV3 name, version and permissions", () => {
    const parsed = parseExtensionManifestJson(
      {
        manifest_version: 3,
        name: "Demo Extension",
        version: "1.2.3",
        permissions: ["cookies", "storage"],
        host_permissions: ["https://example.com/*"],
        optional_permissions: ["tabs"],
      },
      "/tmp/demo-extension",
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toMatchObject({
      id: "demo-extension",
      name: "Demo Extension",
      version: "1.2.3",
      manifestVersion: 3,
    });
    expect(parsed.value.permissions).toEqual(["cookies", "https://example.com/*", "storage", "tabs"]);
  });

  it("rejects unsupported manifest versions", () => {
    const parsed = parseExtensionManifestJson({ manifest_version: 1, name: "Old" }, "/tmp/old");
    expect(parsed.ok).toBe(false);
  });

  it("extracts permission lists in sorted order", () => {
    expect(permissionsFromManifest({ permissions: ["b", "a"], host_permissions: ["https://z.test/*"] })).toEqual([
      "a",
      "b",
      "https://z.test/*",
    ]);
  });
});
