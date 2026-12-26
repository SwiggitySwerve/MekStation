/** @spec docs/miniature-weapon-mounts.md */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Box3, Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  drumRows,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  GunSide,
  HardpointFacing,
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

import { measureLevel } from '../gallery/measure';
import { detailComparison } from '../gallery/registration';
import { createGalleryVerifier } from '../gallery/verify';
import { crosses, meshTree } from '../mounts/checks';
import { weaponSizeFailures } from '../weaponSizeCheck';
import {
  checkOrdinaryGuns,
  laser,
  row,
  sections,
  trianglesOnlyIn,
} from './galleryGuns.test-support';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { GRIFFIN_JET_AXIS, GRIFFIN_JETS } from './griffinJets.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'griffin-grf-1n';
const assetId = 'griffin-original';
const load = galleryPrintFixture(reference);
const installed = LEVELS.some((level) =>
  existsSync(
    join(__dirname, '../../../public/miniatures', assetFile(assetId, level)),
  ),
);
const withPrint =
  installed || process.env.MEKSTATION_REQUIRE_MODELS === '1' ? it : it.skip;
jest.setTimeout(240_000);

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const input = {
    asset,
    geometry,
    body,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    views: false,
  };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  return { stock, tonnage: body.tonnage, studio: high, board: low };
}
let cache: ReturnType<typeof measure> | undefined;
const measured = () => (cache ??= measure());

const full = sections.flatMap(([loc, n]) => row(loc, Array(n).fill(laser)));
const rear = [L.CENTER_TORSO, L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((loc) =>
  row(loc, [laser]).map((gun) => ({ ...gun, isRearMounted: true })),
);
type Tree = ReturnType<typeof meshTree>;
type Level = Awaited<ReturnType<typeof measure>>[MountLevel];

// Subtract the triangles left after losing the section. Remove its children
// first so a forearm cannot count the hand or a torso count the arm.
function sectionTrees({ surfaces, record: { table } }: Level) {
  const without = (...roots: S[]) =>
    segmentBodySurfaces(
      surfaces,
      roots.flatMap((s) => sectionSubtree(s, table.configuration)),
      table.sectionCuts,
    ).surfaces;
  const children = new Map<S, S>([
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
    [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
    [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
    [S.LEFT_FOREARM, S.LEFT_HAND],
    [S.RIGHT_FOREARM, S.RIGHT_HAND],
    [S.LEFT_THIGH, S.LEFT_SHIN],
    [S.RIGHT_THIGH, S.RIGHT_SHIN],
    [S.LEFT_SHIN, S.LEFT_FOOT],
    [S.RIGHT_SHIN, S.RIGHT_FOOT],
  ]);
  const trees = new Map<
    S,
    { readonly tree: Tree; readonly mesh: readonly IMiniatureSurface[] }
  >();
  return (section: S) => {
    const existing = trees.get(section);
    if (existing) return existing;
    const child = children.get(section);
    const mesh =
      section === S.CENTER_TORSO
        ? without(S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO).filter(
            (s) => s.group === G.Upper,
          )
        : trianglesOnlyIn(child ? without(child) : surfaces, without(section));
    const found = { tree: meshTree(mesh), mesh };
    trees.set(section, found);
    return found;
  };
}

function depth(tree: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(tree.box)) return Infinity;
  if (tree.items)
    return Math.min(
      Infinity,
      ...tree.items.map(({ pts }) =>
        ray.intersectTriangle(...pts, false, hit)
          ? hit.distanceTo(ray.origin)
          : Infinity,
      ),
    );
  return Math.min(depth(tree.l!, ray, hit), depth(tree.r!, ray, hit));
}

/** The axis from the armor to the gun, and its direction on that axis. */
const lies = (side?: GunSide): readonly [0 | 1 | 2, number] => {
  if (side === undefined) return [1, 1];
  if (side === GunSide.Bottom) return [2, 1];
  return [0, side === GunSide.Left ? 1 : -1];
};

/** From the soles to the tips of the aerials. */
const heightOf = ({ surfaces }: Level) =>
  groupBounds(surfaces, G.Upper).hi[2] - groupBounds(surfaces, G.Lower).lo[2];

// Sample the actual rear face of the bracket. Armor which ends before that
// face leaves a gap behind it. A bracket on a post rests on the foot of the
// post alone, which is its lowest part.
function backing(plate: Tree, armor: Tree, side?: GunSide, post = false) {
  const { min, max } = plate.box;
  const [axis, sign] = lies(side);
  const [u, v] = [0, 1, 2].filter((i) => i !== axis);
  const ray = new Ray(),
    hit = new Vector3(),
    n = 12;
  let supported = 0,
    samples = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const at = (d: number, k: number) =>
        min.getComponent(d) +
        ((max.getComponent(d) - min.getComponent(d)) * (k + 0.5)) / n;
      ray.origin.setComponent(u, at(u, i)).setComponent(v, at(v, j));
      ray.origin.setComponent(
        axis,
        (sign < 0 ? max : min).getComponent(axis) - sign * 0.1,
      );
      ray.direction.set(0, 0, 0).setComponent(axis, sign);
      const back = depth(plate, ray, hit);
      if (!Number.isFinite(back) || (post && back > 1)) continue;
      samples++;
      const travel = max.getComponent(axis) - min.getComponent(axis) + 0.2;
      ray.origin.addScaledVector(ray.direction, travel);
      ray.direction.negate();
      if (depth(armor, ray, hit) <= travel - back + 0.001) supported++;
    }
  return samples ? supported / samples : 0;
}

// A box of free travel behind each outlet. Check the faces too, as a long
// barrel can cross between vertices.
function exhausts(scale: number) {
  const axis = new Vector3(...GRIFFIN_JET_AXIS).normalize();
  const right = new Vector3(1, 0, 0);
  const up = new Vector3().crossVectors(axis, right);
  return GRIFFIN_JETS.map(({ part, middle, half }) => {
    const origin = new Vector3(...middle).multiplyScalar(scale);
    const [w, h] = half.map((v) => v * scale);
    const plume = new Box3(new Vector3(-w, -h, 0.05), new Vector3(w, h, 8 * h));
    const triangle = new Triangle();
    return ({ positions, indices }: IMiniatureSurface) => {
      const project = (p: Vector3, i: number) => {
        p.fromArray(positions, indices[i] * 3).sub(origin);
        p.set(right.dot(p), up.dot(p), axis.dot(p));
      };
      for (let i = 0; i < indices.length; i += 3) {
        project(triangle.a, i);
        project(triangle.b, i + 1);
        project(triangle.c, i + 2);
        if (plume.intersectsTriangle(triangle)) return [part];
      }
      return [];
    };
  });
}

withPrint(
  'fits every ranged weapon and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(55);
    expect(stock).toHaveLength(23);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(85);
    expect(
      detailComparison(
        studio.record.table.hardpoints,
        board.record.table.hardpoints,
      ).filter((d) => d.issue),
    ).toEqual([]);
    for (const { variant, loadout } of [
      ...stock.map(({ id, roster }) => ({
        variant: id,
        loadout: roster.loadout,
      })),
      { variant: 'battery', loadout: full },
    ]) {
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
    }
  },
);

