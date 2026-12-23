import type { FileHandle } from 'fs/promises';

import { createReadStream, createWriteStream } from 'fs';
import * as fs from 'fs/promises';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { crc32, createDeflateRaw, createInflateRaw } from 'zlib';

/** The largest size and position a plain zip file can record. */
const ZIP_LIMIT = 0xffffffff;
const UTF8_NAMES = 0x0800;
const DEFLATE = 8;
const ZIP_VERSION = 20;

/** Writes a plain zip file, one compressed entry at a time. */
export class ZipFile {
  private readonly directory: Buffer[] = [];
  private position = 0;

  constructor(private readonly handle: FileHandle) {}

  addText(name: string, text: string): Promise<void> {
    return this.add(name, Readable.from([Buffer.from(text, 'utf8')]));
  }

  addFile(name: string, sourcePath: string): Promise<void> {
    return this.add(name, createReadStream(sourcePath));
  }

  /** Writes the table of contents. Nothing can be added afterwards. */
  async finish(): Promise<void> {
    const start = this.position;
    const table = Buffer.concat(this.directory);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.directory.length, 8);
    end.writeUInt16LE(this.directory.length, 10);
    end.writeUInt32LE(table.length, 12);
    end.writeUInt32LE(start, 16);
    await this.append(Buffer.concat([table, end]));
  }

  private async add(name: string, source: Readable): Promise<void> {
    const nameBytes = Buffer.from(name, 'utf8');
    const headerAt = this.position;
    // Sizes and checksum are known only after the data; rewritten below.
    await this.append(Buffer.concat([Buffer.alloc(30), nameBytes]));
    const dataAt = this.position;

    let checksum = 0;
    let size = 0;
    const measure = async function* (
      chunks: AsyncIterable<Buffer>,
    ): AsyncGenerator<Buffer> {
      for await (const chunk of chunks) {
        checksum = crc32(chunk, checksum);
        size += chunk.length;
        yield chunk;
      }
    };
    await pipeline(source, measure, createDeflateRaw(), async (chunks) => {
      for await (const chunk of chunks) await this.append(chunk as Buffer);
    });
    if (size > ZIP_LIMIT) throw new Error(`${name} is too large to export.`);

    // The fields the local header and the table of contents share.
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(ZIP_VERSION, 0);
    shared.writeUInt16LE(UTF8_NAMES, 2);
    shared.writeUInt16LE(DEFLATE, 4);
    shared.writeUInt32LE(dosTime(new Date()), 6);
    shared.writeUInt32LE(checksum, 10);
    shared.writeUInt32LE(this.position - dataAt, 14);
    shared.writeUInt32LE(size, 18);
    shared.writeUInt16LE(nameBytes.length, 22);

    const local = Buffer.alloc(4);
    local.writeUInt32LE(0x04034b50, 0);
    await this.handle.write(Buffer.concat([local, shared]), 0, 30, headerAt);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(ZIP_VERSION, 4);
    shared.copy(entry, 6);
    entry.writeUInt32LE(headerAt, 42);
    this.directory.push(Buffer.concat([entry, nameBytes]));
  }

  private async append(data: Buffer): Promise<void> {
    if (this.position + data.length > ZIP_LIMIT) {
      throw new Error('The export is larger than 4 GB.');
    }
    for (let written = 0; written < data.length; ) {
      const { bytesWritten } = await this.handle.write(
        data,
        written,
        data.length - written,
        this.position + written,
      );
      written += bytesWritten;
    }
    this.position += data.length;
  }
}

/** Local time and date in the packed form zip files use. */
function dosTime(now: Date): number {
  const time =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date =
    ((now.getFullYear() - 1980) << 9) |
    ((now.getMonth() + 1) << 5) |
    now.getDate();
  return ((date << 16) | time) >>> 0;
}

/** One file inside a zip, as its table of contents describes it. */
export interface IZipEntry {
  readonly name: string;
  /** Size once unpacked. */
  readonly size: number;
  readonly checksum: number;
  /** Where the packed bytes lie in the zip. */
  readonly dataAt: number;
  readonly packedSize: number;
}

export const DAMAGED_ZIP = 'The file is damaged or is not a MekStation export.';

