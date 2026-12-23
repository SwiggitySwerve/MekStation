import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  omittedSectionsForLocations,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { stockAlignment } from '../gallery/alignment';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { splitArmCandidate, splitArmPreview } from '../gallery/splitArm';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [referenceId, stockId] of [
  ['deva-c-dva-o-invictus', 'deva-c-dva-oc-comminus'],
  ['thunder-thr-1l', 'thunder-thr-3l'],
]) {
  itWithModels(
    'fits the split arm weapon on ' +
      stockId +
      ' without relocating the canonical instance',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([referenceId]);
      const asset = job.body.models.find((m) => m.designId === stockId)!;
      const roster = await readGalleryRoster(stockId, C.BIPED);
      const original = roster.loadout.find((m) => m.splitSlots)!;
      const snapshot = JSON.stringify(original);
      const choice = selectGalleryPrint(
        { ...job, asset, body: { ...job.body, models: [asset] } },
        recipes.map((r) =>
          r.referenceId === referenceId ? { ...r, default: asset.id } : r,
        ),
        new Map([[stockId, roster]]),
        directory,
      );
      expect(JSON.stringify(original)).toEqual(snapshot);
      expect(original.location).toBe(L.RIGHT_TORSO);
      const { status, roster: preview } = choice.stock[0];
      expect(status.weapons).toContainEqual(
        expect.objectContaining({
          instanceId: original.instanceId,
          location: L.RIGHT_TORSO,
          isRearMounted: false,
        }),
      );
      expect(
        preview.loadout.filter((m) => m.instanceId === original.instanceId),
      ).toEqual([
        {
          ...original,
          ...original.splitSlots,
          splitSlots: { location: L.RIGHT_TORSO, slots: original.slots },
        },
      ]);
      const deva = stockId.startsWith('deva');
      for (const level of [choice.studio, choice.board]) {
        expect(level.paired.some((r) => r.location === L.RIGHT_TORSO)).toBe(
          false,
        );
        const roots = level.paired.filter((r) => r.location === L.RIGHT_ARM);
        expect(roots).toHaveLength(1);
        const [root] = roots;
        expect(root).toMatchObject({ rear: false, kind: 'shell' });
        if (deva) {
          expect(root.envelope?.reach).toBeCloseTo(6.43, 1);
          expect(root.envelope?.width).toBeCloseTo(3.77, 1);
          expect(root.center[0]).toBeCloseTo(21.4, 1);
        } else {
          expect(root.axis?.frame.forward[2]).toBeCloseTo(0.288, 2);
          expect(root.axis?.frame.origin[0]).toBeCloseTo(13.87, 1);
          expect(root.axis?.width).toBeGreaterThan(6);
          expect(root.axis?.reach).toBeCloseTo(1.387, 2);
          expect(level.strip.warnings).toContain(
            'strip-review:Right Arm:five-well-arrow',
          );
        }
      }
      const { geometry, board } = choice;
      const { record } = await measureLevel(
        {
          asset,
          body: { ...job.body, variantIds: [stockId] },
          geometry,
          views: false,
          loadouts: [preview.loadout],
          stockId,
        },
        MountLevel.Board,
        board,
      );
      const table = record.table;
      const assemble = (location: L) =>
        assembleCustomMount({
          tonnage: TONNAGE,
          level: MountLevel.Board,
          table,
          assetId: asset.id,
          bodySurfaces: board.strip.surfaces,
          loadout: preview.loadout,
          omittedSections: omittedSectionsForLocations([location], C.BIPED),
        }).placements.some((p) => p.instanceId === original.instanceId);
      expect(record.stockPlacements).toContainEqual(
        expect.objectContaining({
          instanceId: original.instanceId,
          section: SectionId.RIGHT_UPPER_ARM,
        }),
      );
      expect(assemble(L.LEFT_ARM)).toBe(true);
      expect(assemble(L.RIGHT_ARM)).toBe(false);
      expect(assemble(L.RIGHT_TORSO)).toBe(false);
      const row = stockAlignment({
        level: MountLevel.Board,
        sizing: { tonnage: TONNAGE },
        seats: table.hardpoints,
        placements: record.stockPlacements,
        loadout: preview.loadout,
        paired: board.paired,
        details: [],
      }).find((r) => r.instanceId === original.instanceId);
      if (deva) {
        expect(row?.issue).toContain('Original axis unmeasured');
      } else {
        expect(row?.pitch).toBeCloseTo(16.73, 1);
        expect(row?.issue).toContain('5 artist openings');
      }
      const shifted = board.original.map((s) => ({
        ...s,
        positions: s.positions.map((x, i) => (i % 3 === 1 ? x + 1 : x)),
      }));
      expect(
        splitArmPreview(choice.studio.original, shifted, geometry, roster),
      ).toBeUndefined();
    },
    30000,
  );
}

it('requires an isolated forward weapon with two complete adjacent slot runs and a majority on the arm', () => {
  const splitSlots = { location: L.LEFT_ARM, slots: [2, 3, 4, 5, 6, 7, 8, 9] };
  const gun: IMiniatureMount = {
    instanceId: 'gun',
    equipmentId: 'uac-20',
    name: 'Ultra AC/20',
    isRearMounted: false,
    location: L.LEFT_TORSO,
    criticalSlots: 10,
    slots: [7, 8],
    splitSlots,
  };
  const trial = (...loadout: IMiniatureMount[]) =>
    splitArmCandidate({ loadout, warnings: [], unresolved: [] });
  expect(trial(gun)?.location).toBe(L.LEFT_ARM);
  const changes: Partial<IMiniatureMount>[] = [
    { isRearMounted: true },
    { location: L.RIGHT_TORSO },
    { slots: [] },
    { slots: [7, 7] },
    { slots: [10, 12] },
    { slots: [-1, 0] },
    { slots: [11, 12] },
    { slots: [8] },
    { splitSlots: undefined },
    { spreadSlots: [splitSlots] },
    {
      location: undefined,
      splitSlots: { location: L.LEFT_TORSO, slots: [7, 8] },
      spreadSlots: [splitSlots],
    },
    {
      slots: [4, 5, 6, 7, 8],
      splitSlots: { ...splitSlots, slots: [2, 3, 4, 5, 6] },
    },
  ];
  for (const change of changes)
    expect(trial({ ...gun, ...change })).toBeUndefined();
  const other = { ...gun, instanceId: 'second' };
  expect(
    splitArmCandidate({
      loadout: [gun],
      unresolved: [],
      warnings: ['missing-style:second'],
    }),
  ).toBeUndefined();
  expect(trial(gun, other)).toBeUndefined();
  for (const location of [L.LEFT_TORSO, L.LEFT_ARM]) {
    expect(
      trial(gun, { ...other, splitSlots: undefined, location }),
    ).toBeUndefined();
  }
});
