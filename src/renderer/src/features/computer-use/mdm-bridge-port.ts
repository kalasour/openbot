import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface MdmBridgePort {
  mdmBridge: OpenBotDesktopApi["mdmBridge"];
}

export function mdmBridgePort(): MdmBridgePort {
  return window.openbot;
}
