import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import {
  browserEnginePreferenceDefaultsOff,
  readBrowserEnginePreference,
  writeBrowserEnginePreference,
} from "./browser-engine-preference";

describe("browser engine preference", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it("defaults to off with no extra Chromium work", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-browser-engine-"));
    directories.push(directory);
    const path = join(directory, "openbot-browser-engine-v1.json");
    const preference = await Effect.runPromise(readBrowserEnginePreference(path));
    expect(preference.enabled).toBe(false);
    expect(preference.chromiumPath).toBeNull();
    expect(preference.extensions).toEqual([]);
    expect(browserEnginePreferenceDefaultsOff(preference)).toBe(true);
  });

  it("persists the managed Chromium toggle and extension folders", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-browser-engine-"));
    directories.push(directory);
    const path = join(directory, "openbot-browser-engine-v1.json");
    const saved = await Effect.runPromise(
      writeBrowserEnginePreference(path, {
        enabled: true,
        extensions: [{ path: "/tmp/ext", enabled: true }],
      }),
    );
    expect(saved.enabled).toBe(true);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual(expect.objectContaining({ version: 1, enabled: true }));
    const loaded = await Effect.runPromise(readBrowserEnginePreference(path));
    expect(loaded).toEqual(saved);
  });
});
