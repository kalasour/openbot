import { IPC_ENDPOINTS, type MdmBridgePreferenceChange, type MdmSendMediaInput } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import type { BrowserWindow } from "electron";
import { pickFolder } from "../folder-dialog";
import type { MdmBridgeService } from "../mdm-bridge/mdm-bridge-service";
import { sendToRenderer } from "../renderer-ipc";
import { handler, type IpcGroupHandlers, payloadHandler } from "./define-ipc-group";

function parsePreferenceChange(value: unknown): MdmBridgePreferenceChange {
  if (!isDynamicRecord(value)) throw new Error("Expected Mister Download Manager preference change.");
  const change: MdmBridgePreferenceChange = {};
  if (value.enabled !== undefined) {
    if (typeof value.enabled !== "boolean") throw new Error("Expected enabled boolean.");
    change.enabled = value.enabled;
  }
  if (value.interceptDownloads !== undefined) {
    if (typeof value.interceptDownloads !== "boolean") throw new Error("Expected interceptDownloads boolean.");
    change.interceptDownloads = value.interceptDownloads;
  }
  if (value.detectMediaStreams !== undefined) {
    if (typeof value.detectMediaStreams !== "boolean") throw new Error("Expected detectMediaStreams boolean.");
    change.detectMediaStreams = value.detectMediaStreams;
  }
  if (value.hostPath !== undefined) {
    if (value.hostPath !== null && !isString(value.hostPath)) throw new Error("Expected hostPath string or null.");
    change.hostPath = value.hostPath;
  }
  return change;
}

function parseTabId(value: unknown): string {
  if (!isString(value) || value.trim() === "") throw new Error("Expected tab id.");
  return value;
}

function parseSendMedia(value: unknown): MdmSendMediaInput {
  if (!isDynamicRecord(value) || !isString(value.tabId) || !isString(value.url)) {
    throw new Error("Expected Mister Download Manager media handoff.");
  }
  return { tabId: value.tabId, url: value.url };
}

function parseSendLink(value: unknown): { url: string; pageUrl?: string; title?: string } {
  if (!isDynamicRecord(value) || !isString(value.url)) throw new Error("Expected download link.");
  return {
    url: value.url,
    ...(isString(value.pageUrl) ? { pageUrl: value.pageUrl } : {}),
    ...(isString(value.title) ? { title: value.title } : {}),
  };
}

export interface MdmBridgeIpcDependencies {
  mdmBridge: MdmBridgeService;
  getMainWindow: () => BrowserWindow | null;
  cookieJarForTab: (
    tabId: string,
  ) => { get: (filter: { url: string }) => Promise<Array<{ name: string; value: string }>> } | null;
}

export function mdmBridgeIpcHandlers({
  mdmBridge,
  getMainWindow,
  cookieJarForTab,
}: MdmBridgeIpcDependencies): Pick<IpcGroupHandlers, "mdmBridge"> {
  return {
    mdmBridge: {
      getState: handler(() => mdmBridge.getState()),
      setPreference: payloadHandler(parsePreferenceChange, (change) => mdmBridge.setPreference(change)),
      testConnection: handler(() => mdmBridge.testConnection()),
      pickHostPath: handler(async () => {
        const picked = await pickFolder(getMainWindow(), {
          properties: ["openFile"],
          title: "Mister Download Manager host",
        });
        if (!picked) return mdmBridge.getState();
        return mdmBridge.setPreference({ hostPath: picked });
      }),
      clearHostPath: handler(() => mdmBridge.setPreference({ hostPath: null })),
      listMedia: payloadHandler(parseTabId, (tabId) => mdmBridge.listMedia(tabId)),
      sendMedia: payloadHandler(parseSendMedia, async ({ tabId, url }) => {
        const jar = cookieJarForTab(tabId);
        return mdmBridge.sendMedia(tabId, url, jar ?? undefined);
      }),
      sendLink: payloadHandler(parseSendLink, async ({ url, pageUrl, title }) =>
        mdmBridge.handOffFile({
          url,
          pageUrl,
          title,
          explicit: true,
        }),
      ),
    },
  };
}

export function wireMdmBridgeRendererEvents(
  mdmBridge: MdmBridgeService,
  windows: () => Iterable<BrowserWindow | null | undefined>,
): () => void {
  const stopPreference = mdmBridge.subscribePreference((state) => {
    for (const window of windows()) {
      if (!window || window.isDestroyed()) continue;
      sendToRenderer(window, IPC_ENDPOINTS.mdmBridge.preference, state);
    }
  });
  const stopMedia = mdmBridge.subscribeMedia((event) => {
    for (const window of windows()) {
      if (!window || window.isDestroyed()) continue;
      sendToRenderer(window, IPC_ENDPOINTS.mdmBridge.mediaChanged, event);
    }
  });
  return () => {
    stopPreference();
    stopMedia();
  };
}
