/**
 * Model-gated real-mesh segmentation proof for the 3 approved prepared bare
 * bodies (`panther-alley-cat-1`, `wasp-wsp-1l`, `catapult-cplt-c1`) at both
 * `board` and `studio` detail levels:
 * - Intact fast path (`omitted = []`) returns the exact input surface array by
 *   reference and preserves 6/6 pinned `body.prepared` SHA-256 digests.
 * - Every calibrated `sectionCut` in `PREPARED_HARDPOINTS` removes >0 triangles
 *   (from a mount, where it is there for a mounted gun only),
 *   leaves >0 surviving triangles, and produces non-empty `MechPartMaterial.Frame`
 *   cross-section caps for `CLIP_AND_CAP` cuts.
 * - `REMOVE_SHELLS` arm/pod cuts on Panther and Catapult C1 remove the limb
 *   without gouging the torso shell, and leg cuts never clip hanging arms.
 *
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readFileSync } from 'node:fs';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointAnchorKind,
  type ISectionCut,
  SeatRole,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  omittedSectionsForLocations,
  SectionId,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { selectsExactly } from '../gallery/cutsShell';
import { onWaist } from '../gallery/hipTops';
import { matchesWaistRims } from '../gallery/moveShells';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { readBodyRecipes } from '../mounts/bodies';
import { crosses, meshTree } from '../mounts/checks';
import { LEVELS, MountLevel } from '../mounts/geometry';
import {
  extractBareBody,
  type IMountManifestAsset,
  releasedModels,
} from './preparedBody.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE: Readonly<Record<string, number>> = {
  'panther-alley-cat-1': 35,
  'wasp-wsp-1l': 20,
  'catapult-cplt-c1': 65,
};

/** Whether every gun touches the body, or a support which itself does. A
 * support alone at the body does not hold a gun that floats beside it. */
function attached(
  hull: ReturnType<typeof meshTree>,
  { supports, weapons }: ReturnType<typeof seatHardware>,
): boolean {
  const braces = supports
    .map((s) => meshTree([s]))
    .filter((brace) => crosses(hull, brace));
  if (!weapons.length) return braces.length > 0;
  return weapons
    .map((gun) => meshTree(gun))
    .every(
      (gun) =>
        crosses(hull, gun) || braces.some((brace) => crosses(brace, gun)),
    );
}

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(120_000);

const triCount = (surfs: readonly IMiniatureSurface[]): number =>
  surfs.reduce((n, s) => n + s.indices.length / 3, 0);

/** Area of the artist skin, leaving out the M.Frame caps a cut adds. */
const skinArea = (surfs: readonly IMiniatureSurface[]): number => {
  let area = 0;
  for (const { material, positions: p, indices } of surfs) {
    if (material === M.Frame) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      const u = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * a + k]);
      const v = [0, 1, 2].map((k) => p[3 * c + k] - p[3 * a + k]);
      area +=
        Math.hypot(
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ) / 2;
    }
  }
  return area;
};

/** Head cuts through a head that is part of the main hull shell, so its rim
 * lies on the box walls and the cut caps those walls too. The Catapult's stops
 * above the CT chin collars (top z 26.8) and below the visor (bottom z 30.15),
 * so head loss keeps both CT lasers seated (Wes, 2026-12-20: "Fix damage, keep
 * intact"). */
const CAPPED_RIM_CUTS = new Set([
  'catapult-cplt-c1:head',
  'panther-alley-cat-1:head',
]);

/** The mount with a gun in the box of every cut in `GUN_CUTS`. */
const GUN_MOUNT = 'miniature-mounts/trial-wasp-wsp-1w';
/** Shell removals that find nothing on the bare body, at each level. They take
 * the chest guns that a mount adds, so that no gun is sliced at the wall. */
const GUN_CUTS = [
  'wasp-wsp-1l:left-torso',
  'wasp-wsp-1l:left-torso',
  'wasp-wsp-1l:left-torso',
  'wasp-wsp-1l:right-torso',
];

