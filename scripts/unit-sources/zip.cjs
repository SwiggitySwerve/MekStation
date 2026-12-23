/**
 * Reads the members of a ZIP through its central directory, on node:zlib. No
 * ZIP64 sizes or offsets (4 GiB); ZIP64 member counts are read.
 */
'use strict';

const { crc32, inflateRawSync } = require('node:zlib');

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;

/**
 * List the central directory of a ZIP buffer. Returns { name, flags, mode,
 * size, read() }; read() inflates the member and throws unless its local
 * name, length and CRC match the directory.
 */
function readZip(archive) {
  let end = archive.length - 22;
  while (end >= 0 && archive.readUInt32LE(end) !== END) end -= 1;
  if (end < 0) throw new Error('Not a ZIP archive');
  let count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  if (count === 0xffff && archive.readUInt32LE(end - 20) === LOCATOR64) {
    const end64 = Number(archive.readBigUInt64LE(end - 12));
    count = Number(archive.readBigUInt64LE(end64 + 32));
  }
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (archive.readUInt32LE(at) !== CENTRAL)
      throw new Error('Corrupt ZIP central directory');
    const flags = archive.readUInt16LE(at + 8);
    const method = archive.readUInt16LE(at + 10);
    const crc = archive.readUInt32LE(at + 16);
    const packed = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const length = archive.readUInt16LE(at + 28);
    const local = archive.readUInt32LE(at + 42);
    const mode = archive.readUInt32LE(at + 38) >>> 16;
    const raw = archive.subarray(at + 46, at + 46 + length);
    const name = raw.toString('utf8');
    entries.push({
      name,
      flags,
      mode,
      size,
      read() {
        if (archive.readUInt32LE(local) !== LOCAL)
          throw new Error(`Corrupt ZIP member: ${name}`);
        const nameLength = archive.readUInt16LE(local + 26);
        const start =
          local + 30 + nameLength + archive.readUInt16LE(local + 28);
        if (!archive.subarray(local + 30, local + 30 + nameLength).equals(raw))
          throw new Error(`ZIP member name mismatch: ${name}`);
        const body = archive.subarray(start, start + packed);
        if (method !== 0 && method !== 8)
          throw new Error(`Unsupported ZIP compression: ${name}`);
        const data =
          method === 0
            ? body
            : inflateRawSync(body, {
                maxOutputLength: Math.max(size, 1),
              });
        if (data.length !== size || crc32(data) !== crc)
          throw new Error(`Corrupt ZIP member: ${name}`);
        return data;
      },
    });
    at +=
      46 +
      length +
      archive.readUInt16LE(at + 30) +
      archive.readUInt16LE(at + 32);
  }
  return entries;
}

module.exports = { readZip };
