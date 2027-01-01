import { GameSide } from '@/types/gameplay';

import {
  compactMapName,
  deriveLabelNames,
  shortDisplayName,
} from '../labelNames';

describe('shortDisplayName', () => {
  it.each([
    ['Wasp WSP-1A', 'WSP-1A', 'Wasp'],
    ['Stinger STG-3R', 'STG-3R', 'Stinger'],
    ['Wolverine WVR-6R', 'WVR-6R', 'Wolverine'],
    ['Schrek PPC Carrier', 'SRK', 'Schrek PPC Carrier'],
    ['Banshee Heavy Tank', 'BHT', 'Banshee Heavy Tank'],
    ['Atlas AS7-D (Danielle)', 'AS7', 'Atlas'],
    ['Warhammer WHM-6R', 'WHM', 'Warhammer'],
    ['  ', 'WW1', 'WW1'],
  ])('%s → %s', (name, designation, expected) => {
    expect(shortDisplayName(name, designation)).toBe(expected);
  });

  it('caps very long chassis names', () => {
    const short = shortDisplayName('Extraordinarily Long Chassis Name', 'X');
    expect(short.length).toBeLessThanOrEqual(18);
    expect(short.endsWith('…')).toBe(true);
  });

  it.each([
    ['', 'Long Tom'],
    [' (Ammunition Carriage)', 'Long Tom Ammo'],
    [' (Ammunition Loader Carriage)', 'Long Tom Loader'],
    [' (Support Carriage) (Alex)', 'Long Tom Support'],
    [' (Drone Command Carriage)', 'Long Tom Drone Cmd'],
  ])('keeps the artillery carriage distinct for %s', (suffix, expected) => {
    const name = 'Mobile Long Tom Artillery LT-MOB-25F' + suffix;
    expect(shortDisplayName(name, 'LT-MOB-25F')).toBe(expected);
  });
});

describe('deriveLabelNames', () => {
  const wasp = (unitId: string, side = GameSide.Player) => ({
    unitId,
    name: 'Wasp WSP-1A',
    designation: 'WSP-1A',
    side,
  });

  it('keeps the Demolisher II numeral on the tag and its full tank name for speech', () => {
    const name = 'Demolisher II Heavy Tank';
    const names = deriveLabelNames([
      { ...wasp('tank'), name, designation: 'DII' },
    ]);
    expect(names.get('tank')).toMatchObject({
      base: 'Demolisher II',
      full: 'Demolisher II',
      accessible: name,
    });
  });

  it('marks the unit the computer plays, in the short name too', () => {
    const names = deriveLabelNames([
      wasp('a'),
      { ...wasp('b'), playedBy: 'computer' as const },
    ]);
    expect(names.get('a')?.full).toBe('Wasp 1');
    expect(names.get('b')).toMatchObject({
      base: 'Wasp',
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
    expect(compactMapName(names.get('b')!)).toBe('Thun… 2 (AI)');
    expect(compactMapName(deriveLabelNames([one]).get('a')!)).toBe(
      'Thunderbolt',
    );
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

describe('a sandbox unit and its spares', () => {
  const unit = (unitId: string, name = 'Atlas AS7-D') => ({
    unitId,
    name,
    designation: name,
    side: GameSide.Player,
  });

  it('share one number, so a lone design has none', () => {
    const names = deriveLabelNames([
      unit('player-0-atlas'),
      unit('player-0-atlas-spare-1'),
    ]);

    expect(names.get('player-0-atlas')?.full).toBe('Atlas');
    expect(names.get('player-0-atlas-spare-1')?.full).toBe('Atlas');
  });

  it('keep the number of their place beside the same design', () => {
    const names = deriveLabelNames([
      unit('player-0-atlas'),
      unit('player-0-atlas-spare-1'),
      unit('player-1-atlas'),
      unit('player-1-atlas-spare-1'),
    ]);

    expect([...names.values()].map(({ full }) => full)).toEqual([
      'Atlas 1',
      'Atlas 1',
      'Atlas 2',
      'Atlas 2',
    ]);
  });
});
