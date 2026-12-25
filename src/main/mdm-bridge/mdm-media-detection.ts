import type { MdmMediaStream } from "@openbot/contracts/ipc";

export const MDM_MEDIA_PER_TAB_CAP = 32;

const MANIFEST_EXT = /\.(m3u8|mpd)(?:$|[?#])/i;
const MEDIA_EXT = /\.(mp4|webm|mkv|m4v|mov|ogv|mp3|m4a|aac|flac|ogg|wav)(?:$|[?#])/i;
const HLS_MIME = /^(application\/vnd\.apple\.mpegurl|application\/x-mpegurl|audio\/mpegurl|audio\/x-mpegurl)$/i;
const DASH_MIME = /^(application\/dash\+xml|video\/vnd\.mpeg\.dash\.mpd)$/i;
const VIDEO_MIME = /^video\//i;
const AUDIO_MIME = /^audio\//i;
const SEGMENT_MIME = /^(video\/mp2t|video\/iso\.segment|audio\/iso\.segment)$/i;

export type MdmDetectedKind = MdmMediaStream["kind"];

export function contentTypeOf(headers: Record<string, string[] | string> | undefined): string {
  if (!headers) return "";
  const raw = headers["content-type"] ?? headers["Content-Type"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.split(";")[0]?.trim().toLowerCase() || "" : "";
}

export function detectMediaKind(url: string, mime = ""): MdmDetectedKind | null {
  if (!/^https?:/i.test(url)) return null;
  const type = mime.toLowerCase();
  if (SEGMENT_MIME.test(type)) return null;
  if (HLS_MIME.test(type) || /\.m3u8(?:$|[?#])/i.test(url)) return "hls";
  if (DASH_MIME.test(type) || /\.mpd(?:$|[?#])/i.test(url)) return "dash";
  if (VIDEO_MIME.test(type) || /\.(mp4|webm|mkv|m4v|mov|ogv)(?:$|[?#])/i.test(url)) return "video";
  if (AUDIO_MIME.test(type) || /\.(mp3|m4a|aac|flac|ogg|wav)(?:$|[?#])/i.test(url)) return "audio";
  if (MANIFEST_EXT.test(url) || MEDIA_EXT.test(url)) {
    if (/\.m3u8(?:$|[?#])/i.test(url)) return "hls";
    if (/\.mpd(?:$|[?#])/i.test(url)) return "dash";
    if (/\.(mp3|m4a|aac|flac|ogg|wav)(?:$|[?#])/i.test(url)) return "audio";
    return "video";
  }
  return null;
}

export interface MdmMediaObserveInput {
  url: string;
  mime?: string | undefined;
  frameUrl?: string | undefined;
  pageUrl: string;
  referrer?: string | undefined;
  title?: string | undefined;
  requestHeaders?: Record<string, string> | undefined;
}

export function buildDetectedStream(input: MdmMediaObserveInput): MdmMediaStream | null {
  const mime = input.mime || "";
  const kind = detectMediaKind(input.url, mime);
  if (!kind) return null;
  const frameUrl = input.frameUrl && /^https?:/i.test(input.frameUrl) ? input.frameUrl : input.pageUrl;
  const pageUrl = input.pageUrl;
  const embedded = Boolean(pageUrl && frameUrl && pageUrl !== frameUrl && /^https?:/i.test(pageUrl));
  const referrer =
    input.referrer || input.requestHeaders?.Referer || input.requestHeaders?.referer || (embedded ? pageUrl : "");
  return {
    url: input.url,
    frameUrl,
    pageUrl,
    referrer,
    title: input.title || "",
    mime,
    kind,
    ...(embedded ? { sourcePage: pageUrl } : {}),
  };
}

export class MdmTabMediaStore {
  readonly #byTab = new Map<string, Map<string, MdmMediaStream>>();

  list(tabId: string): MdmMediaStream[] {
    return [...(this.#byTab.get(tabId)?.values() ?? [])];
  }

  clear(tabId: string): void {
    this.#byTab.delete(tabId);
  }

  clearAll(): void {
    this.#byTab.clear();
  }

  note(tabId: string, stream: MdmMediaStream): boolean {
    let tab = this.#byTab.get(tabId);
    if (!tab) {
      tab = new Map();
      this.#byTab.set(tabId, tab);
    }
    if (tab.has(stream.url)) {
      tab.set(stream.url, stream);
      return false;
    }
    if (tab.size >= MDM_MEDIA_PER_TAB_CAP) return false;
    tab.set(stream.url, stream);
    return true;
  }

  get(tabId: string, url: string): MdmMediaStream | undefined {
    return this.#byTab.get(tabId)?.get(url);
  }
}
