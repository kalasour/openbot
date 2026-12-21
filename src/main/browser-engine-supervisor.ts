import { type ChildProcess, spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:net";
import {
  connectManagedCdp,
  createManagedPageTarget,
  fetchBrowserWebsocketUrl,
  type ManagedCdpConnection,
} from "../backend/browser-engine/cdp-websocket";
import { buildChromiumLaunchArgs, chromiumProfileKey } from "../backend/browser-engine/chromium-launch";
import { profileUserDataDir } from "../backend/browser-engine/chromium-paths";
import { linkNativeMessagingHosts } from "../backend/browser-engine/native-messaging";
import type { BrowserTabSession } from "../backend/browser-state";

export interface ManagedChromiumProcess {
  profileKey: string;
  userDataDir: string;
  debuggingPort: number;
  process: ChildProcess;
  connection: ManagedCdpConnection;
}

export interface ManagedChromiumPage {
  profileKey: string;
  targetId: string;
  sessionId: string;
  send: ManagedCdpConnection["send"];
  onEvent: ManagedCdpConnection["onEvent"];
}

export class BrowserEngineSupervisor {
  readonly #userDataPath: string;
  readonly #processes = new Map<string, ManagedChromiumProcess>();
  #executablePath: string | null = null;
  #extensionPaths: string[] = [];

  constructor(userDataPath: string) {
    this.#userDataPath = userDataPath;
  }

  configure(options: { executablePath: string | null; extensionPaths: readonly string[] }): void {
    this.#executablePath = options.executablePath;
    this.#extensionPaths = [...options.extensionPaths];
  }

  active(): boolean {
    return this.#executablePath !== null;
  }

  async ensureProfile(tabSession: BrowserTabSession | null | undefined): Promise<ManagedChromiumProcess> {
    const profileKey = chromiumProfileKey(tabSession);
    const existing = this.#processes.get(profileKey);
    if (existing && !existing.process.killed) return existing;
    const executablePath = this.#executablePath;
    if (!executablePath) throw new Error("Managed Chromium is not ready.");
    const userDataDir = profileUserDataDir(this.#userDataPath, profileKey);
    await mkdir(userDataDir, { recursive: true });
    await linkNativeMessagingHosts({ userDataDir });
    const debuggingPort = await freeLoopbackPort();
    const args = buildChromiumLaunchArgs({
      executablePath,
      userDataDir,
      debuggingPort,
      extensionPaths: this.#extensionPaths,
    });
    const child = spawn(executablePath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
    });
    await waitForCdp(debuggingPort, child);
    const webSocketUrl = await fetchBrowserWebsocketUrl(debuggingPort);
    const connection = connectManagedCdp(webSocketUrl);
    await connection.ready;
    const managed: ManagedChromiumProcess = {
      profileKey,
      userDataDir,
      debuggingPort,
      process: child,
      connection,
    };
    child.once("exit", () => {
      if (this.#processes.get(profileKey) === managed) this.#processes.delete(profileKey);
      connection.close();
    });
    this.#processes.set(profileKey, managed);
    return managed;
  }

  async openPage(tabSession: BrowserTabSession | null | undefined, url = "about:blank"): Promise<ManagedChromiumPage> {
    const process = await this.ensureProfile(tabSession);
    const target = await createManagedPageTarget(process.connection, url);
    return {
      profileKey: process.profileKey,
      targetId: target.targetId,
      sessionId: target.sessionId,
      send: process.connection.send,
      onEvent: process.connection.onEvent,
    };
  }

  async stopAll(): Promise<void> {
    const processes = [...this.#processes.values()];
    this.#processes.clear();
    for (const managed of processes) {
      managed.connection.close();
      if (!managed.process.killed) managed.process.kill("SIGTERM");
    }
  }
}

async function freeLoopbackPort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not reserve a local debugging port."));
        return;
      }
      const { port } = address;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on("error", reject);
  });
}

async function waitForCdp(port: number, child: ChildProcess, timeoutMs = 30_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (child.exitCode !== null) throw new Error(`Managed Chromium exited with code ${child.exitCode}.`);
    try {
      await fetchBrowserWebsocketUrl(port);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("Managed Chromium did not open its CDP endpoint.");
}
