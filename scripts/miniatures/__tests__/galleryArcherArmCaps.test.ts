/**
 * The ARC-7L carries no arm weapons (mm-data 50f7efef,
 * data/mekfiles/meks/3085u/Phoenix/Archer ARC-7L.mtf:60-92), and a custom
 * Archer may leave an arm empty. Trimming the printed sleeve off each
 * forearm left a dark lug with an open round bore. Armour closes it: flat
 * on the old face, where the stock breeches sit, with a raised plate in the
 * middle that hides nothing a stock weapon showed in front of that face,
 * seen along the bore. It leaves with the forearm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isPrimarySeat } from '@/components/gameplay/miniatureHierarchy/hardpoints';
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

import type { IBarrelAxis } from '../gallery/barrelAxis';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { selectGalleryPrint } from '../gallery/selection';
import { stockAdjustmentHardware } from '../gallery/stockAdjustment';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { ARCHER_VARIANTS, archerId } from './archerBody.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;

type Mesh = readonly IMiniatureSurface[];
const arms = [
  [L.LEFT_ARM, 'la-front'],
  [L.RIGHT_ARM, 'ra-front'],
] as const;
// Measured on both arms of both meshes: the sleeve is trimmed 1.905 behind
// its muzzle, and the round bore, 0.52 across the axis, runs 0.63 further.
const LUG = -1.905,
  RADIUS = 0.5;

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ARCHER_VARIANTS);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ARCHER_VARIANTS)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const { record } = await prepareBody(job, recipes, directory, false);
  return { rosters, print, record };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

/** Coordinates on the old muzzle: across, ahead of it, and up the lug. */
function onMuzzle({ frame }: IBarrelAxis) {
  const origin = new Vector3(...frame.origin),
    n = new Vector3(...frame.forward),
    up = new Vector3(...frame.up),
    right = n.clone().cross(up);
  return (p: Float32Array, i: number) => {
    const v = new Vector3().fromArray(p, 3 * i).sub(origin);
    return new Vector3(v.dot(right), v.dot(n), v.dot(up));
  };
}
type Place = ReturnType<typeof onMuzzle>;

interface IFace {
  readonly pts: readonly [Vector3, Vector3, Vector3];
  readonly material: M;
}

/** Upper-group faces around one lug, in the muzzle's own coordinates. */
function around(mesh: Mesh, place: Place): IFace[] {
  const out: IFace[] = [];
  for (const { group, material, positions, indices } of mesh) {
    if (group !== G.Upper) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const pts = [0, 1, 2].map((k) => place(positions, indices[i + k]));
      const [a, b, c] = pts;
      if (pts.some((p) => p.length() < 5))
        out.push({ pts: [a, b, c], material });
    }
  }
  return out;
}

/** The frontmost face at one point of the lug, looking down its bore. */
function front(faces: readonly IFace[], x: number, z: number) {
  let depth = -Infinity,
    material: M | undefined;
  for (const { pts, material: m } of faces) {
    const [a, b, c] = pts;
    const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (Math.abs(area) < 1e-9) continue;
    const u = ((x - a.x) * (c.z - a.z) - (z - a.z) * (c.x - a.x)) / area,
      v = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) / area;
    if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
    const y = a.y + u * (b.y - a.y) + v * (c.y - a.y);
    if (y > depth) {
      depth = y;
      material = m;
    }
  }
  return { depth, material };
}

/** Points all over the hexagonal lug. The artist's own sleeve is a prism,
 * so its section gives the outline without consulting the stripped mesh.
 * Take it halfway along: nearer the root part of it is painted as armour. */
function lugGrid(original: Mesh, place: Place, margin: number) {
  const rim: Vector3[] = [],
    slice = LUG / 2;
  for (const { material, pts } of around(original, place))
    if (material === M.Weapon)
      pts.forEach((a, k) => {
        const b = pts[(k + 1) % 3];
        if ((a.y - slice) * (b.y - slice) >= 0) return;
        const p = a.clone().lerp(b, (slice - a.y) / (b.y - a.y)),
          r = Math.hypot(p.x, p.z);
        // Outside the bore, inside the sleeve's side pegs.
        if (r > 0.7 && r < 1.3) rim.push(p);
      });
  expect(rim.length).toBeGreaterThan(6);
  // Support function of the convex outline, sampled finely enough for six
  // straight sides.
  const sides = Array.from({ length: 180 }, (_, i) => {
    const a = (i * Math.PI) / 90,
      x = Math.cos(a),
      z = Math.sin(a);
    return { x, z, d: Math.max(...rim.map((p) => p.x * x + p.z * z)) };
  });
  const points: (readonly [number, number])[] = [];
  for (let x = -1.45; x <= 1.45; x += 0.07)
    for (let z = -1.45; z <= 1.45; z += 0.07)
      if (sides.every((s) => x * s.x + z * s.z < s.d - margin))
        points.push([x, z]);
  return points;
}
const key = (p: Vector3) =>
  p
    .toArray()
    .map((v) => v.toFixed(4))
    .join();

