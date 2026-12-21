import { access, constants } from "node:fs/promises";
import { join } from "node:path";

export const BROWSER_ENGINE_DIR_NAME = "browser-engine";
export const CHROMIUM_PATH_ENV = "OPENBOT_CHROMIUM_PATH";
export const MANAGED_CHROMIUM_VERSION = "131.0.6778.204";

export type ChromiumPlatform = "mac-arm64" | "mac-x64" | "linux64" | "win64";
export type ChromiumRuntimeTarget = "darwin-arm64" | "darwin-x64" | "linux-x64" | "linux-arm64" | "win32-x64";

export function chromiumRuntimeTarget(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): ChromiumRuntimeTarget | null {
  if (platform === "darwin" && arch === "arm64") return "darwin-arm64";
  if (platform === "darwin" && (arch === "x64" || arch === "amd64")) return "darwin-x64";
  if (platform === "linux" && (arch === "x64" || arch === "amd64")) return "linux-x64";
  if (platform === "linux" && arch === "arm64") return "linux-arm64";
  if (platform === "win32" && (arch === "x64" || arch === "amd64")) return "win32-x64";
  return null;
}

export function chromiumPlatform(target: ChromiumRuntimeTarget): ChromiumPlatform | null {
  switch (target) {
    case "darwin-arm64":
      return "mac-arm64";
    case "darwin-x64":
      return "mac-x64";
    case "linux-x64":
      return "linux64";
    case "win32-x64":
      return "win64";
    case "linux-arm64":
      return null;
  }
}

export function managedChromiumRoot(userDataPath: string, version = MANAGED_CHROMIUM_VERSION): string {
  return join(userDataPath, BROWSER_ENGINE_DIR_NAME, version);
}

export function managedChromiumExecutablePath(
  userDataPath: string,
  target: ChromiumRuntimeTarget,
  version = MANAGED_CHROMIUM_VERSION,
): string | null {
  const platform = chromiumPlatform(target);
  if (!platform) return null;
  const root = managedChromiumRoot(userDataPath, version);
  switch (platform) {
    case "mac-arm64":
      return join(
        root,
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing",
      );
    case "mac-x64":
      return join(
        root,
        "chrome-mac-x64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing",
      );
    case "linux64":
      return join(root, "chrome-linux64", "chrome");
    case "win64":
      return join(root, "chrome-win64", "chrome.exe");
  }
}

export function chromeForTestingZipUrl(version: string, platform: ChromiumPlatform): string {
  return `https://storage.googleapis.com/chrome-for-testing-public/${version}/${platform}/chrome-${platform}.zip`;
}

export function profileUserDataDir(userDataPath: string, profileKey: string): string {
  return join(userDataPath, BROWSER_ENGINE_DIR_NAME, "profiles", profileKey);
}

export function resolveChromiumExecutableCandidate(options: {
  envPath?: string | undefined;
  preferencePath?: string | null | undefined;
  managedPath: string | null;
}): { path: string | null; usingCustomPath: boolean } {
  const envPath = options.envPath?.trim() || process.env[CHROMIUM_PATH_ENV]?.trim();
  if (envPath) return { path: envPath, usingCustomPath: true };
  const preferencePath = options.preferencePath?.trim();
  if (preferencePath) return { path: preferencePath, usingCustomPath: true };
  return { path: options.managedPath, usingCustomPath: false };
}

export async function pathIsExecutable(path: string | null | undefined): Promise<boolean> {
  if (!path) return false;
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    try {
      await access(path, constants.R_OK);
      return true;
    } catch {
      return false;
    }
  }
}
