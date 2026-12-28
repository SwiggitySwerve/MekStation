import { GameSide } from '@/types/gameplay';

import { deriveLabelNames, shortDisplayName } from '../labelNames';

describe('shortDisplayName', () => {
  it.each([
    ['Wasp WSP-1A', 'WSP-1A', 'Wasp'],
    ['Stinger STG-3R', 'STG-3R', 'Stinger'],
    ['Wolverine WVR-6R', 'WVR-6R', 'Wolverine'],
    ['Schrek PPC Carrier', 'SRK', 'Schrek PPC Carrier'],
    ['Atlas AS7-D (Danielle)', 'AS7', 'Atlas'],
    ['  ', 'WW1', 'WW1'],
  ])('%s → %s', (name, designation, expected) => {
    expect(shortDisplayName(name, designation)).toBe(expected);
  });

  it('caps very long chassis names', () => {
    const short = shortDisplayName('Extraordinarily Long Chassis Name', 'X');
    expect(short.length).toBeLessThanOrEqual(18);
    expect(short.endsWith('…')).toBe(true);
  });
});

describe('deriveLabelNames', () => {
  const wasp = (unitId: string, side = GameSide.Player) => ({
    unitId,
    name: 'Wasp WSP-1A',
    designation: 'WSP-1A',
    side,
  });

  it('marks the unit the computer plays, in the short name too', () => {
    const names = deriveLabelNames([
      wasp('a'),
      { ...wasp('b'), playedBy: 'computer' as const },
    ]);
    expect(names.get('a')?.full).toBe('Wasp 1');
    expect(names.get('b')).toMatchObject({
      full: 'Wasp 2 (AI)',
      short: 'Wasp 2 (AI)',
    });
  });

  it('marks a clipped name while keeping the duplicate number and computer mark readable', () => {
    const one = { ...wasp('a'), name: 'Thunderbolt TDR-5S' };
    const names = deriveLabelNames([
      one,
      { ...one, unitId: 'b', playedBy: 'computer' },
    ]);
    expect(names.get('b')).toMatchObject({
      short: 'Thun… 2 (AI)',
      full: 'Thunderbolt 2 (AI)',
      accessible: 'Thunderbolt TDR-5S',
    });
  });

  it('numbers same-design units per side by unit id, not array order', () => {
    const forward = deriveLabelNames([wasp('b'), wasp('a')]);
    const reversed = deriveLabelNames([wasp('a'), wasp('b')]);
    expect(forward.get('a')?.full).toBe('Wasp 1');
    expect(forward.get('b')?.full).toBe('Wasp 2');
    expect(reversed.get('a')?.full).toBe('Wasp 1');
    expect(reversed.get('b')?.full).toBe('Wasp 2');
  });

  it('leaves a single design and the other side unnumbered', () => {
    const names = deriveLabelNames([
      wasp('a'),
      wasp('z', GameSide.Opponent),
      {
        unitId: 'w',
        name: 'Wolverine WVR-6R',
        designation: 'WVR-6R',
        side: GameSide.Player,
      },
    ]);
    expect(names.get('a')?.full).toBe('Wasp');
    expect(names.get('z')?.full).toBe('Wasp');
    expect(names.get('w')).toMatchObject({
      full: 'Wolverine',
      short: 'Wolv…',
      accessible: 'Wolverine WVR-6R',
      ordinal: null,
    });
  });
});
