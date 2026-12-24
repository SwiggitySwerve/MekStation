/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Ray, Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { assetFile } from '@/components/gameplay/miniatureAssets/pack';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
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
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import { crusader } from '../bodies/crusader';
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

const reference = 'crusader-crd-3r';
const assetId = 'crusader-original';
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

const battery = sections.flatMap(([at, n]) => row(at, Array(n).fill(laser)));
const rear = [L.CENTER_TORSO, L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((at) =>
  row(at, [laser]).map((gun) => ({ ...gun, isRearMounted: true })),
);

type Tree = ReturnType<typeof meshTree>;
type Level = Awaited<ReturnType<typeof measure>>[MountLevel];

/** The armor of one section alone. What hangs on it goes first, so that a
 * thigh cannot count its shin, nor a chest its arm. */
function ownArmor({ surfaces, record: { table } }: Level) {
  const without = (...roots: S[]) =>
    segmentBodySurfaces(
      surfaces,
      roots.flatMap((s) => sectionSubtree(s, table.configuration)),
      table.sectionCuts,
    ).surfaces;
  const outer = new Map<S, S>([
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
    [S.LEFT_THIGH, S.LEFT_SHIN],
    [S.RIGHT_THIGH, S.RIGHT_SHIN],
    [S.LEFT_SHIN, S.LEFT_FOOT],
    [S.RIGHT_SHIN, S.RIGHT_FOOT],
  ]);
  const trees = new Map<S, Tree>();
  return (section: S): Tree => {
    let tree = trees.get(section);
    if (tree) return tree;
    const child = outer.get(section);
    tree = meshTree(
      section === S.CENTER_TORSO
        ? without(S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO).filter(
            (s) => s.group === G.Upper,
          )
        : trianglesOnlyIn(child ? without(child) : surfaces, without(section)),
    );
    trees.set(section, tree);
    return tree;
  };
}

function distance(tree: Tree, ray: Ray, hit = new Vector3()): number {
  if (!ray.intersectsBox(tree.box)) return Infinity;
  if (!tree.items)
    return Math.min(distance(tree.l!, ray, hit), distance(tree.r!, ray, hit));
  return tree.items.reduce(
    (near, { pts }) =>
      ray.intersectTriangle(...pts, false, hit)
        ? Math.min(near, hit.distanceTo(ray.origin))
        : near,
    Infinity,
  );
}

/** Which way a bracket faces the armor: back, or toward the side on which
 * its gun lies. */
function towardArmor(side?: GunSide): Vector3 {
  if (side === GunSide.Bottom) return new Vector3(0, 0, -1);
  if (side) return new Vector3(side === GunSide.Left ? -1 : 1, 0, 0);
  return new Vector3(0, -1, 0);
}

/** The height of a gun, in the units of the table. */
const GUN = 4;

/** How much of the face of a bracket lies on, or in, the armor. */
function resting(bracket: Tree, armor: Tree, inward: Vector3): number {
  const { min, max } = bracket.box;
  const size = max.clone().sub(min);
  const deep = Math.abs(size.dot(inward));
  const across = [0, 1, 2].filter((d) => !inward.getComponent(d));
  const n = 14;
  let [on, all] = [0, 0];
  for (let i = 0; i < n * n; i++) {
    const at = min.clone().add(max).multiplyScalar(0.5);
    [i % n, Math.floor(i / n)].forEach((step, k) => {
      const d = across[k];
      at.setComponent(
        d,
        min.getComponent(d) + (size.getComponent(d) * (step + 0.5)) / n,
      );
    });
    // From inside the armor out to the face, and from the gun into the armor.
    const out = inward.clone().negate();
    const behind = at.clone().addScaledVector(inward, deep / 2 + 0.1);
    const face = distance(bracket, new Ray(behind, out));
    if (!Number.isFinite(face)) continue;
    all++;
    // The gun can sink into the armor together with its bracket.
    const front = at.clone().addScaledVector(out, deep / 2 + GUN);
    if (distance(armor, new Ray(front, inward)) <= deep + GUN + 0.1 - face)
      on++;
  }
  return all ? on / all : 0;
}

/** Body units of the build in the units of the table. */
const SCALE = 0.505;

/** The housings a rack sits in: the open end of each drum and hip pod. */
const housings = new Map(
  crusader()
    .filter(({ name }) => /^(l|r)a-drum$|^(l|r)l-pod-face$/.test(name))
    .map(({ name, mesh }) => {
      const points = mesh.flat();
      const [x, z] = [0, 2].map((d) => {
        const along = points.map((p) => p[d] * SCALE);
        return { lo: Math.min(...along), hi: Math.max(...along) };
      });
      return [name.slice(0, 2) + '-front', { x, z }] as const;
    }),
);

withPrint(
  'draws every ranged weapon of 29 versions and 47 lasers at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(65);
    expect(stock).toHaveLength(29);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(212);
    expect(battery).toHaveLength(47);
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
      { variant: 'battery', loadout: battery },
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
    'clears stock, ordinary mixes, rear guns and the full battery on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { record, stockIssues, stockBacks, surfaces } = found;
      expect(record.table.chassisId).toBe(assetId);
      expect(stockIssues).toEqual(stock.map(() => []));
      expect(stockBacks).toEqual(stock.map(() => []));
      expect(record.removals).toEqual([]);
      expect([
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
      expect(verifier.checkSections()).toEqual([]);
      checkOrdinaryGuns(verifier);
      expect(verifier.checkLoadout(rear)).toEqual([]);
      // Even with every slot full, no gun touches or covers another one.
      expect(verifier.checkLoadout(battery)).toEqual([]);
      for (const [location, n] of sections) {
        const seats = record.table.hardpoints.filter(
          (h) => h.location === location && h.facing === HardpointFacing.FRONT,
        );
        // Each keel holds a machine gun besides the eight full-size places.
        const keel = isArmLocation(location) ? 1 : 0;
        expect([location, seats.length]).toEqual([location, n + keel]);
        for (const { anchor } of seats)
          expect(anchor.rest.forward).toEqual([0, 1, 0]);
      }
    },
  );

  withPrint(
    'stands every gun on its own armor and clear of the canopy on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const {
        surfaces,
        record: { table },
      } = found;
      const own = ownArmor(found);
      const glass = groupBounds(
        surfaces.filter((s) => s.material === M.Eye),
        G.Upper,
      );
      const seen = new Set<string>();
      const draw = (
        id: string,
        loadout: readonly IMiniatureMount[],
        inStock: boolean,
      ) =>
        assembleCustomMount(
          { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            if (!styles.length) return hardware;
            expect([seat.id, styles]).toEqual([seat.id, [styles[0]]]);
            const key = [seat.id, styles[0], inStock].join('/');
            if (seen.has(key)) return hardware;
            seen.add(key);
            const armor = own(seat.section);
            const drawn = [...hardware.supports, ...hardware.weapons[0]];
            expect([key, crosses(meshTree(drawn), armor)]).toEqual([key, true]);
            // One gun on the center line, whatever else is there.
            const { lo, hi } = groupBounds(hardware.weapons[0], seat.group);
            if (seat.section === S.HEAD || seat.section === S.CENTER_TORSO)
              expect(lo[0] + hi[0]).toBeCloseTo(0, 1);
            const box = groupBounds(drawn, seat.group);
            const covers =
              box.lo[0] < glass.hi[0] &&
              box.hi[0] > glass.lo[0] &&
              box.lo[2] < glass.hi[2] &&
              box.hi[2] > glass.lo[2] &&
              box.hi[1] > glass.hi[1];
            expect([key, covers]).toEqual([key, false]);
            // The muzzle stands clearly in front of the armor around it.
            if (inStock) {
              const ahead = [0, 1, 2, 3, 4].flatMap((i) =>
                [0, 1, 2, 3, 4].map((k) => {
                  const from = new Vector3(
                    lo[0] + ((hi[0] - lo[0]) * (i + 0.5)) / 5,
                    hi[1] + 50,
                    lo[2] + ((hi[2] - lo[2]) * (k + 0.5)) / 5,
                  );
                  return distance(armor, new Ray(from, new Vector3(0, -1, 0)));
                }),
              );
              const stands = Math.min(...ahead) - 50;
              expect([key, stands > 0.6]).toEqual([key, true]);
            }
            const housing = housings.get(seat.id);
            if (housing && isLauncherStyle(styles[0])) {
              // Never stretched to fill the housing, and in its middle.
              const table = gunExtents(styles[0], at, sizing);
              const [w, h] = [hi[0] - lo[0], hi[2] - lo[2]];
              const face = seat.anchor.rest.up[2] ? [w, h] : [h, w];
              expect(face[0]).toBeCloseTo(table.width, 3);
              expect(face[1]).toBeCloseTo(table.height, 3);
              // A streak rack has a sensor on one side: compare its seat.
              const { x, z } = housing;
              const [right, , up] = seat.anchor.rest.origin;
              const off = [right - (x.lo + x.hi) / 2, up - (z.lo + z.hi) / 2];
              expect([key, Math.hypot(...off) < 0.2]).toEqual([key, true]);
            }
            if (inStock)
              for (const bracket of hardware.supports) {
                const share = resting(
                  meshTree([bracket]),
                  armor,
                  towardArmor(seat.extraPoint?.side),
                );
                expect([key, share >= 0.8]).toEqual([key, true]);
              }
            return hardware;
          },
        );
      for (const { id, roster, status } of stock) {
        const { placements, leftOff } = draw(id, roster.loadout, true);
        expect([id, leftOff, placements.length]).toEqual([
          id,
          [],
          status.weapons.length,
        ]);
      }
      const { placements } = draw('battery', battery, false);
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
    },
  );
}
