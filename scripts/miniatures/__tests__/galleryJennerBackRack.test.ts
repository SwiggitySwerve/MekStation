/**
 * The JR7-C, D, K and N carry their centre-torso SRM-4 on the dorsal rack
 * that the same artist sculpted on the JR7-D print. The JR7-F body keeps the
 * rack's armour after a head loss, and every variant still loses the whole
 * cockpit. Only the C2's arm launchers move to the new side brackets.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { GunSide } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  canFitStockAdjustment,
  fitStockAdjustment,
  verifiedStockAdjustment,
} from '../gallery/stockAdjustment';
import {
  backRackHardware,
  fitVariantBackRack,
} from '../gallery/variantBackRack';
import { createGalleryVerifier } from '../gallery/verify';
import { attached } from '../gallery/verifyFragments';
import { warhammerHardware } from '../gallery/warhammerHardware';
import { meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/warhammerHardware', () => {
  const actual = jest.requireActual('../gallery/warhammerHardware');
  return { ...actual, warhammerHardware: jest.fn(actual.warhammerHardware) };
});

const id = (v: string) => 'jenner-jr7-' + v;
const ids = ['c', 'c2', 'c3', 'd', 'f', 'k', 'n'].map(id);
const racks = ['c', 'd', 'k', 'n'].map(id);
const SRM = 'missile.srm.s1.r4';
const TONNAGE = 35;
const SIZING = { tonnage: TONNAGE };
// Round-1 head cut on the JR7-F print: everything above the plane inside
// this box. Only its rear limit and the plane's slope may move.
const ROUND_1_HEAD = {
  lo: [-5.6999999523162845, -12.303718566894531, 34.00999969482422],
  hi: [5.6999999523162845, 20.589197158813477, 47.5],
};
const ROUND_1_PLANE = {
  studio: [0, 16.84109535217285, 37.04999969482422],
  board: [0, 16.840832138061522, 36.70414031982422],
} as const;
// The flat top of the dorsal block (z 47.5) ends at y -0.925 on both
// meshes. Its grille, hood and visor lie forward of it; the head cut keeps
// the grille and shears the hood and visor (galleryJennerHeadCut.test.ts).
const PLATEAU_FRONT = -0.925;
// Digests of the three variants without a dorsal rack: the serialized variant
// row, as in round 1, and the intact stock assembly on each level's measured
// carrier. The body of that assembly is the round-1 one (BARE_BODY); its guns
// have the table's size. The C2 carries its MML 5s on the outer arm walls.
const PINS: Record<string, { row: string; studio: string; board: string }> = {
  [id('f')]: {
    row: 'b46b2daf4426c355c03678e35494d5f6504807405e50d743cd885a19b6fdad53',
    studio: 'bbb26073006882f71acca95e7b4ef44b5412c99b51aaa0709fc0f01dcc89da5e',
    board: '77b1a926fb885162ddc67a42c6630cb72f771e97511a8c0cb9a1ac2089b55adb',
  },
  [id('c2')]: {
    row: 'f85fb43c8b1cd6486f79caa99d7d2eab1b6386fbefa1a7ed868fed24122d754a',
    studio: '63ac732c468432a5fcb620262a8018b524c09657f11b1e037c8e6660de7366ea',
    board: '1a413adb1af2f7d1c8d787f15a6a4cc60ed63b651402f38861c1847d68eb4388',
  },
  [id('c3')]: {
    row: '941f34843fa2891841a61d32b585d9b0259e581324042123a337b45fc89ca056',
    studio: '3269244aeb2b59703a9a5fc5c98088b8d7a0ea98c29bf9dfa5e66a66c51346e3',
    board: '8b093b5598a50c639761bedb7120390a208345bbf84d64e0a938ea79cc2c07d7',
  },
};

/** The JR7-F body without any gun, as round 1 left it. */
const BARE_BODY = {
  studio: 'f1bb78af45c0fa9030a6154fd6171a27eb117e83b164463cbe34384a4c7b22f1',
  board: '439e14e28d449383cc7868a163b2b5664111054acb86bf2ce0f690c1d5823566',
};
/** The box of the artist's back rack. Tubes at table size stay inside it. */
const RACK_BOX = {
  studio: { lo: [-4.7206, -6.2205, 47.226], hi: [4.7181, -3.2917, 50.1546] },
  board: { lo: [-4.7206, -6.2431, 47.2034], hi: [4.7181, -3.3009, 50.1455] },
};

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const v of job.body.variantIds)
    rosters.set(v, await readGalleryRoster(v, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  const record: typeof result.record = JSON.parse(
    JSON.stringify(result.record),
  );
  // The carrier each level was measured on, as prepareBody builds it.
  const { asset, geometry, stockId, stock } = print;
  const input = {
    asset,
    body: job.body,
    geometry,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    heldInstances: stock.map(({ roster }) => roster.heldTool),
    secondInstances: stock.map(({ roster }) => roster.secondTool),
    alternateTools: stock.map(({ alternate }) => alternate),
    views: false,
  };
  const high = await measureLevel(input, MountLevel.Studio, print.studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    high.record.table.hardpoints,
  );
  const bodies = { studio: high.surfaces, board: low.surfaces };
  return { job, result, record, print, rosters, bodies, directory };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

const sha = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

function count(
  mesh: readonly IMiniatureSurface[],
  inside: (x: number, y: number, z: number) => boolean,
) {
  let n = 0;
  for (const { group, positions: p } of mesh)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (inside(p[i], p[i + 1], p[i + 2])) n++;
  return n;
}

for (const level of LEVELS) {
  itWithModels(
    'moves the JR7-F head cut ahead of the dorsal block on ' + level,
    async () => {
      const { record, bodies } = await load();
      const { table } = record.levels[level];
      expect(surfaceDigest(bodies[level])).toBe(
        record.levels[level].surfaceHash,
      );
      const heads = table.sectionCuts!.filter((c) => c.section === S.HEAD);
      expect(heads).toHaveLength(1);
      const [head] = heads;
      const rear = head.bounds!.lo[1];
      expect(rear).toBeGreaterThan(PLATEAU_FRONT);
      const { lo, hi } = ROUND_1_HEAD;
      const [, y, z] = head.plane.point;
      const [, ny, nz] = head.plane.normal;
      expect(head).toEqual({
        section: S.HEAD,
        group: G.Upper,
        mode: 'clip-and-cap',
        plane: { normal: [0, ny, nz], point: [0, rear, z] },
        bounds: { lo: [lo[0], rear, lo[2]], hi },
        clipBounds: true,
      });
      expect(y).toBe(rear);
      // The plane still meets the round-1 floor at the front of the box.
      const floor = ROUND_1_PLANE[level][2];
      expect(z - ((hi[1] - rear) * ny) / nz).toBeCloseTo(floor, 4);
    },
    240_000,
  );

  itWithModels(
    'removes the whole cockpit on all seven variants after a head loss on ' +
      level,
    async () => {
      const { record, bodies, rosters } = await load();
      const { table } = record.levels[level];
      const head = table.sectionCuts!.find((c) => c.section === S.HEAD)!;
      const { point, normal } = head.plane;
      // The round-1 head box ahead of the cut's rear, above its plane.
      const cockpit = (x: number, y: number, z: number) =>
        Math.abs(x) < ROUND_1_HEAD.hi[0] - 1e-3 &&
        y > head.bounds!.lo[1] + 1e-3 &&
        y <= ROUND_1_HEAD.hi[1] &&
        (y - point[1]) * normal[1] + (z - point[2]) * normal[2] > 1e-3 &&
        z <= ROUND_1_HEAD.hi[2];
      const omittedSections = sectionSubtree(S.HEAD, C.BIPED);
      for (const variant of record.variants) {
        const hardware =
          backRackHardware(record, variant, level) ?? seatHardware;
        const input = {
          assetId: record.modelId,
          bodySurfaces: bodies[level],
          table,
          level,
          loadout: rosters.get(variant.stockId)!.loadout,
          tonnage: TONNAGE,
        };
        const intact = assembleCustomMount(input, hardware);
        // 712 board and more studio vertices: the hood, dome and visor.
        expect(count(intact.surfaces, cockpit)).toBeGreaterThan(500);
        const lost = assembleCustomMount(
          { ...input, omittedSections },
          hardware,
        );
        expect(count(lost.surfaces, cockpit)).toBe(0);
      }
    },
    240_000,
  );

  itWithModels(
    'keeps the JR7-F, C2 and C3 on the round-1 body with guns at table size on ' +
      level,
    async () => {
      const { record, bodies, rosters } = await load();
      const { table } = record.levels[level];
      expect(surfaceDigest(bodies[level])).toBe(BARE_BODY[level]);
      for (const [stockId, pin] of Object.entries(PINS)) {
        const variant = record.variants.find((v) => v.stockId === stockId)!;
        // The pin is of the fit. The backs are measured after it.
        const { hanging: _, ...row } = variant;
        expect(sha(row)).toBe(pin.row);
        expect(backRackHardware(record, variant, level)).toBeUndefined();
        const intact = assembleCustomMount({
          assetId: record.modelId,
          bodySurfaces: bodies[level],
          table,
          level,
          loadout: rosters.get(stockId)!.loadout,
          tonnage: TONNAGE,
        });
        expect(surfaceDigest(intact.surfaces)).toBe(pin[level]);
      }
    },
    240_000,
  );

  itWithModels(
    'seats the SRM-4 on the measured back rack of JR7-C, D, K and N only, supported after a head loss, on ' +
      level,
    async () => {
      const { record, bodies, rosters } = await load();
      expect(
        record.variants.filter((v) => 'backRack' in v).map((v) => v.stockId),
      ).toEqual(racks);
      const { table } = record.levels[level];
      const body = bodies[level];
      const chin = table.hardpoints.find((s) => s.id === 'ct-front')!;
      expect(chin.location).toBe(L.CENTER_TORSO);
      const omittedSections = sectionSubtree(S.HEAD, C.BIPED);
      const cuts = table.sectionCuts!.filter((c) =>
        omittedSections.includes(c.section),
      );
      const retained = segmentBodySurfaces(
        body,
        omittedSections,
        cuts,
      ).surfaces;
      for (const stockId of racks) {
        const variant = record.variants.find((v) => v.stockId === stockId)!;
        const hardware = backRackHardware(record, variant, level)!;
        expect(hardware).toBeDefined();
        const rack = hardware(chin, [SRM], level, SIZING);
        const parts = [...rack.supports, ...rack.weapons.flat()];
        // On top of the dorsal block, far above and behind the chin seat.
        const { lo, hi } = groupBounds(parts, G.Upper);
        expect(lo[2]).toBeGreaterThan(chin.anchor.rest.origin[2] + 8);
        expect(hi[1]).toBeLessThan(PLATEAU_FRONT);
        for (const axis of [0, 1, 2]) {
          expect(lo[axis]).toBeCloseTo(RACK_BOX[level].lo[axis], 3);
          expect(hi[axis]).toBeCloseTo(RACK_BOX[level].hi[axis], 3);
        }
        expect(rack.slotFrames?.[0].forward[1]).toBeCloseTo(Math.SQRT1_2, 2);
        expect(rack.slotFrames?.[0].forward[2]).toBeCloseTo(Math.SQRT1_2, 2);
        expect(() => hardware(chin, [SRM, SRM], level, SIZING)).toThrow(
          'One gun per connection point: ' + chin.id,
        );
        // The armour it bolts to survives the head loss.
        expect(attached(meshTree(parts), G.Upper, retained)).toBe(true);
        const roster = rosters.get(stockId)!;
        const verifier = createGalleryVerifier(
          body,
          table,
          level,
          TONNAGE,
          hardware,
        );
        expect(verifier.checkLoadout(roster.loadout)).toEqual([]);
        expect(verifier.checkSections()).toEqual([]);
        const input = {
          assetId: record.modelId,
          bodySurfaces: body,
          table,
          level,
          loadout: roster.loadout,
          tonnage: TONNAGE,
        };
        const fitted = assembleCustomMount(input, hardware);
        expect(surfaceDigest(fitted.surfaces)).toBe(
          variant.backRack![level].stockHash,
        );
        expect(fitted.placements).toEqual(
          assembleCustomMount(input).placements,
        );
        const lost = assembleCustomMount(
          { ...input, omittedSections },
          hardware,
        );
        expect(
          lost.placements.filter((p) => p.hardpointId === 'ct-front'),
        ).toHaveLength(1);
        // Any other loadout on the chin seat keeps its original hardware.
        for (const styles of [['laser.s2']] as const) {
          const plain = seatHardware(chin, styles, level, SIZING);
          const resolved = hardware(chin, styles, level, SIZING);
          expect(
            surfaceDigest([...resolved.supports, ...resolved.weapons.flat()]),
          ).toBe(surfaceDigest([...plain.supports, ...plain.weapons.flat()]));
        }
      }
    },
    240_000,
  );
}

itWithModels(
  'rejects forged rack evidence and a rack on any other print or variant',
  async () => {
    const { job, result, record, print, bodies, directory } = await load();
    const d = record.variants.find((v) => v.stockId === id('d'))!;
    const proof = d.backRack!;
    const forged = {
      ...d,
      backRack: {
        ...proof,
        board: { ...proof.board, hardwareHash: '0'.repeat(64) },
      },
    };
    expect(() => backRackHardware(record, forged, LEVELS[0])).toThrow(
      /back rack/i,
    );
    // A side mount could claim the SRM before the chin, invalidating the proof.
    const { board } = record.levels;
    const hardpoints = board.table.hardpoints.map((seat) =>
      seat.location === L.CENTER_TORSO && seat.extraPoint
        ? { ...seat, extraPoint: { ...seat.extraPoint, side: GunSide.Bottom } }
        : seat,
    );
    const diverted = {
      ...record,
      levels: {
        ...record.levels,
        board: { ...board, table: { ...board.table, hardpoints } },
      },
    };
    expect(() => backRackHardware(diverted, d, MountLevel.Board)).toThrow(
      /back rack/i,
    );
    const f = record.variants.find((v) => v.stockId === id('f'))!;
    expect(() =>
      backRackHardware(record, { ...f, backRack: proof }, LEVELS[0]),
    ).toThrow(/back rack/i);
    const variants = result.record.variants.map((r) =>
      r.stockId === id('d') ? forged : r,
    );
    expect(() =>
      verifyGalleryResult(
        job,
        { ...result, record: { ...result.record, variants } },
        false,
      ),
    ).toThrow(/back rack/i);
    const item = print.stock.find((s) => s.id === id('d'))!;
    const fit = (source: typeof print, stock: typeof item) =>
      fitVariantBackRack(
        job.body,
        source,
        stock,
        record.levels,
        bodies.studio,
        bodies.board,
        directory,
      );
    expect(fit(print, item)).toEqual(proof);
    expect(
      fit({ ...print, asset: { ...print.asset, designId: undefined } }, item),
    ).toBeUndefined();
    expect(fit(print, print.stock.find((s) => s.id === id('f'))!)).toBe(
      undefined,
    );
    expect(
      fit(print, {
        ...item,
        status: { ...item.status, weapons: item.status.weapons.slice(0, -1) },
      }),
    ).toBeUndefined();
  },
  240_000,
);

itWithModels(
  'keeps the stock-adjustment route closed to an identified print',
  async () => {
    const { job, record, print, rosters, bodies } = await load();
    expect(record.selection.identified).toBe(true);
    expect(canFitStockAdjustment(job.body)).toBe(false);
    for (const v of record.variants)
      expect(Object.hasOwn(v, 'stockAdjustment')).toBe(false);
    const d = record.variants.find((v) => v.stockId === id('d'))!;
    // Evidence moved onto the stock-adjustment route does not replay.
    const moved = {
      ...d,
      stockAdjustment: d.backRack as never,
    };
    expect(verifiedStockAdjustment(record, moved)).toBe(false);
    // On a registered family the identified guards stop the fit before
    // any resolver runs. Without them the Warhammer resolver is consulted.
    const resolve = warhammerHardware as jest.Mock;
    const roster = rosters.get(id('d'))!;
    const item = {
      ...print.stock.find((s) => s.id === id('d'))!,
      id: 'warhammer-whm-11t',
      roster,
      status: rosterStatus(roster, false),
    };
    const body = {
      ...job.body,
      referenceId: 'warhammer-whm-6r',
      variantIds: ['warhammer-whm-6r', 'warhammer-whm-11t'],
    };
    const attempt = (score: boolean, designId: string | undefined) =>
      fitStockAdjustment(
        body,
        {
          ...print,
          stockId: 'warhammer-whm-6r',
          score: { ...print.score, identified: score },
          asset: { ...print.asset, designId },
        },
        item,
        record.levels,
        bodies.studio,
        bodies.board,
      );
    resolve.mockClear();
    expect(attempt(true, print.asset.designId)).toBeUndefined();
    expect(attempt(true, undefined)).toBeUndefined();
    expect(attempt(false, print.asset.designId)).toBeUndefined();
    expect(resolve).not.toHaveBeenCalled();
    expect(attempt(false, undefined)).toBeUndefined();
    expect(resolve).toHaveBeenCalled();
    const replay = {
      ...record,
      referenceId: 'warhammer-whm-6r',
      stockId: 'warhammer-whm-6r',
      modelId: 'warhammer-whm-6r',
    };
    const proofs = Object.fromEntries(
      LEVELS.map((level) => [
        level,
        {
          carrierHash: record.levels[level].surfaceHash,
          stockHash: '1'.repeat(64),
          hardwareHash: '2'.repeat(64),
          hardpointIds: [],
        },
      ]),
    );
    const row = { ...d, stockId: 'warhammer-whm-11t', stockAdjustment: proofs };
    resolve.mockClear();
    expect(verifiedStockAdjustment(replay, row as never)).toBe(false);
    expect(resolve).not.toHaveBeenCalled();
    expect(
      verifiedStockAdjustment(
        { ...replay, selection: { ...replay.selection, identified: false } },
        row as never,
      ),
    ).toBe(false);
    expect(resolve).toHaveBeenCalled();
  },
  240_000,
);
