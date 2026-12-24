/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Box3, Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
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

import { exhausts } from '../bodies/phoenixhawk/pack';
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

const reference = 'phoenix-hawk-pxh-1';
const assetId = 'phoenix-hawk-original';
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

/** The axis on which a bracket bears on the armor, and the side it lies on. */
function bearing({ section, anchor, extraPoint }: ISeatHardpoint) {
  const side = extraPoint?.side;
  if (side === GunSide.Bottom) return { axis: 2, sign: 1 };
  if (side) return { axis: 0, sign: side === GunSide.Left ? 1 : -1 };
  const [x] = anchor.rest.origin;
  const outer =
    (section === S.LEFT_FOREARM || section === S.RIGHT_FOREARM) &&
    Math.abs(x) > 15;
  return outer ? { axis: 0, sign: Math.sign(x) } : { axis: 1, sign: 1 };
}

// Sample the actual rear face of the bracket, including its slope. An armor
// hit beyond that face is a gap.
function backing(plate: Tree, armor: Tree, seat: ISeatHardpoint) {
  const { axis, sign } = bearing(seat);
  const [low, high] = [plate.box.min.toArray(), plate.box.max.toArray()];
  const [u, v] = [0, 1, 2].filter((d) => d !== axis);
  const thick = high[axis] - low[axis] + 0.2;
  const ray = new Ray(),
    hit = new Vector3(),
    n = 12;
  let supported = 0,
    samples = 0;
  for (let i = 0; i < n * n; i++) {
    const start = [0, 0, 0];
    start[u] = low[u] + ((high[u] - low[u]) * ((i % n) + 0.5)) / n;
    start[v] = low[v] + ((high[v] - low[v]) * (Math.floor(i / n) + 0.5)) / n;
    start[axis] = (sign < 0 ? high : low)[axis] - sign * 0.1;
    ray.origin.fromArray(start);
    ray.direction.set(0, 0, 0).setComponent(axis, sign);
    const rear = depth(plate, ray, hit);
    if (!Number.isFinite(rear)) continue;
    samples++;
    ray.origin.addScaledVector(ray.direction, thick);
    ray.direction.negate();
    if (depth(armor, ray, hit) <= thick - rear + 0.001) supported++;
  }
  return samples ? supported / samples : 0;
}

/** Rays from straight ahead to every part of the glass the armor leaves open. */
function sightlines(surfaces: readonly IMiniatureSurface[]): Ray[] {
  const upper = surfaces.filter((s) => s.group === G.Upper);
  const eye = upper.filter((s) => s.material === M.Eye);
  const [glass, armor] = [
    meshTree(eye),
    meshTree(upper.filter((s) => s.material !== M.Eye)),
  ];
  const { min, max } = glass.box;
  const back = new Vector3(0, -1, 0),
    hit = new Vector3(),
    n = 24;
  return Array.from(
    { length: n * n },
    (_, i) =>
      new Ray(
        new Vector3(
          min.x + ((max.x - min.x) * ((i % n) + 0.5)) / n,
          50,
          min.z + ((max.z - min.z) * (Math.floor(i / n) + 0.5)) / n,
        ),
        back,
      ),
  ).filter((ray) => depth(glass, ray, hit) < depth(armor, ray, hit));
}

// Enclose a nozzle diameter of free travel in a square prism along each
// outlet axis. Check the faces too, as a long barrel can cross between vertices.
function plumes(scale: number) {
  return exhausts.flatMap(({ outlet, axis: out, radius }, bell) =>
    [-1, 1].map((side) => {
      const r = radius * scale;
      const plume = new Box3(new Vector3(-r, -r, 0), new Vector3(r, r, 2 * r));
      const mirror = ([x, y, z]: readonly number[]) =>
        new Vector3(side * x, y, z);
      const origin = mirror(outlet).multiplyScalar(scale);
      const axis = mirror(out).normalize();
      const right = new Vector3()
        .crossVectors(axis, new Vector3(1, 0, 0))
        .normalize();
      const up = new Vector3().crossVectors(axis, right);
      const triangle = new Triangle();
      const project = (p: Vector3, positions: Float32Array, i: number) => {
        p.fromArray(positions, i * 3).sub(origin);
        p.set(right.dot(p), up.dot(p), axis.dot(p));
      };
      return ({ positions, indices }: IMiniatureSurface) => {
        for (let i = 0; i < indices.length; i += 3) {
          project(triangle.a, positions, indices[i]);
          project(triangle.b, positions, indices[i + 1]);
          project(triangle.c, positions, indices[i + 2]);
          if (plume.intersectsTriangle(triangle)) return [side * (bell + 1)];
        }
        return [];
      };
    }),
  );
}

withPrint(
  'fits all 162 ranged weapons and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(45);
    expect(stock).toHaveLength(35);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(162);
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
      const sight = sightlines(surfaces);
      expect(sight.length).toBeGreaterThan(200);
      const jets = plumes(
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
        const { placements, leftOff } = assembleCustomMount(
          { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            expect(styles).toHaveLength(1);
            const frame = hardware.slotFrames?.[0] ?? seat.anchor.rest;
            expect(frame.forward).toEqual([0, id === 'rear' ? -1 : 1, 0]);
            if (seat.section === S.HEAD || seat.section === S.CENTER_TORSO)
              expect(frame.origin[0]).toBe(0);
            const key = [seat.id, styles[0], frame.origin].join('/');
            if (checked.has(key)) return hardware;
            checked.add(key);
            const armor = own(seat.section);
            const all = [...hardware.supports, ...hardware.weapons[0]];
            const gun = meshTree(all);
            expect([key, crosses(gun, armor)]).toEqual([key, true]);
            if (id !== 'battery' && id !== 'rear') {
              // A longer heel in the outline of the gun may follow the bracket.
              const [bracket] = hardware.supports;
              const share = backing(meshTree([bracket]), armor, seat);
              expect([key, share >= 0.8]).toEqual([key, true]);
            }
            const hidden = sight.filter(
              (ray) => depth(gun, ray, new Vector3()) < Infinity,
            );
            expect([key, hidden.length]).toEqual([key, 0]);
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
