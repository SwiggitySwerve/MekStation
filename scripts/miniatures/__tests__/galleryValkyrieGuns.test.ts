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
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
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

import { add, cross, dot, mul, sub, unit } from '../bodies/mesh';
import { valkyrie } from '../bodies/valkyrie';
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

const reference = 'valkyrie-vlk-qa';
const assetId = 'valkyrie-original';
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
const racks = [
  'SRM 2',
  'SRM 4',
  'SRM 6',
  'LRM 5',
  'LRM 10',
  'LRM 15',
  'LRM 20',
  'MML 3',
  'MML 5',
  'MML 7',
  'MML 9',
  'ATM 3',
  'ATM 6',
  'ATM 9',
  'ATM 12',
].map((name) => ({
  id: 'rack ' + name,
  loadout: [...row(L.LEFT_TORSO, [name]), ...row(L.RIGHT_TORSO, [name])],
  count: 2,
}));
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

const AHEAD = 60;

// Sample the actual rear face, including the slope of a wedge. An armor hit
// beyond that face is a gap. `flat` keeps to the rearmost plane of a bare gun.
function backing(plate: Tree, armor: Tree, flat: boolean) {
  const { min, max } = plate.box;
  const ray = new Ray(),
    hit = new Vector3(),
    n = 16;
  let supported = 0,
    samples = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      ray.origin.lerpVectors(min, max, (i + 0.5) / n);
      ray.origin.z = min.z + ((max.z - min.z) * (j + 0.5)) / n;
      ray.origin.y = min.y - 0.1;
      ray.direction.set(0, 1, 0);
      const rear = depth(plate, ray, hit);
      if (!Number.isFinite(rear) || (flat && rear > 0.15)) continue;
      samples++;
      // Look back from ahead of the whole mech: a sunk plate starts inside.
      const face = ray.origin.y + rear;
      ray.origin.y = AHEAD;
      ray.direction.negate();
      if (AHEAD - depth(armor, ray, hit) >= face - 0.001) supported++;
    }
  return samples ? supported / samples : 0;
}

// The armor behind a rack must stay behind its face and the floors of its
// tubes, or it shows through them. Count the samples where it does not.
function blockedTubes(rack: Tree, armor: Tree): number {
  const { min, max } = rack.box;
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0)),
    hit = new Vector3();
  let blocked = 0;
  for (let x = min.x + 0.05; x < max.x; x += 0.1)
    for (let z = min.z + 0.05; z < max.z; z += 0.1) {
      ray.origin.set(x, AHEAD, z);
      const face = depth(rack, ray, hit);
      if (Number.isFinite(face) && depth(armor, ray, hit) <= face) blocked++;
    }
  return blocked;
}

// Enclose two nozzle diameters of free travel in a square prism along the
// axis of each modelled throat. Check whole faces, as a long barrel can cross
// the path between its corners.
function exhausts(scale: number) {
  const throats = valkyrie().filter((p) => p.name.includes('frame-throat'));
  expect(throats).toHaveLength(5);
  return throats.map(({ name, mesh }) => {
    const [a, b, c] = mesh[mesh.length - 1];
    const out = unit(cross(sub(b, a), sub(c, a)));
    const disk = mesh
      .filter((t) => t.every((p) => Math.abs(dot(sub(p, a), out)) < 1e-6))
      .flat();
    const middle = mul(disk.reduce(add), 1 / disk.length);
    const radius =
      scale * Math.max(...disk.map((p) => Math.hypot(...sub(p, middle))));
    const origin = new Vector3(...middle).multiplyScalar(scale);
    const axis = new Vector3(...out);
    const right = new Vector3()
      .crossVectors(axis, new Vector3(0, 0, 1))
      .normalize();
    const up = new Vector3().crossVectors(axis, right);
    const plume = new Box3(
      new Vector3(-radius, -radius, 0),
      new Vector3(radius, radius, 4 * radius),
    );
    const bounds = new Box3()
      .setFromPoints([origin, origin.clone().addScaledVector(axis, 4 * radius)])
      .expandByScalar(Math.SQRT2 * radius);
    const triangle = new Triangle();
    return ({ positions, indices }: IMiniatureSurface) => {
      if (!bounds.intersectsBox(new Box3().setFromArray(positions))) return [];
      const project = (p: Vector3, i: number) => {
        p.fromArray(positions, indices[i] * 3).sub(origin);
        p.set(right.dot(p), up.dot(p), axis.dot(p));
      };
      for (let i = 0; i < indices.length; i += 3) {
        project(triangle.a, i);
        project(triangle.b, i + 1);
        project(triangle.c, i + 2);
        if (plume.intersectsTriangle(triangle)) return [name];
      }
      return [];
    };
  });
}

withPrint(
  'fits all 36 ranged weapons and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(30);
    expect(stock).toHaveLength(16);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(36);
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
      // The body is modelled bare, so the search for printed barrels must
      // leave it whole. Its warnings only say that it found none.
      expect([
        ...record.removals,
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
      // An unused rack place leaves the plain chest, not a blank door.
      const bare = assembleCustomMount({
        assetId,
        level,
        tonnage,
        table: record.table,
        loadout: [],
        bodySurfaces: [],
      });
      expect([bare.emptyCovers, bare.surfaces]).toEqual([[], []]);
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
        ...racks,
      ]) {
        const { placements, leftOff } = assembleCustomMount(
          { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
          (seat, styles, at, size) => {
            const hardware = seatHardware(seat, styles, at, size);
            if (!styles.length) return hardware;
            expect(styles).toHaveLength(1);
            const { origin, forward } = seat.anchor.rest;
            expect(forward).toEqual([0, id === 'rear' ? -1 : 1, 0]);
            // One gun of the head or chest is centered. A second chest gun
            // stands below the first on the same line.
            if (seat.section === S.HEAD || seat.section === S.CENTER_TORSO)
              expect(origin[0]).toBe(0);
            const stockGun = id.startsWith('valkyrie-');
            const key = [seat.id, styles[0], stockGun].join('/');
            if (checked.has(key)) return hardware;
            checked.add(key);
            const armor = own(seat.section);
            const [gun] = hardware.weapons;
            const all = [...hardware.supports, ...gun];
            expect([key, crosses(meshTree(all), armor)]).toEqual([key, true]);
            if (seat.podFace && isLauncherStyle(styles[0]))
              expect([key, blockedTubes(meshTree(all), armor)]).toEqual([
                key,
                0,
              ]);
            if (stockGun) {
              // A wedge, plate or heel bears on the armor with its rear face,
              // and a gun without one with its own back.
              const bare = !hardware.supports.length;
              for (const part of bare
                ? [gun]
                : hardware.supports.map((p) => [p])) {
                const share = backing(meshTree(part), armor, bare);
                expect([key, share >= 0.8 || share]).toEqual([key, true]);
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
      }
    },
  );
}
