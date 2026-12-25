import { homedir } from "node:os";
import {
  DEFAULT_MDM_BRIDGE_PREFERENCE,
  type MdmBridgeConnectionStatus,
  type MdmBridgePreference,
  type MdmBridgePreferenceChange,
  type MdmBridgeState,
  type MdmHostReply,
  type MdmMediaChangedEvent,
  type MdmMediaStream,
} from "@openbot/contracts/ipc";
import { createOpenBotLogger, toLogValue } from "@openbot/logging";
import { Effect } from "effect";
import { runCauseEffect } from "../../backend/effect-boundary";
import { readMdmBridgePreference, writeMdmBridgePreference } from "./mdm-bridge-preference";
import { MDM_HOST_ENV, resolveMdmHostPath } from "./mdm-host-discovery";
import { buildDetectedStream, MdmTabMediaStore } from "./mdm-media-detection";
import { sendMdmNativeMessage } from "./mdm-native-client";
import {
  buildFileHandoffMessage,
  buildVideoHandoffMessage,
  formatCookieHeader,
  isAcceptedHostReply,
  type MdmFileHandoffInput,
  type MdmNativeMessage,
  shouldSkipDownloadUrl,
} from "./mdm-payloads";

const logger = createOpenBotLogger("mdm-bridge");

export interface MdmBridgeCookieJar {
  get: (filter: { url: string }) => Promise<Array<{ name: string; value: string }>>;
}

export class MdmBridgeService {
  readonly #path: string;
  readonly #userAgent: () => string;
  #preference: MdmBridgePreference = { ...DEFAULT_MDM_BRIDGE_PREFERENCE };
  readonly #media = new MdmTabMediaStore();
  readonly #preferenceListeners = new Set<(state: MdmBridgeState) => void>();
  readonly #mediaListeners = new Set<(event: MdmMediaChangedEvent) => void>();

  constructor(input: { path: string; userAgent: () => string }) {
    this.#path = input.path;
    this.#userAgent = input.userAgent;
  }