/** Clips that take bare M.Frame hull only and leave all the skin, and how many
 * there are: the low boxes of the Catapult's side torsos, which end where the
 * upper wall box starts. */
const BARE_HULL_CUTS: Readonly<Record<string, number>> = {
  'catapult-cplt-c1:left-torso:22-23': 3,
  'catapult-cplt-c1:right-torso:22-23': 3,
};

/** The name of a clip in `BARE_HULL_CUTS`, if it has one there. */
const bareHullName = (body: string, cut: ISectionCut): string | undefined => {
  if (!cut.clipBounds) return undefined;
  const name = `${body}:${cut.section}:${cut.bounds!.lo[2]}-${cut.bounds!.hi[2]}`;
  return name in BARE_HULL_CUTS ? name : undefined;
};

describeWithModels(
  'calibrated real-artist body segmentation (Panther, Wasp, Catapult C1)',
  () => {
    const manifest = JSON.parse(
      readFileSync('public/miniature-mounts/manifest.json', 'utf8'),
    ) as { models: IMountManifestAsset[] };
    const recipes = readBodyRecipes().filter((r) => r.approvals.length > 0);

    const bareByBody = new Map<
      string,
      Record<MountLevel, IMiniatureSurface[]>
    >();

    beforeAll(() => {
      for (const recipe of recipes) {
        const models = manifest.models.filter(
          (m) => m.mountTrial.baseId === recipe.body.id,
        );
        const byLevel = {} as Record<MountLevel, IMiniatureSurface[]>;
        for (const level of LEVELS) {
          const { surfaces, glbSha256 } = extractBareBody(
            recipe,
            level,
            models,
          );
          expect(glbSha256).toBe(recipe.body.prepared[level]);
          byLevel[level] = surfaces;
        }
        bareByBody.set(recipe.body.id, byLevel);
      }
    });

    it('preserves exact reference identity when omitted is empty (intact 84/84 parity)', () => {
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        for (const level of LEVELS) {
          const bare = bareByBody.get(recipe.body.id)![level];
          const res = segmentBodySurfaces(bare, [], table.sectionCuts);
          expect(res.surfaces).toBe(bare);
          expect(res.removedTriangles).toBe(0);
          expect(res.capTriangles).toBe(0);
        }
      }
    });

    it.each([
      ['catapult-cplt-c1', 'left-pod', ['LRM 15', 'LRM 20', 'Gauss Rifle', '']],
      ['catapult-cplt-c1', 'right-pod', ['LRM 5', 'SRM 6', '']],
      ['panther-alley-cat-1', 'centre-face', ['LRM 10', 'LRM 20', '']],
      [
        'panther-alley-cat-1',
        'right-forearm',
        ['Medium Laser', 'PPC', 'Flamer', 'Small Laser', 'Machine Gun'],
      ],
      ['wasp-wsp-1l', 'left-shin', ['SRM 2', 'LRM 5']],
    ] as const)(
      'seats custom hardware on the actual %s %s mesh',
      (id, seatId, names) => {
        const table = PREPARED_HARDPOINTS.table(id)!;
        const seat = table.hardpoints.find((h) => h.id === seatId)!;
        const missing: string[] = [];
        for (const level of LEVELS) {
          const body = bareByBody.get(id)![level];
          const support = meshTree(body.filter((s) => s.group === seat.group));
          for (const name of names) {
            // Isolate this seat's triangles so neither the hull nor a second
            // weapon can falsely count as contact with the moving support.
            const drawn: ReturnType<typeof seatHardware>[] = [];
            const result = assembleCustomMount(
              {
                tonnage: TONNAGE[id],
                assetId: id,
                level,
                bodySurfaces: [],
                table: { ...table, hardpoints: [seat] },
                loadout: name
                  ? [
                      {
                        instanceId: 'test',
                        equipmentId: name,
                        name,
                        location: seat.location,
                      },
                    ]
                  : [],
              },
              (...request) => {
                const hardware = seatHardware(...request);
                drawn.push(hardware);
                return hardware;
              },
            );
            expect(result.surfaces.length).toBeGreaterThan(0);
            expect(result.placements).toHaveLength(name ? 1 : 0);
            expect(drawn).toHaveLength(1);
            expect(drawn[0].weapons).toHaveLength(name ? 1 : 0);
            if (!attached(support, drawn[0])) {
              missing.push(level + ' ' + (name || 'cover'));
            }
          }
        }
        expect(missing).toEqual([]);
      },
    );

    it('keeps each seat weapon attached to its moving body and gives no seat a second gun', () => {
      const failures: string[] = [];
      let checked = 0;
      for (const [id, levels] of bareByBody) {
        const table = PREPARED_HARDPOINTS.table(id)!;
        const sizing = { tonnage: TONNAGE[id] };
        for (const level of LEVELS) {
          const trees = new Map(
            [G.Upper, G.Lower].map((g) => [
              g,
              meshTree(levels[level].filter((s) => s.group === g)),
            ]),
          );
          for (const seat of table.hardpoints) {
            if (
              seat.anchor.kind !== HardpointAnchorKind.SEAT ||
              (seat.role ?? SeatRole.PRIMARY) !== SeatRole.PRIMARY
            )
              continue;
            const hull = trees.get(seat.group)!;
            const owned = { ...seat, anchor: seat.anchor };
            // Full-size guns never share a point.
            expect(() =>
              seatHardware(owned, ['laser.s2', 'laser.s2'], level, sizing),
            ).toThrow('One gun per connection point: ' + seat.id);
            const hardware = seatHardware(owned, ['laser.s2'], level, sizing);
            const where = [id, level, seat.id].join(' ');
            if (hardware.supports.some((s) => !crosses(hull, meshTree([s]))))
              failures.push(where + ' support');
            expect(hardware.weapons).toHaveLength(1);
            if (!attached(hull, hardware)) failures.push(where + ' gun');
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
      expect(failures).toEqual([]);
    });

    it('excuses no more clips from taking skin than were reviewed', () => {
      const excused = (planted: readonly ISectionCut[] = []) => {
        const counts: Record<string, number> = {};
        for (const { body } of recipes)
          for (const cut of [
            ...PREPARED_HARDPOINTS.table(body.id)!.sectionCuts!,
            ...(body.id === 'catapult-cplt-c1' ? planted : []),
          ]) {
            const name = bareHullName(body.id, cut);
            if (name) counts[name] = (counts[name] ?? 0) + 1;
          }
        return counts;
      };
      expect(excused()).toEqual(BARE_HULL_CUTS);

      // One more low box on either side, over a depth of its own, is seen.
      const cuts = PREPARED_HARDPOINTS.table('catapult-cplt-c1')!.sectionCuts!;
      for (const [name, count] of Object.entries(BARE_HULL_CUTS)) {
        const box = cuts.find(
          (c) => bareHullName('catapult-cplt-c1', c) === name,
        )!;
        const { lo, hi } = box.bounds!;
        const extra: ISectionCut = {
          ...box,
          bounds: { lo: [lo[0], 5, lo[2]], hi: [hi[0], 6, hi[2]] },
        };
        expect(excused([extra])).toEqual({
          ...BARE_HULL_CUTS,
          [name]: count + 1,
        });
      }
    });

    it('every calibrated cut removes >0 triangles, leaves >0 surviving triangles, and caps CLIP_AND_CAP cuts with M.Frame', () => {
      const gunCuts: Record<MountLevel, string[]> = { board: [], studio: [] };
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        const cuts = table.sectionCuts!;
        expect(cuts.length).toBeGreaterThan(0);
        for (const level of LEVELS) {
          const bare = bareByBody.get(recipe.body.id)![level];
          const bareTris = triCount(bare);
          const bareFrameTris = triCount(
            bare.filter((s) => s.material === M.Frame),
          );
          const bareSkin = skinArea(bare);
          // A section's clips must take skin without the help of its shell
          // removals, which take skin by themselves.
          const clips = cuts.filter((c) => c.clipBounds);
          for (const section of new Set(clips.map((c) => c.section))) {
            const clipped = segmentBodySurfaces(bare, [section], clips);
            expect(skinArea(clipped.surfaces)).toBeLessThan(bareSkin);
          }
          let armed: IMiniatureSurface[] | undefined;
          for (const cut of cuts) {
            const res = segmentBodySurfaces(bare, [cut.section], [cut]);
            const afterTris = triCount(res.surfaces);
            if (!res.removedTriangles) {
              gunCuts[level].push(`${recipe.body.id}:${cut.section}`);
              expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
              armed ??= releasedModels(recipe.body.id)
                .find((m) => m.name === GUN_MOUNT)
                ?.mesh(level);
              expect(armed).toBeDefined();
              const taken = segmentBodySurfaces(armed!, [cut.section], [cut]);
              expect(taken.removedTriangles).toBeGreaterThan(0);
              expect(triCount(taken.surfaces)).toBeGreaterThan(0);
              expect(taken.capTriangles).toBe(0);
              continue;
            }
            expect(afterTris).toBeGreaterThan(0);
            if (cut.clipBounds) {
              // Box walls split the faces they cross, so the kept triangle
              // count can grow.
              const skin = skinArea(res.surfaces);
              if (bareHullName(recipe.body.id, cut))
                expect(skin).toBeCloseTo(bareSkin, 2);
              else expect(skin).toBeLessThan(bareSkin);
            } else {
              expect(afterTris).toBeLessThan(bareTris + res.capTriangles);
            }
            if (CAPPED_RIM_CUTS.has(`${recipe.body.id}:${cut.section}`)) {
              // The removed canopy leaves a closed, capped rim and no glass.
              expect(cut.clipBounds).toBe(true);
              expect(
                countOpenSeams(
                  bare,
                  res.surfaces,
                  cuts.filter((c) => c.section === cut.section),
                ),
              ).toBe(0);
              expect(
                triCount(
                  res.surfaces.filter(
                    (s) => s.material === M.Eye || s.material === M.Glint,
                  ),
                ),
              ).toBe(0);
            }
            if (cut.mode === SectionCutMode.CLIP_AND_CAP) {
              expect(res.capTriangles).toBeGreaterThan(0);
              const afterFrameTris = triCount(
                res.surfaces.filter((s) => s.material === M.Frame),
              );
              expect(afterFrameTris).toBeGreaterThan(0);
              // Cap triangles were written into M.Frame in cut.group.
              expect(
                res.surfaces.some(
                  (s) => s.group === cut.group && s.material === M.Frame,
                ),
              ).toBe(true);
            } else {
              // REMOVE_SHELLS never emits spurious frame caps.
              expect(res.capTriangles).toBe(0);
              expect(
                triCount(res.surfaces.filter((s) => s.material === M.Frame)),
              ).toBeLessThanOrEqual(bareFrameTris);
            }
          }
        }
      }
      expect(gunCuts).toEqual({ board: GUN_CUTS, studio: GUN_CUTS });
    });

    it.each(['wasp-wsp-1l', 'catapult-cplt-c1'])(
      'removes only the upper caps sharing the lost thigh rim on %s',
      (id) => {
        const cuts = PREPARED_HARDPOINTS.table(id)!.sectionCuts!;
        for (const level of LEVELS) {
          const bare = bareByBody.get(id)![level];
          const waist = groupBounds(bare, G.Lower).hi[2];
          const lower = stripMesh(bare, G.Lower);
          const upper = stripMesh(bare, G.Upper);
          // These conversions split the hip at the waist. Match complete,
          // oppositely wound edge loops, independent of the authored bounds.
          const rims = onWaist(bare, upper).filter((s) =>
            matchesWaistRims(upper, new Set([s.id]), lower, waist),
          );
          for (const leg of [SectionId.LEFT_THIGH, SectionId.RIGHT_THIGH]) {
            const { surfaces } = segmentBodySurfaces(
              bare,
              sectionSubtree(leg),
              cuts,
            );
            const kept = stripMesh(surfaces, G.Lower);
            const caps = rims.filter(
              (s) => !matchesWaistRims(upper, new Set([s.id]), kept, waist),
            );
            expect(caps.length).toBeGreaterThan(0);
            expect(caps.length).toBeLessThan(rims.length);
            expect(
              caps.every((s) =>
                leg === SectionId.LEFT_THIGH ? s.hi[0] < 0 : s.lo[0] > 0,
              ),
            ).toBe(true);
            const expected = new StripEdits(upper);
            expect(expected.remove(caps.flatMap((s) => s.triangles))).toBe(
              true,
            );
            // Include every surviving arm, eye, opposite cap and pelvis face.
            expect(
              surfaceDigest(surfaces.filter((s) => s.group === G.Upper)),
            ).toBe(
              surfaceDigest(
                expected.apply(bare).filter((s) => s.group === G.Upper),
              ),
            );
          }
        }
      },
    );

    it('removes every Catapult right toe with the foot, shin or thigh', () => {
      const id = 'catapult-cplt-c1';
      const cuts = PREPARED_HARDPOINTS.table(id)!.sectionCuts!;
      const foot = cuts.find((c) => c.section === SectionId.RIGHT_FOOT)!;
      // The shin reaches the ankle but extends above the entire shoe.
      const toeShells = (mesh: ReturnType<typeof stripMesh>) =>
        mesh.shells.filter((s) => s.lo[0] > 0 && s.hi[2] < 6);
      for (const level of LEVELS) {
        const bare = bareByBody.get(id)![level];
        const lower = stripMesh(bare, G.Lower);
        const shoe = toeShells(lower);
        expect(shoe).toHaveLength(14);
        expect(selectsExactly(bare, lower, foot, shoe)).toBe(true);
        for (const section of [SectionId.RIGHT_SHIN, SectionId.RIGHT_THIGH]) {
          const { surfaces } = segmentBodySurfaces(
            bare,
            sectionSubtree(section),
            cuts,
          );
          const kept = stripMesh(surfaces, G.Lower);
          expect(toeShells(kept)).toHaveLength(0);
        }
      }
    });

    it('omits full BattleTech location cascades cleanly', () => {
      for (const recipe of recipes) {
        const table = PREPARED_HARDPOINTS.table(recipe.body.id)!;
        const bare = bareByBody.get(recipe.body.id)![MountLevel.Studio];
        // The Panther has no split thigh caps. Its upper mesh stays intact.
        if (recipe.body.id === 'panther-alley-cat-1') {
          const legLoss = segmentBodySurfaces(
            bare,
            omittedSectionsForLocations(['left_leg']),
            table.sectionCuts,
          );
          expect(
            surfaceDigest(legLoss.surfaces.filter((s) => s.group === G.Upper)),
          ).toBe(surfaceDigest(bare.filter((s) => s.group === G.Upper)));
        }

        // Full side-torso and arm cascades must remove substantial mesh while leaving torso/legs intact.
        for (const loc of [
          'head',
          'left_torso',
          'right_torso',
          'left_arm',
          'right_arm',
          'left_leg',
          'right_leg',
        ]) {
          const omitted = omittedSectionsForLocations([loc]);
          expect(omitted.length).toBeGreaterThan(0);
          const res = segmentBodySurfaces(bare, omitted, table.sectionCuts);
          expect(res.removedTriangles).toBeGreaterThan(0);
          expect(triCount(res.surfaces)).toBeGreaterThan(0);
        }

        // Removing LEFT_UPPER_ARM must never remove the visor (M.Eye on torso/head).
        const armLoss = segmentBodySurfaces(
          bare,
          [SectionId.LEFT_UPPER_ARM],
          table.sectionCuts,
        );
        expect(armLoss.surfaces.some((s) => s.material === M.Eye)).toBe(true);
      }
    });
  },
);
