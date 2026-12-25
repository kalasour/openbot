import type { BrowserLiveViewEvent } from "@openbot/contracts/ipc";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import {
  BROWSER_VIEW_DIALOG_QUERY,
  BROWSER_VIEW_FRAME_ACK_QUERY,
  BROWSER_VIEW_FRAME_SIZE_QUERY,
  BROWSER_VIEW_MAX_CLIPBOARD_TEXT,
  BROWSER_VIEW_PAGE_COPY_AFTER_INPUT_MS,
  BROWSER_VIEW_PAGE_COPY_QUERY,
  type BrowserViewInput,
  type BrowserViewViewport,
  browserViewFrameSizeQuery,
  browserViewInputForHost,
  decodeBrowserViewFrame,
  decodeBrowserViewHostMessage,
  encodeBrowserViewInput,
  isBrowserViewUserAction,
  TEAM_BROWSER_VIEW_CAPABILITY,
  TEAM_BROWSER_VIEW_CLIPBOARD_CAPABILITY,
  TEAM_BROWSER_VIEW_DIALOG_CAPABILITY,
  TEAM_BROWSER_VIEW_FRAME_POINT_CAPABILITY,
  TEAM_BROWSER_VIEW_FRAME_SIZE_CAPABILITY,
  TEAM_BROWSER_VIEW_PAGE_COPY_CAPABILITY,
} from "@openbot/contracts/team-protocol/browser-view-v1";
import { sourceText } from "@openbot/i18n/source";
import { Deferred, Effect, Fiber } from "effect";
import type { BrowserScreencastFrame } from "../backend/browser-cdp";
import type { BrowserHost } from "../backend/browser-host";
import type { RemoteServerManager } from "./remote-server-manager";
import { RemoteWorkflowError, remoteDecode } from "./remote-service-effects";

export interface BrowserViewClientOptions {
  servers: Pick<
    RemoteServerManager,
    "activeServerId" | "supportsCapability" | "openBrowserViewStream" | "closeBrowserViewSession"
  >;
  localBrowser?: Pick<BrowserHost, "startView" | "dispatchViewInput" | "copyViewSelection" | "answerViewDialog">;
  onEvent: (event: BrowserLiveViewEvent, owner: number) => void;
  writeClipboard: (text: string) => void;
  frameSize?: (owner: number) => BrowserViewViewport | null;
  viewport?: (owner: number) => BrowserViewViewport | null;
}

interface RemoteView {
  kind: "remote";
  serverId: string;
  sessionId: string;
  tabId: string;
  owner: number;
  socket: WebSocket;
  lastActionAt: number;
}

interface LocalView {
  kind: "local";
  tabId: string;
  owner: number;
  stop: () => Effect.Effect<void>;
  lastFrame: { sequence: number; width: number; height: number } | null;
  frameSizes: Map<number, { width: number; height: number }>;
  lastActionAt: number;
}

type ActiveView = RemoteView | LocalView;

export class BrowserViewClient {
  readonly #options: BrowserViewClientOptions;
  #view: ActiveView | null = null;
  #chain: Deferred.Deferred<void> | null = null;
  readonly #events = new Set<Fiber.Fiber<void>>();

  constructor(options: BrowserViewClientOptions) {
    this.#options = options;
  }

  readonly start = Effect.fn("BrowserViewClient.start")(
    function* (this: BrowserViewClient, tabId: string, owner: number) {
      const serverId = this.#options.servers.activeServerId;
      if (serverId && serverId !== LOCAL_SERVER_ID) {
        if (!this.#options.servers.supportsCapability(serverId, TEAM_BROWSER_VIEW_CAPABILITY)) {
          return yield* new RemoteWorkflowError({
            cause: new Error(sourceText("error.backend.browserViewUnsupported")),
          });
        }
        return yield* this.#startRemote(tabId, owner, serverId);
      }
      if (!this.#options.localBrowser) {
        return yield* new RemoteWorkflowError({
          cause: new Error(sourceText("error.backend.browserViewRemoteOnly")),
        });
      }
      return yield* this.#startLocal(tabId, owner);
    },
    (operation) => this.#queue(operation),
  ).bind(this);

