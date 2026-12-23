/**
 * The owners shared by the biped leg cuts, the variant proof replays and the
 * own-print review fits, including every rejection each one makes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { stockModel } from '@/components/gameplay/miniatureAssets/catalog';
import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import {
  groupBounds,
  merge,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  resolveOmittedSections,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import {
  bipedLegs,
  hingedThighPlane,
  hipCrowns,
  solePelvis,
} from '../gallery/bipedLegCuts';
import { assembleOwnPrint, ownPrintTreatment } from '../gallery/ownPrint';
import { soleLowerShell } from '../gallery/soleShell';
import {
  distinctSurfaceHashes,
  fitsCarrier,
  isSurfaceHash,
} from '../gallery/stockHash';
import { stripMesh } from '../gallery/stripMesh';
import { tableSized } from '../gallery/tableSized';
import { countOpenSeams } from '../gallery/verifySeams';
import { readRecipes } from '../recipes';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('@/components/gameplay/miniatureAssets/assembleCustomMount', () => ({
  assembleCustomMount: jest.fn(),
}));
jest.mock('../gallery/verify', () => ({
  createGalleryVerifier: jest.fn((...args: unknown[]) => ({
    checkLoadout: () => (args.length === 5 ? ['stock issue'] : []),
    checkSections: () => (args.length === 5 ? [] : ['section issue']),
  })),
}));
jest.mock('../gallery/verifySeams', () => ({
  countOpenSeams: jest.fn(() => 0),
}));
jest.mock('../recipes', () => {
  const real = jest.requireActual('../recipes');
  return { ...real, readRecipes: jest.fn(real.readRecipes) };
});

type Vec = readonly [number, number, number];

/** A closed box, so its mesh is one shell with no open edge. */
function box(group: G, lo: Vec, hi: Vec): IMiniatureSurface {
  const corners = Array.from({ length: 8 }, (_, i) =>
    [0, 1, 2].map((a) => (i & (1 << a) ? hi[a] : lo[a])),
  );
  const faces = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  return {
    group,
    material: M.Armor,
    positions: new Float32Array(corners.flat()),
    normals: new Float32Array(24),
    indices: new Uint32Array(
      faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]),
    ),
  } as IMiniatureSurface;
}

