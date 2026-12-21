import { join } from "node:path";
import type {
  BrowserEnginePreference,
  BrowserEnginePreferenceChange,
  BrowserEngineSnapshot,
  BrowserEngineStatus,
} from "@openbot/contracts/ipc";
import { DEFAULT_BROWSER_ENGINE_PREFERENCE } from "@openbot/contracts/ipc";
import { sourceText } from "@openbot/i18n/source";
import { Effect, Semaphore } from "effect";
import type { BrowserWindow } from "electron";
import { dialog } from "electron";
import { browserFailure } from "../backend/browser-effects";
import {
  chromiumRuntimeTarget,
  MANAGED_CHROMIUM_VERSION,
  managedChromiumExecutablePath,
  pathIsExecutable,
  resolveChromiumExecutableCandidate,
} from "../backend/browser-engine/chromium-paths";
import { discoverBrowserExtensions, enabledExtensionPaths } from "../backend/browser-engine/extension-discovery";
import type { ManagedBrowserBridge, ManagedBrowserPageHandle } from "../backend/browser-engine/managed-browser-bridge";
import { installManagedChromium } from "./browser-engine-installer";
import {
  BROWSER_ENGINE_PREFERENCE_FILE,
  readBrowserEnginePreference,
  writeBrowserEnginePreference,
} from "./browser-engine-preference";
import { BrowserEngineSupervisor } from "./browser-engine-supervisor";
import { pickFolder } from "./folder-dialog";

export class BrowserEngineService {
  readonly #userDataPath: string;
  readonly #preferencePath: string;
  readonly #supervisor: BrowserEngineSupervisor;
  readonly #writes = Semaphore.makeUnsafe(1);
  readonly #listeners = new Set<(snapshot: BrowserEngineSnapshot) => void>();
  readonly #statusListeners = new Set<(status: BrowserEngineStatus) => void>();
  #preference: BrowserEnginePreference = { ...DEFAULT_BROWSER_ENGINE_PREFERENCE, extensions: [] };
  #status: BrowserEngineStatus = disabledStatus();
  #installing: AbortController | null = null;
  #getMainWindow: () => BrowserWindow | null;

  constructor(options: { userDataPath: string; getMainWindow: () => BrowserWindow | null }) {
    this.#userDataPath = options.userDataPath;
    this.#preferencePath = join(options.userDataPath, BROWSER_ENGINE_PREFERENCE_FILE);
    this.#supervisor = new BrowserEngineSupervisor(options.userDataPath);
    this.#getMainWindow = options.getMainWindow;
  }

  supervisor(): BrowserEngineSupervisor {
    return this.#supervisor;
  }

  bridge(): ManagedBrowserBridge {
    return {
      active: () => this.usesManagedChromium(),
      openPage: (tabSession, url) =>
        Effect.tryPromise({
          try: async () => {
            const page = await this.#supervisor.openPage(tabSession, url);
            const handle: ManagedBrowserPageHandle = {
              profileKey: page.profileKey,
              targetId: page.targetId,
              sessionId: page.sessionId,
              send: page.send,
              onEvent: page.onEvent,
              navigate: (nextUrl) => page.send("Page.navigate", { url: nextUrl }, page.sessionId).pipe(Effect.asVoid),
              close: () =>
                page
                  .send("Target.closeTarget", { targetId: page.targetId })
                  .pipe(Effect.asVoid, Effect.ignore, Effect.asVoid),
            };
            return handle;
          },
          catch: (cause) => browserFailure(cause),
        }),
    };
  }

  preference(): BrowserEnginePreference {
    return this.#preference;
  }

  status(): BrowserEngineStatus {
    return this.#status;
  }

  enabled(): boolean {
    return this.#preference.enabled === true;
  }

  usesManagedChromium(): boolean {
    return this.#preference.enabled === true && this.#status.kind === "ready";
  }

