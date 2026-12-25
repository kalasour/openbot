// @vitest-environment node
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { type MdmSpawnHost, sendMdmNativeMessage } from "./mdm-native-client";
import { encodeNativeMessage } from "./mdm-native-framing";

class FakeChild extends EventEmitter {
  stdin = {
    write: (_data: Buffer, callback?: (error?: Error | null) => void) => {
      callback?.(null);
      return true;
    },
    end: () => undefined,
  };
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn();
}

describe("mdm native client", () => {
  it("returns the decoded host reply", async () => {
    const child = new FakeChild();
    const spawnHost: MdmSpawnHost = () => {
      queueMicrotask(() => {
        child.stdout.emit("data", encodeNativeMessage({ ok: true, version: "0.6.1" }));
      });
      return child;
    };
    const reply = await sendMdmNativeMessage({
      hostPath: "/bin/mdm-nmhost",
      message: { rules: true },
      userAgent: "OpenBot/1",
      spawnHost,
    });
    expect(reply).toEqual({ ok: true, version: "0.6.1" });
  });

  it("returns not-installed when the host binary cannot start", async () => {
    const child = new FakeChild();
    const spawnHost: MdmSpawnHost = () => {
      queueMicrotask(() => {
        child.emit("error", Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" }));
      });
      return child;
    };
    const reply = await sendMdmNativeMessage({
      hostPath: "/missing/mdm-nmhost",
      message: { rules: true },
      userAgent: "OpenBot/1",
      spawnHost,
    });
    expect(reply.ok).toBe(false);
    expect(reply.why).toBe("not-installed");
  });

  it("times out when the host sends no reply", async () => {
    const child = new FakeChild();
    const spawnHost: MdmSpawnHost = () => child;
    const reply = await sendMdmNativeMessage({
      hostPath: "/bin/mdm-nmhost",
      message: { rules: true },
      userAgent: "OpenBot/1",
      waitMs: 20,
      spawnHost,
    });
    expect(reply.ok).toBe(false);
    expect(reply.why).toBe("not-running");
  });
});
