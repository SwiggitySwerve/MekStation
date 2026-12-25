/** Who a small craft seats, by trade, and what its people fight with. */
import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { CampaignPilotStatus as Status } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole as Role } from '@/types/campaign/enums/CampaignPersonnelRole';

import { crewTradeRefusal, hasCrewTrade } from '../crewTrade';
import {
  crewSeats,
  emptySeats,
  heldTrade,
  launchCrewSkills,
  seatCount,
  seatFor,
  seatName,
  seatSwap,
  seatTrade,
  withoutSurplusCrew,
} from '../vehicleCrew';
import { designVesselCrew } from '../vehicleCrewSize';

const FOLDER = path.join(process.cwd(), 'public/data/units/aerospace');
const official = fs
  .readdirSync(FOLDER)
  .filter((file) => file.endsWith('.json'))
  .map((file) => ({
    file,
    design: JSON.parse(fs.readFileSync(path.join(FOLDER, file), 'utf8')) as {
      readonly unitType?: string;
      readonly crew?: number;
    },
  }));
const crewOfFile = (name: string) =>
  designVesselCrew(
    official.find(({ file }) => file === `${name}.json`)?.design,
  );

const limits = {
  crewRole: Role.VESSEL_PILOT,
  vesselCrew: { pilots: 3, gunners: 2, crew: 0 },
};
const person = (
  pilotId: string,
  primaryRole: Role,
  more: Partial<ICampaignRosterEntry> = {},
) =>
  ({
    pilotId,
    pilotName: pilotId,
    primaryRole,
    status: Status.Active,
    wounds: 0,
    recoveryTime: 0,
    ...more,
  }) as ICampaignRosterEntry;

const pilot = person('pilot', Role.VESSEL_PILOT);
const second = person('second', Role.VESSEL_PILOT);
const gunner = person('gunner', Role.VESSEL_GUNNER);
const people = [pilot, second, gunner];
const craft = { pilotId: 'pilot', crewIds: ['gunner', 'second'] };

describe('the seats a design asks for', () => {
  it('counts a gunner for every six weapons', () => {
    // Ten weapons, two of them to the rear; four lots of ammunition do not count.
    expect(crewOfFile('Aquarius Escort')).toEqual({
      pilots: 3,
      gunners: 2,
      crew: 0,
    });
    expect(crewOfFile('Bus S-7A')).toEqual({ pilots: 3, gunners: 0, crew: 0 });
  });

  it('never asks for more than an official small craft carries', () => {
    const found = official.filter(({ design }) =>
      /^small\s?craft$/i.test(design.unitType ?? ''),
    );
    expect(found.length).toBeGreaterThan(35);
    const short = found.flatMap(({ file, design }) => {
      const { pilots, gunners, crew } = designVesselCrew(design)!;
      return pilots + gunners + crew > (design.crew ?? 0) ? [file] : [];
    });
    // MekHQ asks three pilots even of these, which their files give one.
    expect(short).toEqual(['Escape Pod.json', 'Life Boat.json']);
  });

  it('seats one in larger vessels and drones, and has nothing for others', () => {
    expect(designVesselCrew({ unitType: 'DropShip' })).toBeNull();
    expect(
      designVesselCrew({
        unitType: 'Small Craft',
        equipment: [{ id: 'droneoperatingsystem' }],
      }),
    ).toBeNull();
    expect(designVesselCrew({ unitType: 'BattleMech' })).toBeUndefined();
    expect(crewSeats({ crewRole: Role.VESSEL_PILOT, vesselCrew: null })).toBe(
      1,
    );
  });

  it('counts the people some equipment needs', () => {
    expect(
      designVesselCrew({
        unitType: 'Small Craft',
        equipment: [{ id: 'fieldkitchen' }],
      }),
    ).toEqual({ pilots: 3, gunners: 0, crew: 3 });
  });
});

