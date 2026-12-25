export interface MdmBridgePreference {
  enabled: boolean;
  interceptDownloads: boolean;
  detectMediaStreams: boolean;
  hostPath: string | null;
}

export type MdmBridgePreferenceChange = Partial<MdmBridgePreference>;

export const DEFAULT_MDM_BRIDGE_PREFERENCE: MdmBridgePreference = {
  enabled: false,
  interceptDownloads: true,
  detectMediaStreams: true,
  hostPath: null,
};

export type MdmBridgeConnectionWhy =
  | "not-installed"
  | "not-running"
  | "host-failed"
  | "forbidden"
  | "timeout"
  | "disabled";

export type MdmBridgeConnectionStatus =
  | { state: "disabled" }
  | { state: "connected"; version: string | null }
  | { state: "disconnected"; why: MdmBridgeConnectionWhy; error?: string | undefined };

export interface MdmBridgeState {
  preference: MdmBridgePreference;
  connection: MdmBridgeConnectionStatus;
  resolvedHostPath: string | null;
}

export interface MdmMediaStream {
  url: string;
  frameUrl: string;
  pageUrl: string;
  referrer: string;
  title: string;
  mime: string;
  sourcePage?: string | undefined;
  kind: "hls" | "dash" | "video" | "audio";
}

export interface MdmMediaChangedEvent {
  tabId: string;
  streams: readonly MdmMediaStream[];
}

export interface MdmSendMediaInput {
  tabId: string;
  url: string;
}

export interface MdmHostReply {
  ok: boolean;
  why?: string | undefined;
  error?: string | undefined;
  version?: string | undefined;
  videoLookup?: boolean | undefined;
}
