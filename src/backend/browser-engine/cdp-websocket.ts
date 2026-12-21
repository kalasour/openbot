import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import WebSocket from "ws";
import type { CdpResult, SendCommand } from "../browser-cdp-values";
import { type BrowserOperationError, browserCall, browserFailure } from "../browser-effects";

interface PendingCommand {
  resolve: (value: CdpResult) => void;
  reject: (error: Error) => void;
}

function webSocketDebuggerUrlFromVersion(value: unknown): string {
  if (!isDynamicRecord(value) || !isString(value.webSocketDebuggerUrl)) {
    throw new Error("Chromium CDP endpoint has no webSocketDebuggerUrl.");
  }
  return value.webSocketDebuggerUrl;
}

export interface ManagedCdpConnection {
  send: SendCommand;
  close: () => void;
  onEvent: (listener: (method: string, params: DynamicRecord, sessionId?: string) => void) => () => void;
  ready: Promise<void>;
}

export async function fetchBrowserWebsocketUrl(port: number, host = "127.0.0.1"): Promise<string> {
  const response = await fetch(`http://${host}:${port}/json/version`);
  if (!response.ok) throw new Error(`Chromium CDP endpoint refused (${response.status}).`);
  return webSocketDebuggerUrlFromVersion(await response.json());
}

export function connectManagedCdp(webSocketUrl: string): ManagedCdpConnection {
  const socket = new WebSocket(webSocketUrl);
  const pending = new Map<number, PendingCommand>();
  const listeners = new Set<(method: string, params: DynamicRecord, sessionId?: string) => void>();
  let nextId = 1;
  let opened = false;
  let closed = false;
  const ready = new Promise<void>((resolve, reject) => {
    socket.once("open", () => {
      opened = true;
      resolve();
    });
    socket.once("error", (error) => {
      if (!opened) reject(error);
    });
  });

  socket.on("message", (data) => {
    let message: unknown;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!isDynamicRecord(message)) return;
    if (typeof message.id === "number") {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      if (message.error && isDynamicRecord(message.error)) {
        entry.reject(new Error(String(message.error.message ?? "CDP command failed.")));
        return;
      }
      entry.resolve(isDynamicRecord(message.result) ? message.result : {});
      return;
    }
    if (typeof message.method === "string") {
      const params = isDynamicRecord(message.params) ? message.params : {};
      const sessionId = typeof message.sessionId === "string" ? message.sessionId : undefined;
      for (const listener of listeners) listener(message.method, params, sessionId);
    }
  });

  socket.on("close", () => {
    closed = true;
    for (const entry of pending.values()) entry.reject(new Error("Chromium CDP connection closed."));
    pending.clear();
  });

  const send: SendCommand = (method, params = {}, sessionId) =>
    Effect.gen(function* () {
      if (closed) return yield* browserFailure(new Error("Chromium CDP connection closed."));
      yield* browserCall(async () => ready);
      const id = nextId++;
      const result = yield* browserCall(
        () =>
          new Promise<CdpResult>((resolve, reject) => {
            pending.set(id, { resolve, reject });
            socket.send(
              JSON.stringify({
                id,
                method,
                params,
                ...(sessionId ? { sessionId } : {}),
              }),
              (error) => {
                if (error) {
                  pending.delete(id);
                  reject(error);
                }
              },
            );
          }),
      );
      return result;
    });

  return {
    send,
    ready,
    close: () => {
      closed = true;
      socket.close();
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export async function createManagedPageTarget(
  connection: ManagedCdpConnection,
  url = "about:blank",
): Promise<{ targetId: string; sessionId: string }> {
  await connection.ready;
  const created = await Effect.runPromise(
    connection
      .send("Target.createTarget", { url })
      .pipe(
        Effect.mapError((failure: BrowserOperationError) =>
          failure.cause instanceof Error ? failure.cause : new Error("Target.createTarget failed."),
        ),
      ),
  );
  const targetId = typeof created.targetId === "string" ? created.targetId : "";
  if (!targetId) throw new Error("Chromium did not return a target id.");
  const attached = await Effect.runPromise(
    connection
      .send("Target.attachToTarget", { targetId, flatten: true })
      .pipe(
        Effect.mapError((failure: BrowserOperationError) =>
          failure.cause instanceof Error ? failure.cause : new Error("Target.attachToTarget failed."),
        ),
      ),
  );
  const sessionId = typeof attached.sessionId === "string" ? attached.sessionId : "";
  if (!sessionId) throw new Error("Chromium did not return a session id.");
  await Effect.runPromise(connection.send("Page.enable", {}, sessionId).pipe(Effect.ignore));
  await Effect.runPromise(connection.send("Runtime.enable", {}, sessionId).pipe(Effect.ignore));
  return { targetId, sessionId };
}
