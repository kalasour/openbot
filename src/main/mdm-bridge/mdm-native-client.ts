import { spawn } from "node:child_process";
import type { MdmHostReply } from "@openbot/contracts/ipc";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { encodeNativeMessage, MDM_HOST_WAIT_MS, NativeMessageReader } from "./mdm-native-framing";
import { type MdmNativeMessage, stampMdmMessage } from "./mdm-payloads";

export type MdmNativeResult = MdmHostReply;

function hostProblem(error: unknown): { why: string; error: string } {
  const text = error instanceof Error ? error.message : String(error);
  if (/ENOENT|not found|no such file/i.test(text)) return { why: "not-installed", error: text };
  if (/ETIMEDOUT|timeout|no answer/i.test(text)) return { why: "not-running", error: text };
  if (/EACCES|forbidden|permission/i.test(text)) return { why: "forbidden", error: text };
  return { why: "host-failed", error: text };
}

function decodeHostReply(value: unknown): MdmHostReply {
  if (!isDynamicRecord(value)) return { ok: false, why: "host-failed", error: "Invalid host reply." };
  return {
    ok: value.ok === true,
    ...(isString(value.why) ? { why: value.why } : {}),
    ...(isString(value.error) ? { error: value.error } : {}),
    ...(isString(value.version) ? { version: value.version } : {}),
    ...(typeof value.videoLookup === "boolean" ? { videoLookup: value.videoLookup } : {}),
  };
}

export type MdmSpawnHost = (
  command: string,
  args: readonly string[],
  options: { stdio: ["pipe", "pipe", "pipe"]; windowsHide: boolean },
) => {
  stdin: { write: (data: Buffer, callback?: (error?: Error | null) => void) => unknown; end: () => void } | null;
  stdout: { on: (event: "data", listener: (chunk: Buffer) => void) => unknown } | null;
  on: (event: "error" | "close", listener: (...args: unknown[]) => void) => unknown;
  kill: () => void;
};

export async function sendMdmNativeMessage(input: {
  hostPath: string;
  message: MdmNativeMessage;
  userAgent: string;
  waitMs?: number;
  spawnHost?: MdmSpawnHost;
}): Promise<MdmNativeResult> {
  const waitMs = input.waitMs ?? MDM_HOST_WAIT_MS;
  const stamped = stampMdmMessage(input.message, input.userAgent);
  const spawnHost: MdmSpawnHost = input.spawnHost ?? ((command, args, options) => spawn(command, [...args], options));

  try {
    const child = spawnHost(input.hostPath, ["chrome-extension://openbot/"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const reader = new NativeMessageReader();
    let settled = false;

    const result = await new Promise<MdmNativeResult>((resolve) => {
      const finish = (reply: MdmNativeResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          child.kill();
        } catch {}
        resolve(reply);
      };

      const timer = setTimeout(() => {
        finish({ ok: false, why: "not-running", error: "No answer from Mister Download Manager host." });
      }, waitMs);

      child.on("error", (error) => {
        const problem = hostProblem(error);
        finish({ ok: false, why: problem.why, error: problem.error });
      });

      child.stdout?.on("data", (chunk: Buffer) => {
        try {
          const messages = reader.push(chunk);
          const first = messages[0];
          if (first !== undefined) finish(decodeHostReply(first));
        } catch (error) {
          const problem = hostProblem(error);
          finish({ ok: false, why: problem.why, error: problem.error });
        }
      });

      child.on("close", () => {
        if (!settled) finish({ ok: false, why: "not-running", error: "Mister Download Manager host closed." });
      });

      try {
        child.stdin?.write(encodeNativeMessage(stamped), (error) => {
          if (error) {
            const problem = hostProblem(error);
            finish({ ok: false, why: problem.why, error: problem.error });
          } else {
            child.stdin?.end();
          }
        });
      } catch (error) {
        const problem = hostProblem(error);
        finish({ ok: false, why: problem.why, error: problem.error });
      }
    });

    return result;
  } catch (error) {
    const problem = hostProblem(error);
    return { ok: false, why: problem.why, error: problem.error };
  }
}
