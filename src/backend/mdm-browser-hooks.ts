export interface MdmBrowserDownloadCapture {
  url: string;
  finalUrl: string;
  referrer: string;
  pageUrl: string;
  filename: string;
  size: number;
  mime: string;
  title: string;
  private: boolean;
  session: {
    cookies: {
      get: (filter: { url: string }) => Promise<Array<{ name: string; value: string }>>;
    };
  };
}

export interface MdmBrowserMediaNote {
  tabId: string;
  url: string;
  mime: string;
  frameUrl: string;
  pageUrl: string;
  referrer: string;
  title: string;
  requestHeaders?: Record<string, string> | undefined;
}

export interface MdmBrowserHooks {
  interceptDownloads: () => boolean;
  detectMediaStreams: () => boolean;
  contextMenus: () => boolean;
  mediaCount: (tabId: string) => number;
  clearMedia: (tabId: string) => void;
  noteMedia: (input: MdmBrowserMediaNote) => void;
  captureDownload: (input: MdmBrowserDownloadCapture) => Promise<boolean>;
  downloadLink: (input: { url: string; pageUrl: string; title: string }) => void;
  downloadVideo: (input: {
    url: string;
    pageUrl: string;
    frameUrl?: string | undefined;
    title: string;
    mime?: string | undefined;
  }) => void;
  labels: () => { downloadLink: string; downloadVideo: string };
}
