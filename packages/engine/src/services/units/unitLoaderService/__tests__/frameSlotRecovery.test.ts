/** Endo Steel, Ferro-Fibrous and the like open as slots a user can move. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { EquipmentCategory } from '@/types/equipment';
import { frameSlotToken, isFrameSlotId } from '@/utils/equipment/frameSlots';

import { parseUnit } from '../unitContractAdapter';
import { loader, read, save } from './criticalSlotMarkerResidual.test-helpers';
import { sourceOnly } from './criticalSlotSave.test-support';
import { unitStateBV } from './unitStateBV.helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

const HERMES = '2-star-league/advanced/Hermes HER-1S';
const frame = (state: Pick<UnitState, 'equipment'>) =>
  state.equipment.filter((item) => isFrameSlotId(item.equipmentId));
const named = (state: UnitState, name: string) =>
  frame(state).filter((item) => item.name === name);
const reopen = (state: UnitState) =>
  loader.mapToUnitState(
    parseUnit(JSON.parse(JSON.stringify(save(state)))),
    false,
  );

it.each([
  [HERMES, 'Endo Steel (IS)', 14],
  [HERMES, 'Ferro-Fibrous (IS)', 14],
  ['4-clan-invasion/advanced/Anubis ABS-3R', 'Stealth', 6],
  // Four legs: the pairs of the arms are in the front legs.
  ['5-civil-war/advanced/Xanthos XNT-4O', 'Stealth', 6],
  ['6-dark-age/standard/Scarecrow UCU-F4', 'Endo-Composite', 7],
] as const)('opens %s with its %s slots placed', (file, name, count) => {
  const source = read(file);
  const state = loader.mapToUnitState(source, true);
  const slots = named(state, name);
  expect(slots).toHaveLength(count);
  for (const item of slots) {
    expect(item.category).toBe(EquipmentCategory.STRUCTURAL);
    expect(item.isRemovable).toBe(false);
    expect(item.weight).toBe(0);
    expect(item.slots).toHaveLength(item.criticalSlots);
  }
  expect(sourceOnly(state).map(({ text }) => text)).not.toContainEqual(
    expect.stringMatching(/^(IS|Clan) (Endo|Ferro|Stealth)/),
  );
  expect(state.unrecoveredCriticalSlots).toEqual([]);
});

it.each([HERMES, '5-civil-war/advanced/Xanthos XNT-4O'])(
  'writes the placed slots of %s as cells alone, and opens the same design again',
  (file) => {
    const state = loader.mapToUnitState(read(file), true);
    const saved = save(state);
    expect(saved.equipment.filter(({ id }) => isFrameSlotId(id))).toEqual([]);
    expect(save(reopen(state))).toEqual(saved);
    expect(frame(reopen(state))).toEqual(frame(state));
  },
);

it('keeps the file token, the count and the Battle Value of a moved slot', () => {
  const state = loader.mapToUnitState(read(HERMES), true);
  const [item] = named(state, 'Endo Steel (IS)');
  // The Hermes leaves this slot empty.
  const target = { location: MechLocation.LEFT_TORSO, slots: [9] };
  const moved = {
    ...state,
    equipment: state.equipment.map((other) =>
      other === item ? { ...other, ...target } : other,
    ),
  };
  expect(unitStateBV(moved).bv).toBe(unitStateBV(state).bv);
  const saved = save(moved).criticalSlots as Record<string, (string | null)[]>;
  expect(saved[MechLocation.LEFT_TORSO]?.[9]).toBe('IS Endo Steel');
  expect(
    Object.values(saved)
      .flat()
      .filter((cell) => cell === 'IS Endo Steel'),
  ).toHaveLength(14);
  expect(named(reopen(moved), 'Endo Steel (IS)')).toHaveLength(14);
});

it('lists only a slot without a place, and keeps the whole number', () => {
  const state = loader.mapToUnitState(read(HERMES), true);
  const [item] = named(state, 'Endo Steel (IS)');
  const loose = {
    ...state,
    equipment: state.equipment.map((other) =>
      other === item
        ? { ...other, location: undefined, slots: undefined }
        : other,
    ),
  };
  expect(
    save(loose).equipment.filter(({ id }) => isFrameSlotId(id)),
  ).toHaveLength(1);
  const slots = named(reopen(loose), 'Endo Steel (IS)');
  expect(slots).toHaveLength(14);
  expect(slots.filter(({ location }) => !location)).toHaveLength(1);
});

// An earlier version saved these slots as listed items with the item's name in
// the cell, and opened them again as unknown equipment.
it('opens an earlier editor save as Endo Steel, not as unknown equipment', () => {
  const state = loader.mapToUnitState(read(HERMES), true);
  const document = save(state);
  const earlier = {
    ...document,
    equipment: [
      ...document.equipment,
      ...frame(state).map(({ equipmentId, location, slots }) => ({
        id: equipmentId,
        location: location as string,
        slots: [...(slots ?? [])],
        isRearMounted: false,
        isRemovable: false,
        isOmniPodMounted: false,
      })),
    ],
    criticalSlots: Object.fromEntries(
      Object.entries(
        document.criticalSlots as Record<string, (string | null)[]>,
      ).map(([location, cells]) => [
        location,
        cells.map((cell) =>
          cell === 'IS Endo Steel'
            ? 'Endo Steel (IS)'
            : cell === 'IS Ferro-Fibrous'
              ? 'Ferro-Fibrous (IS)'
              : cell,
        ),
      ]),
    ),
  };
  const opened = loader.mapToUnitState(parseUnit(earlier), false);
  expect(opened.failedEquipment).toBeUndefined();
  expect(named(opened, 'Endo Steel (IS)')).toHaveLength(14);
  expect(named(opened, 'Ferro-Fibrous (IS)')).toHaveLength(14);
  expect(save(opened)).toEqual(document);
});

it.each([
  [
    'Clan Endo-Composite, whose count the type does not have',
    '5-civil-war/standard/Mad Cat III X',
    'Clan Endo-Composite',
    4,
  ],
] as const)('leaves %s read-only', (_name, file, token, count) => {
  const state = loader.mapToUnitState(read(file), true);
  expect(sourceOnly(state).filter(({ text }) => text === token)).toHaveLength(
    count,
  );
  expect(frame(state).filter(({ name }) => token.endsWith(name))).toEqual([]);
});

/**
 * What an earlier version wrote on the second save, after it had opened its own
 * file as unknown equipment: the raw item id in every cell, still listed.
 */
