/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  describeWithModels,
  itWithModels,
} from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  hardpointTableErrors,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { boreBasis, type ICatapultCandidate } from '../gallery/catapultCarrier';
import { prepareCatapultK2 } from '../gallery/catapultK2';
import { detailComparison } from '../gallery/registration';
import { candidateLibrary, stockPieceHardware } from '../gallery/stockPieces';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import {
  expectDrumOnly,
  HIP_DRUMS,
  expectTorsoShells,
  expectWholeHipTops,
  vertices,
} from './catapult.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/stockPieces', () => {
  const actual = jest.requireActual<typeof import('../gallery/stockPieces')>(
    '../gallery/stockPieces',
  );
  return { ...actual, stockPieceHardware: jest.fn(actual.stockPieceHardware) };
});

const id = 'catapult-cplt-k2';
const asset = stockModel(id)!;
/** The mech's tonnage sets every gun's size. */
const { tonnage: TONNAGE } = checkedGalleryUnit(id, C.BIPED);
const SIZING = { tonnage: TONNAGE };
const seat: ISeatHardpoint = {
  id: 'left-pod',
  group: G.Upper,
  location: L.LEFT_ARM,
  section: S.LEFT_UPPER_ARM,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'left-pod',
    rest: {
      origin: [-16, 8, 36],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 1,
    },
  },
};
it('correlates tiny flange differences and rejects a genuinely rotated board socket', () => {
  const slot = {
    id: seat.id,
    location: seat.location,
    style: 'ppc.s2',
    shells: [1],
    support: 0,
  } as const;
  const plate = (rise: number) =>
    stripMesh(
      [
        {
          group: G.Upper,
          material: M.Armor,
          indices: Uint32Array.of(0, 1, 2),
          positions: Float32Array.of(0, 0, 0, 0, rise, 1, 1, 0, 0),
          normals: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0),
        },
      ],
      G.Upper,
    );
  expect(boreBasis(plate(1e-6), slot).forward.z).toBeCloseTo(-1e-6, 8);
  const paired = boreBasis(plate(1e-6), slot, seat);
  expect(paired.forward.toArray()).toEqual(seat.anchor.rest.forward);
  expect(paired.up.toArray()).toEqual(seat.anchor.rest.up);
  expect(() => boreBasis(plate(0.04), slot, seat)).toThrow(
    /unmatched bore direction/,
  );
});

it('keeps aperture evidence only at the exact seat, single style and detail level', () => {
  const level = MountLevel.Studio,
    style = 'ppc.s2';
  const surfaces = seatHardware(seat, [style], level, SIZING).weapons[0];
  const library = candidateLibrary(
    { bodyId: id, level },
    [],
    [{ key: 'test', surfaces }],
  );
  const mouths = [
    { origin: [-16, 17, 36], direction: [0, 1, 0], radius: 0.5 },
  ] as const;
  const piece = {
    instanceId: 'test',
    style,
    surfaceHash: surfaceDigest(surfaces),
    mouths,
  } as const;
  const resolve = stockPieceHardware(library, new Map([[seat, piece]]));
  const original = resolve(seat, [style], level, SIZING);
  expect(original.mouths).toBe(mouths);
  expect(original.weapons[0][0]).toBe(library.pieces.get('test')![0]);
  const moved: ISeatHardpoint = {
    ...seat,
    anchor: {
      ...seat.anchor,
      rest: { ...seat.anchor.rest, origin: [-5, 0, 10] },
    },
  };
  for (const args of [
    [{ ...seat }, [style], level],
    [moved, [style], level],
    [seat, [style], MountLevel.Board],
    [seat, ['laser.s2'], level],
    [seat, [], level],
  ] as const) {
    const [at, styles, lod] = args;
    const fallback = resolve(at, styles, lod, SIZING);
    expect(fallback.mouths).toBeUndefined();
    expect(surfaceDigest(fallback.weapons.flat())).toBe(
      surfaceDigest(seatHardware(at, styles, lod, SIZING).weapons.flat()),
    );
  }
  // One gun per connection point: a pair is refused, never drawn with the
  // one gun's evidence.
  expect(() => resolve(seat, [style, style], level, SIZING)).toThrow(
    'One gun per connection point: ' + seat.id,
  );
  expect(() =>
    stockPieceHardware(
      library,
      new Map([[seat, { ...piece, surfaceHash: 'wrong' }]]),
    ),
  ).toThrow(/changed during encoding/);
});
it('rejects mismatched designs, source identity and either untrusted level before assembly', async () => {
  await expect(prepareCatapultK2(asset, 'different-design')).rejects.toThrow(
    /identity/i,
  );
  for (const changed of [
    { ...asset, id: 'different-print' },
    { ...asset, designId: 'different-design' },
    { ...asset, sourceHash: '0'.repeat(64) },
    { ...asset, source: 'wrong' },
    { ...asset, board: { ...asset.board, bytes: asset.board.bytes + 1 } },
    { ...asset, studio: { ...asset.studio, sha256: '0'.repeat(64) } },
  ])
    await expect(prepareCatapultK2(changed, id)).rejects.toThrow(/identity/i);
});

itWithModels(
  'rejects replacement geometry even if the placement identifiers all match stock',
  async () => {
    jest.mocked(stockPieceHardware).mockImplementationOnce(() => seatHardware);
    await expect(prepareCatapultK2(asset, id)).rejects.toThrow(
      /stock geometry/,
    );
  },
  60000,
);

