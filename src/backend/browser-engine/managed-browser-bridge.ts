import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import type { Effect } from "effect";
import type { SendCommand } from "../browser-cdp-values";
import type { BrowserOperationError } from "../browser-effects";
import type { BrowserTabSession } from "../browser-state";

export interface ManagedBrowserPageHandle {
  profileKey: string;
  targetId: string;
  sessionId: string;
  send: SendCommand;
  onEvent: (listener: (method: string, params: DynamicRecord, sessionId?: string) => void) => () => void;
  navigate: (url: string) => Effect.Effect<void, BrowserOperationError>;
  close: () => Effect.Effect<void, BrowserOperationError>;
}

export interface ManagedBrowserBridge {
  active: () => boolean;
  openPage: (
    tabSession: BrowserTabSession | undefined,
    url: string,
  ) => Effect.Effect<ManagedBrowserPageHandle, BrowserOperationError>;
}