/**
 * Reads the table of contents of a zip that `ZipFile` wrote. Anything else
 * about its layout (a comment, another packing method, entries that overlap
 * or point outside the file) is refused: the file is untrusted.
 */
export async function readZipEntries(file: string): Promise<IZipEntry[]> {
  const handle = await fs.open(file, 'r');
  try {
    const length = (await handle.stat()).size;
    const read = async (at: number, size: number): Promise<Buffer> => {
      if (at < 0 || at + size > length) throw new Error(DAMAGED_ZIP);
      const buffer = Buffer.alloc(size);
      const { bytesRead } = await handle.read(buffer, 0, size, at);
      if (bytesRead !== size) throw new Error(DAMAGED_ZIP);
      return buffer;
    };

    const end = await read(length - 22, 22);
    if (end.readUInt32LE(0) !== 0x06054b50) throw new Error(DAMAGED_ZIP);
    const count = end.readUInt16LE(10);
    const tableSize = end.readUInt32LE(12);
    const tableAt = end.readUInt32LE(16);
    if (tableAt + tableSize !== length - 22) throw new Error(DAMAGED_ZIP);
    const table = await read(tableAt, tableSize);

    const entries: IZipEntry[] = [];
    let at = 0;
    let used = 0;
    for (let i = 0; i < count; i += 1) {
      if (at + 46 > table.length || table.readUInt32LE(at) !== 0x02014b50) {
        throw new Error(DAMAGED_ZIP);
      }
      const nameLength = table.readUInt16LE(at + 28);
      const nameBytes = table.subarray(at + 46, at + 46 + nameLength);
      const name = nameBytes.toString('utf8');
      const packedSize = table.readUInt32LE(at + 20);
      const headerAt = table.readUInt32LE(at + 42);
      const header = await read(headerAt, 30);
      const dataAt =
        headerAt + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      // Entries follow each other, so no packed byte is unpacked twice.
      if (
        table.readUInt16LE(at + 10) !== DEFLATE ||
        header.readUInt32LE(0) !== 0x04034b50 ||
        !Buffer.from(name, 'utf8').equals(nameBytes) ||
        !(await read(headerAt + 30, header.readUInt16LE(26))).equals(
          nameBytes,
        ) ||
        headerAt < used ||
        dataAt + packedSize > tableAt
      ) {
        throw new Error(DAMAGED_ZIP);
      }
      used = dataAt + packedSize;
      entries.push({
        name,
        size: table.readUInt32LE(at + 24),
        checksum: table.readUInt32LE(at + 16),
        dataAt,
        packedSize,
      });
      at +=
        46 +
        nameLength +
        table.readUInt16LE(at + 30) +
        table.readUInt16LE(at + 32);
    }
    if (at !== table.length) throw new Error(DAMAGED_ZIP);
    return entries;
  } finally {
    await handle.close();
  }
}

/**
 * Unpacks one entry to a new file. It stops as soon as the data is larger
 * than the table of contents says, and refuses a size or checksum mismatch.
 */
export async function extractZipEntry(
  zip: string,
  entry: IZipEntry,
  target: string,
): Promise<void> {
  if (entry.packedSize === 0) throw new Error(DAMAGED_ZIP);
  let checksum = 0;
  let size = 0;
  try {
    await pipeline(
      createReadStream(zip, {
        start: entry.dataAt,
        end: entry.dataAt + entry.packedSize - 1,
      }),
      createInflateRaw(),
      async function* (chunks: AsyncIterable<Buffer>) {
        for await (const chunk of chunks) {
          size += chunk.length;
          if (size > entry.size) throw new Error(DAMAGED_ZIP);
          checksum = crc32(chunk, checksum);
          yield chunk;
        }
      },
      createWriteStream(target, { flags: 'wx', mode: 0o600 }),
    );
  } catch (error) {
    // zlib errors carry a code such as Z_DATA_ERROR.
    if ((error as NodeJS.ErrnoException).code?.startsWith('Z_')) {
      throw new Error(DAMAGED_ZIP);
    }
    throw error;
  }
  if (size !== entry.size || checksum !== entry.checksum) {
    throw new Error(DAMAGED_ZIP);
  }
}
