/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from '../gallery/stockAdjustment';
import type { IArtistStock, IMeasuredMouth } from '../gallery/stockPieces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { createGalleryVerifier } from '../gallery/verify';
import {
  WARHAMMER_STOCK_IDS,
  warhammerHardware,
} from '../gallery/warhammerHardware';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const donor = 'warhammer-whm-6r';
const ids = ['11t', '7cs', '7k', '7s', '8m'].map((s) => 'warhammer-whm-' + s);
const [mml, trio, , split, light] = ids;
/** What the table sizes leave open on today's seats, until the survey adds
 * points: the 11T's second arm gun, and two chest guns that now touch. */
const KNOWN_ISSUES: Readonly<Record<string, readonly string[]>> = {
  [mml]: [
    'missing:mount:Left Arm:light-ppc:0',
    'missing:mount:Right Arm:light-ppc:0',
  ],
  [trio]: ['collision:rt-front-2[0]/rt-front-4[0]'],
};

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [donor, ...ids]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const { record } = await prepareBody(job, recipes, directory, false);
  expect(record).toMatchObject({
    approved: false,
    modelId: 'warhammer-primitive',
    stockId: donor,
    checks: { paired: 3, requested: 9, geometry: false },
  });
  function input(stockId: string, level: MountLevel): IStockAdjustmentInput {
    return {
      tonnage: TONNAGE,
      referenceId: record.referenceId,
      modelId: record.modelId,
      donorId: record.stockId,
      stockId,
      level,
      table: record.levels[level].table,
      weapons: record.variants.find((v) => v.stockId === stockId)!.weapons,
    };
  }
  return { print, rosters, input };
}
let pending: ReturnType<typeof read> | undefined;
const load = () => (pending ??= read());

function first(ray: Ray, tree: ReturnType<typeof meshTree>): number {
  if (!ray.intersectsBox(tree.box)) return -Infinity;
  if (tree.items)
    return Math.max(
      -Infinity,
      ...tree.items.map(
        (t) =>
          ray.intersectTriangle(...t.pts, false, new Vector3())?.y ?? -Infinity,
      ),
    );
  return Math.max(first(ray, tree.l!), first(ray, tree.r!));
}
function clearOpening(
  mouth: IMeasuredMouth,
  mesh: readonly IMiniatureSurface[],
  mounted: ReturnType<typeof meshTree>,
) {
  const {
    origin: [x, y, z],
    radius: r,
  } = mouth;
  expect(mouth.direction).toEqual([0, 1, 0]);
  const own = meshTree(mesh);
  const rim = mesh
    .filter((s) => s.material === M.Weapon)
    .flatMap(({ positions: p }) => {
      const points = [];
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i + 1] - y) < 1e-5)
          points.push([p[i] - x, p[i + 2] - z]);
      return points;
    });
  for (const [a, b] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    expect(rim.some(([u, v]) => Math.hypot(u - a * r, v - b * r) < 1e-5)).toBe(
      true,
    );
  }
  for (const [u, v] of [
    [0, 0],
    [0.5, 0],
    [-0.5, 0],
    [0, 0.5],
    [0, -0.5],
  ]) {
    const ray = new Ray(
      new Vector3(x + u * r, y + 20, z + v * r),
      new Vector3(0, -1, 0),
    );
    const floor = first(ray, own);
    expect(Number.isFinite(floor)).toBe(true);
    expect(floor).toBeLessThan(y - 0.05);
    expect(first(ray, mounted)).toBeCloseTo(floor, 5);
  }
}
function extent(mesh: readonly IMiniatureSurface[]) {
  const { lo, hi } = groupBounds(mesh, G.Upper);
  return hi.map((v, i) => v - lo[i]);
}
for (const level of LEVELS) {
  itWithModels(
    'uses a tall MML grid and equal Streak bores on the real Warhammer plate on ' +
      level,
    async () => {
      const { print, input, rosters } = await load();
      const body = print[level].strip.surfaces;
      for (const id of ids.filter((x) => x !== light)) {
        const request = input(id, level);
        const { table } = request;
        const resolve: IArtistStock['hardware'] =
          warhammerHardware(request) ?? seatHardware;
        const loadout = rosters.get(id)!.loadout;
        const data = {
          tonnage: TONNAGE,
          bodySurfaces: body,
          assetId: request.modelId,
          level,
          table,
          loadout,
        };
        const fit = assembleCustomMount(data, resolve);
        expect(fit.placements).toEqual(assembleCustomMount(data).placements);
        const tree = meshTree(fit.surfaces);
        const launchers = fit.placements.filter(
          (p) =>
            p.style === 'streak.srm.s1.r2' || p.style === 'missile.mml.s1.r5',
        );
        expect(launchers).toHaveLength(id === mml ? 1 : id === trio ? 3 : 2);
        for (const p of launchers) {
          const seat = table.hardpoints.find((s) => s.id === p.hardpointId)!;
          const {
            weapons: [weapon],
            mouths = [],
            slotFrames,
          } = resolve(seat, [p.style], level, SIZING);
          expect(mouths).toHaveLength(id === mml ? 5 : 2);
          for (const mouth of mouths) {
            // The tubes take the table's size, whatever the printed bay holds.
            expect(2 * mouth.radius).toBeCloseTo(
              gunFactors(p.style, SIZING).mouth!,
              4,
            );
            clearOpening(mouth, weapon, tree);
          }
          if (seat.podFace) {
            const prior = extent(
              seatHardware(seat, [p.style], level, SIZING).weapons[0],
            );
            const next = extent(weapon);
            expect(next[0]).toBeCloseTo(prior[0], 2);
            expect(next[2]).toBeCloseTo(prior[2], 2);
            expect(crosses(meshTree(weapon), meshTree(body))).toBe(true);
            const columns = new Set(mouths.map((m) => m.origin[0].toFixed(4)));
            expect(columns.size).toBe(id === mml ? 2 : 1);
            if (id !== mml) {
              expect(next[1]).toBeCloseTo(prior[1], 5);
              const [a, b] = mouths;
              expect(Math.abs(a.origin[2] - b.origin[2])).toBeCloseTo(
                3.28215,
                4,
              );
            }
          }
          if (id === trio && seat.id === 'rt-front-4') {
            const rest = slotFrames![0];
            expect(rest.forward).toEqual(seat.anchor.rest.forward);
            expect(rest.up[2]).toBe(0);
            const contact = seatContact(seat);
            applyFrame(rest, [0, HEEL_INSET, 0]).forEach((v, i) =>
              expect(v).toBeCloseTo(contact[i], 5),
            );
          }
        }
        const found = createGalleryVerifier(
          body,
          table,
          level,
          TONNAGE,
          resolve,
        ).checkLoadout(loadout);
        expect([id, found]).toEqual([id, KNOWN_ISSUES[id] ?? []]);
        const omittedSections = sectionSubtree(S.RIGHT_TORSO, C.BIPED);
        const lost = { ...data, omittedSections };
        const damaged = assembleCustomMount(lost, resolve);
        expect(surfaceDigest(damaged.surfaces)).toBe(
          surfaceDigest(assembleCustomMount(lost).surfaces),
        );
        expect(
          damaged.placements.filter((p) => p.style === 'streak.srm.s1.r2'),
        ).toHaveLength(id === split ? 1 : 0);
      }
    },
    180000,
  );
  itWithModels(
    'leaves the 8M light Gauss to the table on ' + level,
    async () => {
      const { input } = await load();
      // The hand fit lengthened this gun from its opening; sizes are the table's.
      expect(warhammerHardware(input(light, level))).toBeUndefined();
    },
    180000,
  );
}

