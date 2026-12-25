import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus as Status } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  compositeCrewSkills,
  crewSeats,
  fightingCrew,
  mostTired,
  rollWreckHits,
  seatCount,
  seatFor,
  vehicleCrewSkills,
} from '../vehicleCrew';
import { designCrewSize, loadCrewCatalog } from '../vehicleCrewSize';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

/** Dice faces 1 to 6, then any further draw, as the stream's numbers. */
const faces = (...rolls: number[]) => {
  const draws = rolls.map((face) => (face - 0.5) / 6);
  return () => draws.shift() ?? 0.99;
};

it('gives only a vehicle more than one seat', () => {
  expect(crewSeats({ crewRole: Role.VEHICLE_DRIVER, crewSize: 4 })).toBe(4);
  expect(crewSeats({ crewRole: Role.VEHICLE_CREW_VTOL })).toBe(1);
  expect(crewSeats({ crewRole: Role.PILOT, crewSize: 4 })).toBe(1);
  expect(crewSeats({ crewRole: Role.SOLDIER, crewSize: 28 })).toBe(1);
  expect(
    seatCount(
      { pilotId: 'a', crewIds: ['b'] },
      { crewRole: Role.VEHICLE_DRIVER, crewSize: 4 },
    ),
  ).toBe('2 of 4 Seats Taken');
});

it("counts a vehicle design's full crew once the catalog is loaded", async () => {
  const design: unknown = JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        'public/data/units/vehicles/Von Luckner Heavy Tank (Star League).json',
      ),
      'utf8',
    ),
  );
  await loadCrewCatalog(design);
  // 75 tons: one for every 15 tons or part of them.
  expect(designCrewSize(design)).toBe(5);
  expect(designCrewSize({ unitType: 'BattleMech' })).toBeUndefined();
});

it('averages the unwounded, rounded and held between 0 and 8', () => {
  const member = (gunnery: number, piloting: number, wounds = 0) => ({
    skills: { gunnery, piloting },
    wounds,
  });
  expect(
    compositeCrewSkills([member(2, 3), member(5, 6), member(0, 0, 1)]),
  ).toEqual({ gunnery: 4, piloting: 5 });
  expect(compositeCrewSkills([member(9, -2)])).toEqual({
    gunnery: 8,
    piloting: 0,
  });
  expect(compositeCrewSkills([member(2, 3, 2)])).toBeUndefined();
});

it('takes the most tired of the crew', () => {
  expect(mostTired([{ points: 1 }, { points: 6 }, undefined])).toEqual({
    points: 6,
  });
});

const person = (pilotId: string, more: Partial<ICampaignRosterEntry> = {}) =>
  ({
    pilotId,
    status: Status.Active,
    wounds: 0,
    recoveryTime: 0,
    ...more,
  }) as ICampaignRosterEntry;

it('sends into battle only the fit and unwounded of the crew', () => {
  const entries = [
    person('a'),
    person('b'),
    person('c', { status: Status.Wounded, wounds: 1, recoveryTime: 7 }),
    person('d', { departureReason: 'retired' }),
    // Back on duty with the old wound count still on the record.
    person('e', { wounds: 2 }),
  ];
  expect(
    fightingCrew({ crewIds: ['b', 'c', 'd', 'e', 'gone'] }, entries).map(
      (e) => e.pilotId,
    ),
  ).toEqual(['b', 'e']);
  expect(fightingCrew({}, entries)).toEqual([]);
});

it('averages a crewed vehicle and leaves a lone driver alone', () => {
  const skills: Record<string, { gunnery: number; piloting: number }> = {
    a: { gunnery: 2, piloting: 3 },
    b: { gunnery: 6, piloting: 7 },
  };
  const entries = [person('a'), person('b')];
  const skillsOf = (entry: ICampaignRosterEntry) => skills[entry.pilotId];
  expect(
    vehicleCrewSkills({ pilotId: 'a', crewIds: ['b'] }, entries, skillsOf),
  ).toEqual({ gunnery: 4, piloting: 5 });
  expect(
    vehicleCrewSkills({ pilotId: 'a' }, entries, skillsOf),
  ).toBeUndefined();
});

it('adds crew behind a serving driver and replaces one who is gone', () => {
  const limits = { crewRole: Role.VEHICLE_DRIVER, crewSize: 2 };
  const unit = { pilotId: 'a' };
  expect(seatFor(unit, person('a'), limits)).toBe('join');
  expect(seatFor({ ...unit, crewIds: ['b'] }, person('a'), limits)).toBe(
    'full',
  );
  expect(seatFor(unit, person('a', { status: Status.KIA }), limits)).toBe(
    'drive',
  );
  expect(seatFor(unit, person('a'), { crewRole: Role.PILOT })).toBe('drive');
  expect(seatFor({}, undefined, limits)).toBe('drive');
});

it('wounds on 7 or more and kills below', () => {
  expect(rollWreckHits(faces(3, 4), false)).toBe(1);
  expect(rollWreckHits(faces(3, 3), false)).toBe(6);
  expect(rollWreckHits(faces(6, 6), true)).toBe(5);
});
