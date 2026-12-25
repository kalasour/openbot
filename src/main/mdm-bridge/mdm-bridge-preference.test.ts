// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_MDM_BRIDGE_PREFERENCE } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { decodeMdmBridgePreference, readMdmBridgePreference, writeMdmBridgePreference } from "./mdm-bridge-preference";

describe("mdm bridge preference", () => {
  const dirs: string[] = [];

  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("defaults to OFF when the preference file is missing or invalid", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mdm-pref-"));
    dirs.push(dir);
    const path = join(dir, "openbot-mdm-bridge-v1.json");
    await expect(Effect.runPromise(readMdmBridgePreference(path))).resolves.toEqual(DEFAULT_MDM_BRIDGE_PREFERENCE);
    expect(decodeMdmBridgePreference({ version: 2, enabled: true })).toEqual(DEFAULT_MDM_BRIDGE_PREFERENCE);
    expect(DEFAULT_MDM_BRIDGE_PREFERENCE.enabled).toBe(false);
  });

  it("writes and reads preference changes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mdm-pref-"));
    dirs.push(dir);
    const path = join(dir, "openbot-mdm-bridge-v1.json");
    const saved = await Effect.runPromise(
      writeMdmBridgePreference(path, {
        enabled: true,
        interceptDownloads: false,
        hostPath: "/custom/mdm-nmhost",
      }),
    );
    expect(saved).toEqual({
      enabled: true,
      interceptDownloads: false,
      detectMediaStreams: true,
      hostPath: "/custom/mdm-nmhost",
    });
    expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ version: 1, enabled: true });
    await expect(Effect.runPromise(readMdmBridgePreference(path))).resolves.toEqual(saved);
  });
});
