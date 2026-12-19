/**
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import {
  decodePieceLibrary,
  encodePieceLibrary,
  PIECE_LIBRARY_MAGIC,
  PIECE_LIBRARY_VERSION,
} from '../pieceLibrary';

function makeSurface(group: G, material: M, offset = 0): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array([offset, 0, 0, offset + 1, 0, 0, offset, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

function patchHeaderJson(
  encoded: Uint8Array,
  mutate: (header: Record<string, unknown>) => void,
): Uint8Array {
  const view = new DataView(
    encoded.buffer,
    encoded.byteOffset,
    encoded.byteLength,
  );
  const jsonLen = view.getUint32(8, true);
  const rawJson = new TextDecoder().decode(encoded.subarray(12, 12 + jsonLen));
  const header = JSON.parse(rawJson) as Record<string, unknown>;
  mutate(header);
  const newText = new TextEncoder().encode(JSON.stringify(header));
  const paddedLen = Math.ceil(newText.length / 4) * 4;
  const bin = encoded.subarray(12 + jsonLen);
  const out = new Uint8Array(12 + paddedLen + bin.length);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, PIECE_LIBRARY_MAGIC, true);
  outView.setUint32(4, PIECE_LIBRARY_VERSION, true);
  outView.setUint32(8, paddedLen, true);
  out.fill(0x20, 12, 12 + paddedLen);
  out.set(newText, 12);
  out.set(bin, 12 + paddedLen);
  return out;
}

describe('MKPL piece library codec', () => {
  const baseInput = {
    bodyId: 'panther-bare',
    level: 'board' as const,
    bodyOrder: ['lower/frame', 'upper/armor', 'upper/glint'],
    pieces: [
      {
        key: 'right-arm|ppc@1',
        surfaces: [
          makeSurface(G.Upper, M.Weapon, 0.25),
          makeSurface(G.Upper, M.Frame, 0.5),
        ],
      },
      {
        key: 'center-torso#bracket@2',
        surfaces: [makeSurface(G.Lower, M.Trim, -0.25)],
      },
    ],
  };

  it('round-trips little-endian MKPL bytes with u16 indices widened to Uint32 and handles unaligned Uint8Array views', () => {
    const encoded = encodePieceLibrary(baseInput);
    const view = new DataView(
      encoded.buffer,
      encoded.byteOffset,
      encoded.byteLength,
    );
    expect(view.getUint32(0, true)).toBe(PIECE_LIBRARY_MAGIC);
    expect(view.getUint32(4, true)).toBe(PIECE_LIBRARY_VERSION);
    const jsonLen = view.getUint32(8, true);
    expect(jsonLen % 4).toBe(0);
    const header = JSON.parse(
      new TextDecoder().decode(encoded.subarray(12, 12 + jsonLen)),
    );
    expect(header.pieces[0].surfaces[0].indexWidth).toBe(2);
    expect(header.pieces[0].surfaces[0].byteOffset % 4).toBe(0);
    expect(header.pieces[0].surfaces[1].byteOffset % 4).toBe(0);

    // Decode from ArrayBuffer
    const decoded = decodePieceLibrary(encoded.slice().buffer, {
      bodyId: 'panther-bare',
      level: 'board',
    });
    expect(decoded.bodyId).toBe('panther-bare');
    expect(decoded.level).toBe('board');
    expect(decoded.bodyOrder).toEqual(baseInput.bodyOrder);
    expect(decoded.pieces.size).toBe(2);
    const ppc = decoded.pieces.get('right-arm|ppc@1')!;
    expect(ppc).toHaveLength(2);
    expect(ppc[0].indices).toBeInstanceOf(Uint32Array);
    expect(Array.from(ppc[0].positions)).toEqual(
      Array.from(baseInput.pieces[0].surfaces[0].positions),
    );
    expect(Array.from(ppc[0].normals)).toEqual(
      Array.from(baseInput.pieces[0].surfaces[0].normals),
    );
    expect(Array.from(ppc[0].indices)).toEqual([0, 1, 2]);

    // Decode from an unaligned Uint8Array slice (byteOffset = 3)
    const padded = new Uint8Array(encoded.byteLength + 7);
    padded.set(encoded, 3);
    const sliced = padded.subarray(3, 3 + encoded.byteLength);
    const decodedSlice = decodePieceLibrary(sliced, {
      bodyId: 'panther-bare',
      level: 'board',
    });
    expect(
      Array.from(decodedSlice.pieces.get('right-arm|ppc@1')![0].positions),
    ).toEqual(Array.from(ppc[0].positions));
  });

  it('uses indexWidth 4 when vertexCount exceeds 65535 and decodes Uint32 indices accurately', () => {
    const vertexCount = 65536;
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i++) {
      positions[i * 3] = i * 0.0001;
      normals[i * 3 + 2] = 1;
    }
    const indices = new Uint32Array([0, 65534, 65535]);
    const encoded = encodePieceLibrary({
      bodyId: 'atlas-bare',
      level: 'studio',
      bodyOrder: ['upper/armor'],
      pieces: [
        {
          key: 'right-arm|ac20@1',
          surfaces: [
            {
              group: G.Upper,
              material: M.Weapon,
              positions,
              normals,
              indices,
            },
          ],
        },
      ],
    });
    const view = new DataView(
      encoded.buffer,
      encoded.byteOffset,
      encoded.byteLength,
    );
    const jsonLen = view.getUint32(8, true);
    const header = JSON.parse(
      new TextDecoder().decode(encoded.subarray(12, 12 + jsonLen)),
    );
    expect(header.pieces[0].surfaces[0].indexWidth).toBe(4);
    const decoded = decodePieceLibrary(encoded, {
      bodyId: 'atlas-bare',
      level: 'studio',
    });
    expect(
      Array.from(decoded.pieces.get('right-arm|ac20@1')![0].indices),
    ).toEqual([0, 65534, 65535]);
  });

  it('rejects bad magic, bad version, invalid JSON, misaligned jsonByteLength, and wrong bodyId/level', () => {
    const encoded = encodePieceLibrary(baseInput);

    const badMagic = Uint8Array.from(encoded);
    badMagic[0] ^= 0xff;
    expect(() =>
      decodePieceLibrary(badMagic, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow(/magic/i);

    const badVersion = Uint8Array.from(encoded);
    new DataView(badVersion.buffer).setUint32(4, 2, true);
    expect(() =>
      decodePieceLibrary(badVersion, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow(/version/i);

    const unalignedJson = Uint8Array.from(encoded);
    new DataView(unalignedJson.buffer).setUint32(8, 5, true);
    expect(() =>
      decodePieceLibrary(unalignedJson, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow();

    const badJson = Uint8Array.from(encoded);
    badJson[12] = 0x78; // 'x' instead of '{'
    expect(() =>
      decodePieceLibrary(badJson, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow();

    expect(() =>
      decodePieceLibrary(encoded, { bodyId: 'wasp-bare', level: 'board' }),
    ).toThrow(/body/i);

    expect(() =>
      decodePieceLibrary(encoded, { bodyId: 'panther-bare', level: 'studio' }),
    ).toThrow(/level/i);
  });

  it('rejects unknown group, unknown material, Glint material in pieces, invalid bodyOrder, and duplicate keys', () => {
    const encoded = encodePieceLibrary(baseInput);

    const badGroup = patchHeaderJson(encoded, (h) => {
      (h.pieces as { surfaces: { group: string }[] }[])[0].surfaces[0].group =
        'turret';
    });
    expect(() =>
      decodePieceLibrary(badGroup, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow();

    const badMaterial = patchHeaderJson(encoded, (h) => {
      (
        h.pieces as { surfaces: { material: string }[] }[]
      )[0].surfaces[0].material = 'chrome';
    });
    expect(() =>
      decodePieceLibrary(badMaterial, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow();

    const glintPiece = patchHeaderJson(encoded, (h) => {
      (
        h.pieces as { surfaces: { material: string }[] }[]
      )[0].surfaces[0].material = M.Glint;
    });
    expect(() =>
      decodePieceLibrary(glintPiece, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow(/glint/i);

    const helmetPiece = patchHeaderJson(encoded, (h) => {
      (
        h.pieces as { surfaces: { material: string }[] }[]
      )[0].surfaces[0].material = M.Helmet;
    });
    expect(() =>
      decodePieceLibrary(helmetPiece, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow(/helmet/i);

    const studioHelmet = encodePieceLibrary({
      ...baseInput,
      level: 'studio',
    });
    const patchedStudioHelmet = patchHeaderJson(studioHelmet, (h) => {
      (
        h.pieces as { surfaces: { material: string }[] }[]
      )[0].surfaces[0].material = M.Helmet;
    });
    expect(() =>
      decodePieceLibrary(patchedStudioHelmet, {
        bodyId: 'panther-bare',
        level: 'studio',
      }),
    ).toThrow(/helmet/i);

    expect(() =>
      encodePieceLibrary({
        ...baseInput,
        level: 'board',
        pieces: [
          {
            key: 'right-arm|glint@1',
            surfaces: [makeSurface(G.Upper, M.Glint, 1)],
          },
        ],
      }),
    ).toThrow(/glint/i);
    expect(() =>
      encodePieceLibrary({
        ...baseInput,
        level: 'studio',
        pieces: [
          {
            key: 'head|helmet@1',
            surfaces: [makeSurface(G.Upper, M.Helmet, 1)],
          },
        ],
      }),
    ).toThrow(/helmet/i);

    const badOrder = patchHeaderJson(encoded, (h) => {
      h.bodyOrder = ['lower/frame', 'middle/armor'];
    });
    expect(() =>
      decodePieceLibrary(badOrder, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow(/bodyOrder/i);

    const dupKey = patchHeaderJson(encoded, (h) => {
      const pieces = h.pieces as { key: string }[];
      pieces[1].key = pieces[0].key;
    });
    expect(() =>
      decodePieceLibrary(dupKey, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow(/duplicate/i);
  });

  it('permits Glint weapon-optic highlights at studio level while rejecting Helmet', () => {
    const studioEncoded = encodePieceLibrary({
      bodyId: 'panther-bare',
      level: 'studio',
      bodyOrder: ['lower/frame', 'upper/armor'],
      pieces: [
        {
          key: 'right-arm|ppc@1',
          surfaces: [
            makeSurface(G.Upper, M.Weapon, 0.25),
            makeSurface(G.Upper, M.Glint, 0.5),
          ],
        },
      ],
    });
    const decoded = decodePieceLibrary(studioEncoded, {
      bodyId: 'panther-bare',
      level: 'studio',
    });
    const surfaces = decoded.pieces.get('right-arm|ppc@1')!;
    expect(surfaces.map((s) => s.material)).toEqual([M.Weapon, M.Glint]);
  });

  it('rejects out-of-bounds index, misaligned byteOffset, and range past end', () => {
    const encoded = encodePieceLibrary(baseInput);

    // Corrupt index 2 of first surface to equal vertexCount (3)
    const view = new DataView(
      encoded.buffer,
      encoded.byteOffset,
      encoded.byteLength,
    );
    const jsonLen = view.getUint32(8, true);
    const binStart = 12 + jsonLen;
    const oob = Uint8Array.from(encoded);
    // First surface has 3 vertices: positions (36 bytes) + normals (36 bytes) = 72 bytes, then u16 indices
    new DataView(oob.buffer).setUint16(binStart + 72 + 4, 3, true);
    expect(() =>
      decodePieceLibrary(oob, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow(/index/i);

    const misaligned = patchHeaderJson(encoded, (h) => {
      (
        h.pieces as { surfaces: { byteOffset: number }[] }[]
      )[0].surfaces[0].byteOffset = 2;
    });
    expect(() =>
      decodePieceLibrary(misaligned, {
        bodyId: 'panther-bare',
        level: 'board',
      }),
    ).toThrow(/offset|align/i);

    const truncated = encoded.subarray(0, encoded.byteLength - 4);
    expect(() =>
      decodePieceLibrary(truncated, { bodyId: 'panther-bare', level: 'board' }),
    ).toThrow(/range|end|bounds/i);
  });
});
