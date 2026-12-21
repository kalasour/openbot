import type {
  BrowserEngineDownloadProgress,
  BrowserEngineExtensionFolder,
  BrowserEngineExtensionInfo,
  BrowserEnginePreference,
  BrowserEngineSnapshot,
  BrowserEngineStatus,
  BrowserEngineStatusKind,
} from "@openbot/contracts/ipc";
import { isBoolean, isDynamicRecord, isNumber, isOneOf, isString } from "@openbot/contracts/runtime-values";

const STATUS_KINDS = ["disabled", "missing", "downloading", "ready", "error"] as const;

export function decodeBrowserEnginePreference(value: unknown): BrowserEnginePreference {
  if (
    !isDynamicRecord(value) ||
    !isBoolean(value.enabled) ||
    (value.chromiumPath !== null && !isString(value.chromiumPath)) ||
    !Array.isArray(value.extensions)
  ) {
    throw new Error("Invalid browser engine preference.");
  }
  return {
    enabled: value.enabled,
    chromiumPath: value.chromiumPath,
    extensions: value.extensions.map(decodeExtensionFolder),
  };
}

export function decodeBrowserEngineStatus(value: unknown): BrowserEngineStatus {
  if (
    !isDynamicRecord(value) ||
    !isOneOf(STATUS_KINDS, value.kind) ||
    !isBoolean(value.enabled) ||
    (value.executablePath !== null && !isString(value.executablePath)) ||
    (value.version !== null && !isString(value.version)) ||
    (value.error !== null && !isString(value.error)) ||
    !isBoolean(value.usingCustomPath)
  ) {
    throw new Error("Invalid browser engine status.");
  }
  const kind: BrowserEngineStatusKind = value.kind;
  return {
    kind,
    enabled: value.enabled,
    executablePath: value.executablePath,
    version: value.version,
    error: value.error,
    download: decodeDownload(value.download),
    usingCustomPath: value.usingCustomPath,
  };
}

export function decodeBrowserEngineSnapshot(value: unknown): BrowserEngineSnapshot {
  if (!isDynamicRecord(value) || !Array.isArray(value.extensions)) {
    throw new Error("Invalid browser engine snapshot.");
  }
  return {
    preference: decodeBrowserEnginePreference(value.preference),
    status: decodeBrowserEngineStatus(value.status),
    extensions: value.extensions.map(decodeExtensionInfo),
  };
}

function decodeExtensionFolder(value: unknown): BrowserEngineExtensionFolder {
  if (!isDynamicRecord(value) || !isString(value.path) || !isBoolean(value.enabled)) {
    throw new Error("Invalid extension folder.");
  }
  return { path: value.path, enabled: value.enabled };
}

function decodeExtensionInfo(value: unknown): BrowserEngineExtensionInfo {
  if (
    !isDynamicRecord(value) ||
    !isString(value.id) ||
    !isString(value.path) ||
    !isString(value.name) ||
    !isString(value.version) ||
    !isNumber(value.manifestVersion) ||
    !isBoolean(value.enabled) ||
    !Array.isArray(value.permissions) ||
    !value.permissions.every(isString) ||
    (value.source !== "settings" && value.source !== "default" && value.source !== "env") ||
    (value.error !== null && !isString(value.error))
  ) {
    throw new Error("Invalid extension info.");
  }
  return {
    id: value.id,
    path: value.path,
    name: value.name,
    version: value.version,
    manifestVersion: value.manifestVersion,
    enabled: value.enabled,
    permissions: value.permissions,
    source: value.source,
    error: value.error,
  };
}

function decodeDownload(value: unknown): BrowserEngineDownloadProgress | null {
  if (value === null) return null;
  if (
    !isDynamicRecord(value) ||
    !isNumber(value.receivedBytes) ||
    (value.totalBytes !== null && !isNumber(value.totalBytes))
  ) {
    throw new Error("Invalid download progress.");
  }
  return { receivedBytes: value.receivedBytes, totalBytes: value.totalBytes };
}
