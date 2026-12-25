import { type DynamicRecord, isDynamicRecord } from "@openbot/contracts/runtime-values";

export const MDM_HOST_WAIT_MS = 30_000;
export const MDM_MAX_MESSAGE_BYTES = 1_048_576;

export function encodeNativeMessage(value: DynamicRecord): Buffer {
  const body = Buffer.from(JSON.stringify(value), "utf8");
  if (body.byteLength > MDM_MAX_MESSAGE_BYTES) {
    throw new Error(`Native message too large: ${body.byteLength}`);
  }
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32LE(body.byteLength, 0);
  return Buffer.concat([header, body]);
}

export function decodeNativeMessageLength(header: Buffer): number {
  if (header.byteLength < 4) throw new Error("Native message header too short.");
  return header.readUInt32LE(0);
}

export function decodeNativeMessageBody(body: Buffer): DynamicRecord {
  const parsed = JSON.parse(body.toString("utf8"));
  if (!isDynamicRecord(parsed)) throw new Error("Invalid native message body.");
  return parsed;
}

export class NativeMessageReader {
  #buffer = Buffer.alloc(0);
  #expected: number | null = null;

  push(chunk: Buffer): DynamicRecord[] {
    this.#buffer = Buffer.concat([this.#buffer, chunk]);
    const messages: DynamicRecord[] = [];
    while (true) {
      if (this.#expected === null) {
        if (this.#buffer.byteLength < 4) return messages;
        this.#expected = decodeNativeMessageLength(this.#buffer.subarray(0, 4));
        if (this.#expected > MDM_MAX_MESSAGE_BYTES) {
          const length = this.#expected;
          this.#expected = null;
          this.#buffer = Buffer.alloc(0);
          throw new Error(`Native message too large: ${length}`);
        }
        this.#buffer = this.#buffer.subarray(4);
      }
      if (this.#buffer.byteLength < this.#expected) return messages;
      const body = this.#buffer.subarray(0, this.#expected);
      this.#buffer = this.#buffer.subarray(this.#expected);
      this.#expected = null;
      messages.push(decodeNativeMessageBody(body));
    }
  }
}