describe('biped leg chains', () => {
  const surfaces = [
    box(G.Lower, [-5, -2, 0], [5, 2, 10]),
    box(G.Upper, [-5, -2, 10], [5, 2, 20]),
  ];
  const cut = (section: S, z: number, lo: number, hi: number): ISectionCut => ({
    section,
    group: G.Lower,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 0, z], normal: [0, 0, -1] },
    bounds: { lo: [lo, -2, 0], hi: [hi, 2, 10] },
    clipBounds: true,
  });
  const cuts = [
    cut(S.LEFT_THIGH, 8, -5, 0),
    cut(S.LEFT_SHIN, 5, -5, 0),
    cut(S.LEFT_FOOT, 2, -5, 0),
    cut(S.RIGHT_THIGH, 8, 0, 5),
    cut(S.RIGHT_SHIN, 5, 0, 5),
    cut(S.RIGHT_FOOT, 2, 0, 5),
  ];
  const changed = (index: number, change: Partial<ISectionCut>) =>
    cuts.map((c, i) => (i === index ? { ...c, ...change } : c));

  it('hinges each thigh plane outward on its wall at the waist', () => {
    const tilt = Math.SQRT1_2;
    expect(hingedThighPlane(false, -3, 10)).toEqual({
      point: [-3, 0, 10],
      normal: [-tilt, 0, -tilt],
    });
    expect(hingedThighPlane(true, 4, 10)).toEqual({
      point: [4, 0, 10],
      normal: [tilt, 0, -tilt],
    });
  });

  it('finds only the crowns on the waist wholly outside a wall', () => {
    const upper = stripMesh(
      [
        box(G.Upper, [-9, -1, 10], [-6, 1, 11]),
        box(G.Upper, [-4, -1, 10], [-1, 1, 11]),
        box(G.Upper, [-9, 2, 12], [-6, 3, 13]),
        box(G.Upper, [6, -1, 10], [9, 1, 11]),
      ],
      G.Upper,
    );
    const at = (right: boolean, wall: number) =>
      hipCrowns(upper, right, wall, 10).map((s) => [...s.lo]);
    expect(at(false, -3)).toEqual([[-9, -1, 10]]);
    expect(at(true, 3)).toEqual([[6, -1, 10]]);
    expect(at(true, 7)).toEqual([]);
  });

  it('returns both chains, left first, with the waist, floor and center', () => {
    const found = bipedLegs(surfaces, cuts)!;
    expect(found).toMatchObject({ floor: 0, waist: 10, center: 0 });
    expect(found.legs.map((l) => [l.root, l.knee, l.ankle])).toEqual([
      cuts.slice(0, 3),
      cuts.slice(3),
    ]);
    expect(found.legs[1].bounds).toBe(cuts[3].bounds);
  });

  it.each([
    ['no upper group', surfaces.slice(0, 1), cuts],
    ['no lower group', surfaces.slice(1), cuts],
    ['a missing joint', surfaces, cuts.slice(1)],
    ['a doubled joint', surfaces, [...cuts, cuts[2]]],
    ['an upper cut', surfaces, changed(1, { group: G.Upper })],
    [
      'a shell cut',
      surfaces,
      changed(2, { mode: SectionCutMode.REMOVE_SHELLS }),
    ],
    ['uncapped walls', surfaces, changed(4, { clipBounds: false })],
    ['no box', surfaces, changed(5, { bounds: undefined })],
    [
      'a tilted plane',
      surfaces,
      changed(1, { plane: { point: [0, 0, 5], normal: [0, 1, 0] } }),
    ],
    [
      'a root short of the waist',
      surfaces,
      changed(0, { bounds: { lo: [-5, -2, 0], hi: [0, 2, 9] } }),
    ],
    [
      'an ankle above the knee',
      surfaces,
      changed(2, { plane: { point: [0, 0, 5], normal: [0, 0, -1] } }),
    ],
    [
      'a knee above the root',
      surfaces,
      changed(1, { plane: { point: [0, 0, 8], normal: [0, 0, -1] } }),
    ],
    [
      'root boxes that do not meet',
      surfaces,
      changed(3, { bounds: { lo: [1, -2, 0], hi: [5, 2, 10] } }),
    ],
  ])('rejects %s', (_label, mesh, row) => {
    expect(bipedLegs(mesh, row)).toBeUndefined();
  });
});

describe('the one closed lower shell a loss may leave', () => {
  const body = [box(G.Lower, [0, 0, 0], [1, 1, 1])];
  // Upper shells are not part of the count.
  const after = [
    ...body,
    box(G.Upper, [3, 0, 0], [4, 1, 1]),
    box(G.Upper, [6, 0, 0], [7, 1, 1]),
  ];
  const cuts: readonly ISectionCut[] = [];

  it('is returned after its seams are compared with the intact body', () => {
    expect(soleLowerShell(body, after, cuts)!.shells).toHaveLength(1);
    const [intact, damaged, used] = jest.mocked(countOpenSeams).mock.lastCall!;
    expect(intact).toBe(body);
    expect(damaged).toBe(after);
    expect(used).toBe(cuts);
  });

  it.each([
    ['a second lower shell', [...body, box(G.Lower, [3, 0, 0], [4, 1, 1])]],
    ['no lower shell', after.slice(1)],
  ])('rejects %s', (_label, damaged) => {
    expect(soleLowerShell(body, damaged, cuts)).toBeUndefined();
  });

  it('rejects an open seam', () => {
    jest.mocked(countOpenSeams).mockReturnValueOnce(1);
    expect(soleLowerShell(body, after, cuts)).toBeUndefined();
  });
});