describeWithModels('K2 artist carrier', () => {
  let result: ICatapultCandidate;
  beforeAll(async () => {
    result = await prepareCatapultK2(asset, id);
  }, 90000);

  it('recovers the K2 guns on their own housings and detaches only the damaged side', () => {
    expect(result).toMatchObject({ stockId: id, modelId: id, approved: false });
    const comparisons = detailComparison(
      result.levels.studio.table.hardpoints,
      result.levels.board.table.hardpoints,
    );
    expect(comparisons).toHaveLength(6);
    expect(comparisons.filter((row) => row.issue)).toEqual([]);
    for (const level of LEVELS) {
      const {
        original,
        stock,
        body,
        table,
        empty,
        pieces,
        assemble,
        stockIssues,
        sectionIssues,
      } = result.levels[level];
      expect(stockIssues).toEqual([]);
      expect(sectionIssues).toEqual([]);
      expect(table.chassisId).toBe(id);
      expect(hardpointTableErrors(table)).toEqual([]);
      expect(stock.placements).toHaveLength(6);
      expect(pieces).toHaveLength(6);
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      const print = stripMesh(original, G.Upper);
      const bare = stripMesh(body, G.Upper);
      // Six PPC shells and four torso tubes detach. The four overlapping
      // collar shells remain with the torso and must leave with their side.
      const detached = [14, 15, 16, 17, 26, 27, 28, 29, 30, 31];
      const sized = expectTorsoShells(
        result.levels[level],
        level,
        detached,
        TONNAGE,
      );
      // Bounded clipping can subdivide a retained face. Check every original
      // collar vertex survives the cockpit cut, even on re-triangulated faces.
      const headless = vertices(
        stripMesh(assemble([S.HEAD]).surfaces, G.Upper),
      );
      const collar = (n: number) => [
        ...vertices(print, print.shells[n].triangles),
      ];
      for (const n of [1, 2, 3, 4])
        expect(collar(n).every((p) => headless.has(p))).toBe(true);
      for (const section of [
        S.HEAD,
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_UPPER_ARM,
        S.RIGHT_UPPER_ARM,
        S.LEFT_THIGH,
        S.RIGHT_THIGH,
      ]) {
        expect(table.sectionCuts?.some((c) => c.section === section)).toBe(
          true,
        );
      }
      for (const [side, arm, torso, housing, other, ppc, opposite] of [
        ['left', S.LEFT_UPPER_ARM, S.LEFT_TORSO, 8, 10, 29, 31],
        ['right', S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 10, 8, 31, 29],
      ] as const) {
        const seat = table.hardpoints.find((h) => h.section === arm)!;
        expect(seat.id).toBe(side + '-pod');
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.0455, 3);
        expect(
          stock.placements.find((p) => p.hardpointId === seat.id)?.style,
        ).toBe('ppc.s2');
        const originalShell = (n: number) => shellWitness(print.shells[n]);
        // A gun stands in the assembled print at its table size.
        const gunShell = (n: number) => sized.get(n)!.witness;
        const whole = stripMesh(stock.surfaces, G.Upper);
        expect(witnessedShell(bare, originalShell(housing))).toBeDefined();
        expect(witnessedShell(bare, originalShell(ppc))).toBeUndefined();
        expect(witnessedShell(bare, gunShell(ppc))).toBeUndefined();
        expect(witnessedShell(whole, gunShell(ppc))).toBeDefined();
        expect(witnessedShell(whole, gunShell(opposite))).toBeDefined();
        for (const [section, remaining] of [
          [arm, 5],
          [torso, 3],
        ] as const) {
          const lost = assemble(sectionSubtree(section, table.configuration));
          const damaged = stripMesh(lost.surfaces, G.Upper);
          expect(lost.placements).toHaveLength(remaining);
          expect(lost.placements.some((p) => p.section === arm)).toBe(false);
          expect(
            witnessedShell(damaged, originalShell(housing)),
          ).toBeUndefined();
          expect(witnessedShell(damaged, gunShell(ppc))).toBeUndefined();
          expect(witnessedShell(damaged, originalShell(other))).toBeDefined();
          expect(witnessedShell(damaged, gunShell(opposite))).toBeDefined();
          const destroyedCollars = side === 'left' ? [2, 4] : [1, 3];
          const remainingPoints = vertices(damaged);
          for (const n of [1, 2, 3, 4]) {
            const kept = section === arm || !destroyedCollars.includes(n);
            expect(
              collar(n).every((p) => remainingPoints.has(p) === kept),
            ).toBe(true);
          }
        }
      }
    }
  }, 60000);

  it('keeps the K2 hip tops whole when a side torso or an arm is lost', () => {
    for (const level of LEVELS)
      // The rear right top stands on a thigh casting.
      expectWholeHipTops(result.levels[level], level, TONNAGE, 3, {
        [S.RIGHT_THIGH]: 1,
      });
  }, 240000);

  it('leaves only the hip drum on the side of a lost K2 leg', () => {
    const { levels } = result;
    for (const level of LEVELS)
      expectDrumOnly(levels[level], HIP_DRUMS['catapult-cplt-k2'][level]);
  }, 240000);
});