  readonly stop = Effect.fn("BrowserViewClient.stop")((owner?: number) =>
    this.#queue(
      Effect.gen({ self: this }, function* () {
        if (owner !== undefined && this.#view?.owner !== owner) return;
        yield* this.#closeViewEffect();
        yield* Fiber.awaitAll([...this.#events]);
      }),
    ),
  );

  sendInput(input: BrowserViewInput): void {
    const view = this.#view;
    if (!view) return;
    if (view.kind === "local") {
      this.#sendLocalInput(view, input);
      return;
    }
    if (view.socket.readyState !== WebSocket.OPEN) return;
    const namesFrames = this.#options.servers.supportsCapability(
      view.serverId,
      TEAM_BROWSER_VIEW_FRAME_POINT_CAPABILITY,
    );
    const clipboard = this.#options.servers.supportsCapability(view.serverId, TEAM_BROWSER_VIEW_CLIPBOARD_CAPABILITY);
    const wire = browserViewInputForHost(input, namesFrames, clipboard);
    if (!wire) return;
    if (isBrowserViewUserAction(wire)) view.lastActionAt = Date.now();
    view.socket.send(encodeBrowserViewInput(wire));
  }

  readonly #startRemote = Effect.fn("BrowserViewClient.startRemote")(function* (
    this: BrowserViewClient,
    tabId: string,
    owner: number,
    serverId: string,
  ) {
    yield* this.#closeViewEffect();
    const stream = yield* this.#options.servers.openBrowserViewStream(serverId, tabId);
    const url = new URL(stream.url);
    if (this.#options.servers.supportsCapability(serverId, TEAM_BROWSER_VIEW_FRAME_POINT_CAPABILITY)) {
      url.searchParams.set(BROWSER_VIEW_FRAME_ACK_QUERY, "1");
    }
    if (this.#options.servers.supportsCapability(serverId, TEAM_BROWSER_VIEW_PAGE_COPY_CAPABILITY)) {
      url.searchParams.set(BROWSER_VIEW_PAGE_COPY_QUERY, "1");
    }
    if (this.#options.servers.supportsCapability(serverId, TEAM_BROWSER_VIEW_DIALOG_CAPABILITY)) {
      url.searchParams.set(BROWSER_VIEW_DIALOG_QUERY, "1");
    }
    const frameSize = this.#options.frameSize?.(owner);
    if (frameSize && this.#options.servers.supportsCapability(serverId, TEAM_BROWSER_VIEW_FRAME_SIZE_CAPABILITY)) {
      url.searchParams.set(BROWSER_VIEW_FRAME_SIZE_QUERY, browserViewFrameSizeQuery(frameSize));
    }
    const socket = yield* remoteDecode(() => new WebSocket(url, stream.protocols));
    socket.binaryType = "arraybuffer";
    const view: RemoteView = {
      kind: "remote",
      serverId,
      sessionId: stream.sessionId,
      tabId,
      owner,
      socket,
      lastActionAt: 0,
    };
    this.#view = view;
    socket.addEventListener("message", (message) => {
      if (this.#view !== view) return;
      if (typeof message.data === "string") {
        try {
          const hostMessage = decodeBrowserViewHostMessage(message.data);
          if (hostMessage?.type === "copied" || hostMessage?.type === "copyTooLarge" || hostMessage?.type === "dialog")
            this.#options.onEvent({ ...hostMessage, tabId }, owner);
          else if (hostMessage?.type === "pageCopied") {
            if (Date.now() - view.lastActionAt <= BROWSER_VIEW_PAGE_COPY_AFTER_INPUT_MS)
              this.#options.writeClipboard(hostMessage.text);
          } else throw new Error("Invalid browser view message.");
        } catch {
          socket.close(1000, "Invalid browser view message");
        }
        return;
      }
      try {
        const frame = decodeBrowserViewFrame(new Uint8Array(message.data));
        this.#options.onEvent({ type: "frame", tabId, ...frame }, owner);
      } catch {
        socket.close(1000, "Invalid browser view frame");
      }
    });
    const ended = (reason: string) => {
      const fiber = Effect.runFork(this.#viewEnded(view, reason));
      this.#events.add(fiber);
      fiber.addObserver(() => this.#events.delete(fiber));
    };
    socket.addEventListener("close", (event) =>
      ended(
        event.reason ||
          (event.code === 1000
            ? sourceText("error.backend.browserViewEnded")
            : sourceText("error.backend.browserViewFailed")),
      ),
    );
    socket.addEventListener("error", () => ended(sourceText("error.backend.browserViewFailed")));
  });

  readonly #startLocal = Effect.fn("BrowserViewClient.startLocal")(function* (
    this: BrowserViewClient,
    tabId: string,
    owner: number,
  ) {
    const browser = this.#options.localBrowser;
    if (!browser) {
      return yield* new RemoteWorkflowError({
        cause: new Error(sourceText("error.backend.browserViewRemoteOnly")),
      });
    }
    yield* this.#closeViewEffect();
    const frameSize = this.#options.frameSize?.(owner) ?? undefined;
    const viewport = this.#options.viewport?.(owner) ?? undefined;
    const view: LocalView = {
      kind: "local",
      tabId,
      owner,
      stop: () => Effect.void,
      lastFrame: null,
      frameSizes: new Map(),
      lastActionAt: 0,
    };
    this.#view = view;
    const publishFrame = (frame: BrowserScreencastFrame) => {
      if (this.#view !== view) return;
      view.lastFrame = { sequence: frame.sequence, width: frame.width, height: frame.height };
      view.frameSizes.set(frame.sequence, { width: frame.width, height: frame.height });
      this.#options.onEvent(
        {
          type: "frame",
          tabId,
          sequence: frame.sequence,
          width: frame.width,
          height: frame.height,
          image: frame.image instanceof Uint8Array ? frame.image : new Uint8Array(frame.image),
        },
        owner,
      );
    };
    const stop = yield* browser
      .startView(
        tabId,
        publishFrame,
        (reason) => {
          const fiber = Effect.runFork(this.#viewEnded(view, reason));
          this.#events.add(fiber);
          fiber.addObserver(() => this.#events.delete(fiber));
        },
        {
          ...(viewport ? { viewport } : {}),
          ...(frameSize ? { frameSize } : {}),
          onDialog: (dialog) => {
            if (this.#view !== view) return;
            this.#options.onEvent({ type: "dialog", tabId, dialog }, owner);
          },
          onPageCopy: (text) => {
            if (this.#view !== view) return;
            if (Date.now() - view.lastActionAt > BROWSER_VIEW_PAGE_COPY_AFTER_INPUT_MS) return;
            if (text.length > 0 && text.length <= BROWSER_VIEW_MAX_CLIPBOARD_TEXT) this.#options.writeClipboard(text);
          },
        },
      )
      .pipe(Effect.mapError(({ cause }) => new RemoteWorkflowError({ cause })));
    if (this.#view !== view) {
      yield* stop();
      return;
    }
    view.stop = stop;
  });

  #sendLocalInput(view: LocalView, input: BrowserViewInput): void {
    const browser = this.#options.localBrowser;
    if (!browser || this.#view !== view) return;
    if (input.type === "ack") {
      forgetFramesBefore(view.frameSizes, input.sequence);
      return;
    }
    if (input.type === "dialog") {
      void Effect.runPromise(
        browser.answerViewDialog(view.tabId, input.id, input.accept).pipe(Effect.catch(() => Effect.void)),
      );
      return;
    }
    if (input.type === "copy") {
      void Effect.runPromise(
        browser.copyViewSelection(view.tabId, BROWSER_VIEW_MAX_CLIPBOARD_TEXT).pipe(
          Effect.match({
            onFailure: () => {
              this.#options.onEvent({ type: "copied", tabId: view.tabId, text: "" }, view.owner);
            },
            onSuccess: (text) => {
              if (this.#view !== view) return;
              if (text === null) this.#options.onEvent({ type: "copyTooLarge", tabId: view.tabId }, view.owner);
              else this.#options.onEvent({ type: "copied", tabId: view.tabId, text }, view.owner);
            },
          }),
        ),
      );
      return;
    }
    if (isBrowserViewUserAction(input)) view.lastActionAt = Date.now();
    if (input.type === "pointer") {
      const { sequence, ...pointer } = input;
      const frame = sequence === undefined ? view.lastFrame : view.frameSizes.get(sequence);
      if (!frame) return;
      if (sequence !== undefined) forgetFramesBefore(view.frameSizes, sequence);
      const dispatched = { ...pointer, x: pointer.x * frame.width, y: pointer.y * frame.height };
      void Effect.runPromise(
        browser.dispatchViewInput(view.tabId, dispatched, undefined, true).pipe(Effect.catch(() => Effect.void)),
      );
      return;
    }
    if (input.type === "key" || input.type === "paste" || input.type === "cut") {
      void Effect.runPromise(
        browser.dispatchViewInput(view.tabId, input, undefined, true).pipe(Effect.catch(() => Effect.void)),
      );
    }
  }

  #queue<T>(operation: Effect.Effect<T, RemoteWorkflowError>): Effect.Effect<T, RemoteWorkflowError> {
    return Effect.gen({ self: this }, function* () {
      const previous = this.#chain;
      const pending = Deferred.makeUnsafe<void>();
      this.#chain = pending;
      return yield* Effect.gen(function* () {
        if (previous) yield* Deferred.await(previous);
        return yield* operation;
      }).pipe(
        Effect.ensuring(
          Effect.gen({ self: this }, function* () {
            if (this.#chain === pending) this.#chain = null;
            yield* Deferred.succeed(pending, undefined);
          }),
        ),
      );
    }).pipe(Effect.uninterruptible);
  }

  readonly #viewEnded = Effect.fn("BrowserViewClient.viewEnded")(function* (
    this: BrowserViewClient,
    view: ActiveView,
    reason: string,
  ) {
    if (this.#view !== view) return;
    this.#view = null;
    this.#options.onEvent({ type: "stopped", tabId: view.tabId, reason }, view.owner);
    yield* this.#releaseEffect(view);
  });

  readonly #closeViewEffect = Effect.fn("BrowserViewClient.closeView")(function* (this: BrowserViewClient) {
    const view = this.#view;
    if (!view) return;
    this.#view = null;
    if (view.kind === "remote") view.socket.close(1000, "The live view was closed");
    yield* this.#releaseEffect(view);
  });

  readonly #releaseEffect = Effect.fn("BrowserViewClient.release")(function* (
    this: BrowserViewClient,
    view: ActiveView,
  ) {
    if (view.kind === "local") {
      yield* view.stop().pipe(Effect.catch(() => Effect.void));
      return;
    }
    yield* this.#options.servers
      .closeBrowserViewSession(view.serverId, view.sessionId)
      .pipe(Effect.catch(() => Effect.void));
  });
}

function forgetFramesBefore(frameSizes: Map<number, { width: number; height: number }>, sequence: number): void {
  for (const key of frameSizes.keys()) {
    if (key <= sequence) frameSizes.delete(key);
  }
}
