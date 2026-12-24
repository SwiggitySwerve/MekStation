/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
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
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { banks, bellScale, jetAxis } from '../bodies/spider/jets';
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

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'spider-sdr-5v';
const assetId = 'spider-original';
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
  const trees = new Map<S, Tree>();
  return (section: S) => {
    const existing = trees.get(section);
    if (existing) return existing;
    const child = children.get(section);
    const own =
      section === S.CENTER_TORSO
        ? without(S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO).filter(
            (s) => s.group === G.Upper,
          )
        : trianglesOnlyIn(child ? without(child) : surfaces, without(section));
    const tree = meshTree(own);
    trees.set(section, tree);
    return tree;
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

// Sample the actual rear face of the bracket, including its slope. An armor
// hit beyond that face is a gap. Forearm pads bear on the outer wall.
function backing(plate: Tree, armor: Tree, onArm: boolean) {
  const { min, max } = plate.box;
  const axis = onArm ? 0 : 1;
  const side = onArm ? Math.sign(min.x) : 1;
  const ray = new Ray(),
    hit = new Vector3(),
    n = 12;
  let supported = 0,
    samples = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      ray.origin.lerpVectors(min, max, (i + 0.5) / n);
      ray.origin.z = min.z + ((max.z - min.z) * (j + 0.5)) / n;
      ray.origin.setComponent(
        axis,
        (side < 0 ? max : min).getComponent(axis) - side * 0.1,
      );
      ray.direction.set(0, 0, 0).setComponent(axis, side);
      const rear = depth(plate, ray, hit);
      if (!Number.isFinite(rear)) continue;
      samples++;
      const travel = max.getComponent(axis) - min.getComponent(axis) + 0.2;
      ray.origin.addScaledVector(ray.direction, travel);
      ray.direction.negate();
      if (depth(armor, ray, hit) <= travel - rear + 0.001) supported++;
    }
  return samples ? supported / samples : 0;
}

// Enclose a nozzle diameter of free travel in a square prism along each
// outlet axis. Check the faces too, as a long barrel can cross between vertices.
function exhausts(scale: number) {
  const radius = 4.32 * bellScale * scale;
  const plume = new Box3(
    new Vector3(-radius, -radius, 0),
    new Vector3(radius, radius, 2 * radius),
  );
  return ([-1, 1] as const).flatMap((side) =>
    banks.map(({ x, y, z, down, out, level }) => {
      const origin = new Vector3(side * x, y, z).multiplyScalar(scale);
      const axis = new Vector3(...jetAxis(down, out, side));
      const right = new Vector3()
        .crossVectors(axis, new Vector3(0, 0, 1))
        .normalize();
      const up = new Vector3().crossVectors(axis, right);
      const triangle = new Triangle();
      const bounds = new Box3()
        .setFromPoints([
          origin,
          origin.clone().addScaledVector(axis, 2 * radius),
        ])
        .expandByScalar(Math.SQRT2 * radius);
      return (surface: IMiniatureSurface) => {
        const { positions, indices } = surface;
        if (!bounds.intersectsBox(new Box3().setFromArray(positions)))
          return [];
        const project = (p: Vector3, i: number) => {
          p.fromArray(positions, indices[i] * 3).sub(origin);
          p.set(right.dot(p), up.dot(p), axis.dot(p));
        };
        for (let i = 0; i < indices.length; i += 3) {
          project(triangle.a, i);
          project(triangle.b, i + 1);
          project(triangle.c, i + 2);
          if (plume.intersectsTriangle(triangle)) return [side, level];
        }
        return [];
      };
    }),
  );
}

withPrint(
  'fits all 31 ranged weapons and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(30);
    expect(stock).toHaveLength(16);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(31);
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
    'keeps the V glass separate and both sides above its center on ' + level,
    async () => {
      const { surfaces } = (await measured())[level];
      const peaks = [-Infinity, -Infinity, -Infinity];
      for (const { material, positions } of surfaces) {
        if (material !== M.Eye) continue;
        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i],
            index = Math.abs(x) < 0.3 ? 1 : x < 0 ? 0 : 2;
          peaks[index] = Math.max(peaks[index], positions[i + 2]);
        }
      }
      expect(peaks.every(Number.isFinite)).toBe(true);
      expect(Math.min(peaks[0], peaks[2]) - peaks[1]).toBeGreaterThan(0.9);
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
        ...record.warnings,
        ...record.issues,
        ...record.registrationIssues,
        ...record.sectionIssues,
        ...record.customIssues,
        ...record.probeIssues,
      ]).toEqual([]);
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
        for (const seat of seats)
          expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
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
      const jets = exhausts(
        (groupBounds(surfaces, G.Upper).hi[2] -
          groupBounds(surfaces, G.Lower).lo[2]) /
          100,
      );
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
        const chest: number[] = [];
        const { placements, leftOff } = assembleCustomMount(
          { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            expect(styles).toHaveLength(1);
            const frame = hardware.slotFrames?.[0] ?? seat.anchor.rest;
            expect(frame.forward).toEqual([0, id === 'rear' ? -1 : 1, 0]);
            if (seat.section === S.HEAD) expect(frame.origin[0]).toBe(0);
            if (seat.section === S.CENTER_TORSO) {
              chest.push(frame.origin[0]);
              if (id !== 'rear') expect(frame.origin[2]).toBeCloseTo(29.69);
            }
            const key = [seat.id, styles[0], frame.origin].join('/');
            if (checked.has(key)) return hardware;
            checked.add(key);
            const armor = own(seat.section);
            const all = [...hardware.supports, ...hardware.weapons[0]];
            expect([key, crosses(meshTree(all), armor)]).toEqual([key, true]);
            if (id !== 'battery' && id !== 'rear') {
              const arm =
                seat.location === L.LEFT_ARM || seat.location === L.RIGHT_ARM;
              if (
                arm ||
                seat.location === L.LEFT_TORSO ||
                seat.location === L.RIGHT_TORSO ||
                size.cradle
              )
                expect(hardware.supports).toHaveLength(1);
              for (const plate of hardware.supports) {
                const share = backing(meshTree([plate]), armor, arm);
                expect([key, share >= 0.8]).toEqual([key, true]);
              }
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
        if (chest.length === 1) expect(chest[0]).toBe(0);
        if (chest.length === 2) {
          expect(chest[0]).toBeCloseTo(-chest[1]);
          expect(Math.abs(chest[0])).toBeGreaterThanOrEqual(1.51);
        }
      }
    },
  );
}