for (const level of LEVELS) {
  withPrint(
    'lays every right launcher beside the head in a round housing of its own size on ' +
      level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      const own = sectionTrees(found);
      const scale = heightOf(found) / 100;
      const helmet = own(S.HEAD).tree.box;
      const drums: string[] = [];
      for (const { id, roster } of stock)
        assembleCustomMount(
          {
            assetId,
            level,
            tonnage,
            table,
            loadout: roster.loadout,
            bodySurfaces: [],
          },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            const [style] = styles;
            if (seat.location !== L.RIGHT_TORSO || !style || !drumRows(style))
              return hardware;
            const [drum] = hardware.weapons;
            const { lo, hi } = groupBounds(drum, seat.group);
            const [x, z] = [0, 2].map((i) => (lo[i] + hi[i]) / 2);
            const R = (hi[0] - lo[0]) / 2;
            drums.push(
              [id, launcherOpenings(style), (R / scale).toFixed(1)].join(' '),
            );
            expect(x / scale).toBeCloseTo(13.75, 1);
            if (style === 'missile.lrm.s2.r10') {
              // Narrower than the helmet and level with its dome, 88.3 high.
              expect(R).toBeLessThan(helmet.max.x * 0.65);
              expect((z + R) / scale).toBeCloseTo(88.7, 0);
            }
            const far = drum.flatMap(({ positions }) =>
              Array.from({ length: positions.length / 3 }, (_, i) =>
                Math.hypot(positions[3 * i] - x, positions[3 * i + 2] - z),
              ),
            );
            expect(Math.max(...far) / R).toBeLessThan(1.06);
            const gun = meshTree([...drum, ...hardware.supports]);
            expect(crosses(gun, own(S.HEAD).tree)).toBe(false);
            expect(crosses(gun, own(S.RIGHT_UPPER_ARM).tree)).toBe(false);
            return hardware;
          },
        );
      // Version, tubes and radius of the housing.
      expect(drums.sort()).toEqual([
        'griffin-c 10 5.1',
        'griffin-grf-1ds 20 7.1',
        'griffin-grf-1m 20 7.1',
        'griffin-grf-1n 10 5.1',
        'griffin-grf-2n 6 5.0',
        'griffin-grf-2n2 6 5.0',
        'griffin-grf-3m 20 7.1',
        'griffin-grf-3n 10 5.1',
        'griffin-grf-5k 10 5.1',
        'griffin-grf-5m 10 5.1',
        'griffin-grf-6cs 15 6.1',
        'griffin-grf-6r 1 3.1',
        'griffin-grf-6s 15 6.1',
        'griffin-grf-6s2 15 6.1',
      ]);
    },
  );
  withPrint(
    'carries the hand gun of the GRF-1N level above the right fist on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      const fist = sectionTrees(found)(S.RIGHT_HAND).tree.box;
      const { roster } = stock.find(({ id }) => id === reference)!;
      const { placements } = assembleCustomMount(
        {
          assetId,
          level,
          tonnage,
          table,
          loadout: roster.loadout,
          bodySurfaces: [],
        },
        (seat, styles, at, size) => {
          const hardware = seatHardware(seat, styles, at, size);
          if (seat.location !== L.RIGHT_ARM || !styles.length) return hardware;
          const { lo, hi } = groupBounds(hardware.weapons[0], seat.group);
          const x = (lo[0] + hi[0]) / 2;
          expect(x).toBeGreaterThan(fist.min.x);
          expect(x).toBeLessThan(fist.max.x);
          expect(lo[2]).toBeGreaterThan(fist.max.z);
          expect(lo[2] - fist.max.z).toBeLessThan(1.5);
          expect(hi[1]).toBeGreaterThan(fist.max.y + 3);
          return hardware;
        },
      );
      expect(
        placements.map((p) => p.hardpointId + ' ' + p.style).sort(),
      ).toEqual(['ra-front ppc.s2', 'rt-04-drum missile.lrm.s2.r10']);
    },
  );
  withPrint(
    'clears ordinary guns, mixed racks and stock on ' + level,
    async () => {
      const {
        tonnage,
        [level]: { record, stockIssues, stockBacks, surfaces },
      } = await measured();
      expect(record.table.chassisId).toBe(assetId);
      expect(stockIssues.flat()).toEqual([]);
      expect(stockBacks.flat()).toEqual([]);
      expect([
        ...record.removals,
        ...record.issues,
        ...record.registrationIssues,
        ...record.sectionIssues,
        ...record.customIssues,
        ...record.probeIssues,
      ]).toEqual([]);
      // The body is built bare, so nobody looks for a gun to take off.
      expect(record.warnings).toEqual([]);
      const verifier = createGalleryVerifier(
        surfaces,
        record.table,
        level,
        tonnage,
      );
      checkOrdinaryGuns(verifier);
      expect(verifier.checkLoadout(rear)).toEqual([]);
      for (const [location, n] of sections) {
        const seats = record.table.hardpoints.filter(
          (h) => h.location === location && h.facing === HardpointFacing.FRONT,
        );
        expect(seats).toHaveLength(n);
        for (const seat of seats) {
          const { forward, up } = seat.anchor.rest;
          expect([seat.id, forward, up]).toEqual([
            seat.id,
            [0, 1, 0],
            [0, 0, 1],
          ]);
          expect(seat.supportMaterial).toBe(M.Armor);
        }
      }
    },
  );
  withPrint(
    'keeps stock brackets and all 47 places on their own armor, clear of glass and jets on ' +
      level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const {
        surfaces,
        record: { table },
      } = found;
      const own = sectionTrees(found);
      const visor = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      const jets = exhausts(heightOf(found) / 100);
      const checked = new Set<string>();
      for (const { id, loadout, count } of [
        ...stock.map(({ id, roster, status }) => ({
          id,
          loadout: roster.loadout,
          count: status.weapons.length,
        })),
        { id: 'battery', loadout: full, count: 47 },
        { id: 'rear', loadout: rear, count: 3 },
      ]) {
        const { placements, leftOff } = assembleCustomMount(
          { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            expect(styles).toHaveLength(1);
            const frame = hardware.slotFrames?.[0] ?? seat.anchor.rest;
            if (seat.section === S.HEAD || seat.section === S.CENTER_TORSO)
              expect(frame.origin[0]).toBe(0);
            const key = [seat.id, styles[0]].join('/');
            if (checked.has(key)) return hardware;
            checked.add(key);
            const armor = own(seat.section);
            const all = [...hardware.supports, ...hardware.weapons[0]];
            expect([key, crosses(meshTree(all), armor.tree)]).toEqual([
              key,
              true,
            ]);
            if (id !== 'battery' && id !== 'rear') {
              // The housing of the heavy arm gun lies on top of the forearm.
              const side =
                seat.id === 'ra-front' ? GunSide.Bottom : seat.extraPoint?.side;
              if (side) expect(hardware.supports).toHaveLength(1);
              const local = invertFrame(seat.anchor.rest);
              const behind = meshTree(transformByFrame(armor.mesh, local));
              for (const plate of transformByFrame(hardware.supports, local)) {
                const share = backing(
                  meshTree([plate]),
                  behind,
                  side,
                  !!(seat.extraPoint?.side && seat.saddle),
                );
                expect([key, share >= 0.8]).toEqual([key, true]);
              }
              if (seat.section !== S.HEAD)
                expect([
                  key,
                  crosses(meshTree(hardware.weapons[0]), own(S.HEAD).tree),
                ]).toEqual([key, false]);
            }
            const { lo, hi } = groupBounds(all, seat.group);
            const obscures =
              lo[0] < visor.hi[0] &&
              hi[0] > visor.lo[0] &&
              lo[2] < visor.hi[2] &&
              hi[2] > visor.lo[2] &&
              hi[1] > visor.hi[1];
            expect([key, obscures]).toEqual([key, false]);
            for (const jet of jets)
              expect([key, all.flatMap(jet)]).toEqual([key, []]);
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(count);
      }
    },
  );
}