describe('the pelvis left by both losses', () => {
  const one = [box(G.Lower, [0, 0, 0], [1, 1, 1])];

  it('is returned as one closed shell', () => {
    expect(solePelvis(one, [])!.shells).toHaveLength(1);
  });

  it('rejects a loose second shell', () => {
    expect(
      solePelvis([...one, box(G.Lower, [3, 0, 0], [4, 1, 1])], []),
    ).toBeUndefined();
  });

  it('rejects an open seam', () => {
    jest.mocked(countOpenSeams).mockReturnValueOnce(1);
    expect(solePelvis(one, [])).toBeUndefined();
  });
});

describe('the pelvis of a body with two legs', () => {
  const body = [
    box(G.Lower, [-5, -2, 8.5], [5, 2, 10]),
    box(G.Lower, [-4, -1, 0], [-2, 1, 7]),
    box(G.Lower, [2, -1, 0], [4, 1, 7]),
  ];
  const thigh = (section: S, lo: number, hi: number): ISectionCut => ({
    section,
    group: G.Lower,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 0, 8], normal: [0, 0, -1] },
    bounds: { lo: [lo, -2, 0], hi: [hi, 2, 10] },
    clipBounds: true,
  });
  const left = thigh(S.LEFT_THIGH, -5, 0),
    right = thigh(S.RIGHT_THIGH, 0, 5);

  it('is one shell once both thigh cuts take their legs', () => {
    const cuts = [left, right];
    const bridge = solePelvis(body, cuts)!;
    expect(bridge.shells).toHaveLength(1);
    expect(bridge.indices).toHaveLength(36);
    const [intact, damaged, used] = jest.mocked(countOpenSeams).mock.lastCall!;
    expect(intact).toBe(body);
    expect(used).toBe(cuts);
    expect(groupBounds(damaged, G.Lower)).toMatchObject({
      lo: [-5, -2, 8.5],
      hi: [5, 2, 10],
    });
  });

  it.each([
    ['left', left],
    ['right', right],
  ])('is not while only the %s leg is cut away', (_side, cut) => {
    expect(solePelvis(body, [cut])).toBeUndefined();
  });
});

describe('recorded surface hashes', () => {
  const a = 'a'.repeat(64),
    b = '0123456789abcdef'.repeat(4);

  it('accepts only a lowercase SHA-256 string', () => {
    expect([a, b].every(isSurfaceHash)).toBe(true);
    for (const bad of [
      a.slice(1),
      a + 'a',
      a.toUpperCase(),
      'g'.repeat(64),
      ' ' + a.slice(1),
      [a],
      undefined,
      64,
    ])
      expect(isSurfaceHash(bad)).toBe(false);
  });

  it('requires every digest of a proof to be different', () => {
    const c = 'c'.repeat(64);
    expect(distinctSurfaceHashes([a, b, c])).toBe(true);
    expect(distinctSurfaceHashes([a, b, a])).toBe(false);
  });

  it('requires every digest of a proof to be well formed', () => {
    expect(distinctSurfaceHashes([a, 'x'])).toBe(false);
    expect(distinctSurfaceHashes([a, b, undefined])).toBe(false);
  });

  it('requires the carrier to match and the stock mesh to differ from it', () => {
    expect(fitsCarrier({ carrierHash: a, stockHash: b }, a)).toBe(true);
    expect(fitsCarrier(undefined, a)).toBe(false);
    expect(fitsCarrier({ carrierHash: a, stockHash: b }, b)).toBe(false);
    expect(fitsCarrier({ carrierHash: a, stockHash: a }, a)).toBe(false);
    expect(fitsCarrier({ carrierHash: a, stockHash: 'x' }, a)).toBe(false);
  });
});