for (const level of LEVELS) {
  itWithModels(
    'closes both stripped Archer lugs with a solid armour cap on ' + level,
    async () => {
      const { print } = await load();
      const { original, strip, paired } = print[level];
      const mesh = stripMesh(strip.surfaces, G.Upper);
      // The cap is part of the forearm casting, not a loose plate.
      expect(mesh.shells).toHaveLength(5);
      for (const [location] of arms) {
        const place = onMuzzle(
          paired.find((r) => r.location === location)!.axis!,
        );
        const faces = around(strip.surfaces, place);
        // A raised plate over the old bore.
        const face = front(faces, 0, 0);
        expect([location, face.material]).toEqual([location, M.Armor]);
        expect(face.depth).toBeGreaterThan(LUG + 0.08);
        expect(face.depth).toBeLessThan(LUG + 0.2);
        const whole = lugGrid(original, place, 0.02),
          middle = whole.filter(([x, z]) => Math.hypot(x, z) < 0.4),
          inner = new Set(lugGrid(original, place, 0.3).map(String)),
          edge = whole.filter((p) => !inner.has(String(p)));
        expect(middle.length).toBeGreaterThan(80);
        expect(edge.length).toBeGreaterThan(100);
        for (const [x, z] of middle)
          expect([x, z, front(faces, x, z).depth]).toEqual([
            x,
            z,
            expect.closeTo(face.depth, 3),
          ]);
        // Flat on the old face around it, where the breeches sit.
        for (const [x, z] of edge)
          expect([x, z, front(faces, x, z).depth]).toEqual([
            x,
            z,
            expect.closeTo(LUG, 2),
          ]);
        // Armour right up to the outline: no bore and no dark collar.
        for (const [x, z] of whole) {
          const hit = front(faces, x, z);
          expect([x, z, hit.material]).toEqual([x, z, M.Armor]);
          expect(hit.depth).toBeGreaterThan(LUG - 0.02);
        }
        // The hidden bore is gone, floor and walls. The cap's own faces
        // lie wholly inside the lug's outline.
        const cap = faces.filter((f) =>
          f.pts.every(
            (p) =>
              Math.hypot(p.x, p.z) < 1.35 &&
              p.y > LUG - 0.02 &&
              p.y < LUG + 0.3,
          ),
        );
        expect(
          faces.filter((f) =>
            f.pts.every(
              (p) =>
                Math.hypot(p.x, p.z) < RADIUS * 1.1 &&
                p.y < LUG - 0.1 &&
                p.y > LUG - 0.7,
            ),
          ),
        ).toEqual([]);
        // Watertight and consistently wound: every edge has one face in
        // each direction.
        const edges = new Map<string, number>();
        const add = (a: string, b: string) =>
          edges.set(a + '|' + b, (edges.get(a + '|' + b) ?? 0) + 1);
        for (const { pts } of faces)
          pts.forEach((p, k) => add(key(p), key(pts[(k + 1) % 3])));
        expect(cap.length).toBeGreaterThan(100);
        for (const { pts } of cap)
          pts.forEach((p, k) => {
            const a = key(p),
              b = key(pts[(k + 1) % 3]);
            expect([
              a,
              b,
              edges.get(a + '|' + b),
              edges.get(b + '|' + a),
            ]).toEqual([a, b, 1, 1]);
          });
      }
    },
    240000,
  );

  itWithModels(
    'hides nothing a stock arm weapon showed in front of the lug on ' + level,
    async () => {
      const { print, rosters, record } = await load();
      const { original, strip, paired } = print[level];
      const { table } = record.levels[level];
      for (const id of ARCHER_VARIANTS) {
        const variant = record.variants.find((v) => v.stockId === id)!;
        const hardware =
          stockAdjustmentHardware(record, variant, level) ?? seatHardware;
        const guns = new Map<string, IMiniatureSurface[]>();
        assembleCustomMount(
          {
            assetId: record.modelId,
            level,
            table,
            bodySurfaces: strip.surfaces,
            loadout: rosters.get(id)!.loadout,
            tonnage: TONNAGE,
          },
          (seat, styles, l, sizing) => {
            const fitted = hardware(seat, styles, l, sizing);
            guns.set(seat.id, fitted.weapons.flat());
            return fitted;
          },
        );
        for (const [location, seatId] of arms) {
          const gun = guns.get(seatId) ?? [];
          // A lone launcher rides above the sleeve and leaves its cap exposed.
          const sideOnly = ['5w', '6s', '7s'].map(archerId).includes(id);
          const top = guns.get(seatId.slice(0, 2) + '-01-top') ?? [];
          expect([id, seatId, gun.length > 0, top.length > 0]).toEqual([
            id,
            seatId,
            id !== archerId('7l') && !sideOnly,
            sideOnly || id === archerId('5s') || id === archerId('6w'),
          ]);
          if (!gun.length) continue;
          const place = onMuzzle(
            paired.find((r) => r.location === location)!.axis!,
          );
          const cap = around(strip.surfaces, place),
            weapon = around(gun, place);
          let covered = 0;
          for (const [x, z] of lugGrid(original, place, 0.02)) {
            const plate = front(cap, x, z).depth;
            // Only where the cap now stands proud of the old face.
            if (plate < LUG + 0.01) continue;
            const hit = front(weapon, x, z).depth;
            // Behind the old face, the lug or its bore already held it.
            if (hit <= LUG) continue;
            covered++;
            // Closer than this and the two would fight for the same pixels.
            expect([id, x, z, hit - plate > 0.02]).toEqual([id, x, z, true]);
          }
          expect([id, seatId, covered > 50]).toEqual([id, seatId, true]);
        }
      }
    },
    240000,
  );

  itWithModels(
    'takes the Archer cap away with its own forearm only on ' + level,
    async () => {
      const { print, record } = await load();
      const { strip, paired } = print[level];
      const { sectionCuts } = record.levels[level].table;
      const roots = [...new Set(sectionCuts!.map((c) => c.section))];
      for (const [location, forearm] of [
        [L.LEFT_ARM, S.LEFT_FOREARM],
        [L.RIGHT_ARM, S.RIGHT_FOREARM],
      ] as const) {
        const place = onMuzzle(
          paired.find((r) => r.location === location)!.axis!,
        );
        const capFaces = (mesh: Mesh) =>
          around(mesh, place).filter(
            (f) =>
              f.material === M.Armor &&
              f.pts.every(
                (p) => Math.hypot(p.x, p.z) < 1.35 && Math.abs(p.y - LUG) < 0.3,
              ),
          ).length;
        const intact = capFaces(strip.surfaces);
        expect(intact).toBeGreaterThan(100);
        const losing = roots.filter((r) =>
          sectionSubtree(r, C.BIPED).includes(forearm),
        );
        expect(losing.length).toBeGreaterThanOrEqual(3);
        for (const root of roots) {
          const { after, selected } = loseSections(
            strip.surfaces,
            [root],
            sectionCuts!,
            C.BIPED,
          );
          expect([root, capFaces(after)]).toEqual([
            root,
            losing.includes(root) ? 0 : intact,
          ]);
          expect([
            root,
            countOpenSeams(strip.surfaces, after, selected),
          ]).toEqual([root, 0]);
        }
      }
    },
    240000,
  );
}

