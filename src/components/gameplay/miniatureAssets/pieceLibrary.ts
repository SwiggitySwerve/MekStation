/**
 * Closed little-endian binary format (MKPL) for per-body prepared weapon-mount
 * piece libraries. One owner for both the offline encoder and runtime decoder.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { z } from 'zod';

import type { IMiniatureSurface, MiniatureLevel } from './format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../tabletop/mechKitParts';

/** ASCII 'M','K','P','L' read as little-endian u32. */
export const PIECE_LIBRARY_MAGIC = 0x4c504b4d;
export const PIECE_LIBRARY_VERSION = 1;

export interface IPieceSurfaceEntry {
  readonly group: G;
  readonly material: M;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly indexWidth: 2 | 4;
  /** Offset from the start of the binary block; multiple of 4. */
  readonly byteOffset: number;
}

export interface IPieceEntry {
  readonly key: string;
  readonly surfaces: readonly IPieceSurfaceEntry[];
}

export interface IPieceLibraryHeader {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  /** Merged body bucket order, as `${group}/${material}` keys. */
  readonly bodyOrder: readonly string[];
  readonly pieces: readonly IPieceEntry[];
}

export interface IPieceLibrary {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  readonly bodyOrder: readonly string[];
  /** Decoded surfaces per piece key, with indices widened to Uint32. */
  readonly pieces: ReadonlyMap<string, readonly IMiniatureSurface[]>;
}

const VALID_GROUPS: ReadonlySet<string> = new Set(Object.values(G));
const VALID_MATERIALS: ReadonlySet<string> = new Set(Object.values(M));

/** Materials forbidden in weapon-mount piece surfaces: `Helmet` (head/cockpit
 * shell) at both levels, and `Glint` at `board` level (`guns.ts:118-121`
 * legitimately sculpts weapon-optic specular highlights with `Glint` at
 * `studio` detail). */
export function isForbiddenPieceMaterial(
  material: M,
  level: MiniatureLevel,
): boolean {
  return material === M.Helmet || (material === M.Glint && level === 'board');
}

const surfaceEntrySchema = z.strictObject({
  group: z.enum(G),
  material: z.enum(M),
  vertexCount: z.int().nonnegative(),
  indexCount: z.int().nonnegative(),
  indexWidth: z.union([z.literal(2), z.literal(4)]),
  byteOffset: z.int().nonnegative(),
});

const headerSchema = z.strictObject({
  bodyId: z.string().min(1),
  level: z.enum(['board', 'studio']),
  bodyOrder: z.array(z.string()),
  pieces: z.array(
    z.strictObject({
      key: z.string().min(1),
      surfaces: z.array(surfaceEntrySchema),
    }),
  ),
});

function validateBodyOrder(bodyOrder: readonly string[]): void {
  const seen = new Set<string>();
  for (const entry of bodyOrder) {
    const parts = entry.split('/');
    if (
      parts.length !== 2 ||
      !VALID_GROUPS.has(parts[0]) ||
      !VALID_MATERIALS.has(parts[1]) ||
      seen.has(entry)
    ) {
      throw Error('Invalid piece library bodyOrder entry: ' + entry);
    }
    seen.add(entry);
  }
}

export function encodePieceLibrary(input: {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  readonly bodyOrder: readonly string[];
  readonly pieces: readonly {
    readonly key: string;
    readonly surfaces: readonly IMiniatureSurface[];
  }[];
}): Uint8Array {
  if (!input.bodyId) throw Error('Missing piece library bodyId');
  if (input.level !== 'board' && input.level !== 'studio')
    throw Error('Invalid piece library level');
  validateBodyOrder(input.bodyOrder);

  const pieceEntries: IPieceEntry[] = [];
  const seenKeys = new Set<string>();
  const flatSurfaces: {
    readonly surface: IMiniatureSurface;
    readonly vertexCount: number;
    readonly indexWidth: 2 | 4;
    readonly byteOffset: number;
  }[] = [];
  let binarySize = 0;

  for (const piece of input.pieces) {
    if (!piece.key) throw Error('Empty piece library key');
    if (seenKeys.has(piece.key))
      throw Error('Duplicate piece library key: ' + piece.key);
    seenKeys.add(piece.key);

    const surfaceEntries: IPieceSurfaceEntry[] = [];
    for (const surface of piece.surfaces) {
      if (!VALID_GROUPS.has(surface.group))
        throw Error('Unknown piece library group: ' + String(surface.group));
      if (!VALID_MATERIALS.has(surface.material))
        throw Error(
          'Unknown piece library material: ' + String(surface.material),
        );
      if (isForbiddenPieceMaterial(surface.material, input.level))
        throw Error(
          `Piece library forbids ${surface.material} material at ${input.level} level`,
        );
      if (
        surface.positions.length !== surface.normals.length ||
        surface.positions.length % 3 !== 0 ||
        surface.indices.length % 3 !== 0
      ) {
        throw Error('Incomplete piece library triangles');
      }
      const vertexCount = surface.positions.length / 3;
      const indexCount = surface.indices.length;
      for (let i = 0; i < indexCount; i++) {
        const idx = surface.indices[i];
        if (idx < 0 || idx >= vertexCount)
          throw Error('Piece library index out of bounds');
      }
      const indexWidth: 2 | 4 = vertexCount <= 65535 ? 2 : 4;
      const byteOffset = binarySize;
      const unpadded = vertexCount * 24 + indexCount * indexWidth;
      const padded = Math.ceil(unpadded / 4) * 4;
      binarySize += padded;
      surfaceEntries.push({
        group: surface.group,
        material: surface.material,
        vertexCount,
        indexCount,
        indexWidth,
        byteOffset,
      });
      flatSurfaces.push({ surface, vertexCount, indexWidth, byteOffset });
    }
    pieceEntries.push({ key: piece.key, surfaces: surfaceEntries });
  }

  const header: IPieceLibraryHeader = {
    bodyId: input.bodyId,
    level: input.level,
    bodyOrder: [...input.bodyOrder],
    pieces: pieceEntries,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(header));
  const jsonByteLength = Math.ceil(jsonBytes.length / 4) * 4;
  const binaryStart = 12 + jsonByteLength;
  const out = new Uint8Array(binaryStart + binarySize);
  const view = new DataView(out.buffer);
  view.setUint32(0, PIECE_LIBRARY_MAGIC, true);
  view.setUint32(4, PIECE_LIBRARY_VERSION, true);
  view.setUint32(8, jsonByteLength, true);
  out.fill(0x20, 12, binaryStart);
  out.set(jsonBytes, 12);

  for (const item of flatSurfaces) {
    let cursor = binaryStart + item.byteOffset;
    const { positions, normals, indices } = item.surface;
    for (let i = 0; i < positions.length; i++) {
      view.setFloat32(cursor, positions[i], true);
      cursor += 4;
    }
    for (let i = 0; i < normals.length; i++) {
      view.setFloat32(cursor, normals[i], true);
      cursor += 4;
    }
    if (item.indexWidth === 2) {
      for (let i = 0; i < indices.length; i++) {
        view.setUint16(cursor, indices[i], true);
        cursor += 2;
      }
    } else {
      for (let i = 0; i < indices.length; i++) {
        view.setUint32(cursor, indices[i], true);
        cursor += 4;
      }
    }
  }

  return out;
}

