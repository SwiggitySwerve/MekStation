import {
  joinCrew,
  reseatCrew,
  seatPilot,
  unseatPilot,
  withoutGoneCrew,
} from '../pilotSeats';

const roster = {
  units: [
    { unitId: 'a', pilotId: 'ann' },
    { unitId: 'b', pilotId: 'bo' },
    { unitId: 'c' },
  ],
  pilots: [
    { pilotId: 'ann', assignedUnitId: 'a', unitRef: 'atlas-as7-d' },
    { pilotId: 'bo', assignedUnitId: 'b' },
    { pilotId: 'cy' },
  ],
};

it('moves a pilot and frees both the old unit and the pilot replaced', () => {
  expect(seatPilot(roster, 'b', 'ann')).toEqual({
    units: [{ unitId: 'a' }, { unitId: 'b', pilotId: 'ann' }, { unitId: 'c' }],
    pilots: [
      { pilotId: 'ann', assignedUnitId: 'b' },
      { pilotId: 'bo' },
      { pilotId: 'cy' },
    ],
  });
});

it('repeats without changing the seats', () => {
  const once = seatPilot(roster, 'c', 'cy');
  expect(seatPilot(once, 'c', 'cy')).toEqual(once);
});

it('takes a pilot out of their unit on both sides', () => {
  expect(unseatPilot(roster, 'ann')).toEqual({
    units: [{ unitId: 'a' }, { unitId: 'b', pilotId: 'bo' }, { unitId: 'c' }],
    pilots: [
      { pilotId: 'ann' },
      { pilotId: 'bo', assignedUnitId: 'b' },
      { pilotId: 'cy' },
    ],
  });
});

const tank = {
  units: [{ unitId: 'tank', pilotId: 'ann', crewIds: ['bo', 'cy'] }],
  pilots: [
    { pilotId: 'ann', assignedUnitId: 'tank' },
    { pilotId: 'bo', assignedUnitId: 'tank' },
    { pilotId: 'cy', assignedUnitId: 'tank' },
    { pilotId: 'di' },
  ],
};

it('moves the next of the crew up when the driver is unseated', () => {
  expect(unseatPilot(tank, 'ann').units).toEqual([
    { unitId: 'tank', pilotId: 'bo', crewIds: ['cy'] },
  ]);
});

it('adds a person to the crew, and the first aboard drives', () => {
  const two = {
    units: [{ unitId: 'tank' }],
    pilots: [{ pilotId: 'ann' }, { pilotId: 'bo' }],
  };
  const crewed = joinCrew(joinCrew(two, 'tank', 'ann'), 'tank', 'bo');
  expect(crewed.units).toEqual([
    { unitId: 'tank', pilotId: 'ann', crewIds: ['bo'] },
  ]);
  expect(crewed.pilots).toEqual([
    { pilotId: 'ann', assignedUnitId: 'tank' },
    { pilotId: 'bo', assignedUnitId: 'tank' },
  ]);
  expect(unseatPilot(crewed, 'bo').units).toEqual([
    { unitId: 'tank', pilotId: 'ann' },
  ]);
});

it('keeps the crew when somebody new takes the drive', () => {
  const next = seatPilot(tank, 'tank', 'di');
  expect(next.units).toEqual([
    { unitId: 'tank', pilotId: 'di', crewIds: ['bo', 'cy'] },
  ]);
  expect(next.pilots.map((p) => p.assignedUnitId)).toEqual([
    undefined,
    'tank',
    'tank',
    'tank',
  ]);
});

it('takes the gone out of a crew and leaves a lone driver seated', () => {
  const gone = (ids: string[]) => (p: { pilotId: string }) =>
    ids.includes(p.pilotId);
  expect(withoutGoneCrew(tank, gone(['ann', 'cy'])).units).toEqual([
    { unitId: 'tank', pilotId: 'bo' },
  ]);
  expect(withoutGoneCrew(tank, gone(['ann', 'bo', 'cy'])).units).toEqual([
    { unitId: 'tank', pilotId: 'ann' },
  ]);
  expect(withoutGoneCrew(roster, gone(['ann']))).toBe(roster);
});

it('gives the crew other seats, but seats nobody else', () => {
  expect(reseatCrew(tank.units, 'tank', ['cy', 'bo', 'ann'])).toEqual([
    { unitId: 'tank', pilotId: 'cy', crewIds: ['bo', 'ann'] },
  ]);
  for (const others of [
    ['ann', 'bo'],
    ['ann', 'bo', 'di'],
    ['ann', 'ann', 'bo'],
  ])
    expect(reseatCrew(tank.units, 'tank', others)).toEqual(tank.units);
});