describe('own-print identity', () => {
  const id = 'scorpion-scp-10m';
  const asset = stockModel(id)!;
  const spec = {
    id,
    reviewed: { board: asset.board.sha256, studio: asset.studio.sha256 },
  };
  const other = '0'.repeat(64);

  it('returns the recipe treatment of the exact reviewed print', () => {
    expect(ownPrintTreatment('Family', spec, asset, id)).toMatchObject({
      rigid: true,
    });
  });

  it.each([
    ['another stock id', spec, asset, 'scorpion-scp-1n'],
    ['another asset', spec, { ...asset, id: 'x' }, id],
    ['another design', spec, { ...asset, designId: 'x' }, id],
    [
      'an unreviewed board mesh',
      { id, reviewed: { ...spec.reviewed, board: other } },
      asset,
      id,
    ],
    [
      'an unreviewed studio mesh',
      { id, reviewed: { ...spec.reviewed, studio: other } },
      asset,
      id,
    ],
    ['a changed catalog entry', spec, { ...asset, original: 'x' }, id],
  ])('rejects %s', (_label, given, print, stockId) => {
    expect(() => ownPrintTreatment('Family', given, print, stockId)).toThrow(
      'Family print or stock identity mismatch ' + stockId,
    );
  });

  it('rejects a design with no recipe, or a recipe for another source', () => {
    jest.mocked(readRecipes).mockReturnValueOnce([]);
    expect(() => ownPrintTreatment('Family', spec, asset, id)).toThrow(
      'Missing Family source identity ' + id,
    );
    const recipes = jest.requireActual('../recipes').readRecipes();
    jest.mocked(readRecipes).mockReturnValueOnce(
      recipes.map((r: ReturnType<typeof readRecipes>[number]) => ({
        ...r,
        sourceId: 'x',
      })),
    );
    expect(() => ownPrintTreatment('Family', spec, asset, id)).toThrow(
      /Source identity mismatch/,
    );
  });
});

