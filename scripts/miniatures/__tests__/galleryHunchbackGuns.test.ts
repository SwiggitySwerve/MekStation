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

/** The closed plate in the cannon housing and the rim around it. The staged
 * model is the body at 0.49 of its size. */
function housing() {
  const box = (part: string) => {
    const found = hunchback().filter(({ name }) => name === part);
    expect(found).toHaveLength(1);
    const { lo, hi } = bounds(found[0].mesh);
    return { lo: lo.map((v) => v * 0.49), hi: hi.map((v) => v * 0.49) };
  };
  return { plate: box('rt-face'), rim: box('rt-mouth') };
}
const middle = ({ lo, hi }: { lo: readonly number[]; hi: readonly number[] }) =>
  lo.map((v, i) => (v + hi[i]) / 2);

/** What stands in the housing of each version, by its number of guns. */
const IN_HOUSING: Readonly<Record<string, readonly string[]>> = {
  'hunchback-c': ['autocannon.ultra.s3.r20'],
  'hunchback-hbk-4h': ['autocannon.s2.r10', 'laser.s2', 'laser.s2'],
  'hunchback-hbk-4j': Array(2).fill('missile.lrm.s2.r10'),
  'hunchback-hbk-4n': [
    'autocannon.s1.r5',
    'missile.lrm.s1.r5',
    'missile.lrm.s1.r5',
  ],
  'hunchback-hbk-4p': Array(6).fill('laser.s2'),
  'hunchback-hbk-4sp': ['missile.srm.s1.r6'],
  'hunchback-hbk-5p': Array(3).fill('laser.er.s2'),
  'hunchback-hbk-5s': ['autocannon.lb-x.s3.r20'],
  'hunchback-hbk-5sg': ['gauss.s2'],
  'hunchback-hbk-5ss': ['laser.er.s2', 'missile.mml.s2.r9'],
  'hunchback-hbk-6p': Array(3).fill('ppc.light.s1'),
  'hunchback-hbk-6s': ['autocannon.lb-x.s3.r20'],
  'hunchback-hbk-7r': ['autocannon.ultra.s2.r10'],
  'hunchback-hbk-7s': ['missile.srm.s1.r6'],
  'hunchback-hbk-7x-4': ['autocannon.ultra.s2.r10'],
  'hunchback-hbk-lgn-pin-drizella': ['pulse.s1', 'pulse.s1', 'pulse.s2'],
};
const CANNON = ['autocannon.s3.r20'];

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
      const { plate, rim } = housing();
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
            const key = [seat.id, styles.join('+'), inStock].join('/');
            if (seen.has(key)) return hardware;
            seen.add(key);
            const armor = own(seat.section);
            const drawn = [...hardware.supports, ...hardware.weapons.flat()];
            expect(hardware.weapons).toHaveLength(styles.length);
            expect([key, crosses(meshTree(drawn), armor)]).toEqual([key, true]);
            expect(hardware.supports.map((s) => s.material)).toEqual(
              hardware.supports.map(() => M.Armor),
            );
            const guns = groupBounds(hardware.weapons.flat(), seat.group);
            const { lo, hi } = guns;
            // The center guns stand on the center line, the head gun on the
            // pod left of the cab, and the main weapon in the housing.
            if (seat.section === S.CENTER_TORSO)
              expect(middle(guns)[0]).toBeCloseTo(0, 1);
            if (seat.section === S.HEAD) expect(hi[0]).toBeLessThan(-2);
            if (seat.section === S.LEFT_TORSO) expect(hi[0]).toBeLessThan(0);
            if (seat.section === S.RIGHT_TORSO)
              expect(lo[0]).toBeGreaterThan(0);
            if (seat.id === 'rt-front') {
              const [x, , z] = middle(plate);
              const { origin } = seat.anchor.rest;
              expect(origin[0]).toBeCloseTo(x, 1);
              expect(origin[2]).toBeCloseTo(z, 1);
              // A sight or a rail lifts the box of a gun above its bore.
              expect(Math.abs(middle(guns)[0] - x)).toBeLessThan(0.05);
              expect(Math.abs(middle(guns)[2] - z)).toBeLessThan(0.3);
              // The breech is out of sight and every muzzle past the rim.
              for (const weapon of hardware.weapons) {
                const one = groupBounds(weapon, seat.group);
                expect(one.lo[1]).toBeLessThan(plate.hi[1]);
                expect(one.hi[1]).toBeGreaterThan(rim.hi[1] + 0.5);
              }
              // The front fills the opening and stays on the housing.
              const front = groupBounds(drawn, seat.group);
              for (const d of [0, 2]) {
                const share =
                  (front.hi[d] - front.lo[d]) / (plate.hi[d] - plate.lo[d]);
                expect([key, d, share > 0.65, share < 1.35]).toEqual([
                  key,
                  d,
                  true,
                  true,
                ]);
              }
              if (styles[0] === CANNON[0]) {
                // As drawn: a round muzzle flush in the mouth.
                expect(hi[1] - rim.hi[1]).toBeLessThan(1.25);
              }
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
        expect([
          id,
          placements
            .filter((p) => p.hardpointId === 'rt-front')
            .map((p) => p.style)
            .sort(),
        ]).toEqual([id, IN_HOUSING[id] ?? CANNON]);
      }
      const { placements } = draw('battery', battery, false);
      expect(placements).toHaveLength(47);
      // Six lasers fill the housing together; every other one stands alone.
      const alone = placements.filter((p) => p.hardpointId !== 'rt-front');
      expect(alone).toHaveLength(41);
      expect(new Set(alone.map((p) => p.hardpointId)).size).toBe(41);
    },
  );

  withPrint(
    'gives the HBK-4G and the split cannon their places on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { table } = found.record;
      const places = (id: string, omittedSections: readonly S[] = []) =>
        Object.fromEntries(
          assembleCustomMount({
            assetId,
            level,
            tonnage,
            table,
            loadout: stock.find((s) => s.id === id)!.roster.loadout,
            bodySurfaces: [],
            omittedSections,
          }).placements.map((p) => [p.instanceId, [p.hardpointId, p.section]]),
        );
      expect(places(reference)).toEqual({
        'mount:Right Torso:ac-20:0': ['rt-front', S.RIGHT_TORSO],
        'mount:Left Arm:medium-laser:0': ['la-front', S.LEFT_FOREARM],
        'mount:Right Arm:medium-laser:0': ['ra-front', S.RIGHT_FOREARM],
        'mount:Head:small-laser:0': ['hd-front', S.HEAD],
      });
      // Most of this cannon is in the right torso, though the center torso
      // owns it. It is lost with the housing in which it is drawn.
      for (const id of ['hunchback-hbk-5s', 'hunchback-hbk-6s']) {
        const cannon = 'mount:Center Torso:lb-20-x-ac:0';
        expect(places(id)[cannon]).toEqual(['rt-front', S.RIGHT_TORSO]);
        expect(places(id, [S.RIGHT_TORSO])[cannon]).toBeUndefined();
      }
    },
  );

  withPrint(
    'keeps the cannon in the housing beside small guns on ' + level,
    async () => {
      const { stock, tonnage, [level]: found } = await measured();
      const { surfaces, record } = found;
      const verifier = createGalleryVerifier(
        surfaces,
        record.table,
        level,
        tonnage,
      );
      const stockOf = (id: string) =>
        stock.find((s) => s.id === id)!.roster.loadout;
      const small = (name: string) =>
        row(L.RIGHT_TORSO, [name, name]).map((gun) => ({
          ...gun,
          instanceId: 'added:' + gun.instanceId,
        }));
      const ten = 'mount:Right Torso:ac-10:0';
      for (const [cannon, rest, added] of [
        ['mount:Right Torso:ac-20:0', stockOf(reference), small(laser)],
        [
          'mount:Center Torso:lb-20-x-ac:0',
          stockOf('hunchback-hbk-5s'),
          small(laser),
        ],
        [
          ten,
          stockOf('hunchback-hbk-4h').filter(
            (m) => m.location !== L.RIGHT_TORSO || m.instanceId === ten,
          ),
          small('ER Medium Laser'),
        ],
      ] as const) {
        const [a, b] = added;
        for (const loadout of [
          [...rest, a, b],
          [a, b, ...rest],
          [b, ...rest, a],
          [...rest, b, a].reverse(),
        ]) {
          const { placements, leftOff } = assembleCustomMount({
            assetId,
            level,
            tonnage,
            table: record.table,
            loadout,
            bodySurfaces: [],
          });
          const at = (id: string) =>
            placements.find((p) => p.instanceId === id)?.hardpointId;
          expect([cannon, at(cannon), leftOff]).toEqual([
            cannon,
            'rt-front',
            [],
          ]);
          expect(added.map((gun) => at(gun.instanceId)).sort()).toEqual([
            'rt-01-chin-inner',
            'rt-02-chin-outer',
          ]);
          expect(verifier.checkLoadout(loadout)).toEqual([]);
        }
      }
    },
  );
}