itWithModels(
  'declines unverified Warhammer stock, altered seats and missing cap evidence',
  async () => {
    const { input } = await load(),
      level = LEVELS[0];
    expect([...WARHAMMER_STOCK_IDS].sort()).toEqual(
      ids.filter((id) => id !== light).sort(),
    );
    const r = input(trio, level);
    expect(warhammerHardware(r)).toBeDefined();
    const changed = (
      request: IStockAdjustmentInput,
      key: string,
      transform: (s: ISeatHardpoint) => ISeatHardpoint,
    ) => ({
      ...request,
      table: {
        ...request.table,
        hardpoints: request.table.hardpoints.map((s) =>
          s.id === key ? transform(s) : s,
        ),
      },
    });
    for (const request of [
      { ...r, referenceId: r.modelId },
      { ...r, modelId: r.referenceId },
      { ...r, donorId: light },
      { ...r, stockId: donor },
      { ...r, weapons: r.weapons.slice(1) },
      { ...r, weapons: r.weapons.map((w) => ({ ...w, isRearMounted: true })) },
      {
        ...r,
        weapons: r.weapons.map((w) => ({ ...w, instanceId: 'duplicate' })),
      },
      changed(r, 'rt-front', (s) => ({
        ...s,
        podFace: { ...s.podFace!, cutCap: undefined },
      })),
      changed(r, 'rt-front-4', (s) => ({ ...s, section: S.RIGHT_UPPER_ARM })),
      changed(r, 'rt-front-4', (s) => ({ ...s, collarFront: 0 })),
      changed(r, 'rt-front-4', (s) => ({
        ...s,
        anchor: {
          ...s.anchor,
          rest: { ...s.anchor.rest, forward: [1, 1, 0] },
        },
      })),
      changed(r, 'rt-front-4', (s) => ({
        ...s,
        anchor: {
          ...s.anchor,
          rest: { ...s.anchor.rest, origin: [12, NaN, 37] },
        },
      })),
    ])
      expect(warhammerHardware(request)).toBeUndefined();
  },
  180000,
);
