import type { IRecordSheetMechCrew } from '@/types/printing';

import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { getMechCrewRoles } from '@/types/pilot';
import { RecordSheetDataSchema } from '@/types/printing';

import { bareMechConfig } from './bareMechConfig.test-helpers';

const unit = bareMechConfig();
const crew: IRecordSheetMechCrew = {
  crewType: 'SUPERHEAVY_TRIPOD',
  slots: [
    {
      slotIndex: 0,
      role: 'Pilot',
      pilot: { name: 'Same name', gunnery: 4, piloting: 2, wounds: 1 },
    },
    {
      slotIndex: 1,
      role: 'Gunner',
      pilot: { name: 'Same name', gunnery: 1, piloting: 5, wounds: 2 },
    },
    { slotIndex: 2, role: 'Tech Officer' },
  ],
};
const service = new RecordSheetService();

it.each([
  ['TRIPOD', 'Tripod', ['Pilot', 'Gunner']],
  ['SUPERHEAVY_TRIPOD', 'Tripod', ['Pilot', 'Gunner', 'Tech Officer']],
  ['QUADVEE', 'QuadVee', ['Pilot', 'Gunner']],
] as const)(
  'retains pinned %s identity through public extraction and schema',
  (crewType, configuration, roles) => {
    const supplied = { crewType, slots: crew.slots.slice(0, roles.length) };
    const data = service.extractData({
      ...unit,
      configuration,
      crew: supplied,
    });
    expect(getMechCrewRoles(crewType)).toEqual(roles);
    expect(data.crew).toEqual(supplied);
    const parsed = RecordSheetDataSchema.parse(data);
    if (parsed.unitType !== 'mech') throw new Error('Expected Mech payload');
    expect(parsed.crew).toEqual(supplied);
    expect(data).toEqual({
      ...service.extractData({ ...unit, configuration }),
      crew: supplied,
    });
  },
);

it('keeps an unassigned tech slot empty and designated abilities crew-global', () => {
  const data = service.extractData({ ...unit, crew }, [
    {
      abilityId: 'weapon_specialist',
      acquiredDate: '2026-01-01',
      designation: {
        kind: 'weapon_type',
        weaponTypeId: 'ppc',
        displayLabel: 'PPC',
      },
    },
  ]);
  expect(data.crew?.slots[2]).toEqual({ slotIndex: 2, role: 'Tech Officer' });
  expect(data.specialAbilities?.[0].headline).toBe('Weapon Specialist (PPC)');
  expect(JSON.parse(JSON.stringify(data.crew))).toEqual(crew);
  expect(data.pilot).toBeUndefined();
});

it('retains a wholly unassigned roster without inventing occupants', () => {
  const empty = {
    ...crew,
    slots: crew.slots.map(({ slotIndex, role }) => ({ slotIndex, role })),
  };
  expect(service.extractData({ ...unit, crew: empty }).crew).toEqual(empty);
});

it.each([
  { ...crew, slots: crew.slots.slice(0, 2) },
  { ...crew, slots: [...crew.slots, crew.slots[2]] },
  { ...crew, slots: [...crew.slots].reverse() },
  {
    ...crew,
    slots: [{ ...crew.slots[0], slotIndex: 1 }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], slotIndex: -1 }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], slotIndex: 3 }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], slotIndex: 0.5 }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], role: 'Gunner' }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], role: 'Driver' }, ...crew.slots.slice(1)],
  },
  { ...crew, crewType: 'UNKNOWN' },
  { ...crew, specialAbilities: [] },
  {
    ...crew,
    slots: [
      { ...crew.slots[0], pilot: { ...crew.slots[0].pilot, edge: 1 } },
      ...crew.slots.slice(1),
    ],
  },
  {
    ...crew,
    slots: [{ ...crew.slots[0], specialAbilities: [] }, ...crew.slots.slice(1)],
  },
  {
    ...crew,
    slots: [
      { ...crew.slots[0], pilot: { ...crew.slots[0].pilot, name: 42 } },
      ...crew.slots.slice(1),
    ],
  },
  {
    ...crew,
    slots: [
      {
        ...crew.slots[0],
        pilot: { ...crew.slots[0].pilot, specialAbilities: [] },
      },
      ...crew.slots.slice(1),
    ],
  },
])(
  'rejects an invalid supplied roster rather than assigning slots (%j)',
  (invalid) => {
    const data = service.extractData(unit);
    expect(
      RecordSheetDataSchema.safeParse({ ...data, crew: invalid }).success,
    ).toBe(false);
    expect(() =>
      service.extractData({ ...unit, crew: invalid as IRecordSheetMechCrew }),
    ).toThrow();
  },
);
