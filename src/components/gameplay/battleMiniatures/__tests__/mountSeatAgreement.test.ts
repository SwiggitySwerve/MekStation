/**
 * The battle map seats a loadout on two measured bores as the customizer
 * does, intact and after a section loss. Synthetic seats with the
 * JagerMech's sizes, so no model files.
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMountBodyFiles } from '../../miniatureAssets/pack';

import { assembleCustomMount } from '../../miniatureAssets/assembleCustomMount';
import { mountBodyForBase } from '../../miniatureAssets/catalog';
import { loadBodySurfaces } from '../../miniatureAssets/load';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import { omittedSectionsForLocations } from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import { loadBattleParts } from '../loadBattleParts';
import { omittedParts } from '../omittedParts';
import { resolveCustomBody } from '../resolveBody';
import { twoBoreArms } from './mountSeats.fixture';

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
  jest.mocked(resolveCustomBody).mockResolvedValue(recipe);
  jest
    .mocked(mountBodyForBase)
    .mockReturnValue({ id: 'jagermech-bare' } as IMountBodyFiles);
  jest.mocked(loadBodySurfaces).mockResolvedValue([]);
  jest.mocked(PREPARED_HARDPOINTS.table).mockReturnValue(twoBoreArms);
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
      table: twoBoreArms,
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
