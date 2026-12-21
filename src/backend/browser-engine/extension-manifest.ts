import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { isDynamicRecord, isNumber, isString } from "@openbot/contracts/runtime-values";

export interface ParsedExtensionManifest {
  name: string;
  version: string;
  manifestVersion: number;
  permissions: string[];
  id: string;
}

export function extensionFolderId(folderPath: string): string {
  return basename(folderPath);
}

export function permissionsFromManifest(manifest: {
  permissions?: unknown;
  optional_permissions?: unknown;
  host_permissions?: unknown;
  optional_host_permissions?: unknown;
}): string[] {
  const permissions = new Set<string>();
  for (const key of ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"] as const) {
    const value = manifest[key];
    if (!Array.isArray(value)) continue;
    for (const entry of value) {
      if (isString(entry) && entry.trim()) permissions.add(entry.trim());
    }
  }
  return [...permissions].sort((a, b) => a.localeCompare(b));
}

export function parseExtensionManifestJson(
  raw: unknown,
  folderPath: string,
): { ok: true; value: ParsedExtensionManifest } | { ok: false; error: string } {
  if (!isDynamicRecord(raw)) return { ok: false, error: "manifest.json is not an object." };
  const manifestVersion = raw.manifest_version;
  if (manifestVersion !== 2 && manifestVersion !== 3) {
    return { ok: false, error: "manifest_version must be 2 or 3." };
  }
  const name = extensionDisplayName(raw);
  const version = isString(raw.version) && raw.version.trim() ? raw.version.trim() : "0";
  return {
    ok: true,
    value: {
      id: extensionFolderId(folderPath),
      name,
      version,
      manifestVersion,
      permissions: permissionsFromManifest(raw),
    },
  };
}

function extensionDisplayName(manifest: { name?: unknown; default_locale?: unknown }): string {
  if (isString(manifest.name) && manifest.name.trim() && !manifest.name.startsWith("__MSG_")) {
    return manifest.name.trim();
  }
  const defaultLocale = isString(manifest.default_locale) ? manifest.default_locale : null;
  if (defaultLocale && isString(manifest.name) && manifest.name.startsWith("__MSG_")) {
    return manifest.name.replace(/^__MSG_|__$/g, "") || "Extension";
  }
  return "Extension";
}

export async function readExtensionManifest(
  folderPath: string,
): Promise<{ ok: true; value: ParsedExtensionManifest } | { ok: false; error: string }> {
  try {
    const text = await readFile(join(folderPath, "manifest.json"), "utf8");
    return parseExtensionManifestJson(JSON.parse(text), folderPath);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Could not read manifest.json.",
    };
  }
}

export function isNumberManifestVersion(value: unknown): value is 2 | 3 {
  return isNumber(value) && (value === 2 || value === 3);
}
