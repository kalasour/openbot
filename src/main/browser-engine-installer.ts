import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { chmod, mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import {
  type ChromiumRuntimeTarget,
  chromeForTestingZipUrl,
  chromiumPlatform,
  MANAGED_CHROMIUM_VERSION,
  managedChromiumExecutablePath,
  managedChromiumRoot,
  pathIsExecutable,
} from "../backend/browser-engine/chromium-paths";
import { extractZipTree, rejectNonRegularFiles } from "./provider-runtime-archive";
import type { ProviderRuntimeFailure } from "./provider-runtime-effects";

const MAX_ARCHIVE_BYTES = 400 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface ChromiumInstallProgress {
  receivedBytes: number;
  totalBytes: number | null;
}

export const installManagedChromium = Effect.fn("ManagedChromium.install")(function* (options: {
  userDataPath: string;
  target: ChromiumRuntimeTarget;
  version?: string;
  signal?: AbortSignal;
  fetch?: Fetch;
  onProgress?: (progress: ChromiumInstallProgress) => void;
}): Effect.fn.Return<string, Error> {
  const version = options.version ?? MANAGED_CHROMIUM_VERSION;
  const platform = chromiumPlatform(options.target);
  if (!platform) {
    return yield* Effect.fail(new Error(sourceText("error.backend.browserEngineUnsupportedPlatform")));
  }
  const destination = managedChromiumRoot(options.userDataPath, version);
  const existing = managedChromiumExecutablePath(options.userDataPath, options.target, version);
  if (existing && (yield* Effect.promise(() => pathIsExecutable(existing)))) return existing;

  const staging = join(options.userDataPath, "browser-engine", `.staging-${randomBytes(6).toString("hex")}`);
  const archive = `${staging}.zip`;
  const failed = sourceText("error.backend.browserEngineInstallFailed");
  yield* Effect.tryPromise({
    try: () => mkdir(join(options.userDataPath, "browser-engine"), { recursive: true }),
    catch: (cause) => (cause instanceof Error ? cause : new Error(failed)),
  });

  return yield* Effect.gen(function* () {
    yield* Effect.tryPromise({
      try: (signal) =>
        downloadChromiumArchive({
          url: chromeForTestingZipUrl(version, platform),
          archive,
          failed,
          signal: options.signal ? AbortSignal.any([options.signal, signal]) : signal,
          fetch: options.fetch ?? ((input, init) => fetch(input, init)),
          onProgress: options.onProgress,
        }),
      catch: (cause) => (cause instanceof Error ? cause : new Error(failed)),
    });
    yield* Effect.tryPromise({
      try: () => mkdir(staging, { recursive: true }),
      catch: (cause) => (cause instanceof Error ? cause : new Error(failed)),
    });
    yield* extractZipTree(archive, staging, `chrome-${platform}`, failed, { links: true }).pipe(
      Effect.mapError((failure: ProviderRuntimeFailure) =>
        failure.cause instanceof Error ? failure.cause : new Error(failed),
      ),
    );
    yield* rejectNonRegularFiles(staging, { links: true }).pipe(
      Effect.mapError((failure: ProviderRuntimeFailure) =>
        failure.cause instanceof Error ? failure.cause : new Error(failed),
      ),
    );
    yield* Effect.tryPromise({
      try: async () => {
        await rm(destination, { recursive: true, force: true });
        await rename(staging, destination);
        const executable = managedChromiumExecutablePath(options.userDataPath, options.target, version);
        if (executable && process.platform !== "win32") await chmod(executable, 0o755);
      },
      catch: (cause) => (cause instanceof Error ? cause : new Error(failed)),
    });
    const executable = managedChromiumExecutablePath(options.userDataPath, options.target, version);
    if (!executable || !(yield* Effect.promise(() => pathIsExecutable(executable)))) {
      return yield* Effect.fail(new Error(failed));
    }
    return executable;
  }).pipe(
    Effect.ensuring(
      Effect.promise(async () => {
        await rm(archive, { force: true });
        await rm(staging, { recursive: true, force: true });
      }).pipe(Effect.ignore),
    ),
  );
});

async function downloadChromiumArchive(options: {
  url: string;
  archive: string;
  failed: string;
  signal: AbortSignal;
  fetch: Fetch;
  onProgress?: ((progress: ChromiumInstallProgress) => void) | undefined;
}): Promise<string> {
  const response = await options.fetch(options.url, {
    signal: AbortSignal.any([options.signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]),
  });
  if (!response.ok || !response.body) throw new Error(options.failed);
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_ARCHIVE_BYTES) throw new Error(options.failed);
  const hash = createHash("sha256");
  const reader = response.body.getReader();
  let size = 0;
  await pipeline(
    async function* () {
      try {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) return;
          size += chunk.value.byteLength;
          if (size > MAX_ARCHIVE_BYTES) throw new Error(options.failed);
          hash.update(chunk.value);
          options.onProgress?.({
            receivedBytes: size,
            totalBytes: declared > 0 ? declared : null,
          });
          yield chunk.value;
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    },
    createWriteStream(options.archive, { mode: 0o600 }),
    { signal: options.signal },
  );
  return hash.digest("hex");
}
