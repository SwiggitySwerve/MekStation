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

import { hunchback } from '../bodies/hunchback';
import { bounds } from '../bodies/measure';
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

const reference = 'hunchback-hbk-4g';
const assetId = 'hunchback-original';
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

/** The middle of the closed plate in the cannon housing. The staged model is
 * the body at 0.49 of its size. */
function housingCentre(): readonly [x: number, z: number] {
  const plate = hunchback().filter(({ name }) => name === 'rt-face');
  expect(plate).toHaveLength(1);
  const { lo, hi } = bounds(plate[0].mesh);
  return [((lo[0] + hi[0]) / 2) * 0.49, ((lo[2] + hi[2]) / 2) * 0.49];
}

type Tree = ReturnType<typeof meshTree>;
type Level = Awaited<ReturnType<typeof measure>>[MountLevel];

/** The armor of one section alone. What hangs on it goes first, so that a
 * thigh cannot count its shin, nor a forearm its hand. */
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
    [S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
    [S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
    [S.LEFT_FOREARM, S.LEFT_HAND],
    [S.RIGHT_FOREARM, S.RIGHT_HAND],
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
    const front = at.clone().addScaledVector(out, deep / 2 + 0.1);
    if (distance(armor, new Ray(front, inward)) <= deep + 0.2 - face + 1e-3)
      on++;
  }
  return all ? on / all : 0;
}

withPrint(
  'draws every ranged weapon of 22 versions and 47 lasers at table size',
  async () => {
    const { stock, tonnage, studio, board } = await measured();
    expect(tonnage).toBe(50);
    expect(stock).toHaveLength(22);
    expect(stock.flatMap((s) => s.status.weapons)).toHaveLength(120);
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
        expect([location, seats.length]).toEqual([location, n]);
        for (const { anchor } of seats)
          expect(anchor.rest.forward).toEqual([0, 1, 0]);
      }
    },
  );

  withPrint(
    'stands every gun on its own armor and clear of the window on ' + level,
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
      const housing = housingCentre();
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
            const { lo, hi } = groupBounds(hardware.weapons[0], seat.group);
            const middle = [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2];
            // The center guns stand on the center line, the head gun on the
            // pod left of the cab, and the main weapon in the housing.
            if (seat.section === S.CENTER_TORSO)
              expect(middle[0]).toBeCloseTo(0, 1);
            if (seat.section === S.HEAD) expect(hi[0]).toBeLessThan(-2);
            if (seat.section === S.LEFT_TORSO) expect(hi[0]).toBeLessThan(0);
            if (seat.section === S.RIGHT_TORSO)
              expect(lo[0]).toBeGreaterThan(0);
            if (seat.id === 'rt-front') {
              expect(middle[0]).toBeCloseTo(housing[0], 1);
              // A sight or a rail makes a gun a little taller above its bore.
              expect(Math.abs(middle[1] - housing[1])).toBeLessThan(0.25);
            }
            const box = groupBounds(drawn, seat.group);
            const covers =
              box.lo[0] < glass.hi[0] &&
              box.hi[0] > glass.lo[0] &&
              box.lo[2] < glass.hi[2] &&
              box.hi[2] > glass.lo[2] &&
              box.hi[1] > glass.hi[1];
            expect([key, covers]).toEqual([key, false]);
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