describe('taking a seat', () => {
  it('names each seat by the trade of its holder, and the empty ones', () => {
    const crew = [pilot, gunner, second];
    expect(crew.map((_one, place) => seatName(limits, place, crew))).toEqual([
      'Pilot',
      'Gunner',
      'Pilot',
    ]);
    expect(emptySeats(limits, crew)).toEqual(['1 Pilot Seat', '1 Gunner Seat']);
    expect(emptySeats(limits, [pilot])).toEqual([
      '2 Pilot Seats',
      '2 Gunner Seats',
    ]);
    expect(seatCount(craft, limits)).toBe('3 of 5 Seats Taken');
    expect(seatSwap(craft, limits, 1)).toBeUndefined();
  });

  it('asks for a pilot first, then for any trade with a free seat', () => {
    expect(seatTrade({}, limits, people)).toBe(Role.VESSEL_PILOT);
    expect(seatTrade({ pilotId: 'pilot' }, limits, people)).toEqual([
      Role.VESSEL_PILOT,
      Role.VESSEL_GUNNER,
    ]);
    const full = {
      ...limits,
      vesselCrew: { pilots: 3, gunners: 1, crew: 0 },
    };
    const trade = seatTrade(craft, full, people);
    expect(trade).toEqual([Role.VESSEL_PILOT]);
    expect(hasCrewTrade(gunner, trade)).toBe(false);
    expect(seatFor(craft, pilot, limits)).toBe('join');
    expect(
      crewTradeRefusal(
        person('Jo', Role.VEHICLE_DRIVER),
        'Escort',
        seatTrade(craft, limits, people),
      ),
    ).toBe(
      "Jo's trade is Vehicle Driver. Escort needs the trade Vessel Pilot or Vessel Gunner.",
    );
  });

  it('seats a second role once the first has no seat left', () => {
    const both = person('both', Role.VESSEL_PILOT, {
      secondaryRole: Role.VESSEL_GUNNER,
    });
    const small = { ...limits, vesselCrew: { pilots: 1, gunners: 1, crew: 0 } };
    const unit = { pilotId: 'pilot', crewIds: ['both'] };
    expect(heldTrade(unit, small, [pilot, both], 'both')).toBe(
      Role.VESSEL_GUNNER,
    );
    expect(heldTrade(unit, limits, [pilot, both], 'both')).toBe(
      Role.VESSEL_PILOT,
    );
  });

  it('puts out only whoever a refit left without a seat', () => {
    const roster = {
      units: [{ unitId: 'u', ...craft }],
      pilots: people,
    };
    const vesselCrew = { pilots: 3, gunners: 0, crew: 0 };
    const states = (seats: typeof limits | object) =>
      ({ u: { unitId: 'u', ...seats } }) as never;
    expect(withoutSurplusCrew(roster, states(limits))).toBe(roster);
    // Seats nobody has read yet cost nobody theirs.
    expect(
      withoutSurplusCrew(roster, states({ crewRole: Role.VESSEL_PILOT })),
    ).toBe(roster);
    expect(
      withoutSurplusCrew(roster, states({ ...limits, vesselCrew })).units[0],
    ).toMatchObject({ pilotId: 'pilot', crewIds: ['second'] });
  });
});

describe('what the crew fights with', () => {
  const skills: Record<string, { gunnery: number; piloting: number }> = {
    pilot: { gunnery: 5, piloting: 2 },
    second: { gunnery: 6, piloting: 4 },
    gunner: { gunnery: 1, piloting: 8 },
  };
  const fight = (
    crewIds: readonly string[],
    entries: readonly ICampaignRosterEntry[] = people,
  ) =>
    launchCrewSkills(
      { pilotId: 'pilot', crewIds: [...crewIds] },
      limits,
      entries,
      ({ pilotId }) => skills[pilotId],
      {},
    );

  it('takes piloting from the pilots and gunnery from the gunners', () => {
    expect(fight(['gunner', 'second'])).toEqual({ gunnery: 1, piloting: 3 });
  });

  it("uses the pilot's own for seats without anybody fit", () => {
    // Alone, the pilot fights as before crews could be named.
    expect(fight([])).toBeUndefined();
    expect(fight(['second'])).toEqual({ gunnery: 5, piloting: 3 });
    const hurt = { ...gunner, wounds: 1, status: Status.Wounded };
    expect(fight(['gunner', 'second'], [pilot, second, hurt])).toEqual({
      gunnery: 5,
      piloting: 3,
    });
  });
});
