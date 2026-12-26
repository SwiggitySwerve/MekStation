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
import { ENFORCER_EXHAUSTS } from './enforcerExhausts.test-support';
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

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'enforcer-enf-4r';
const assetId = 'enforcer-original';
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

/** The glass of the cockpit. The lamp on the brow lies above it. */
function visorOf(found: Level) {
  const top = 0.88 * heightOf(found);
  const lo = [Infinity, Infinity, Infinity],
    hi = lo.map((v) => -v);
  for (const { material, positions } of found.surfaces) {
    if (material !== M.Eye) continue;
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i + 2] > top) continue;
      for (const axis of [0, 1, 2]) {
        lo[axis] = Math.min(lo[axis], positions[i + axis]);
        hi[axis] = Math.max(hi[axis], positions[i + axis]);
      }
    }
  }
  return { lo, hi };
}

/** From the soles to the tip of the aerial. */
const heightOf = ({ surfaces }: Level) =>
  groupBounds(surfaces, G.Upper).hi[2] - groupBounds(surfaces, G.Lower).lo[2];

/** How many shells of armor a point is in. The faces ahead of it which look
 * away close a shell around it, the others open one farther on. */
function shellsAround(tree: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(tree.box)) return 0;
  if (!tree.items)
    return shellsAround(tree.l!, ray, hit) + shellsAround(tree.r!, ray, hit);
  let shells = 0;
  for (const { pts } of tree.items) {
    if (!ray.intersectTriangle(...pts, false, hit)) continue;
    const normal = new Triangle(...pts).getNormal(hit);
    shells += Math.sign(normal.dot(ray.direction));
  }
  return shells;
}

// Sample the actual rear face of the bracket. It rests on its armor where that
// face is inside it, so a gun sunk in a sleeve or a housing counts as held too.
function backing(plate: Tree, armor: Tree, side?: GunSide) {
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
      if (!Number.isFinite(back)) continue;
      samples++;
      ray.origin.addScaledVector(ray.direction, back);
      if (shellsAround(armor, ray, hit) > 0) supported++;
    }
  return samples ? supported / samples : 0;
}

// A box of free travel behind each outlet. Check the faces too, as a long
// barrel can cross between vertices.
function exhaust(scale: number) {
  const axis = new Vector3(...ENFORCER_EXHAUSTS.axis).normalize();
  const right = new Vector3(1, 0, 0);
  const up = new Vector3().crossVectors(axis, right);
  const [w, h] = ENFORCER_EXHAUSTS.half.map((v) => v * scale);
  const plume = new Box3(new Vector3(-w, -h, 0.05), new Vector3(w, h, 4 * h));
  const outlets = ENFORCER_EXHAUSTS.outlets.map(({ middle }) =>
    new Vector3(...middle).multiplyScalar(scale),
  );
  const triangle = new Triangle();
  return ({ positions, indices }: IMiniatureSurface) =>
    outlets.some((origin) => {
      const project = (p: Vector3, i: number) => {
        p.fromArray(positions, indices[i] * 3).sub(origin);
        p.set(right.dot(p), up.dot(p), axis.dot(p));
      };
      for (let i = 0; i < indices.length; i += 3) {
        project(triangle.a, i);
        project(triangle.b, i + 1);
        project(triangle.c, i + 2);
        if (plume.intersectsTriangle(triangle)) return true;
      }
      return false;
    });
}

withPrint(
  'fits every ranged weapon and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(50);
    expect(stock).toHaveLength(4);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(11);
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
    'carries the three guns of the ENF-4R where the drawing shows them on ' +
      level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      const own = sectionTrees(found);
      const scale = heightOf(found) / 100;
      const { roster } = stock.find(({ id }) => id === reference)!;
      const guns = new Map<string, { middle: number[]; ends: number[][] }>();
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
          if (!styles.length) return hardware;
          const { lo, hi } = groupBounds(hardware.weapons[0], seat.group);
          const ends = [lo, hi].map((p) => p.map((v) => v / scale));
          const middle = ends[0].map((v, i) => (v + ends[1][i]) / 2);
          guns.set([seat.section, styles[0]].join(' '), { middle, ends });
          return hardware;
        },
      );
      const cannon = S.RIGHT_FOREARM + ' autocannon.s2.r10';
      const large = S.LEFT_FOREARM + ' laser.s3';
      const little = S.LEFT_TORSO + ' laser.s1';
      expect(Array.from(guns.keys()).sort()).toEqual(
        [cannon, large, little].sort(),
      );
      const near = (gun: string, x: number, z: number) => {
        const { middle, ends } = guns.get(gun)!;
        expect([gun, Math.hypot(middle[0] - x, middle[2] - z) < 1]).toEqual([
          gun,
          true,
        ]);
        return ends;
      };
      // The autocannon lies on the tray and ends just ahead of its tip.
      const [breech, muzzle] = near(cannon, 24.5, 65.2);
      const tip = own(S.RIGHT_FOREARM).tree.box.max.y / scale;
      expect(muzzle[1]).toBeGreaterThan(tip + 0.5);
      expect(muzzle[1]).toBeLessThan(tip + 3);
      const trayTop = 62.2;
      expect(Math.abs(breech[2] - trayTop)).toBeLessThan(0.6);
      // The barrel of the large laser comes out of the round sleeve, and its
      // housing stays inside.
      const [back, front] = near(large, -24.5, 64.5);
      const sleeve = own(S.LEFT_FOREARM).tree.box.max.y / scale;
      expect(back[1]).toBeLessThan(sleeve - 5.5);
      expect(front[1]).toBeGreaterThan(sleeve + 6);
      // The small laser looks out of the ring at the lower left of the chest.
      const [inside, lens] = near(little, -5.4, 64.8);
      const ring = own(S.LEFT_TORSO).tree.box.max.y / scale;
      expect(inside[1]).toBeLessThan(ring - 4);
      expect(lens[1]).toBeGreaterThan(ring + 2);
      expect(lens[1]).toBeLessThan(ring + 6);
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
    'keeps stock brackets and all 47 places on their own armor, clear of glass and exhausts on ' +
      level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const {
        surfaces,
        record: { table },
      } = found;
      const own = sectionTrees(found);
      const visor = visorOf(found);
      const inExhaust = exhaust(heightOf(found) / 100);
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
            if (seat.section === S.CENTER_TORSO || seat.section === S.HEAD)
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
              const side = seat.extraPoint?.side;
              if (side) expect(hardware.supports).toHaveLength(1);
              const local = invertFrame(seat.anchor.rest);
              const behind = meshTree(transformByFrame(armor.mesh, local));
              for (const plate of transformByFrame(hardware.supports, local)) {
                const share = backing(meshTree([plate]), behind, side);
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
            expect([key, all.some(inExhaust)]).toEqual([key, false]);
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(count);
      }
    },
  );
}
