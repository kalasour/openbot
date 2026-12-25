import type { BrowserLiveViewEvent } from "@openbot/contracts/ipc";
import { LOCAL_SERVER_ID } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { BrowserViewClient } from "./browser-view-client";

describe("BrowserViewClient local managed live view", () => {
  it("starts a local BrowserHost view when the active server is local", async () => {
    const events: BrowserLiveViewEvent[] = [];
    let startedTab: string | null = null;
    let stopped = false;
    const client = new BrowserViewClient({
      servers: {
        activeServerId: LOCAL_SERVER_ID,
        supportsCapability: () => false,
        openBrowserViewStream: () => {
          throw new Error("remote stream must not open for local live view");
        },
        closeBrowserViewSession: () => Effect.void,
      },
      localBrowser: {
        startView: (tabId, onFrame, onEnded) =>
          Effect.sync(() => {
            startedTab = tabId;
            onFrame({
              sequence: 1,
              width: 320,
              height: 200,
              image: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
            });
            return () =>
              Effect.sync(() => {
                stopped = true;
                onEnded?.("stopped");
              });
          }),
        dispatchViewInput: () => Effect.void,
        copyViewSelection: () => Effect.succeed(""),
        answerViewDialog: () => Effect.void,
      },
      onEvent: (event) => {
        events.push(event);
      },
      writeClipboard: () => undefined,
      viewport: () => ({ width: 1280, height: 800 }),
      frameSize: () => ({ width: 2560, height: 1600 }),
    });

    await Effect.runPromise(client.start("tab-managed", 7));
    expect(startedTab).toBe("tab-managed");
    expect(events.some((event) => event.type === "frame" && event.tabId === "tab-managed")).toBe(true);
    await Effect.runPromise(client.stop(7));
    expect(stopped).toBe(true);
  });

  it("maps normalized pointer input onto the last local frame size", async () => {
    let dispatched: { x: number; y: number } | null = null;
    const client = new BrowserViewClient({
      servers: {
        activeServerId: LOCAL_SERVER_ID,
        supportsCapability: () => false,
        openBrowserViewStream: () => {
          throw new Error("remote stream must not open");
        },
        closeBrowserViewSession: () => Effect.void,
      },
      localBrowser: {
        startView: (_tabId, onFrame) =>
          Effect.sync(() => {
            onFrame({
              sequence: 2,
              width: 100,
              height: 50,
              image: new Uint8Array([1, 2, 3]),
            });
            return () => Effect.void;
          }),
        dispatchViewInput: (_tabId, input) =>
          Effect.sync(() => {
            if (input.type === "pointer") dispatched = { x: input.x, y: input.y };
          }),
        copyViewSelection: () => Effect.succeed(""),
        answerViewDialog: () => Effect.void,
      },
      onEvent: () => undefined,
      writeClipboard: () => undefined,
    });

    await Effect.runPromise(client.start("tab-2", 1));
    client.sendInput({
      type: "pointer",
      action: "down",
      x: 0.5,
      y: 0.5,
      sequence: 2,
      button: "left",
      clickCount: 1,
      deltaX: 0,
      deltaY: 0,
      modifiers: 0,
    });
    expect(dispatched).toEqual({ x: 50, y: 25 });
  });

  it("keeps the remote unsupported error when a remote host has no browser-view capability", async () => {
    const client = new BrowserViewClient({
      servers: {
        activeServerId: "remote-1",
        supportsCapability: () => false,
        openBrowserViewStream: () => {
          throw new Error("should not open");
        },
        closeBrowserViewSession: () => Effect.void,
      },
      localBrowser: {
        startView: () => {
          throw new Error("local must not start for remote hosts");
        },
        dispatchViewInput: () => Effect.void,
        copyViewSelection: () => Effect.succeed(""),
        answerViewDialog: () => Effect.void,
      },
      onEvent: () => undefined,
      writeClipboard: () => undefined,
    });

    let caught: unknown;
    try {
      await Effect.runPromise(client.start("tab-1", 1));
    } catch (error) {
      caught = error;
    }
    expect(caught && typeof caught === "object" && "_tag" in caught && caught._tag).toBe("RemoteWorkflowError");
    const cause =
      caught && typeof caught === "object" && "cause" in caught && caught.cause instanceof Error
        ? caught.cause.message
        : "";
    expect(cause).toMatch(/does not support a live browser view/i);
  });
});
