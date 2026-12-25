import type {
  MdmBridgeConnectionStatus,
  MdmBridgePreference,
  MdmBridgeState,
  MdmHostReply,
  MdmMediaChangedEvent,
  MdmMediaStream,
} from "@openbot/contracts/ipc";
import { isDynamicRecord, isOneOf, isString } from "@openbot/contracts/runtime-values";

const CONNECTION_WHYS = ["not-installed", "not-running", "host-failed", "forbidden", "timeout", "disabled"] as const;

const MEDIA_KINDS = ["hls", "dash", "video", "audio"] as const;

function decodePreference(value: unknown): MdmBridgePreference {
  if (
    !isDynamicRecord(value) ||
    typeof value.enabled !== "boolean" ||
    typeof value.interceptDownloads !== "boolean" ||
    typeof value.detectMediaStreams !== "boolean" ||
    (value.hostPath !== null && !isString(value.hostPath))
  ) {
    throw new Error("Invalid Mister Download Manager preference.");
  }
  return {
    enabled: value.enabled,
    interceptDownloads: value.interceptDownloads,
    detectMediaStreams: value.detectMediaStreams,
    hostPath: value.hostPath,
  };
}

function decodeConnection(value: unknown): MdmBridgeConnectionStatus {
  if (!isDynamicRecord(value) || !isString(value.state)) {
    throw new Error("Invalid Mister Download Manager connection.");
  }
  if (value.state === "disabled") return { state: "disabled" };
  if (value.state === "connected") {
    if (value.version !== null && !isString(value.version)) {
      throw new Error("Invalid Mister Download Manager connection.");
    }
    return { state: "connected", version: value.version };
  }
  if (value.state === "disconnected") {
    if (!isOneOf(CONNECTION_WHYS, value.why)) throw new Error("Invalid Mister Download Manager connection.");
    return {
      state: "disconnected",
      why: value.why,
      ...(isString(value.error) ? { error: value.error } : {}),
    };
  }
  throw new Error("Invalid Mister Download Manager connection.");
}

export function decodeMdmBridgeState(value: unknown): MdmBridgeState {
  if (!isDynamicRecord(value) || (value.resolvedHostPath !== null && !isString(value.resolvedHostPath))) {
    throw new Error("Invalid Mister Download Manager state.");
  }
  return {
    preference: decodePreference(value.preference),
    connection: decodeConnection(value.connection),
    resolvedHostPath: value.resolvedHostPath,
  };
}

export function decodeMdmHostReply(value: unknown): MdmHostReply {
  if (!isDynamicRecord(value) || typeof value.ok !== "boolean") {
    throw new Error("Invalid Mister Download Manager reply.");
  }
  return {
    ok: value.ok,
    ...(isString(value.why) ? { why: value.why } : {}),
    ...(isString(value.error) ? { error: value.error } : {}),
    ...(isString(value.version) ? { version: value.version } : {}),
    ...(typeof value.videoLookup === "boolean" ? { videoLookup: value.videoLookup } : {}),
  };
}

function decodeMediaStream(value: unknown): MdmMediaStream {
  if (
    !isDynamicRecord(value) ||
    !isString(value.url) ||
    !isString(value.frameUrl) ||
    !isString(value.pageUrl) ||
    !isString(value.referrer) ||
    !isString(value.title) ||
    !isString(value.mime) ||
    !isOneOf(MEDIA_KINDS, value.kind) ||
    (value.sourcePage !== undefined && !isString(value.sourcePage))
  ) {
    throw new Error("Invalid Mister Download Manager media stream.");
  }
  return {
    url: value.url,
    frameUrl: value.frameUrl,
    pageUrl: value.pageUrl,
    referrer: value.referrer,
    title: value.title,
    mime: value.mime,
    kind: value.kind,
    ...(isString(value.sourcePage) ? { sourcePage: value.sourcePage } : {}),
  };
}

export function decodeMdmMediaStreams(value: unknown): readonly MdmMediaStream[] {
  if (!Array.isArray(value)) throw new Error("Invalid Mister Download Manager media list.");
  return value.map(decodeMediaStream);
}

export function decodeMdmMediaChanged(value: unknown): MdmMediaChangedEvent {
  if (!isDynamicRecord(value) || !isString(value.tabId)) {
    throw new Error("Invalid Mister Download Manager media change.");
  }
  return { tabId: value.tabId, streams: decodeMdmMediaStreams(value.streams) };
}
