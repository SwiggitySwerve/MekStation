/**
 * The members of a ZIP archive: stored and deflated members only. ZIP64,
 * encryption and other methods are errors. The pinned source has no archive.
 */
import { crc32, inflateRawSync } from 'node:zlib';

export interface ZipMember {
  readonly name: string;
  /** Reads and checks the member's bytes. */
  read(): Buffer;
}

export function zipMembers(archive: Buffer): ZipMember[] {
  // The end record is 22 bytes plus a comment of at most 65,535.
  const end = archive.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  if (end < 0 || archive.length - end > 22 + 0xffff)
    throw new Error('File is not a zip file');
  const count = archive.readUInt16LE(end + 10);
  let offset = archive.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff)
    throw new Error('ZIP64 is not supported');
  const members: ZipMember[] = [];
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(offset) !== 0x02014b50)
      throw new Error('Bad central directory');
    const flags = archive.readUInt16LE(offset + 8);
    const method = archive.readUInt16LE(offset + 10);
    const checksum = archive.readUInt32LE(offset + 16);
    const packed = archive.readUInt32LE(offset + 20);
    const size = archive.readUInt32LE(offset + 24);
    const nameLength = archive.readUInt16LE(offset + 28);
    const local = archive.readUInt32LE(offset + 42);
    const name = archive.toString(
      flags & 0x800 ? 'utf8' : 'latin1',
      offset + 46,
      offset + 46 + nameLength,
    );
    offset +=
      46 +
      nameLength +
      archive.readUInt16LE(offset + 30) +
      archive.readUInt16LE(offset + 32);
    members.push({
      name,
      read() {
        if (flags & 1) throw new Error(`Encrypted member ${name}`);
        if (archive.readUInt32LE(local) !== 0x04034b50)
          throw new Error(`Bad local header of ${name}`);
        const start =
          local +
          30 +
          archive.readUInt16LE(local + 26) +
          archive.readUInt16LE(local + 28);
        const data = archive.subarray(start, start + packed);
        if (method !== 0 && method !== 8)
          throw new Error(`Unsupported compression method ${method}`);
        const content = method === 8 ? inflateRawSync(data) : data;
        if (content.length !== size || crc32(content) !== checksum)
          throw new Error(`Bad CRC-32 for file ${name}`);
        return content;
      },
    });
  }
  return members;
}