describe('own-print assembly', () => {
  const body = [box(G.Upper, [-5, -5, 0], [5, 5, 10])];
  const piece = [box(G.Upper, [-1, 5, 4], [1, 9, 6])];
  const seat = {
    id: 'gun',
    section: S.LEFT_TORSO,
    location: L.LEFT_TORSO,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'gun',
      rest: { origin: [0, 5, 5], forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    },
  } as const;
  /** The mech's tonnage sets every gun's size. */
  const tonnage = 55;
  const sized = tableSized(
    { surfaces: piece },
    seat,
    'laser.s2',
    MountLevel.Board,
    { tonnage, chassisId: 'print' },
  ).surfaces;
  const table: GalleryTable = {
    version: 1,
    chassisId: 'print',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: C.BIPED,
    sections: [S.CENTER_TORSO, S.LEFT_TORSO],
    joints: [],
    hardpoints: [seat],
  };
  const placement = {
    instanceId: 'w',
    hardpointId: 'gun',
    section: S.LEFT_TORSO,
    style: 'laser.s2',
  } as const;
  const assemble = (
    surfaces = merge([...body, ...sized]),
    placed = placement,
  ) =>
    jest.mocked(assembleCustomMount).mockImplementation((input) => ({
      parts: [],
      surfaces: input.loadout.length ? surfaces : input.bodySurfaces,
      placements: input.loadout.length ? [placed] : [],
      emptyCovers: [],
      leftOff: [],
    }));
  const run = (given: GalleryTable = table) =>
    assembleOwnPrint(
      { name: 'Family', scope: 'here' },
      {
        original: body,
        body,
        table: given,
        level: MountLevel.Board,
        selected: [{ key: 'w', style: 'laser.s2', seat, surfaces: piece }],
        loadout: [{ instanceId: 'w', equipmentId: 'ml', name: 'Medium Laser' }],
        tonnage,
      },
    );

  it('returns the reassembled print with both verifier results', () => {
    assemble();
    const level = run();
    expect(level.stockIssues).toEqual(['stock issue']);
    expect(level.sectionIssues).toEqual(['section issue']);
    expect(level.pieces.map((p) => [p.key, p.seat.id])).toEqual([['w', 'gun']]);
    expect(level.empty.placements).toEqual([]);
    level.assemble([S.LEFT_TORSO]);
    // Losing the torso takes the whole arm with it.
    const [given] = jest.mocked(assembleCustomMount).mock.lastCall!;
    expect(given.omittedSections).toEqual(
      resolveOmittedSections([S.LEFT_TORSO], C.BIPED),
    );
    expect(given.omittedSections).toContain(S.LEFT_HAND);
  });

  it('draws a printed gun without a barrel as long as its twin', () => {
    const at = (id: string, x: number) => ({
      ...seat,
      id,
      anchor: {
        ...seat.anchor,
        seatId: id,
        rest: { ...seat.anchor.rest, origin: [x, 5, 5] as const },
      },
    });
    const taker = at('gun', 0);
    const giver = {
      ...at('other', 10),
      barrelFit: { width: 1, height: 1, front: 9 },
    };
    const seats = [taker, giver];
    const selected = seats.map((s, i) => ({
      key: s.id,
      style: 'laser.s2' as const,
      seat: s,
      surfaces: [box(G.Upper, [10 * i - 1, 5, 4], [10 * i + 1, 9, 6])],
    }));
    const mounted = selected.map((p) => ({
      ...placement,
      instanceId: p.key,
      hardpointId: p.seat.id,
    }));
    // The assembler takes every gun from the given hardware.
    jest.mocked(assembleCustomMount).mockImplementation((input, hardware) => {
      const guns = input.loadout.length ? selected : [];
      return {
        parts: [],
        surfaces: merge([
          ...input.bodySurfaces,
          ...guns.flatMap(
            (p) =>
              hardware!(p.seat, [p.style], MountLevel.Board, { tonnage })
                .weapons[0],
          ),
        ]),
        placements: guns.length ? mounted : [],
        emptyCovers: [],
        leftOff: [],
      };
    });
    const level = assembleOwnPrint(
      { name: 'Family', scope: 'here' },
      {
        original: body,
        body,
        table: { ...table, hardpoints: seats },
        level: MountLevel.Board,
        selected,
        loadout: seats.map((s) => ({
          instanceId: s.id,
          equipmentId: 'ml',
          name: 'Medium Laser',
        })),
        tonnage,
      },
    );
    const sizing = { tonnage, chassisId: table.chassisId };
    const { twinReach } = placedSizing(seats, mounted, sizing)(taker);
    // The seat faces along y from y = 5.
    const { hi } = groupBounds(level.pieces[0].surfaces, G.Upper);
    expect(hi[1] - 5).toBeCloseTo(twinReach!, 2);
  });

  it('rejects an invalid seat table', () => {
    assemble();
    expect(() => run({ ...table, chassisId: '' })).toThrow(
      'Family invalid seats chassisId',
    );
  });

  it('rejects a stock mesh that differs from the body plus its pieces', () => {
    assemble(merge(body));
    expect(run).toThrow('Family stock geometry mismatch here');
  });

  it('rejects a bare assembly that is not the body', () => {
    jest.mocked(assembleCustomMount).mockReturnValue({
      parts: [],
      surfaces: merge([...body, ...sized]),
      placements: [placement],
      emptyCovers: [],
      leftOff: [],
    });
    expect(run).toThrow('Family stock geometry mismatch here');
  });

  it.each([
    { instanceId: 'x' },
    { hardpointId: 'x' },
    { style: 'ppc.s2' as const },
  ])('rejects a piece mounted elsewhere %o', (change) => {
    assemble(undefined, { ...placement, ...change } as typeof placement);
    expect(run).toThrow('Family unmatched hardpoint w');
  });
});
