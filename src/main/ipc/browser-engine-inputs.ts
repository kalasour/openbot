import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type { BrowserEnginePreferenceChange } from "@openbot/contracts/ipc";
import { isBoolean, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { requireString } from "./validation";

export function parseBrowserEnginePreferenceChange(value: unknown): BrowserEnginePreferenceChange {
  if (!isDynamicRecord(value)) throw new Error("Browser engine preference change must be an object.");
  const change: BrowserEnginePreferenceChange = {};
  if ("enabled" in value) {
    if (!isBoolean(value.enabled)) throw new Error("enabled must be a boolean.");
    change.enabled = value.enabled;
  }
  if ("chromiumPath" in value) {
    if (value.chromiumPath !== null && !isString(value.chromiumPath)) {
      throw new Error("chromiumPath must be a string or null.");
    }
    change.chromiumPath = value.chromiumPath === null ? null : value.chromiumPath.trim() || null;
  }
  if ("extensions" in value) {
    if (!Array.isArray(value.extensions)) throw new Error("extensions must be an array.");
    change.extensions = value.extensions.map((entry) => {
      if (!isDynamicRecord(entry) || !isString(entry.path) || !entry.path.trim()) {
        throw new Error("Each extension folder needs a path.");
      }
      return { path: entry.path.trim(), enabled: entry.enabled !== false };
    });
  }
  return change;
}

export function parseExtensionEnabledInput(value: unknown): { path: string; enabled: boolean } {
  if (!isDynamicRecord(value) || !isBoolean(value.enabled)) {
    throw new Error("Extension enabled input is invalid.");
  }
  return { path: requireString(value.path, "path", INPUT_LIMITS.path), enabled: value.enabled };
}

export const parseExtensionFolderPath = (value: unknown) => requireString(value, "path", INPUT_LIMITS.path);
