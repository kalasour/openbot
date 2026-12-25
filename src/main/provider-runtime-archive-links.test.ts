import { mkdtemp, readlink, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractZipTree,
  isSafeLinkTarget,
  linkTargetStaysInRoot,
  rejectNonRegularFiles,
} from "./provider-runtime-archive";

const ZIP_UNIX_REGULAR_FILE = 0o100000;
const ZIP_UNIX_SYMLINK = 0o120000;
const ZIP_UNIX_FIFO = 0o010000;

describe("provider runtime archive links", () => {
  const directories: string[] = [];

  afterEach(async () => {
    await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  });

  it("keeps safe relative framework-style symlink targets", () => {
    expect(isSafeLinkTarget("A")).toBe(true);
    expect(isSafeLinkTarget("Versions/Current/Resources")).toBe(true);
    expect(linkTargetStaysInRoot("/tmp/root", "/tmp/root/app/Versions/Current", "A")).toBe(true);
  });

  it("rejects absolute and escaping symlink targets", () => {
    expect(isSafeLinkTarget("/tmp/evil")).toBe(false);
    expect(isSafeLinkTarget("../../../etc/passwd")).toBe(false);
    expect(linkTargetStaysInRoot("/tmp/root", "/tmp/root/app/link", "/tmp/evil")).toBe(false);
    expect(linkTargetStaysInRoot("/tmp/root", "/tmp/root/app/link", "../../../etc/passwd")).toBe(false);
  });

  it("extracts and preserves safe internal relative symlinks", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-zip-links-"));
    directories.push(directory);
    const archive = join(directory, "safe.zip");
    const destination = join(directory, "out");
    await writeFile(
      archive,
      buildUnixZip([
        { name: "chrome-mac-arm64/", mode: 0o040755 },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/Versions/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/Versions/A/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/Versions/A/marker",
          data: "ok",
          mode: ZIP_UNIX_REGULAR_FILE | 0o644,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/Versions/Current",
          data: "A",
          mode: ZIP_UNIX_SYMLINK | 0o755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/",
          mode: 0o040755,
        },
        {
          name: "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
          data: "#!/bin/sh\necho chromium\n",
          mode: ZIP_UNIX_REGULAR_FILE | 0o755,
        },
      ]),
    );

    await Effect.runPromise(
      extractZipTree(archive, destination, "chrome-mac-arm64", "invalid archive", { links: true }),
    );
    await Effect.runPromise(rejectNonRegularFiles(destination, { links: true }));

    const linkPath = join(
      destination,
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/Frameworks/Google Chrome for Testing Framework.framework/Versions/Current",
    );
    expect(await readlink(linkPath)).toBe("A");
    const executable = join(
      destination,
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    );
    const mode = (await stat(executable)).mode & 0o777;
    expect(mode & 0o100).not.toBe(0);
  });

  it("rejects symlink targets that escape the extraction root", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-zip-escape-"));
    directories.push(directory);
    const archive = join(directory, "escape.zip");
    const destination = join(directory, "out");
    await writeFile(
      archive,
      buildUnixZip([
        { name: "chrome-mac-arm64/", mode: 0o040755 },
        {
          name: "chrome-mac-arm64/escape",
          data: "../../../etc/passwd",
          mode: ZIP_UNIX_SYMLINK | 0o755,
        },
      ]),
    );

    await expectArchiveSpecialFile(
      extractZipTree(archive, destination, "chrome-mac-arm64", "invalid archive", { links: true }),
    );
  });

  it("rejects absolute symlink targets", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-zip-abs-"));
    directories.push(directory);
    const archive = join(directory, "abs.zip");
    const destination = join(directory, "out");
    await writeFile(
      archive,
      buildUnixZip([
        { name: "chrome-mac-arm64/", mode: 0o040755 },
        {
          name: "chrome-mac-arm64/evil",
          data: "/tmp/evil",
          mode: ZIP_UNIX_SYMLINK | 0o755,
        },
      ]),
    );

    await expectArchiveSpecialFile(
      extractZipTree(archive, destination, "chrome-mac-arm64", "invalid archive", { links: true }),
    );
  });

  it("rejects fifo and other special files even when links are allowed", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-zip-fifo-"));
    directories.push(directory);
    const archive = join(directory, "fifo.zip");
    const destination = join(directory, "out");
    await writeFile(
      archive,
      buildUnixZip([
        { name: "chrome-mac-arm64/", mode: 0o040755 },
        {
          name: "chrome-mac-arm64/pipe",
          data: "",
          mode: ZIP_UNIX_FIFO | 0o644,
        },
      ]),
    );

    await expectArchiveSpecialFile(
      extractZipTree(archive, destination, "chrome-mac-arm64", "invalid archive", { links: true }),
    );
  });

  it("rejects symlinks when links are not enabled", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbot-zip-nolink-"));
    directories.push(directory);
    const archive = join(directory, "nolink.zip");
    const destination = join(directory, "out");
    await writeFile(
      archive,
      buildUnixZip([
        { name: "chrome-mac-arm64/", mode: 0o040755 },
        {
          name: "chrome-mac-arm64/Current",
          data: "A",
          mode: ZIP_UNIX_SYMLINK | 0o755,
        },
      ]),
    );

    await expectArchiveSpecialFile(extractZipTree(archive, destination, "chrome-mac-arm64", "invalid archive"));
  });
});

async function expectArchiveSpecialFile(effect: Effect.Effect<void, unknown>): Promise<void> {
  let caught: unknown;
  try {
    await Effect.runPromise(effect);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeTruthy();
  expect(failureMessage(caught)).toMatch(/link or special file/i);
}

function failureMessage(value: unknown): string {
  if (!hasErrorCause(value)) return String(value);
  return value.cause.message;
}

function hasErrorCause(value: unknown): value is { cause: Error } {
  return !!value && typeof value === "object" && "cause" in value && value.cause instanceof Error;
}

function buildUnixZip(
  entries: Array<{
    name: string;
    data?: string;
    mode: number;
  }>,
): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data ?? "", "utf8");
    const folder = entry.name.endsWith("/");
    const crc = folder ? 0 : crc32(data) >>> 0;
    const local = Buffer.alloc(30 + name.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    data.copy(local, 30 + name.length);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((entry.mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);

    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const localBlob = Buffer.concat(locals);
  const centralBlob = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBlob.length, 12);
  end.writeUInt32LE(localBlob.length, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([localBlob, centralBlob, end]);
}
