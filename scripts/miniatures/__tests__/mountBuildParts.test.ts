/**
 * Unit tests for keyed piece extraction (`assemble.ts`) and parts-mode builder
 * guards (`build.ts`), without needing local STL prints.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { decodePieceLibrary } from '@/components/gameplay/miniatureAssets/pieceLibrary';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { encodeMiniature } from '../encode';
import {
  joinSeatPieces,
  keyedSeatPieces,
  pieceKey,
  placeSeatPiecesAtRest,
  type IPlacedPiece,
} from '../mounts/assemble';
import { readBodyRecipes } from '../mounts/bodies';
import {
  assertValidApprovalLabel,
  buildMounts,
  buildPreparedBodyArtifacts,
  collectPieceLibrary,
} from '../mounts/build';
import { MountLevel } from '../mounts/geometry';

const recipes = readBodyRecipes();
const byId = (id: string) => recipes.find((r) => r.body.id === id)!;

function makeSurface(
  group: G,
  material: M,
  coords: number[],
): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array(coords),
    normals: new Float32Array(coords.map((_, i) => (i % 3 === 2 ? 1 : 0))),
    indices: new Uint32Array([0, 1, 2]),
  };
}

describe('keyed piece extraction in assemble.ts', () => {
  it('formats module, carrier, bracket-child and fixture keys per the frozen contract', () => {
    const panther = byId('panther-alley-cat-1');
    const firstAssembly = panther.assemblies[0];
    const seats = placeSeatPiecesAtRest(
      panther,
      MountLevel.Board,
      firstAssembly.occupants,
      firstAssembly.cleared,
    );
    const keyed = keyedSeatPieces(panther, seats);
    expect(keyed.length).toBeGreaterThan(0);

    // Placement order matches joinSeatPieces exactly.
    const joinedSurfaces = seats.map(joinSeatPieces).flatMap((s) => s.mesh);
    const keyedSurfaces = keyed.flatMap((k) => k.surfaces);
    expect(keyedSurfaces).toEqual(joinedSurfaces);

    // Every fixture key uses `<seatId>#<carrier>@<revision>` and occupant uses `<seatPath>|<id>@<revision>`.
    const allPieces: IPlacedPiece[] = seats.flatMap((s) => s.pieces);
    expect(keyed.map((k) => k.key)).toEqual(
      allPieces.map((p) => pieceKey(panther, p)),
    );
    for (const [idx, piece] of allPieces.entries()) {
      const key = keyed[idx].key;
      if (piece.fixture) {
        expect(key).toMatch(/^[a-z0-9-]+#[a-z0-9-]+@\d+$/);
      } else {
        expect(key).toMatch(/^[a-z0-9-]+(?:\/[a-z0-9-]+)*\|[a-z0-9.-]+@\d+$/);
      }
      // Seat ID is the prefix up to the first `/`, `|` or `#`.
      const seatPrefix = key.split(/[/|#]/)[0];
      expect(panther.seats.some((s) => s.id === seatPrefix)).toBe(true);
    }
  });

  it('extracts valid seat-prefixed keys across all 42 approved assemblies', () => {
    let totalAssemblies = 0;
    for (const recipe of recipes) {
      for (const approval of recipe.approvals) {
        totalAssemblies += 1;
        const assembly = recipe.assemblies.find(
          (a) => a.id === approval.assembly,
        )!;
        const seats = placeSeatPiecesAtRest(
          recipe,
          MountLevel.Board,
          assembly.occupants,
          assembly.cleared,
        );
        const keyed = keyedSeatPieces(recipe, seats);
        expect(keyed.length).toBeGreaterThan(0);
        for (const item of keyed) {
          const seatId = item.key.split(/[/|#]/)[0];
          expect(recipe.seats.some((s) => s.id === seatId)).toBe(true);
        }
      }
    }
    expect(totalAssemblies).toBe(42);
  });
});

describe('parts-mode builder guards in build.ts', () => {
  it('refuses an approval label that would collide with the prepared body name "bare"', () => {
    expect(() =>
      assertValidApprovalLabel('panther-alley-cat-1', 'bare'),
    ).toThrow(/bare/i);
    expect(() =>
      assertValidApprovalLabel('panther-alley-cat-1', 'new-kit'),
    ).not.toThrow();
  });

  it('refuses a listed mech by name before it reads or writes anything', async () => {
    const save = jest.fn();
    const build = (parts: boolean) =>
      buildMounts(
        { stores: [], bodies: ['catapult-cplt-c1'], draft: false, parts },
        save,
        () => undefined,
      );
    // Its own list: the shared one gets shorter with every mech that is fixed.
    const folder = mkdtempSync(path.join(tmpdir(), 'missing-guns-'));
    const list = path.join(folder, 'missing.json');
    writeFileSync(
      list,
      JSON.stringify({
        'catapult-cplt-c1': { 'catapult-cplt-h2': ['missing: PPC (Left Arm)'] },
      }),
    );
    jest.doMock('../weaponSizeCheck', () => ({
      ...jest.requireActual<object>('../weaponSizeCheck'),
      MISSING_LIST: list,
    }));
    try {
      await expect(build(true)).rejects.toThrow(
        /^Not ready for a pack:\ncatapult-cplt-c1 has 1 stock guns? without a good place: .*catapult-cplt-h2 missing PPC \(Left Arm\)/,
      );
      // The installed pack holds finished files, whose guns no table draws.
      await expect(build(false)).rejects.not.toThrow(/Not ready/);
      expect(save).not.toHaveBeenCalled();
    } finally {
      jest.dontMock('../weaponSizeCheck');
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('deduplicates identical repeated piece keys and rejects differing bytes', () => {
    const s1 = [makeSurface(G.Upper, M.Weapon, [0, 0, 0, 1, 0, 0, 0, 1, 0])];
    const s1Copy = [
      makeSurface(G.Upper, M.Weapon, [0, 0, 0, 1, 0, 0, 0, 1, 0]),
    ];
    const s2 = [makeSurface(G.Upper, M.Armor, [0, 0, 1, 1, 0, 1, 0, 1, 1])];
    const s1Mutated = [
      makeSurface(G.Upper, M.Weapon, [0.001, 0, 0, 1, 0, 0, 0, 1, 0]),
    ];

    const collected = collectPieceLibrary(
      'trial-panther-bare',
      MountLevel.Board,
      [
        [
          { key: 'right-forearm|ppc.s2@1', surfaces: s1 },
          { key: 'right-forearm#saddle@1', surfaces: s2 },
        ],
        [{ key: 'right-forearm|ppc.s2@1', surfaces: s1Copy }],
      ],
    );
    expect(collected.map((p) => p.key)).toEqual([
      'right-forearm|ppc.s2@1',
      'right-forearm#saddle@1',
    ]);

    expect(() =>
      collectPieceLibrary('trial-panther-bare', MountLevel.Board, [
        [{ key: 'right-forearm|ppc.s2@1', surfaces: s1 }],
        [{ key: 'right-forearm|ppc.s2@1', surfaces: s1Mutated }],
      ]),
    ).toThrow(/right-forearm\|ppc\.s2@1/);
  });

  it('packages bare bodies, MKPL piece libraries and manifest v2 parts entries on a synthetic recipe', () => {
    const baseLower = makeSurface(
      G.Lower,
      M.Armor,
      [0, 0, 0, 1, 0, 0, 0, 1, 0],
    );
    const baseUpper = makeSurface(
      G.Upper,
      M.Armor,
      [0, 0, 1, 1, 0, 1, 0, 1, 1],
    );
    const pieceA = [
      makeSurface(G.Upper, M.Weapon, [0, 0, 2, 1, 0, 2, 0, 1, 2]),
    ];
    const pieceB = [makeSurface(G.Upper, M.Frame, [0, 0, 3, 1, 0, 3, 0, 1, 3])];
    const baseSurfaces = [baseUpper, baseLower]; // intentionally upper-before-lower to prove bodyOrder preservation
    const bareSourceHash = surfaceDigest(baseSurfaces);
    const bareBoard = encodeMiniature(baseSurfaces, {
      id: 'trial-synth-bare',
      level: MountLevel.Board,
      sourceHash: bareSourceHash,
      credit: 'Synthetic bare.',
    });
    const bareStudio = encodeMiniature(baseSurfaces, {
      id: 'trial-synth-bare',
      level: MountLevel.Studio,
      sourceHash: bareSourceHash,
      credit: 'Synthetic bare.',
    });

    const artifacts = buildPreparedBodyArtifacts({
      bodyId: 'trial-synth-bare',
      baseId: 'synth-base',
      bare: {
        [MountLevel.Board]: {
          bytes: bareBoard,
          base: baseSurfaces,
          sourceHash: bareSourceHash,
        },
        [MountLevel.Studio]: {
          bytes: bareStudio,
          base: baseSurfaces,
          sourceHash: bareSourceHash,
        },
      },
      assemblies: [
        {
          id: 'trial-synth-a',
          pieces: {
            [MountLevel.Board]: [
              { key: 'right-arm|laser.s2@1', surfaces: pieceA },
            ],
            [MountLevel.Studio]: [
              { key: 'right-arm|laser.s2@1', surfaces: pieceA },
            ],
          },
        },
        {
          id: 'trial-synth-b',
          pieces: {
            [MountLevel.Board]: [
              { key: 'right-arm|laser.s2@1', surfaces: pieceA },
              { key: 'left-torso|srm.s1@1', surfaces: pieceB },
            ],
            [MountLevel.Studio]: [
              { key: 'right-arm|laser.s2@1', surfaces: pieceA },
              { key: 'left-torso|srm.s1@1', surfaces: pieceB },
            ],
          },
        },
      ],
    });

    expect(artifacts.files.map((f) => f.name)).toEqual([
      'trial-synth-bare.board.glb',
      'trial-synth-bare.board.pieces.bin',
      'trial-synth-bare.studio.glb',
      'trial-synth-bare.studio.pieces.bin',
    ]);
    expect(artifacts.mountBody.id).toBe('trial-synth-bare');
    expect(artifacts.mountBody.baseId).toBe('synth-base');
    expect(artifacts.mountBody.board.surfaceHash).toBe(bareSourceHash);
    expect(artifacts.partsById).toEqual({
      'trial-synth-a': {
        body: 'trial-synth-bare',
        pieces: ['right-arm|laser.s2@1'],
      },
      'trial-synth-b': {
        body: 'trial-synth-bare',
        pieces: ['right-arm|laser.s2@1', 'left-torso|srm.s1@1'],
      },
    });

    const boardLibFile = artifacts.files.find(
      (f) => f.name === 'trial-synth-bare.board.pieces.bin',
    )!;
    const decoded = decodePieceLibrary(boardLibFile.data, {
      bodyId: 'trial-synth-bare',
      level: MountLevel.Board,
    });
    expect(decoded.bodyOrder).toEqual(['upper/armor', 'lower/armor']);
    expect([...decoded.pieces.keys()]).toEqual([
      'right-arm|laser.s2@1',
      'left-torso|srm.s1@1',
    ]);
  });
});
