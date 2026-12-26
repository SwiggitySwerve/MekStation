/**
 * Lobby type/helper tests — Wave 3b.
 *
 * Asserts the layout -> seat-matrix expansion plus the `slotId` format
 * that the lobby state machine + WS broadcasts depend on.
 */

import {
  buildSlotId,
  defaultSeats,
  defaultSeatsWithSpectatorHost,
  layoutWithUnits,
  seatLayoutSpec,
  SIDE_NAMES,
  SPECTATOR_SIDE,
  type TeamLayout,
} from '../Lobby';

describe('seatLayoutSpec', () => {
  it('derives 2 sides x N seats for team layouts', () => {
    expect(seatLayoutSpec('1v1')).toEqual({
      sides: ['Alpha', 'Bravo'],
      seats: [1, 1],
    });
    expect(seatLayoutSpec('4v4')).toEqual({
      sides: ['Alpha', 'Bravo'],
      seats: [4, 4],
    });
  });

  it('derives sides of different size', () => {
    expect(seatLayoutSpec('1v3').seats).toEqual([1, 3]);
    expect(defaultSeats('1v2').map(({ slotId }) => slotId)).toEqual([
      'alpha-1',
      'bravo-1',
      'bravo-2',
    ]);
    expect(() => seatLayoutSpec('1v5' as TeamLayout)).toThrow('1v5');
  });

  it.each([
    ['1v2', 1, '1v2'],
    ['1v2', 2, '2v4'],
    ['1v3', 2, null],
    ['ffa-3', 2, null],
  ] as const)('%s with %d units each needs %s', (players, units, layout) => {
    expect(layoutWithUnits(players, units)).toBe(layout);
  });

  it('derives N sides x 1 seat for FFA layouts', () => {
    expect(seatLayoutSpec('ffa-3')).toEqual({
      sides: ['Alpha', 'Bravo', 'Charlie'],
      seats: [1, 1, 1],
    });
    expect(seatLayoutSpec('ffa-8')).toEqual({
      sides: SIDE_NAMES.slice(0, 8),
      seats: Array(8).fill(1),
    });
  });
});

describe('buildSlotId', () => {
  it('lowercases the side and joins with a hyphen', () => {
    expect(buildSlotId('Alpha', 1)).toBe('alpha-1');
    expect(buildSlotId('BRAVO', 3)).toBe('bravo-3');
  });
});

describe('defaultSeats', () => {
  it.each<{ layout: TeamLayout; expected: number }>([
    { layout: '1v1', expected: 2 },
    { layout: '2v2', expected: 4 },
    { layout: '3v3', expected: 6 },
    { layout: '4v4', expected: 8 },
    { layout: 'ffa-2', expected: 2 },
    { layout: 'ffa-5', expected: 5 },
    { layout: 'ffa-8', expected: 8 },
  ])('$layout produces $expected seats', ({ layout, expected }) => {
    expect(defaultSeats(layout)).toHaveLength(expected);
  });

  it('starts every seat empty + human + not ready', () => {
    const seats = defaultSeats('2v2');
    for (const seat of seats) {
      expect(seat.kind).toBe('human');
      expect(seat.occupant).toBeNull();
      expect(seat.ready).toBe(false);
    }
  });

  it('uses canonical slotIds for every seat', () => {
    const seats = defaultSeats('2v2');
    expect(seats.map((s) => s.slotId)).toEqual([
      'alpha-1',
      'alpha-2',
      'bravo-1',
      'bravo-2',
    ]);
  });

  it('keeps 1v1 as two empty humans and appends one spectator for a non-playing host', () => {
    const seats = defaultSeatsWithSpectatorHost('1v1');
    const humans = seats.filter((seat) => seat.kind === 'human');
    expect(defaultSeats('1v1')).toHaveLength(2);
    expect(humans).toHaveLength(2);
    expect(humans.every((seat) => seat.occupant === null)).toBe(true);
    expect(seats[2]).toMatchObject({
      slotId: 'spectator-1',
      side: SPECTATOR_SIDE,
      kind: 'spectator',
      occupant: null,
    });
  });
});