export function decodePieceLibrary(
  bytes: ArrayBuffer | Uint8Array,
  expected: { readonly bodyId: string; readonly level: MiniatureLevel },
): IPieceLibrary {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (raw.byteLength < 12) throw Error('Truncated piece library header');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== PIECE_LIBRARY_MAGIC) throw Error('Invalid piece library magic');
  const version = view.getUint32(4, true);
  if (version !== PIECE_LIBRARY_VERSION)
    throw Error('Unsupported piece library version');
  const jsonByteLength = view.getUint32(8, true);
  const binaryStart = 12 + jsonByteLength;
  if (
    jsonByteLength === 0 ||
    jsonByteLength % 4 !== 0 ||
    binaryStart > raw.byteLength
  ) {
    throw Error('Invalid piece library header length');
  }
  const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(
    raw.subarray(12, binaryStart),
  );
  const header = headerSchema.parse(JSON.parse(jsonText));
  if (header.bodyId !== expected.bodyId)
    throw Error('Mismatched piece library bodyId');
  if (header.level !== expected.level)
    throw Error('Mismatched piece library level');
  validateBodyOrder(header.bodyOrder);

  const pieces = new Map<string, readonly IMiniatureSurface[]>();
  for (const piece of header.pieces) {
    if (pieces.has(piece.key))
      throw Error('Duplicate piece library key: ' + piece.key);
    const decodedSurfaces: IMiniatureSurface[] = [];
    for (const entry of piece.surfaces) {
      if (isForbiddenPieceMaterial(entry.material, header.level))
        throw Error(
          `Piece library forbids ${entry.material} material at ${header.level} level`,
        );
      if (entry.indexCount % 3 !== 0)
        throw Error('Incomplete piece library triangles');
      if (entry.byteOffset % 4 !== 0)
        throw Error('Misaligned piece library byteOffset');
      const posBytes = entry.vertexCount * 12;
      const normBytes = entry.vertexCount * 12;
      const idxBytes = entry.indexCount * entry.indexWidth;
      const surfaceStart = binaryStart + entry.byteOffset;
      const surfaceEnd = surfaceStart + posBytes + normBytes + idxBytes;
      if (surfaceEnd > raw.byteLength)
        throw Error('Piece library surface range past end');

      const positions = new Float32Array(entry.vertexCount * 3);
      const normals = new Float32Array(entry.vertexCount * 3);
      const indices = new Uint32Array(entry.indexCount);
      let cursor = surfaceStart;
      for (let i = 0; i < positions.length; i++) {
        positions[i] = view.getFloat32(cursor, true);
        cursor += 4;
      }
      for (let i = 0; i < normals.length; i++) {
        normals[i] = view.getFloat32(cursor, true);
        cursor += 4;
      }
      if (entry.indexWidth === 2) {
        for (let i = 0; i < indices.length; i++) {
          const idx = view.getUint16(cursor, true);
          if (idx >= entry.vertexCount)
            throw Error('Piece library index out of bounds');
          indices[i] = idx;
          cursor += 2;
        }
      } else {
        for (let i = 0; i < indices.length; i++) {
          const idx = view.getUint32(cursor, true);
          if (idx >= entry.vertexCount)
            throw Error('Piece library index out of bounds');
          indices[i] = idx;
          cursor += 4;
        }
      }

      decodedSurfaces.push({
        group: entry.group,
        material: entry.material,
        positions,
        normals,
        indices,
      });
    }
    pieces.set(piece.key, decodedSurfaces);
  }

  return {
    bodyId: header.bodyId,
    level: header.level,
    bodyOrder: header.bodyOrder,
    pieces,
  };
}
