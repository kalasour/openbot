import type { BrowserTabSession } from "../browser-state";

export interface ChromiumLaunchOptions {
  executablePath: string;
  userDataDir: string;
  debuggingPort: number;
  extensionPaths: readonly string[];
  extraArgs?: readonly string[];
  headless?: boolean;
}

export function buildChromiumLaunchArgs(options: ChromiumLaunchOptions): string[] {
  const args = [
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
  if (options.headless) args.unshift("--headless=new");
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
