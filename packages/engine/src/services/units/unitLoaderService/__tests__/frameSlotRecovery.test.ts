/** Endo Steel, Ferro-Fibrous and the like open as slots a user can move. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { UnitState } from '@/unit-editor/unitState';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';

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

it('writes a placed slot as its cell alone, and opens the same design again', () => {
  const state = loader.mapToUnitState(read(HERMES), true);
  const saved = save(state);
  expect(saved.equipment.filter(({ id }) => isFrameSlotId(id))).toEqual([]);
  expect(save(reopen(state))).toEqual(saved);
  expect(frame(reopen(state))).toEqual(frame(state));
});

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
    'a quad with its Stealth cells in the legs',
    '5-civil-war/advanced/Xanthos XNT-4O',
    'IS Stealth',
    12,
  ],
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
