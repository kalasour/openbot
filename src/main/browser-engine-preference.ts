import {
  type BrowserEngineExtensionFolder,
  type BrowserEnginePreference,
  type BrowserEnginePreferenceChange,
  DEFAULT_BROWSER_ENGINE_PREFERENCE,
} from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect, Semaphore } from "effect";
import { isMissingFileError } from "../backend/file-errors";
import { readPreferenceFile, writePreferenceFile } from "./preference-file";

export const BROWSER_ENGINE_PREFERENCE_FILE = "openbot-browser-engine-v1.json";

export const readBrowserEnginePreference = Effect.fn("readBrowserEnginePreference")((path: string) =>
  readPreferenceFile(path, (parsed): BrowserEnginePreference => {
    if (!isDynamicRecord(parsed) || parsed.version !== 1) {
      return { ...DEFAULT_BROWSER_ENGINE_PREFERENCE, extensions: [] };
    }
    return {
      enabled: parsed.enabled === true,
      chromiumPath: isString(parsed.chromiumPath) && parsed.chromiumPath.trim() ? parsed.chromiumPath.trim() : null,
      extensions: parseExtensionFolders(parsed.extensions),
    };
  }).pipe(
    Effect.catch((failure) => {
      const error = failure.cause;
      if (isMissingFileError(error) || error instanceof SyntaxError) {
        return Effect.succeed({ ...DEFAULT_BROWSER_ENGINE_PREFERENCE, extensions: [] });
      }
      return Effect.fail(failure);
    }),
  ),
);

const writeLock = Semaphore.makeUnsafe(1);

export const writeBrowserEnginePreference = Effect.fn("writeBrowserEnginePreference")(
  (path: string, change: BrowserEnginePreferenceChange) =>
    writeLock
      .withPermit(
        Effect.gen(function* () {
          const preference = { ...(yield* readBrowserEnginePreference(path)), ...change };
          yield* writePreferenceFile(path, {
            version: 1,
            enabled: preference.enabled,
            chromiumPath: preference.chromiumPath,
            extensions: preference.extensions,
          });
          return preference;
        }),
      )
      .pipe(Effect.uninterruptible),
);

function parseExtensionFolders(value: unknown): BrowserEngineExtensionFolder[] {
  if (!Array.isArray(value)) return [];
  const folders: BrowserEngineExtensionFolder[] = [];
  for (const entry of value) {
    if (!isDynamicRecord(entry) || !isString(entry.path) || !entry.path.trim()) continue;
    folders.push({
      path: entry.path.trim(),
      enabled: entry.enabled !== false,
    });
  }
  return folders;
}

export function browserEnginePreferenceDefaultsOff(preference: BrowserEnginePreference): boolean {
  return preference.enabled === false && preference.chromiumPath === null && preference.extensions.length === 0;
}