itWithModels(
  'prepares the capped Archer for all eighteen variants',
  async () => {
    const { print, record } = await load();
    expect(record.modelId).toBe('archer-primitive');
    expect(record.variants).toHaveLength(18);
    await expectListedGaps(record);
    for (const level of LEVELS) {
      const { surfaceHash, sectionIssues, customIssues } = record.levels[level];
      expect(surfaceHash).toBe(surfaceDigest(print[level].strip.surfaces));
      expect(sectionIssues).toEqual([]);
      expect(customIssues).toEqual([]);
    }
    // The cap preserves both measured seats beneath the new wrist saddles.
    for (const level of LEVELS) {
      const { hardpoints } = record.levels[level].table;
      for (const [side, id] of [
        [-1, 'la-front'],
        [1, 'ra-front'],
      ] as const) {
        const seat = hardpoints.find((h) => h.id === id)!;
        const original = seat.moved!.was;
        if (!isPrimarySeat(original))
          throw Error(id + ' lost its measured seat');
        const { anchor, barrelFit } = original;
        expect(seat.anchor.rest.origin).toEqual([side * 20.35, 7.07, 26.92]);
        const [x, y, z] = anchor.rest.origin;
        expect(x).toBeCloseTo(side * 19.7222, 3);
        expect(y).toBeCloseTo(side < 0 ? 7.0204 : 7.0314, 3);
        expect(z).toBeCloseTo(26.9134, 3);
        expect(barrelFit!.width).toBeCloseTo(2.3458, 3);
        expect(barrelFit!.height).toBeCloseTo(2.8879, 3);
        expect(barrelFit!.front).toBeCloseTo(3.4146, 3);
      }
    }
    // No variant has hand-fitted stock hardware, and the carrier stands on
    // its four removed roots.
    expect(record.variants.filter((v) => 'stockAdjustment' in v)).toEqual([]);
    for (const level of LEVELS)
      expect(
        record.levels[level].removals.map((r) => r.location).sort(),
      ).toEqual([L.LEFT_ARM, L.LEFT_TORSO, L.RIGHT_ARM, L.RIGHT_TORSO]);
  },
  240000,
);
