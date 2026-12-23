import { seatPilot, unseatPilot } from '../pilotSeats';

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