function savedTwiceEarlier(
  state: UnitState,
  placeOf: (
    item: IMountedEquipmentInstance,
    index: number,
  ) => ICriticalSlotPart,
) {
  const document = save(state);
  const ids = new Map(
    frame(state).map(({ equipmentId }) => [
      frameSlotToken(equipmentId),
      equipmentId,
    ]),
  );
  const criticalSlots = Object.fromEntries(
    Object.entries(
      document.criticalSlots as Record<string, (string | null)[]>,
    ).map(([location, cells]) => [
      location,
      cells.map((cell) => (ids.has(cell ?? undefined) ? null : cell)),
    ]),
  );
  const listed = frame(state).map((item, index) => {
    const { location, slots } = placeOf(item, index);
    for (const slot of slots) criticalSlots[location]![slot] = item.equipmentId;
    return {
      id: item.equipmentId,
      location: location as string,
      slots: [...slots],
      isRearMounted: false,
      isRemovable: false,
      isOmniPodMounted: false,
    };
  });
  return {
    document,
    earlier: {
      ...document,
      equipment: [...document.equipment, ...listed],
      criticalSlots,
    },
  };
}
const ownPlace = ({ location, slots }: IMountedEquipmentInstance) => ({
  location: location!,
  slots: slots ?? [],
});

it.each([
  ['Endo Steel and Ferro-Fibrous', HERMES],
  ['Stealth', '4-clan-invasion/advanced/Anubis ABS-3R'],
])('opens %s that an earlier version saved twice', (_name, file) => {
  const { document, earlier } = savedTwiceEarlier(
    loader.mapToUnitState(read(file), true),
    ownPlace,
  );
  const opened = loader.mapToUnitState(parseUnit(earlier), false);
  expect(opened.failedEquipment).toBeUndefined();
  expect(opened.unrecoveredCriticalSlots).toEqual([]);
  expect(save(opened)).toEqual(document);
});

it.each([
  [
    'in its own place',
    (item: IMountedEquipmentInstance) => ({
      ...ownPlace(item),
      slots: ownPlace(item).slots.slice(0, 1),
    }),
  ],
  [
    'and put into one torso by Auto-Fill',
    (_item: IMountedEquipmentInstance, index: number) => ({
      location: MechLocation.LEFT_TORSO,
      slots: [index + 3],
    }),
  ],
  [
    'one of them listed before the whole pair of the torso it was put in',
    (item: IMountedEquipmentInstance) =>
      item.location === MechLocation.LEFT_ARM
        ? { location: MechLocation.LEFT_TORSO, slots: [6] }
        : ownPlace(item),
  ],
])(
  'gives Stealth shrunk to one slot, %s, its two slots back',
  (_name, place) => {
    const source = loader.mapToUnitState(
      read('4-clan-invasion/advanced/Anubis ABS-3R'),
      true,
    );
    const bare = {
      ...source,
      // Stealth alone, with room in the left torso for the misplaced slots.
      internalStructureType: InternalStructureType.STANDARD,
      equipment: source.equipment.filter(
        (item) =>
          item.name === 'Stealth' ||
          (!isFrameSlotId(item.equipmentId) &&
            item.location !== MechLocation.LEFT_TORSO),
      ),
    };
    const { earlier } = savedTwiceEarlier(bare, place);
    const file = JSON.stringify(earlier);
    const opened = loader.mapToUnitState(parseUnit(earlier), false);
    expect(JSON.stringify(earlier)).toBe(file);
    expect(opened.failedEquipment).toBeUndefined();
    const pairs = named(opened, 'Stealth').map(({ location, slots }) => [
      location,
      slots?.length,
    ]);
    expect(pairs).toHaveLength(6);
    expect(pairs).toEqual(
      expect.arrayContaining(
        named(source, 'Stealth').map(({ location }) => [location, 2]),
      ),
    );
    expect(sourceOnly(opened)).toEqual([]);
    expect(named(reopen(opened), 'Stealth')).toHaveLength(6);
    expect(
      Object.values(save(opened).criticalSlots as Record<string, unknown[]>)
        .flat()
        .filter((cell) => /stealth/i.test(String(cell))),
    ).toEqual(Array.from({ length: 12 }, () => 'IS Stealth'));
  },
);

it('keeps Stealth that a stored draft still holds shrunk to one slot', () => {
  const source = loader.mapToUnitState(
    read('4-clan-invasion/advanced/Anubis ABS-3R'),
    true,
  );
  const draft = {
    ...source,
    equipment: source.equipment.map((item) =>
      item.name === 'Stealth'
        ? { ...item, criticalSlots: 1, slots: item.slots?.slice(0, 1) }
        : item,
    ),
  };
  expect(
    named(reopen(draft), 'Stealth').map(({ slots }) => slots?.length),
  ).toEqual([2, 2, 2, 2, 2, 2]);
});
