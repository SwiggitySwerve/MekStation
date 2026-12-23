/**
 * The ZIP subset CI needs, on node:zlib: write deflated file and symlink
 * members, and read members back through the central directory. No ZIP64
 * sizes or offsets (4 GiB); ZIP64 member counts are written and read.
 */
'use strict';

const fs = require('node:fs');
const { crc32, deflateRawSync, inflateRawSync } = require('node:zlib');

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const LOCATOR64 = 0x07064b50;

/** Fixed-width little-endian record: [width in bytes, value] pairs. */
function record(fields) {
  const out = Buffer.alloc(fields.reduce((sum, [width]) => sum + width, 0));
  let at = 0;
  for (const [width, value] of fields) {
    if (width === 8) out.writeBigUInt64LE(BigInt(value), at);
    else out.writeUIntLE(value, at, width);
    at += width;
  }
  return out;
}

/**
 * Write members to a new ZIP at file. Each member is { name, data, mode,
 * mtime }, where mode is the Unix st_mode stored for the member.
 */
function writeZip(file, members) {
  const output = fs.openSync(file, 'w');
  const central = [];
  let offset = 0;
  let count = 0;
  const put = (buffer) => {
    fs.writeFileSync(output, buffer);
    offset += buffer.length;
  };
  try {
    for (const { name, data, mode, mtime } of members) {
      const encoded = Buffer.from(name);
      const packed = deflateRawSync(data, { level: 6 });
      const year = Math.min(Math.max(mtime.getFullYear(), 1980), 2107);
      const common = [
        [2, 20],
        [2, encoded.length === name.length ? 0 : 0x800],
        [2, 8],
        [
          2,
          (mtime.getHours() << 11) |
            (mtime.getMinutes() << 5) |
            (mtime.getSeconds() >> 1),
        ],
        [
          2,
          ((year - 1980) << 9) |
            ((mtime.getMonth() + 1) << 5) |
            mtime.getDate(),
        ],
        [4, crc32(data)],
        [4, packed.length],
        [4, data.length],
        [2, encoded.length],
        [2, 0],
      ];
      central.push(
        record([
          [4, CENTRAL],
          [2, (3 << 8) | 20],
          ...common,
          [2, 0],
          [2, 0],
          [2, 0],
          [4, (mode << 16) >>> 0],
          [4, offset],
        ]),
        encoded,
      );
      put(record([[4, LOCAL], ...common]));
      put(encoded);
      put(packed);
      count += 1;
    }
    const start = offset;
    for (const part of central) put(part);
    const size = offset - start;
    if (count > 0xffff) {
      const end64 = offset;
      put(
        record([
          [4, END64],
          [8, 44],
          [2, 45],
          [2, 45],
          [4, 0],
          [4, 0],
          [8, count],
          [8, count],
          [8, size],
          [8, start],
        ]),
      );
      put(
        record([
          [4, LOCATOR64],
          [4, 0],
          [8, end64],
          [4, 1],
        ]),
      );
    }
    const short = Math.min(count, 0xffff);
    put(
      record([
        [4, END],
        [2, 0],
        [2, 0],
        [2, short],
        [2, short],
        [4, size],
        [4, start],
        [2, 0],
      ]),
    );
  } finally {
    fs.closeSync(output);
  }
}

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

module.exports = { readZip, writeZip };
