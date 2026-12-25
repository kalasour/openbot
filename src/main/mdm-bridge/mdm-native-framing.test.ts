// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  decodeNativeMessageBody,
  decodeNativeMessageLength,
  encodeNativeMessage,
  NativeMessageReader,
} from "./mdm-native-framing";

describe("mdm native framing", () => {
  it("encodes a 4-byte little-endian length before the UTF-8 JSON body", () => {
    const encoded = encodeNativeMessage({ rules: true });
    expect(encoded.readUInt32LE(0)).toBe(encoded.byteLength - 4);
    expect(JSON.parse(encoded.subarray(4).toString("utf8"))).toEqual({ rules: true });
  });

  it("decodes the length header and body", () => {
    const encoded = encodeNativeMessage({ ok: true, version: "0.6.1" });
    expect(decodeNativeMessageLength(encoded.subarray(0, 4))).toBe(encoded.byteLength - 4);
    expect(decodeNativeMessageBody(encoded.subarray(4))).toEqual({ ok: true, version: "0.6.1" });
  });

  it("reads framed messages across chunk boundaries", () => {
    const encoded = encodeNativeMessage({ video: true });
    const reader = new NativeMessageReader();
    expect(reader.push(encoded.subarray(0, 2))).toEqual([]);
    expect(reader.push(encoded.subarray(2, 6))).toEqual([]);
    expect(reader.push(encoded.subarray(6))).toEqual([{ video: true }]);
  });
});
