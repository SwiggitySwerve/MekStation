import type { FileHandle } from 'fs/promises';

import { createReadStream } from 'fs';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { crc32, createDeflateRaw } from 'zlib';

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