  load(): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      this.#preference = yield* readMdmBridgePreference(this.#path);
    }).pipe(
      Effect.catch((failure) => {
        logger.warn("Unable to load Mister Download Manager preference", { error: toLogValue(failure) });
        this.#preference = { ...DEFAULT_MDM_BRIDGE_PREFERENCE };
        return Effect.void;
      }),
    );
  }

  get preference(): MdmBridgePreference {
    return this.#preference;
  }

  get enabled(): boolean {
    return this.#preference.enabled;
  }

  get interceptDownloads(): boolean {
    return this.#preference.enabled && this.#preference.interceptDownloads;
  }

  get detectMediaStreams(): boolean {
    return this.#preference.enabled && this.#preference.detectMediaStreams;
  }

  resolvedHostPath(): string | null {
    return resolveMdmHostPath({
      hostPath: this.#preference.hostPath,
      envPath: process.env[MDM_HOST_ENV] ?? null,
      home: homedir(),
    });
  }

  subscribePreference(listener: (state: MdmBridgeState) => void): () => void {
    this.#preferenceListeners.add(listener);
    return () => this.#preferenceListeners.delete(listener);
  }

  subscribeMedia(listener: (event: MdmMediaChangedEvent) => void): () => void {
    this.#mediaListeners.add(listener);
    return () => this.#mediaListeners.delete(listener);
  }

  state(): MdmBridgeState {
    return {
      preference: this.#preference,
      connection: this.#preference.enabled ? { state: "disconnected", why: "not-running" } : { state: "disabled" },
      resolvedHostPath: this.resolvedHostPath(),
    };
  }

  async getState(): Promise<MdmBridgeState> {
    if (!this.#preference.enabled) {
      return {
        preference: this.#preference,
        connection: { state: "disabled" },
        resolvedHostPath: this.resolvedHostPath(),
      };
    }
    const connection = await this.#probeConnection();
    return {
      preference: this.#preference,
      connection,
      resolvedHostPath: this.resolvedHostPath(),
    };
  }

  async setPreference(change: MdmBridgePreferenceChange): Promise<MdmBridgeState> {
    this.#preference = await runCauseEffect(writeMdmBridgePreference(this.#path, change));
    if (!this.#preference.enabled || !this.#preference.detectMediaStreams) this.#media.clearAll();
    const state = await this.getState();
    for (const listener of this.#preferenceListeners) listener(state);
    return state;
  }

  async testConnection(): Promise<MdmBridgeState> {
    return this.getState();
  }

  listMedia(tabId: string): MdmMediaStream[] {
    if (!this.detectMediaStreams) return [];
    return this.#media.list(tabId);
  }

  clearTabMedia(tabId: string): void {
    const had = this.#media.list(tabId).length > 0;
    this.#media.clear(tabId);
    if (had) this.#emitMedia(tabId);
  }

  noteMediaRequest(input: {
    tabId: string;
    url: string;
    mime?: string | undefined;
    frameUrl?: string | undefined;
    pageUrl: string;
    referrer?: string | undefined;
    title?: string | undefined;
    requestHeaders?: Record<string, string> | undefined;
  }): void {
    if (!this.detectMediaStreams) return;
    const stream = buildDetectedStream(input);
    if (!stream) return;
    if (this.#media.note(input.tabId, stream)) this.#emitMedia(input.tabId);
  }

  async handOffFile(
    input: MdmFileHandoffInput & {
      cookieJar?: MdmBridgeCookieJar | undefined;
      cookieUrls?: readonly string[] | undefined;
    },
  ): Promise<MdmHostReply> {
    if (!this.interceptDownloads && !input.explicit) {
      return { ok: false, why: "disabled", error: "Mister Download Manager bridge is off." };
    }
    if (!this.#preference.enabled) {
      return { ok: false, why: "disabled", error: "Mister Download Manager bridge is off." };
    }
    if (shouldSkipDownloadUrl(input.url, input.finalUrl, input.pageUrl)) {
      return { ok: false, why: "options", error: "URL stays in the browser." };
    }
    const cookies =
      input.cookies ??
      (input.cookieJar
        ? formatCookieHeader(await this.#cookiesFor(input.cookieJar, input.cookieUrls ?? [input.url, input.pageUrl]))
        : undefined);
    return this.#send(buildFileHandoffMessage({ ...input, ...(cookies ? { cookies } : {}) }));
  }

  async handOffVideo(stream: MdmMediaStream, cookieJar?: MdmBridgeCookieJar): Promise<MdmHostReply> {
    if (!this.#preference.enabled) {
      return { ok: false, why: "disabled", error: "Mister Download Manager bridge is off." };
    }
    const cookies = cookieJar
      ? formatCookieHeader(await this.#cookiesFor(cookieJar, [stream.url, stream.frameUrl, stream.pageUrl]))
      : undefined;
    return this.#send(buildVideoHandoffMessage(stream, cookies));
  }

  async sendMedia(tabId: string, url: string, cookieJar?: MdmBridgeCookieJar): Promise<MdmHostReply> {
    const stream = this.#media.get(tabId, url);
    if (!stream) return { ok: false, why: "gone", error: "Stream is no longer listed." };
    return this.handOffVideo(stream, cookieJar);
  }

  accepted(reply: MdmHostReply): boolean {
    return isAcceptedHostReply(reply);
  }

  async #probeConnection(): Promise<MdmBridgeConnectionStatus> {
    const hostPath = this.resolvedHostPath();
    if (!hostPath) return { state: "disconnected", why: "not-installed" };
    const reply = await this.#send({ rules: true });
    if (reply.ok || reply.version || reply.why === "options") {
      return { state: "connected", version: reply.version ?? null };
    }
    const why =
      reply.why === "not-installed" ||
      reply.why === "not-running" ||
      reply.why === "host-failed" ||
      reply.why === "forbidden" ||
      reply.why === "timeout"
        ? reply.why
        : "host-failed";
    return { state: "disconnected", why, ...(reply.error ? { error: reply.error } : {}) };
  }

  async #send(message: MdmNativeMessage): Promise<MdmHostReply> {
    const hostPath = this.resolvedHostPath();
    if (!hostPath) return { ok: false, why: "not-installed", error: "Mister Download Manager host was not found." };
    try {
      return await sendMdmNativeMessage({
        hostPath,
        message,
        userAgent: this.#userAgent(),
      });
    } catch (error) {
      logger.warn("Mister Download Manager host call failed", { error: toLogValue(error) });
      return {
        ok: false,
        why: "host-failed",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async #cookiesFor(
    jar: MdmBridgeCookieJar,
    urls: ReadonlyArray<string | null | undefined>,
  ): Promise<Array<{ name: string; value: string }>> {
    const seen = new Set<string>();
    const cookies: Array<{ name: string; value: string }> = [];
    for (const url of urls) {
      if (!url || !/^https?:/i.test(url)) continue;
      try {
        for (const cookie of await jar.get({ url })) {
          const key = `${cookie.name}=${cookie.value}`;
          if (seen.has(key)) continue;
          seen.add(key);
          cookies.push({ name: cookie.name, value: cookie.value });
        }
      } catch (error) {
        logger.warn("Unable to read cookies for Mister Download Manager", { error: toLogValue(error) });
      }
    }
    return cookies;
  }

  #emitMedia(tabId: string): void {
    const event = { tabId, streams: this.#media.list(tabId) };
    for (const listener of this.#mediaListeners) listener(event);
  }
}
