/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { cross, dot } from '@/components/gameplay/miniatureHierarchy/frames';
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

import { measureLevel } from '../gallery/measure';
import { detailComparison } from '../gallery/registration';
import { stripMesh } from '../gallery/stripMesh';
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

const reference = 'commando-com-2d';
const assetId = 'commando-original';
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

type Vec = readonly [number, number, number];
type Side = readonly [Vec, Vec, Vec];
/** The five faces a bracket can bear on: its back, both sides, top, bottom.
 * Each names the way out of the armor and the two edges of the face. */
function bearingSides({ forward, up }: IFrame): readonly Side[] {
  const right = cross(forward, up);
  const back = (v: Vec): Vec => [-v[0], -v[1], -v[2]];
  return [
    [forward, right, up],
    [up, right, forward],
    [back(up), right, forward],
    [right, forward, up],
    [back(right), forward, up],
  ];
}

const GRID = 14;
/** How far a breastplate may stand out in front of a bracket. */
const PROUD = 1.9;
/** Samples one face of a bracket: the area which lies on or in the armor and
 * its share of the face. A gap behind the bracket does not count. */
function bearing(
  plate: readonly IMiniatureSurface[],
  armor: Tree,
  axes: Side,
): { readonly area: number; readonly share: number } {
  const span = axes.map((axis) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const { positions } of plate)
      for (let i = 0; i < positions.length; i += 3) {
        const at = dot(axis, [
          positions[i],
          positions[i + 1],
          positions[i + 2],
        ]);
        lo = Math.min(lo, at);
        hi = Math.max(hi, at);
      }
    return { lo, hi };
  });
  const tree = meshTree(plate);
  const [out, a, b] = axes.map((axis) => new Vector3(...axis));
  const [length, wide, high] = span.map(({ lo, hi }) => hi - lo);
  const travel = length + PROUD + 0.1;
  const ray = new Ray(),
    hit = new Vector3();
  let supported = 0,
    samples = 0;
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      const along = (k: number, n: number) =>
        span[k].lo + ((span[k].hi - span[k].lo) * (n + 0.5)) / GRID;
      ray.origin
        .set(0, 0, 0)
        .addScaledVector(out, span[0].lo - 0.1)
        .addScaledVector(a, along(1, i))
        .addScaledVector(b, along(2, j));
      ray.direction.copy(out);
      const rear = depth(tree, ray, hit);
      if (!Number.isFinite(rear)) continue;
      ray.origin.addScaledVector(out, travel);
      ray.direction.negate();
      samples++;
      if (depth(armor, ray, hit) <= travel - rear + 0.001) supported++;
    }
  return {
    area: (supported / GRID ** 2) * wide * high,
    share: samples ? supported / samples : 0,
  };
}

withPrint(
  'fits all 98 stock weapons and the 47-place battery at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(25);
    expect(stock).toHaveLength(24);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(98);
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
    ])
      expect(
        weaponSizeFailures({
          variant,
          loadout,
          tonnage,
          table: studio.record.table,
          boardTable: board.record.table,
        }),
      ).toEqual([]);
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
    },
  );

  withPrint('points every place straight ahead on ' + level, async () => {
    const { hardpoints } = (await measured())[level].record.table;
    const front = hardpoints.filter((h) => h.facing === HardpointFacing.FRONT);
    expect(front.length).toBe(47);
    for (const [location, n] of sections)
      expect(front.filter((h) => h.location === location).length).toBe(n);
    const forearm = new Map(
      [S.LEFT_FOREARM, S.RIGHT_FOREARM].map((s) => [
        s,
        front.find((h) => h.section === s && /^[lr]a-front$/.test(h.id))!.anchor
          .rest.forward,
      ]),
    );
    // The lowered left forearm aims down along itself. Both turn in a
    // little. Their other places follow the main gun.
    const degrees = 180 / Math.PI;
    const [left, right] = Array.from(forearm.values());
    expect(Math.asin(-left[2]) * degrees).toBeCloseTo(18);
    for (const [x, y] of [left, right])
      expect(Math.abs(Math.atan2(x, y)) * degrees).toBeLessThan(5);
    for (const { id, section, anchor } of front)
      expect([id, anchor.rest.forward]).toEqual([
        id,
        forearm.get(section) ?? [0, 1, 0],
      ]);
  });

  withPrint(
    'keeps stock brackets and all 47 places on their own armor, clear of the glass on ' +
      level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const {
        surfaces,
        record: { table },
      } = found;
      const own = sectionTrees(found);
      // The panes of the eye slit, the goggle and the camera.
      const glass = stripMesh(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      ).shells;
      expect(glass).toHaveLength(6);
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
            const { rest } = seat.anchor;
            const frame = hardware.slotFrames?.[0] ?? rest;
            expect(frame.forward).toEqual(rest.forward);
            if (seat.section === S.HEAD || seat.section === S.CENTER_TORSO)
              expect(frame.origin[0]).toBe(0);
            const key = [seat.id, styles[0]].join('/');
            if (checked.has(key)) return hardware;
            checked.add(key);
            const armor = own(seat.section);
            const all = [...hardware.supports, ...hardware.weapons[0]];
            expect([key, crosses(meshTree(all), armor)]).toEqual([key, true]);
            if (id !== 'battery' && id !== 'rear') {
              const sides = bearingSides(rest);
              for (const [i, plate] of hardware.supports.entries()) {
                const found = sides.map((side) =>
                  bearing([plate], armor, side),
                );
                // Only an arm place may lean on another face than its back.
                let held = /^[lr]a-/.test(seat.id)
                  ? Math.max(...found.map(({ share }) => share))
                  : found[0].share;
                if (i && seat.podFace) {
                  // A collar is wider than the bay it goes round: it has to
                  // take in the whole end of the bay.
                  const { width, height } = seat.podFace;
                  const bay = width * height * rest.scale ** 2;
                  held = Math.max(held, found[0].area / bay);
                }
                expect([key, i, held >= 0.8]).toEqual([key, i, true]);
              }
            }
            const { lo, hi } = groupBounds(all, seat.group);
            for (const pane of glass)
              expect([
                key,
                [0, 2].every((k) => lo[k] < pane.hi[k] && hi[k] > pane.lo[k]) &&
                  hi[1] > pane.lo[1],
              ]).toEqual([key, false]);
            return hardware;
          },
        );
        expect(leftOff).toEqual([]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(count);
      }
    },
  );
}
