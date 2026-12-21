import { mkdir, mkdtemp, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { linkNativeMessagingHosts, managedNativeMessagingHostsDir } from "./native-messaging";

describe("native messaging host wiring", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it("symlinks host manifests into the managed user-data dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "openbot-nmh-"));
    directories.push(root);
    const source = join(root, "ChromeNativeMessagingHosts");
    const userDataDir = join(root, "profile");
    await mkdir(source, { recursive: true });
    const manifest = join(source, "com.example.host.json");
    await writeFile(manifest, JSON.stringify({ name: "com.example.host", path: "/usr/bin/host" }));
    const result = await linkNativeMessagingHosts({ userDataDir, sourceDirs: [source] });
    expect(result.linked).toHaveLength(1);
    expect(await readlink(join(managedNativeMessagingHostsDir(userDataDir), "com.example.host.json"))).toBe(manifest);
  });
});
