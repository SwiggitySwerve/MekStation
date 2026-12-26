import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';
import type { MechCrewType } from '@/types/pilot/MechCrewType';

import { CampaignPilotStatus as Status } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import {
  compositeCrewSkills,
  crewAtLaunch,
  crewSeats,
  fightingCrew,
  launchCrewSkills,
  mostTired,
  rollWreckHits,
  seatCount,
  seatFor,
  seatName,
  seatSwap,
  settleCrews,
  withoutSurplusCrew,
} from '../vehicleCrew';
import {
  designCrewSize,
  designMechCrew,
  loadCrewCatalog,
} from '../vehicleCrewSize';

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
    launchCrewSkills(
      { pilotId: 'a', crewIds: ['b'] },
      undefined,
      entries,
      skillsOf,
      {},
    ),
  ).toEqual({ gunnery: 4, piloting: 5 });
  expect(
    launchCrewSkills({ pilotId: 'a' }, undefined, entries, skillsOf, {}),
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

it.each([Status.KIA, Status.MIA, Status.Deserted])(
  'takes a crew member who is %s out of the seat and leaves the driver',
  (status) => {
    const aboard = { assignedUnitId: 'tank' };
    const { units, pilots } = settleCrews({
      units: [{ unitId: 'tank', pilotId: 'a', crewIds: ['b'] }],
      pilots: [person('a', aboard), person('b', { ...aboard, status })],
    });
    expect(units).toEqual([{ unitId: 'tank', pilotId: 'a' }]);
    expect(pilots.map((one) => one.assignedUnitId)).toEqual([
      'tank',
      undefined,
    ]);
  },
);

it('wounds on 7 or more and kills below', () => {
  expect(rollWreckHits(faces(3, 4), false)).toBe(1);
  expect(rollWreckHits(faces(3, 3), false)).toBe(6);
  expect(rollWreckHits(faces(6, 6), true)).toBe(5);
});

describe("a 'Mech with several seats", () => {
  const skills: Record<string, { gunnery: number; piloting: number }> = {
    pilot: { gunnery: 5, piloting: 2 },
    gunner: { gunnery: 1, piloting: 7 },
    tech: { gunnery: 6, piloting: 6 },
  };
  const skillsOf = (entry: ICampaignRosterEntry) => skills[entry.pilotId];
  const tripod = { pilotId: 'pilot', crewIds: ['gunner', 'tech'] };
  const people = [person('pilot'), person('gunner'), person('tech')];
  const limits = (mechCrew: MechCrewType | null) => ({
    crewRole: Role.PILOT,
    mechCrew,
  });

  it('has as many named seats as its cockpit, the pilot first', () => {
    const superheavy = limits('SUPERHEAVY_TRIPOD');
    expect(crewSeats(superheavy)).toBe(3);
    expect([0, 1, 2].map((place) => seatName(superheavy, place, []))).toEqual([
      'Pilot',
      'Gunner',
      'Tech Officer',
    ]);
    expect(seatName(limits('COMMAND_CONSOLE'), 1, [])).toBe('Commander');
    expect(crewSeats(limits(null))).toBe(1);
  });

  it("fights with the gunner's gunnery and the pilot's piloting, not an average", () => {
    expect(
      launchCrewSkills(
        tripod,
        limits('SUPERHEAVY_TRIPOD'),
        people,
        skillsOf,
        {},
      ),
    ).toEqual({
      gunnery: 1,
      piloting: 2,
      crewSkills: [skills.pilot, skills.gunner, skills.tech],
    });
    expect(
      launchCrewSkills(
        { pilotId: 'pilot', crewIds: ['gunner'] },
        limits('COMMAND_CONSOLE'),
        people,
        skillsOf,
        {},
      ),
    ).toEqual({
      ...skills.pilot,
      crewSkills: [skills.pilot, skills.gunner],
    });
  });

  it("gives an empty seat the pilot's skills, and says nothing with nobody named", () => {
    expect(
      launchCrewSkills(
        { pilotId: 'pilot', crewIds: ['gunner'] },
        limits('SUPERHEAVY_TRIPOD'),
        people,
        skillsOf,
        {},
      )?.crewSkills,
    ).toEqual([skills.pilot, skills.gunner, skills.pilot]);
    expect(
      launchCrewSkills(
        { pilotId: 'pilot' },
        limits('SUPERHEAVY_TRIPOD'),
        people,
        skillsOf,
        {},
      ),
    ).toBeUndefined();
  });

  it('puts the next one in the seat of somebody wounded', () => {
    const hurt = people.map((one) =>
      one.pilotId === 'gunner' ? { ...one, wounds: 1, recoveryTime: 7 } : one,
    );
    expect(
      launchCrewSkills(tripod, limits('SUPERHEAVY_TRIPOD'), hurt, skillsOf, {}),
    ).toMatchObject({ gunnery: 6 });
    expect(crewAtLaunch(tripod, limits('SUPERHEAVY_TRIPOD'), hurt)).toEqual([
      'tech',
    ]);
    expect(crewAtLaunch({}, limits('TRIPOD'), hurt)).toEqual([]);
    expect(crewAtLaunch({}, limits(null), hurt)).toBeUndefined();
  });

  it('leaves whoever has no seat after a refit without a unit', () => {
    const roster = {
      units: [{ unitId: 'u', ...tripod }],
      pilots: people.map((one) => ({ ...one, assignedUnitId: 'u' })),
    };
    const left = withoutSurplusCrew(roster, {
      u: limits(null) as unknown as IUnitMaxState,
    });
    expect(left.units).toEqual([{ unitId: 'u', pilotId: 'pilot' }]);
    expect(left.pilots.map((one) => one.assignedUnitId)).toEqual([
      'u',
      undefined,
      undefined,
    ]);
    expect(
      withoutSurplusCrew(roster, {
        u: limits('SUPERHEAVY_TRIPOD') as unknown as IUnitMaxState,
      }),
    ).toBe(roster);
  });

  it("reads the crew from the design; other 'Mechs have one pilot", () => {
    const mech = { unitType: 'BattleMech', tonnage: 60 };
    expect(designMechCrew({ ...mech, configuration: 'Tripod' })).toBe('TRIPOD');
    expect(designMechCrew({ ...mech, configuration: 'QuadVee' })).toBe(
      'QUADVEE',
    );
    expect(
      designMechCrew({
        ...mech,
        configuration: 'Biped',
        cockpit: 'COMMAND_CONSOLE',
      }),
    ).toBe('COMMAND_CONSOLE');
    expect(designMechCrew({ ...mech, configuration: 'Biped' })).toBeNull();
    expect(designMechCrew({ unitType: 'Vehicle' })).toBeUndefined();
  });
});

it("offers a 'Mech's crew the seat before theirs, a vehicle's the driver's", () => {
  const unit = { pilotId: 'ann', crewIds: ['bo', 'cy'] };
  const mech = { crewRole: Role.PILOT, mechCrew: 'SUPERHEAVY_TRIPOD' } as const;
  expect([0, 1, 2, 3].map((place) => seatSwap(unit, mech, place))).toEqual([
    undefined,
    { seat: 'Pilot', crew: ['bo', 'ann', 'cy'] },
    { seat: 'Gunner', crew: ['ann', 'cy', 'bo'] },
    undefined,
  ]);
  const tank = { crewRole: Role.VEHICLE_DRIVER, crewSize: 3 };
  expect(seatSwap(unit, tank, 2)).toEqual({
    seat: 'Driver',
    crew: ['cy', 'bo', 'ann'],
  });
});