  onSnapshot(listener: (snapshot: BrowserEngineSnapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onStatus(listener: (status: BrowserEngineStatus) => void): () => void {
    this.#statusListeners.add(listener);
    return () => this.#statusListeners.delete(listener);
  }

  readonly load = Effect.fn("BrowserEngineService.load")(function* (this: BrowserEngineService) {
    this.#preference = yield* readBrowserEnginePreference(this.#preferencePath);
    yield* this.#refreshStatus();
    return yield* this.snapshot();
  });

  readonly snapshot = Effect.fn("BrowserEngineService.snapshot")(function* (this: BrowserEngineService) {
    const extensions = yield* Effect.promise(() =>
      discoverBrowserExtensions({
        userDataPath: this.#userDataPath,
        settingsFolders: this.#preference.extensions,
      }),
    );
    if (this.usesManagedChromium()) {
      this.#supervisor.configure({
        executablePath: this.#status.executablePath,
        extensionPaths: enabledExtensionPaths(extensions),
      });
    } else {
      this.#supervisor.configure({ executablePath: null, extensionPaths: [] });
    }
    const snapshot: BrowserEngineSnapshot = {
      preference: this.#preference,
      status: this.#status,
      extensions,
    };
    return snapshot;
  });

  readonly setPreference = Effect.fn("BrowserEngineService.setPreference")(function* (
    this: BrowserEngineService,
    change: BrowserEnginePreferenceChange,
  ) {
    return yield* this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        this.#preference = yield* writeBrowserEnginePreference(this.#preferencePath, change);
        if (this.#preference.enabled) {
          yield* this.#ensureInstalled();
        } else {
          this.#installing?.abort();
          this.#installing = null;
          yield* Effect.promise(() => this.#supervisor.stopAll());
          this.#setStatus(disabledStatus());
        }
        yield* this.#refreshStatus();
        const snapshot = yield* this.snapshot();
        this.#emit(snapshot);
        return snapshot;
      }),
    );
  });

  readonly install = Effect.fn("BrowserEngineService.install")(function* (this: BrowserEngineService) {
    return yield* this.#writes.withPermit(
      Effect.gen({ self: this }, function* () {
        yield* this.#ensureInstalled();
        yield* this.#refreshStatus();
        const snapshot = yield* this.snapshot();
        this.#emit(snapshot);
        return snapshot;
      }),
    );
  });

  async chooseExtensionFolder(title: string): Promise<BrowserEngineSnapshot> {
    const picked = await pickFolder(this.#getMainWindow(), {
      title,
      properties: ["openDirectory"],
    });
    if (picked === undefined) return Effect.runPromise(this.snapshot());
    const extensions = [
      ...this.#preference.extensions.filter((folder) => folder.path !== picked),
      { path: picked, enabled: true },
    ];
    return Effect.runPromise(this.setPreference({ extensions }));
  }

  async removeExtensionFolder(path: string): Promise<BrowserEngineSnapshot> {
    return Effect.runPromise(
      this.setPreference({
        extensions: this.#preference.extensions.filter((folder) => folder.path !== path),
      }),
    );
  }

  async setExtensionEnabled(path: string, enabled: boolean): Promise<BrowserEngineSnapshot> {
    const existing = this.#preference.extensions.find((folder) => folder.path === path);
    const extensions = existing
      ? this.#preference.extensions.map((folder) => (folder.path === path ? { ...folder, enabled } : folder))
      : [...this.#preference.extensions, { path, enabled }];
    return Effect.runPromise(this.setPreference({ extensions }));
  }

  async chooseChromiumPath(title: string): Promise<BrowserEngineSnapshot> {
    const parent = this.#getMainWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, {
          properties: ["openFile"],
          title,
        })
      : await dialog.showOpenDialog({
          properties: ["openFile"],
          title,
        });
    const [path] = result.canceled ? [] : result.filePaths;
    if (!path) return Effect.runPromise(this.snapshot());
    return Effect.runPromise(this.setPreference({ chromiumPath: path }));
  }

  async clearChromiumPath(): Promise<BrowserEngineSnapshot> {
    return Effect.runPromise(this.setPreference({ chromiumPath: null }));
  }

  async dispose(): Promise<void> {
    this.#installing?.abort();
    await this.#supervisor.stopAll();
  }

  readonly #ensureInstalled = Effect.fn("BrowserEngineService.ensureInstalled")(function* (this: BrowserEngineService) {
    const target = chromiumRuntimeTarget();
    if (!target) {
      this.#setStatus({
        kind: "error",
        enabled: true,
        executablePath: null,
        version: null,
        error: sourceText("error.backend.browserEngineUnsupportedPlatform"),
        download: null,
        usingCustomPath: false,
      });
      return;
    }
    const managedPath = managedChromiumExecutablePath(this.#userDataPath, target);
    const resolved = resolveChromiumExecutableCandidate({
      preferencePath: this.#preference.chromiumPath,
      managedPath,
    });
    if (resolved.path && (yield* Effect.promise(() => pathIsExecutable(resolved.path)))) {
      this.#setStatus({
        kind: "ready",
        enabled: true,
        executablePath: resolved.path,
        version: resolved.usingCustomPath ? null : MANAGED_CHROMIUM_VERSION,
        error: null,
        download: null,
        usingCustomPath: resolved.usingCustomPath,
      });
      return;
    }
    if (resolved.usingCustomPath) {
      this.#setStatus({
        kind: "error",
        enabled: true,
        executablePath: resolved.path,
        version: null,
        error: sourceText("error.backend.browserEngineExecutableMissing"),
        download: null,
        usingCustomPath: true,
      });
      return;
    }
    this.#installing?.abort();
    this.#installing = new AbortController();
    const signal = this.#installing.signal;
    this.#setStatus({
      kind: "downloading",
      enabled: true,
      executablePath: null,
      version: MANAGED_CHROMIUM_VERSION,
      error: null,
      download: { receivedBytes: 0, totalBytes: null },
      usingCustomPath: false,
    });
    const executable = yield* installManagedChromium({
      userDataPath: this.#userDataPath,
      target,
      signal,
      onProgress: (download) => {
        this.#setStatus({
          kind: "downloading",
          enabled: true,
          executablePath: null,
          version: MANAGED_CHROMIUM_VERSION,
          error: null,
          download,
          usingCustomPath: false,
        });
      },
    }).pipe(
      Effect.catch((error) => {
        this.#setStatus({
          kind: "error",
          enabled: true,
          executablePath: null,
          version: MANAGED_CHROMIUM_VERSION,
          error: error instanceof Error ? error.message : sourceText("error.backend.browserEngineInstallFailed"),
          download: null,
          usingCustomPath: false,
        });
        return Effect.fail(error instanceof Error ? error : new Error(String(error)));
      }),
    );
    this.#setStatus({
      kind: "ready",
      enabled: true,
      executablePath: executable,
      version: MANAGED_CHROMIUM_VERSION,
      error: null,
      download: null,
      usingCustomPath: false,
    });
  });

  readonly #refreshStatus = Effect.fn("BrowserEngineService.refreshStatus")(function* (this: BrowserEngineService) {
    if (!this.#preference.enabled) {
      this.#setStatus(disabledStatus());
      return;
    }
    if (this.#status.kind === "downloading") return;
    const target = chromiumRuntimeTarget();
    const managedPath = target ? managedChromiumExecutablePath(this.#userDataPath, target) : null;
    const resolved = resolveChromiumExecutableCandidate({
      preferencePath: this.#preference.chromiumPath,
      managedPath,
    });
    if (!target && !resolved.usingCustomPath) {
      this.#setStatus({
        kind: "error",
        enabled: true,
        executablePath: null,
        version: null,
        error: sourceText("error.backend.browserEngineUnsupportedPlatform"),
        download: null,
        usingCustomPath: false,
      });
      return;
    }
    if (resolved.path && (yield* Effect.promise(() => pathIsExecutable(resolved.path)))) {
      this.#setStatus({
        kind: "ready",
        enabled: true,
        executablePath: resolved.path,
        version: resolved.usingCustomPath ? null : MANAGED_CHROMIUM_VERSION,
        error: null,
        download: null,
        usingCustomPath: resolved.usingCustomPath,
      });
      return;
    }
    this.#setStatus({
      kind: resolved.usingCustomPath ? "error" : "missing",
      enabled: true,
      executablePath: resolved.path,
      version: resolved.usingCustomPath ? null : MANAGED_CHROMIUM_VERSION,
      error: resolved.usingCustomPath ? sourceText("error.backend.browserEngineExecutableMissing") : null,
      download: null,
      usingCustomPath: resolved.usingCustomPath,
    });
  });

  #setStatus(status: BrowserEngineStatus): void {
    this.#status = status;
    for (const listener of this.#statusListeners) listener(status);
  }

  #emit(snapshot: BrowserEngineSnapshot): void {
    for (const listener of this.#listeners) listener(snapshot);
  }
}

function disabledStatus(): BrowserEngineStatus {
  return {
    kind: "disabled",
    enabled: false,
    executablePath: null,
    version: null,
    error: null,
    download: null,
    usingCustomPath: false,
  };
}
