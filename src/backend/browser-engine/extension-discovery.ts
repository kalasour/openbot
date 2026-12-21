import { access, constants, readdir, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join, normalize, resolve } from "node:path";
import type { BrowserEngineExtensionFolder, BrowserEngineExtensionInfo } from "@openbot/contracts/ipc";
import { extensionFolderId, readExtensionManifest } from "./extension-manifest";

export const BROWSER_EXTENSIONS_DIR_NAME = "browser-extensions";
export const BROWSER_EXTENSIONS_ENV = "OPENBOT_BROWSER_EXTENSIONS";

export interface ExtensionDiscoveryOptions {
  userDataPath: string;
  settingsFolders: readonly BrowserEngineExtensionFolder[];
  envValue?: string | undefined;
}

export async function discoverBrowserExtensions(
  options: ExtensionDiscoveryOptions,
): Promise<BrowserEngineExtensionInfo[]> {
  const discovered = new Map<string, BrowserEngineExtensionInfo>();
  const defaultRoot = join(options.userDataPath, BROWSER_EXTENSIONS_DIR_NAME);
  for (const folder of await listExtensionSubfolders(defaultRoot)) {
    await addExtension(discovered, folder, true, "default");
  }
  for (const folder of options.settingsFolders) {
    await addExtension(discovered, folder.path, folder.enabled, "settings");
  }
  for (const folder of parseExtensionEnvPaths(options.envValue ?? process.env[BROWSER_EXTENSIONS_ENV])) {
    await addExtension(discovered, folder, true, "env");
  }
  return [...discovered.values()].sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
}

export function parseExtensionEnvPaths(value: string | undefined): string[] {
  if (!value?.trim()) return [];
  return value
    .split(delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => normalize(isAbsolute(entry) ? entry : resolve(entry)));
}

export function enabledExtensionPaths(extensions: readonly BrowserEngineExtensionInfo[]): string[] {
  return extensions
    .filter((extension) => extension.enabled && extension.error === null)
    .map((extension) => extension.path);
}

async function addExtension(
  discovered: Map<string, BrowserEngineExtensionInfo>,
  folderPath: string,
  enabled: boolean,
  source: BrowserEngineExtensionInfo["source"],
): Promise<void> {
  const path = normalize(folderPath);
  if (discovered.has(path) && source !== "settings") return;
  const readable = await pathIsReadableDirectory(path);
  if (!readable) {
    discovered.set(path, {
      id: extensionFolderId(path),
      path,
      name: extensionFolderId(path),
      version: "",
      manifestVersion: 0,
      enabled,
      permissions: [],
      source,
      error: "The extension folder is missing or not readable.",
    });
    return;
  }
  const parsed = await readExtensionManifest(path);
  if (!parsed.ok) {
    discovered.set(path, {
      id: extensionFolderId(path),
      path,
      name: extensionFolderId(path),
      version: "",
      manifestVersion: 0,
      enabled,
      permissions: [],
      source,
      error: parsed.error,
    });
    return;
  }
  discovered.set(path, {
    id: parsed.value.id,
    path,
    name: parsed.value.name,
    version: parsed.value.version,
    manifestVersion: parsed.value.manifestVersion,
    enabled,
    permissions: parsed.value.permissions,
    source,
    error: null,
  });
}

async function listExtensionSubfolders(root: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name));
  } catch {
    return [];
  }
}

async function pathIsReadableDirectory(path: string): Promise<boolean> {
  try {
    await access(path, constants.R_OK);
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
