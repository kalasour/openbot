import { accessSync, constants, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";

export const MDM_HOST_MANIFEST = "com.misterdownloadmanager.host.json";
export const MDM_HOST_ENV = "OPENBOT_MDM_HOST_PATH";

export function isExecutablePath(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    try {
      accessSync(path, constants.F_OK);
      return process.platform === "win32";
    } catch {
      return false;
    }
  }
}

export function pathFromHostManifest(manifestPath: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (!isDynamicRecord(parsed) || !isString(parsed.path) || parsed.path.trim() === "") return null;
    return parsed.path;
  } catch {
    return null;
  }
}

export function nativeMessagingHostDirs(platform = process.platform, home = homedir()): string[] {
  if (platform === "darwin") {
    const support = join(home, "Library", "Application Support");
    return [
      join(support, "Google", "Chrome", "NativeMessagingHosts"),
      join(support, "Chromium", "NativeMessagingHosts"),
      join(support, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts"),
      join(support, "Microsoft Edge", "NativeMessagingHosts"),
      join(support, "Vivaldi", "NativeMessagingHosts"),
      join(support, "Arc", "User Data", "NativeMessagingHosts"),
      join("/Library", "Google", "Chrome", "NativeMessagingHosts"),
    ];
  }
  if (platform === "linux") {
    const config = process.env.XDG_CONFIG_HOME || join(home, ".config");
    return [
      join(config, "google-chrome", "NativeMessagingHosts"),
      join(config, "chromium", "NativeMessagingHosts"),
      join("/etc", "opt", "chrome", "native-messaging-hosts"),
    ];
  }
  if (platform === "win32") {
    const local = process.env.LOCALAPPDATA || join(home, "AppData", "Local");
    return [
      join(local, "Google", "Chrome", "User Data", "NativeMessagingHosts"),
      join(local, "Chromium", "User Data", "NativeMessagingHosts"),
      join(local, "BraveSoftware", "Brave-Browser", "User Data", "NativeMessagingHosts"),
      join(local, "Microsoft", "Edge", "User Data", "NativeMessagingHosts"),
    ];
  }
  return [];
}

export function macAppHostFallbacks(home = homedir()): string[] {
  return [
    "/Applications/Mister Download Manager.app/Contents/MacOS/mdm-nmhost",
    join(home, "Applications", "Mister Download Manager.app", "Contents", "MacOS", "mdm-nmhost"),
  ];
}

export function resolveMdmHostPath(options: {
  hostPath?: string | null | undefined;
  envPath?: string | null | undefined;
  platform?: NodeJS.Platform;
  home?: string;
  executable?: (path: string) => boolean;
  readManifestPath?: (manifestPath: string) => string | null;
}): string | null {
  const executable = options.executable ?? isExecutablePath;
  const readManifest = options.readManifestPath ?? pathFromHostManifest;
  const platform = options.platform ?? process.platform;
  const home = options.home ?? homedir();

  for (const candidate of [options.hostPath, options.envPath]) {
    if (typeof candidate === "string" && candidate.trim() !== "" && executable(candidate)) return candidate;
  }

  for (const dir of nativeMessagingHostDirs(platform, home)) {
    const fromManifest = readManifest(join(dir, MDM_HOST_MANIFEST));
    if (fromManifest && executable(fromManifest)) return fromManifest;
  }

  if (platform === "darwin") {
    for (const fallback of macAppHostFallbacks(home)) {
      if (executable(fallback)) return fallback;
    }
  }

  return null;
}
