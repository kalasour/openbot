import type { MdmHostReply, MdmMediaStream } from "@openbot/contracts/ipc";

export const MDM_BRIDGE_VERSION = "0.6.1";
export const MDM_BRIDGE_BRANDS = ["OpenBot"] as const;

const SKIP_URL = /^(blob|data|file):/i;

export type MdmNativeMessage = {
  userAgent?: string;
  brands?: readonly string[];
  v?: string;
  rules?: true;
  video?: true;
  explicit?: true;
  url?: string;
  src?: string;
  finalUrl?: string;
  referrer?: string;
  pageUrl?: string;
  sourcePage?: string;
  filename?: string;
  size?: number;
  mime?: string;
  title?: string;
  private?: true;
  cookies?: string;
};

export function shouldSkipDownloadUrl(...urls: Array<string | null | undefined>): boolean {
  return urls.some((value) => {
    if (!value) return false;
    if (SKIP_URL.test(value)) return true;
    try {
      return new URL(value).hostname.toLowerCase() === "web.telegram.org";
    } catch {
      return false;
    }
  });
}

export function formatCookieHeader(cookies: ReadonlyArray<{ name: string; value: string }>): string | undefined {
  if (cookies.length === 0) return undefined;
  return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");
}

export function stampMdmMessage(message: MdmNativeMessage, userAgent: string): MdmNativeMessage {
  return {
    ...message,
    userAgent,
    brands: [...MDM_BRIDGE_BRANDS],
    v: MDM_BRIDGE_VERSION,
  };
}

export interface MdmFileHandoffInput {
  url: string;
  finalUrl?: string | undefined;
  referrer?: string | undefined;
  pageUrl?: string | undefined;
  filename?: string | undefined;
  size?: number | undefined;
  mime?: string | undefined;
  title?: string | undefined;
  private?: boolean | undefined;
  cookies?: string | undefined;
  explicit?: boolean | undefined;
}

export function buildFileHandoffMessage(input: MdmFileHandoffInput): MdmNativeMessage {
  const finalUrl = input.finalUrl && input.finalUrl !== input.url ? input.finalUrl : "";
  return {
    url: input.url,
    finalUrl,
    referrer: input.referrer || "",
    ...(input.pageUrl && /^https?:\/\//i.test(input.pageUrl) ? { pageUrl: input.pageUrl } : {}),
    ...(input.cookies ? { cookies: input.cookies } : {}),
    filename: input.filename || "",
    ...(typeof input.size === "number" && input.size > 0 ? { size: input.size } : {}),
    ...(input.mime ? { mime: input.mime } : {}),
    ...(input.private ? { private: true as const } : {}),
    ...(input.explicit ? { explicit: true as const } : {}),
    ...(input.title ? { title: input.title } : {}),
  };
}

export function buildVideoHandoffMessage(stream: MdmMediaStream, cookies?: string): MdmNativeMessage {
  const page = stream.frameUrl || stream.pageUrl;
  return {
    video: true,
    explicit: true,
    url: page,
    src: stream.url,
    title: stream.title,
    referrer: stream.referrer || "",
    ...(stream.sourcePage ? { sourcePage: stream.sourcePage } : {}),
    ...(cookies ? { cookies } : {}),
  };
}

export function isAcceptedHostReply(reply: MdmHostReply | null | undefined): boolean {
  return reply?.ok === true;
}
