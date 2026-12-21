import { mkdir, readdir, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const NATIVE_MESSAGING_HOSTS_DIR = "NativeMessagingHosts";

export function chromeNativeMessagingHostDirs(platform: NodeJS.Platform = process.platform): string[] {
  if (platform === "darwin") {
    const home = homedir();
    return [
      join(home, "Library", "Application Support", "Google", "Chrome", NATIVE_MESSAGING_HOSTS_DIR),
      join(home, "Library", "Application Support", "Chromium", NATIVE_MESSAGING_HOSTS_DIR),
    ];
  }
  if (platform === "linux") {
    const home = homedir();
    return [
      join(home, ".config", "google-chrome", NATIVE_MESSAGING_HOSTS_DIR),
      join(home, ".config", "chromium", NATIVE_MESSAGING_HOSTS_DIR),
    ];
  }
  if (platform === "win32") {
    return [];
  }
  return [];
}

export function managedNativeMessagingHostsDir(userDataDir: string): string {
  return join(userDataDir, NATIVE_MESSAGING_HOSTS_DIR);
}

export async function linkNativeMessagingHosts(options: {
  userDataDir: string;
  sourceDirs?: readonly string[];
}): Promise<{ linked: string[]; skipped: string[] }> {
  const destination = managedNativeMessagingHostsDir(options.userDataDir);
  await mkdir(destination, { recursive: true });
  const linked: string[] = [];
  const skipped: string[] = [];
  for (const sourceDir of options.sourceDirs ?? chromeNativeMessagingHostDirs()) {
    let entries: string[] = [];
    try {
      entries = await readdir(sourceDir);
    } catch {
      skipped.push(sourceDir);
      continue;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const target = join(destination, entry);
      try {
        await symlink(join(sourceDir, entry), target);
        linked.push(target);
      } catch (error) {
        if (isAlreadyExists(error)) {
          skipped.push(target);
          continue;
        }
        skipped.push(join(sourceDir, entry));
      }
    }
  }
  return { linked, skipped };
}

function isAlreadyExists(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "EEXIST");
}
