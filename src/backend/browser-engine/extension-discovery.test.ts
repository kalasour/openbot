import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  BROWSER_EXTENSIONS_DIR_NAME,
  discoverBrowserExtensions,
  enabledExtensionPaths,
  parseExtensionEnvPaths,
} from "./extension-discovery";

describe("extension discovery", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it("scans the default folder, settings folders and env paths", async () => {
    const userData = await mkdtemp(join(tmpdir(), "openbot-ext-"));
    directories.push(userData);
    const defaultExtension = join(userData, BROWSER_EXTENSIONS_DIR_NAME, "default-ext");
    await mkdir(defaultExtension, { recursive: true });
    await writeFile(
      join(defaultExtension, "manifest.json"),
      JSON.stringify({ manifest_version: 3, name: "Default", version: "1.0.0", permissions: ["storage"] }),
    );
    const settingsExtension = join(userData, "settings-ext");
    await mkdir(settingsExtension, { recursive: true });
    await writeFile(
      join(settingsExtension, "manifest.json"),
      JSON.stringify({
        manifest_version: 2,
        name: "Settings",
        version: "2.0.0",
        permissions: ["cookies"],
      }),
    );
    const envExtension = join(userData, "env-ext");
    await mkdir(envExtension, { recursive: true });
    await writeFile(
      join(envExtension, "manifest.json"),
      JSON.stringify({ manifest_version: 3, name: "Env", version: "3.0.0" }),
    );

    const extensions = await discoverBrowserExtensions({
      userDataPath: userData,
      settingsFolders: [{ path: settingsExtension, enabled: false }],
      envValue: envExtension,
    });
    expect(extensions.map((extension) => extension.name).sort()).toEqual(["Default", "Env", "Settings"]);
    expect(enabledExtensionPaths(extensions)).toEqual(expect.arrayContaining([defaultExtension, envExtension]));
    expect(enabledExtensionPaths(extensions)).not.toContain(settingsExtension);
  });

  it("parses OPENBOT_BROWSER_EXTENSIONS with the OS path delimiter", () => {
    const parsed = parseExtensionEnvPaths(`/a${delimiter}/b`);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toContain(`${sep}a`);
    expect(parsed[1]).toContain(`${sep}b`);
  });
});
