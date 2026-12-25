import {
  DEFAULT_MDM_BRIDGE_PREFERENCE,
  type MdmBridgePreference,
  type MdmBridgePreferenceChange,
} from "@openbot/contracts/ipc";
import { isBoolean, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect, Semaphore } from "effect";
import { isMissingFileError } from "../../backend/file-errors";
import { readPreferenceFile, writePreferenceFile } from "../preference-file";

export const MDM_BRIDGE_PREFERENCE_FILE = "openbot-mdm-bridge-v1.json";

export function decodeMdmBridgePreference(parsed: unknown): MdmBridgePreference {
  if (!isDynamicRecord(parsed) || parsed.version !== 1) {
    return { ...DEFAULT_MDM_BRIDGE_PREFERENCE };
  }
  return {
    enabled: isBoolean(parsed.enabled) ? parsed.enabled : DEFAULT_MDM_BRIDGE_PREFERENCE.enabled,
    interceptDownloads: isBoolean(parsed.interceptDownloads)
      ? parsed.interceptDownloads
      : DEFAULT_MDM_BRIDGE_PREFERENCE.interceptDownloads,
    detectMediaStreams: isBoolean(parsed.detectMediaStreams)
      ? parsed.detectMediaStreams
      : DEFAULT_MDM_BRIDGE_PREFERENCE.detectMediaStreams,
    hostPath:
      parsed.hostPath === null
        ? null
        : isString(parsed.hostPath) && parsed.hostPath.trim() !== ""
          ? parsed.hostPath
          : DEFAULT_MDM_BRIDGE_PREFERENCE.hostPath,
  };
}

export const readMdmBridgePreference = Effect.fn("readMdmBridgePreference")((path: string) =>
  readPreferenceFile(path, decodeMdmBridgePreference).pipe(
    Effect.catch((failure) => {
      const error = failure.cause;
      if (isMissingFileError(error) || error instanceof SyntaxError) {
        return Effect.succeed({ ...DEFAULT_MDM_BRIDGE_PREFERENCE });
      }
      return Effect.fail(failure);
    }),
  ),
);

const writeLock = Semaphore.makeUnsafe(1);

export const writeMdmBridgePreference = Effect.fn("writeMdmBridgePreference")(
  (path: string, change: MdmBridgePreferenceChange) =>
    writeLock
      .withPermit(
        Effect.gen(function* () {
          const preference = { ...(yield* readMdmBridgePreference(path)), ...change };
          yield* writePreferenceFile(path, { version: 1, ...preference });
          return preference;
        }),
      )
      .pipe(Effect.uninterruptible),
);
