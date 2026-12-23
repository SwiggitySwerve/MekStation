/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { omittedSectionsForLocations } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedHeadRotary } from '../gallery/headRotary';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { recoverShoulderShroud } from '../gallery/shoulderShroud';
import { pairedShoulderWeapons } from '../gallery/shoulderWeapons';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [referenceId, model, location, x, y, z, pitch] of [
  [
    'night-wolf-unknown',
    'night-wolf-standard',
    L.RIGHT_TORSO,
    9.36,
    21.56,
    43.15,
    -5,
  ],
  [
    'swordsman-swd-1',
    'swordsman-primitive',
    L.LEFT_TORSO,
    -8.97,
    18.13,
    46.39,
    13,
  ],
] as const) {
  itWithModels(
    'replaces the original pitched shoulder weapon on ' + model,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([referenceId]);
      const roster = await readGalleryRoster(referenceId, C.BIPED);
      const pick = selectGalleryPrint(
        job,
        recipes,
        new Map([[referenceId, roster]]),
        directory,
      );
      const { geometry, asset } = pick;
      // The mech's tonnage sets every gun's size.
      const { tonnage } = job.body;
      const sizing = { tonnage };
      const night = location === L.RIGHT_TORSO;
      expect(asset.id).toBe(model);
      expect(pick.score.identified).toBe(night);
      const status = pick.stock[0].status;
      const strip = (view: typeof pick.studio) =>
        stripGalleryWeapons(view.original, geometry, roster.loadout);
      const high = strip(pick.studio),
        low = strip(pick.board);
      const shifted = {
        ...low,
        surfaces: low.surfaces.map((s) => ({
          ...s,
          positions: s.positions.map((p, i) => (i % 3 === 1 ? p + 1 : p)),
        })),
      };
      expect(
        pairedShoulderWeapons(high, shifted, geometry, status)?.high.removals
          .length,
      ).toBeUndefined();
      if (night) {
        expect(
          pairedHeadRotary(high, shifted, status)?.high.removals.length,
        ).toBeUndefined();
        expect(
          pairedHeadRotary(high, low, {
            ...status,
            weapons: status.weapons.filter((w) => w.location !== L.HEAD),
          })?.high.removals.length,
        ).toBeUndefined();
      }
      const weapon = status.weapons.find((w) => w.location === location)!;
      expect(
        pairedShoulderWeapons(high, low, geometry, {
          ...status,
          weapons: [...status.weapons, weapon],
        })?.high.removals.length,
      ).toBeUndefined();
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const view = pick[level];
        const roots = view.paired.filter((r) => r.location === location);
        expect(roots).toHaveLength(1);
        const [root] = roots;
        expect(root.axis?.frame.origin[0]).toBeCloseTo(x, 1);
        expect(root.axis?.frame.origin[1]).toBeCloseTo(y, 1);
        expect(root.axis?.frame.origin[2]).toBeCloseTo(z, 1);
        expect(root.axis!.frame.forward[2]).toBeCloseTo(
          Math.sin((pitch * Math.PI) / 180),
          2,
        );
        expect(root.axis!.reach).toBeGreaterThan(4);
        const mesh = stripMesh(view.strip.surfaces, G.Upper);
        expect(frontFace(mesh, undefined, x, z, 1).depth).toBeLessThan(y - 3);
        expect(
          view.paired.filter(
            (r) => r.location === L.RIGHT_ARM || r.location === L.LEFT_ARM,
          ),
        ).toHaveLength(night ? 4 : 2);
        if (night) {
          const recipe = root.stockPiece;
          expect(
            recipe && 'cut' in recipe && recipe.shroud?.inserts.length,
          ).toBe(3);
          const rotor = view.paired.find((r) => r.location === L.HEAD);
          expect(rotor?.axis?.frame.forward[0]).toBeCloseTo(-0.42, 1);
          expect(rotor?.axis?.frame.forward[2]).toBeCloseTo(0.17, 1);
          expect(rotor!.axis!.reach).toBeCloseTo(2.3, 1);
          expect(rotor!.axis!.width).toBeCloseTo(0.46, 1);
          expect(rotor!.axis!.height).toBeCloseTo(0.58, 1);
          expect(view.strip.warnings).toEqual([]);
        } else {
          const face = view.paired.find(
            (r) => r.location === L.RIGHT_TORSO,
          )?.face;
          expect(face?.wells).toHaveLength(5);
          expect(face!.frame.origin[0]).toBeCloseTo(10, 0);
          expect(face!.frame.origin[2]).toBeCloseTo(44, 0);
          expect(face!.width).toBeGreaterThan(6.5);
          expect(
            frontFace(mesh, undefined, 10.06, 46.32, 1).depth,
          ).toBeLessThan(11.3);
        }
        const { record, artistStock, stockIssues } = await measureLevel(
          {
            asset,
            geometry,
            loadouts: [roster.loadout],
            stockId: referenceId,
            body: { ...job.body, variantIds: [referenceId] },
            views: false,
          },
          level,
          view,
        );
        const { table } = record;
        const seat = table.hardpoints.find(
          (s) => s.location === location && s.facing === 'front',
        )!;
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(
          root.axis!.frame.forward[2],
          3,
        );
        expect(record.registrationIssues).toEqual([]);
        if (night) {
          expect(stockIssues).toEqual([[]]);
          const source = stripMesh(view.original, G.Upper);
          const stale = {
            ...root,
            removedTriangles: root.removedTriangles + 1,
          };
          expect(
            recoverShoulderShroud(stale, seat, source, view.original)?.openings,
          ).toBeUndefined();
          const otherLevel =
            level === MountLevel.Board ? pick.studio : pick.board;
          const wrong = otherLevel.paired.find((r) => r.location === location)!;
          expect(
            recoverShoulderShroud(wrong, seat, source, view.original)?.openings,
          ).toBeUndefined();
          const originalGun = artistStock!.hardware(
            seat,
            [weapon.style],
            level,
            sizing,
          ).weapons[0];
          const components = stripMesh(originalGun, G.Upper).shells;
          expect(components).toHaveLength(4);
          // One factor across the bore: the gun has the table's area there,
          // and the artist's shroud is still one shell as wide as the gun.
          const whole = groupBounds(originalGun, G.Upper);
          expect(
            components.some(
              (s) =>
                Math.abs(s.hi[0] - s.lo[0] - (whole.hi[0] - whole.lo[0])) <
                  0.01 && s.hi[1] - s.lo[1] > 6,
            ),
          ).toBe(true);
          const { lo, hi } = groupBounds(
            transformByFrame(
              originalGun,
              invertFrame({ ...seat.anchor.rest, scale: 1 }),
            ),
            G.Upper,
          );
          const size = gunExtents(weapon.style, level, sizing);
          expect((hi[0] - lo[0]) * (hi[2] - lo[2])).toBeCloseTo(
            size.width * size.height,
            2,
          );
          expect(surfaceDigest(originalGun)).toBe(
            record.stockPieces?.find((p) => p.instanceId === weapon.instanceId)
              ?.surfaceHash,
          );
          expect(
            surfaceDigest(
              artistStock!.hardware(seat, ['machine-gun.s1'], level, sizing)
                .weapons[0],
            ),
          ).toBe(
            surfaceDigest(
              seatHardware(seat, ['machine-gun.s1'], level, sizing).weapons[0],
            ),
          );
          const aerial = table.hardpoints.find((s) => s.location === L.HEAD)!;
          expect(aerial.anchor.rest.origin[2]).toBeGreaterThan(38);
          expect(aerial.anchor.rest.forward[0]).toBeCloseTo(-0.42, 1);
          expect(
            record.stockPieces?.some(
              (p) => p.style === 'machine-gun.ams.s1' && p.openings === 3,
            ),
          ).toBe(true);
          const bracketCount = (loss: L) => {
            const removed = segmentBodySurfaces(
              view.strip.surfaces,
              omittedSectionsForLocations([loss], C.BIPED),
              table.sectionCuts!,
            );
            return stripMesh(removed.surfaces, G.Upper).shells.filter(
              (s) =>
                s.lo[0] > -2 &&
                s.hi[0] < 2 &&
                s.lo[1] > 8 &&
                s.hi[1] < 12 &&
                s.lo[2] > 37,
            ).length;
          };
          expect(bracketCount(L.RIGHT_TORSO)).toBe(4);
          expect(bracketCount(L.HEAD)).toBe(0);
          for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
            const rack = table.hardpoints.find(
              (s) => s.location === arm && s.podFace,
            )!;
            expect(rack?.podFace?.profile?.wells).toHaveLength(9);
            expect(rack.emptyCover!.depth * rack.anchor.rest.scale).toBeCloseTo(
              7.4,
              1,
            );
            expect(rack.anchor.rest.forward[2]).toBeCloseTo(
              arm === L.LEFT_ARM ? -0.174 : 0,
              2,
            );
          }
        } else {
          // The sloping cannon sits above the roof. Its long inner wall
          // used to survive torso loss as a narrow upright strip.
          const lost = segmentBodySurfaces(
            view.strip.surfaces,
            omittedSectionsForLocations([L.LEFT_TORSO], C.BIPED),
            table.sectionCuts!,
          );
          const remaining = stripMesh(lost.surfaces, G.Upper);
          const top = (side: number) => {
            let peak = -Infinity;
            for (const i of remaining.indices)
              if (side * remaining.positions[3 * i] > 0)
                peak = Math.max(peak, remaining.positions[3 * i + 2]);
            return peak;
          };
          expect(top(-1)).toBeLessThan(42.5);
          expect(top(1)).toBeCloseTo(48, 1);
          expect(remaining.shells.some((s) => s.hi[0] < 0)).toBe(false);
          expect(record.sectionIssues).toEqual([]);
        }
        const opposite = night ? L.LEFT_TORSO : L.RIGHT_TORSO;
        const assembled = (loss: L) =>
          assembleCustomMount({
            tonnage,
            table,
            level,
            assetId: asset.id,
            bodySurfaces: view.strip.surfaces,
            loadout: roster.loadout,
            omittedSections: omittedSectionsForLocations([loss], C.BIPED),
          }).placements.map((p) => p.instanceId);
        expect(assembled(opposite)).toContain(weapon.instanceId);
        expect(assembled(location)).not.toContain(weapon.instanceId);
        if (night) {
          const ams = roster.loadout.find((m) => m.location === L.HEAD)!;
          expect(assembled(L.HEAD)).not.toContain(ams.instanceId);
          expect(assembled(L.RIGHT_TORSO)).toContain(ams.instanceId);
        }
      }
    },
    60000,
  );
}
