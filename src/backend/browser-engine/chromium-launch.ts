import type { BrowserTabSession } from "../browser-state";

export interface ChromiumLaunchOptions {
  executablePath: string;
  userDataDir: string;
  debuggingPort: number;
  extensionPaths: readonly string[];
  extraArgs?: readonly string[];
  windowWidth?: number;
  windowHeight?: number;
}

export const MANAGED_CHROMIUM_WINDOW_WIDTH = 1280;
export const MANAGED_CHROMIUM_WINDOW_HEIGHT = 800;

export function buildChromiumLaunchArgs(options: ChromiumLaunchOptions): string[] {
  const width = options.windowWidth ?? MANAGED_CHROMIUM_WINDOW_WIDTH;
  const height = options.windowHeight ?? MANAGED_CHROMIUM_WINDOW_HEIGHT;
  const args = [
    "--headless=new",
    `--window-size=${width},${height}`,
    "--hide-scrollbars",
    "--disable-background-timer-throttling",
    `--user-data-dir=${options.userDataDir}`,
    `--remote-debugging-port=${options.debuggingPort}`,
    "--remote-debugging-address=127.0.0.1",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-features=TranslateUI",
    "--password-store=basic",
    "about:blank",
  ];
  if (options.extensionPaths.length > 0) {
    const joined = options.extensionPaths.join(",");
    args.unshift(`--disable-extensions-except=${joined}`, `--load-extension=${joined}`);
  } else {
    args.unshift("--disable-extensions");
  }
  if (options.extraArgs) args.unshift(...options.extraArgs);
  return args;
}

export function chromiumProfileKey(tabSession: BrowserTabSession | null | undefined): string {
  if (!tabSession) return "shared";
  if (tabSession.kind === "agent") return `agent-${tabSession.key}`;
  return `profile-${tabSession.profileId}`;
}
