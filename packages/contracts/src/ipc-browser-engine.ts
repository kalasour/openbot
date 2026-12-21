export type BrowserEngineStatusKind = "disabled" | "missing" | "downloading" | "ready" | "error";

export interface BrowserEngineExtensionFolder {
  path: string;
  enabled: boolean;
}

export interface BrowserEnginePreference {
  enabled: boolean;
  chromiumPath: string | null;
  extensions: BrowserEngineExtensionFolder[];
}

export type BrowserEnginePreferenceChange = Partial<{
  enabled: boolean;
  chromiumPath: string | null;
  extensions: BrowserEngineExtensionFolder[];
}>;

export interface BrowserEngineDownloadProgress {
  receivedBytes: number;
  totalBytes: number | null;
}

export interface BrowserEngineStatus {
  kind: BrowserEngineStatusKind;
  enabled: boolean;
  executablePath: string | null;
  version: string | null;
  error: string | null;
  download: BrowserEngineDownloadProgress | null;
  usingCustomPath: boolean;
}

export interface BrowserEngineExtensionInfo {
  id: string;
  path: string;
  name: string;
  version: string;
  manifestVersion: number;
  enabled: boolean;
  permissions: string[];
  source: "settings" | "default" | "env";
  error: string | null;
}

export interface BrowserEngineSnapshot {
  preference: BrowserEnginePreference;
  status: BrowserEngineStatus;
  extensions: BrowserEngineExtensionInfo[];
}

export const DEFAULT_BROWSER_ENGINE_PREFERENCE: BrowserEnginePreference = {
  enabled: false,
  chromiumPath: null,
  extensions: [],
};
