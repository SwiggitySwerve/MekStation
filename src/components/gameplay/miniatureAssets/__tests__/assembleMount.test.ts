/**
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import {
  assembleMount,
  assembleMountSurfaces,
  AssemblyCheck,
  MountAssemblyError,
} from '../assembleMount';
import {
  decodePieceLibrary,
  encodePieceLibrary,
  type IPieceLibrary,
} from '../pieceLibrary';
import { merge, surfaceDigest } from '../surfaces';

function tri(group: G, material: M, offset: number): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array([offset, 0, 0, offset + 1, 0, 0, offset, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}

describe('assembleMount and assembleMountSurfaces', () => {
  // Decoded body GLB arrives grouped lower-first, then upper.
  const bodySurfaces: readonly IMiniatureSurface[] = [
    tri(G.Lower, M.Frame, 0),
    tri(G.Upper, M.Armor, 2),
    tri(G.Upper, M.Glint, 4),
  ];
  // Original merged bucket order interleaved upper/armor before lower/frame.
  const bodyOrder = ['upper/armor', 'lower/frame', 'upper/glint'];
  const ppcSurface = tri(G.Upper, M.Weapon, 6);
  const bracketSurface = tri(G.Lower, M.Frame, 8);
  const srmSurface = tri(G.Upper, M.Weapon, 10);
  const libraryBytes = encodePieceLibrary({
    bodyId: 'panther-bare',
    level: 'board',
    bodyOrder,
    pieces: [
      { key: 'right-arm|ppc@1', surfaces: [ppcSurface] },
      { key: 'left-leg#bracket@1', surfaces: [bracketSurface] },
      { key: 'center-torso|srm4@1', surfaces: [srmSurface] },
    ],
  });
  const library = decodePieceLibrary(libraryBytes, {
    bodyId: 'panther-bare',
    level: 'board',
  });
  const expectedMerged = merge([
    bodySurfaces[1], // upper/armor
    bodySurfaces[0], // lower/frame
    bodySurfaces[2], // upper/glint
    ppcSurface,
    bracketSurface,
    srmSurface,
  ]);
  const expectedHash = surfaceDigest(expectedMerged);

  it('reorders body by bodyOrder, merges pieces in order, verifies surfaceDigest, stamps mountId, and never mutates inputs', () => {
    const bodyPosBefore = bodySurfaces.map(
      (s) => new Float32Array(s.positions),
    );
    const piecePosBefore = new Float32Array(
      library.pieces.get('right-arm|ppc@1')![0].positions,
    );

    const surfaces = assembleMountSurfaces({
      mountId: 'trial-panther-9r',
      level: 'board',
      body: bodySurfaces,
      library,
      pieces: ['right-arm|ppc@1', 'left-leg#bracket@1', 'center-torso|srm4@1'],
      surfaceHash: expectedHash,
    });
    expect(surfaces.map((s) => `${s.group}/${s.material}`)).toEqual([
      'upper/armor',
      'lower/frame',
      'upper/glint',
      'upper/weapon',
    ]);
    expect(surfaceDigest(surfaces)).toBe(expectedHash);

    const parts = assembleMount({
      mountId: 'trial-panther-9r',
      level: 'board',
      body: bodySurfaces,
      library,
      pieces: ['right-arm|ppc@1', 'left-leg#bracket@1', 'center-torso|srm4@1'],
      surfaceHash: expectedHash,
    });
    expect(parts.length).toBe(4);
    expect(parts.every((p) => p.assetId === 'trial-panther-9r')).toBe(true);

    // Cached body and library surfaces must remain unmutated.
    bodySurfaces.forEach((s, i) => {
      expect(Array.from(s.positions)).toEqual(Array.from(bodyPosBefore[i]));
    });
    expect(
      Array.from(library.pieces.get('right-arm|ppc@1')![0].positions),
    ).toEqual(Array.from(piecePosBefore));
  });

  function expectCheck(
    fn: () => unknown,
    check: AssemblyCheck,
    mountId = 'trial-panther-9r',
    level = 'board',
  ) {
    let caught: unknown;
    try {
      fn();
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MountAssemblyError);
    const err = caught as MountAssemblyError;
    expect(err.mountId).toBe(mountId);
    expect(err.level).toBe(level);
    expect(err.check).toBe(check);
    expect(err.message).toContain(mountId);
    expect(err.message).toContain(level);
    expect(err.message).toContain(check);
  }

  it('rejects level mismatch with AssemblyCheck.LEVEL', () => {
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'studio',
          body: bodySurfaces,
          library,
          pieces: ['right-arm|ppc@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.LEVEL,
      'trial-panther-9r',
      'studio',
    );
  });

  it('rejects non-permutation bodyOrder with AssemblyCheck.BODY_ORDER', () => {
    const badOrderLib: IPieceLibrary = {
      ...library,
      bodyOrder: ['upper/armor', 'lower/frame'], // missing upper/glint
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library: badOrderLib,
          pieces: ['right-arm|ppc@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.BODY_ORDER,
    );
  });

  it('rejects unknown piece key with AssemblyCheck.UNKNOWN_PIECE', () => {
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library,
          pieces: ['right-arm|unknown@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.UNKNOWN_PIECE,
    );
  });

  it('rejects a piece surface whose pose group the body lacks with AssemblyCheck.MISSING_GROUP', () => {
    const lowerOnlyBody = [bodySurfaces[0]];
    const lowerOnlyLib: IPieceLibrary = {
      ...library,
      bodyOrder: ['lower/frame'],
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: lowerOnlyBody,
          library: lowerOnlyLib,
          pieces: ['right-arm|ppc@1'], // Upper surface on lower-only body
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.MISSING_GROUP,
    );
  });

  it('rejects Glint at board level, rejects Helmet at both levels, and accepts Glint weapon optics at studio level', () => {
    const glintLib: IPieceLibrary = {
      ...library,
      pieces: new Map([['bad-glint|visor@1', [tri(G.Upper, M.Glint, 10)]]]),
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library: glintLib,
          pieces: ['bad-glint|visor@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.GLINT,
    );

    const helmetLibBoard: IPieceLibrary = {
      ...library,
      pieces: new Map([['bad-helmet|head@1', [tri(G.Upper, M.Helmet, 10)]]]),
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library: helmetLibBoard,
          pieces: ['bad-helmet|head@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.HELMET,
    );

    const helmetLibStudio: IPieceLibrary = {
      ...library,
      level: 'studio',
      pieces: new Map([['bad-helmet|head@1', [tri(G.Upper, M.Helmet, 10)]]]),
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'studio',
          body: bodySurfaces,
          library: helmetLibStudio,
          pieces: ['bad-helmet|head@1'],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.HELMET,
      'trial-panther-9r',
      'studio',
    );

    // Studio level legitimately permits Glint weapon-optic specular highlights.
    const studioOptic = tri(G.Upper, M.Glint, 12);
    const studioLibBytes = encodePieceLibrary({
      bodyId: 'panther-bare',
      level: 'studio',
      bodyOrder,
      pieces: [{ key: 'right-arm|ppc@1', surfaces: [ppcSurface, studioOptic] }],
    });
    const studioLib = decodePieceLibrary(studioLibBytes, {
      bodyId: 'panther-bare',
      level: 'studio',
    });
    const studioMerged = merge([
      bodySurfaces[1],
      bodySurfaces[0],
      bodySurfaces[2],
      ppcSurface,
      studioOptic,
    ]);
    const studioHash = surfaceDigest(studioMerged);
    const assembled = assembleMountSurfaces({
      mountId: 'trial-panther-9r',
      level: 'studio',
      body: bodySurfaces,
      library: studioLib,
      pieces: ['right-arm|ppc@1'],
      surfaceHash: studioHash,
    });
    expect(surfaceDigest(assembled)).toBe(studioHash);
  });

  it('rejects a digest mismatch (including swapped piece order or 1-bit change) with AssemblyCheck.DIGEST', () => {
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library,
          // Swapping two upper/weapon pieces changes vertex concatenation order and digest.
          pieces: [
            'center-torso|srm4@1',
            'left-leg#bracket@1',
            'right-arm|ppc@1',
          ],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.DIGEST,
    );
    // Flip a single least-significant bit in one vertex coordinate of a piece.
    const tweakedPos = new Float32Array(ppcSurface.positions);
    new Uint32Array(tweakedPos.buffer)[0] ^= 1;
    const oneBitLib: IPieceLibrary = {
      ...library,
      pieces: new Map([
        ...library.pieces,
        ['right-arm|ppc@1', [{ ...ppcSurface, positions: tweakedPos }]],
      ]),
    };
    expectCheck(
      () =>
        assembleMountSurfaces({
          mountId: 'trial-panther-9r',
          level: 'board',
          body: bodySurfaces,
          library: oneBitLib,
          pieces: [
            'right-arm|ppc@1',
            'left-leg#bracket@1',
            'center-torso|srm4@1',
          ],
          surfaceHash: expectedHash,
        }),
      AssemblyCheck.DIGEST,
    );
  });
});
