/**
 * The battle map seats a loadout on two measured bores as the customizer
 * does, intact and after a section loss. Synthetic seats with the
 * JagerMech's sizes, so no model files.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IMountBodyFiles } from '../../miniatureAssets/pack';
import type { IChassisHardpointTable } from '../../miniatureHierarchy/hardpoints';

import { assembleCustomMount } from '../../miniatureAssets/assembleCustomMount';
import { mountBodyForBase } from '../../miniatureAssets/catalog';
import { loadBodySurfaces } from '../../miniatureAssets/load';
import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import {
  omittedSectionsForLocations,
  SECTION_TREE,
  SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { resolveCustomBody } from '../resolveBody';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
jest.mock('../../miniatureAssets/catalog', () => ({
  ...jest.requireActual('../../miniatureAssets/catalog'),
  mountBodyForBase: jest.fn(),
}));
jest.mock('../../miniatureAssets/load', () => ({
  ...jest.requireActual('../../miniatureAssets/load'),
  loadBodySurfaces: jest.fn(),
}));
jest.mock('../../miniatureHierarchy/preparedHardpointRegistry', () => ({
  PREPARED_HARDPOINTS: { table: jest.fn() },
}));
jest.mock('../../miniatureAssets/assembleCustomMount', () => {
  const actual = jest.requireActual<
    typeof import('../../miniatureAssets/assembleCustomMount')
  >('../../miniatureAssets/assembleCustomMount');
  return { assembleCustomMount: jest.fn(actual.assembleCustomMount) };
});

const assemble = jest.mocked(assembleCustomMount);

const arms = [
  ['la', MechLocation.LEFT_ARM, SectionId.LEFT_FOREARM, -12],
  ['ra', MechLocation.RIGHT_ARM, SectionId.RIGHT_FOREARM, 12],
] as const;
const bores = [
  ['big', 4.29, 38],
  ['small', 1.93, 32],
] as const;

const table: IChassisHardpointTable = {
  version: 1,
  chassisId: 'jagermech-rangefinder',
  configuration: MechConfiguration.BIPED,
  source: ChassisSource.GALLERY_CANDIDATE,
  sections: SECTION_TREE.map((s) => s.id),
  joints: [],
  hardpoints: arms.flatMap(([arm, location, section, x]) =>
    bores.map(([bore, size, z]) => ({
      id: arm + '-' + bore,
      location,
      section,
      group: MechPartGroup.Upper,
      facing: HardpointFacing.FRONT,
      anchor: {
        kind: HardpointAnchorKind.SEAT as const,
        seatId: arm + '-' + bore,
        rest: { ...IDENTITY_FRAME, origin: [x, 4, z] as const, scale: 1 },
      },
      barrelFit: { width: size, height: size, front: 5 },
    })),
  ),
};

// The customizer's rows carry their tonnage; the board's snapshot does not.
const loadout = [
  ['medium-laser', 'Medium Laser', MechLocation.LEFT_ARM, 'LEFT_ARM', 1],
  ['ac-5', 'AC/5', MechLocation.LEFT_ARM, 'LEFT_ARM', 8],
  ['large-laser', 'Large Laser', MechLocation.RIGHT_ARM, 'RIGHT_ARM', 5],
  ['gauss-rifle', 'Gauss Rifle', MechLocation.RIGHT_ARM, 'RIGHT_ARM', 15],
] as const;

const design = 'jagermech-jm6-s';
const recipe = workshopRoster.find((r) => r.referenceId === design)!;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  jest
    .mocked(mountBodyForBase)
    .mockReturnValue({ id: 'jagermech-bare' } as IMountBodyFiles);
  jest.mocked(loadBodySurfaces).mockResolvedValue([]);
  jest.mocked(PREPARED_HARDPOINTS.table).mockReturnValue(table);
});

/** Which weapon sits in which seat, whatever each path calls its rows. */
function seating(
  call: number,
  equipmentIds: ReadonlyMap<string, string>,
): readonly (readonly [string, string])[] {
  return assemble.mock.results[call].value.placements.map(
    (p: { instanceId: string; hardpointId: string }) => [
      equipmentIds.get(p.instanceId)!,
      p.hardpointId,
    ],
  );
}

it('seats a loadout as the customizer does, intact and after a section loss', async () => {
  const parts = await loadBattleParts(
    {
      reference: design,
      custom: {
        chassis: 'JagerMech',
        tonnage: 65,
        configuration: 'Biped',
        equipment: loadout.map(([id, name, , location]) => ({
          id,
          name,
          location,
        })) as never,
      },
    },
    new AbortController().signal,
  );
  expect(parts?.length).toBeGreaterThan(0);
  const armLost = omittedSectionsForLocations(['left_arm']);
  const torsoLost = omittedSectionsForLocations(['right_torso']);
  omittedParts(parts!, armLost);
  omittedParts(parts!, torsoLost);

  const customizer = loadout.map(([equipmentId, name, location, , weight]) => ({
    instanceId: 'unit:' + equipmentId,
    equipmentId,
    name,
    location,
    weight,
  }));
  for (const omittedSections of [undefined, armLost, torsoLost])
    assembleCustomMount({
      assetId: 'jagermech-bare',
      level: 'studio',
      bodySurfaces: [],
      table,
      loadout: customizer,
      tonnage: 65,
      omittedSections,
    });
  expect(assemble).toHaveBeenCalledTimes(6);

  // The board numbers its snapshot rows from 0.
  const board = new Map(loadout.map(([id], index) => [String(index), id]));
  const edited = new Map(loadout.map(([id]) => ['unit:' + id, id]));
  for (const state of [0, 1, 2])
    expect(seating(state, board)).toEqual(seating(state + 3, edited));

  // Heavier weapons hold the big bores, and each loss removes one arm.
  expect(seating(0, board)).toEqual([
    ['medium-laser', 'la-small'],
    ['ac-5', 'la-big'],
    ['large-laser', 'ra-small'],
    ['gauss-rifle', 'ra-big'],
  ]);
  expect(seating(1, board).map(([id]) => id)).toEqual([
    'large-laser',
    'gauss-rifle',
  ]);
  expect(seating(2, board).map(([id]) => id)).toEqual(['medium-laser', 'ac-5']);
});
