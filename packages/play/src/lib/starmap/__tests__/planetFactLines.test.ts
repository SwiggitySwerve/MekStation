import { planetFactLines } from '../planetFactLines';
import { loadStarMap, starMap } from '../starMap';

const AIR = { atmosphere: 'standard' } as const;

const atmosphere = (air: Parameters<typeof planetFactLines>[1]) =>
  planetFactLines({ kind: 'terrestrial' }, air).find(
    (one) => one.label === 'Atmosphere',
  )?.text;

it.each([
  [{ atmosphere: 'thin' }, 'Thin'],
  [{ atmosphere: 'trace' }, 'Trace'],
  [{ atmosphere: 'vacuum' }, 'Vacuum'],
  [{ atmosphere: 'standard', taint: 'toxic', taintKind: 'poison' }, 'Toxic'],
  [
    { atmosphere: 'thin', taint: 'tainted', taintKind: 'poison' },
    'Thin, Tainted',
  ],
  [
    { atmosphere: 'high', taint: 'tainted', taintKind: 'caustic' },
    'High Pressure, Caustic Tainted',
  ],
] as const)('words the air of %o as %s', (air, text) => {
  expect(atmosphere(air)).toBe(text);
});

const line = (label: string, facts: Parameters<typeof planetFactLines>[0]) =>
  planetFactLines(facts, AIR).find((one) => one.label === label)?.text;

describe('the words for a planet', () => {
  it.each([
    [-6, 'Freezing'],
    [-5, 'Cold'],
    [4, 'Cold'],
    [5, 'Mild'],
    [24, 'Mild'],
    [25, 'Warm'],
    [40, 'Warm'],
    [41, 'Hot'],
  ])('calls %i °C %s', (celsius, word) => {
    expect(line('Temperature', { celsius })).toBe(
      `${word}, ${celsius}\u00a0°C at the equator`,
    );
  });

  it.each([
    [-100, 'Not Recorded, Plays as Extreme Cold'],
    [60, 'Not Recorded, Plays as Extreme Heat'],
  ])('says how battles play %i °C nobody recorded', (temperature, text) => {
    expect(line('Temperature', { temperature })).toBe(text);
    expect(line('Temperature', { temperature, celsius: temperature })).not.toBe(
      text,
    );
  });

  it('keeps a value of 0 and says what is missing', () => {
    expect(line('Temperature', { celsius: 0 })).toBe(
      'Cold, 0\u00a0°C at the equator',
    );
    expect(line('Water', { water: 0 })).toBe('0%');
    expect(line('Gravity', {})).toBe('Not Recorded');
    expect(line('Temperature', {})).toBe('Not Recorded');
    expect(line('Water', {})).toBe('Not Recorded');
    expect(line('Highest Life', {})).toBe('Not Recorded');
    expect(line('Highest Life', { life: 'none' })).toBe('None');
    expect(line('Highest Life', { life: 'birds' })).toBe('Birds');
  });
});

describe('worlds of the star map', () => {
  beforeAll(loadStarMap);

  const row = (name: string, label: string) => {
    const date = new Date('3025-01-01T00:00:00.000Z');
    const id = starMap()
      .systemsOn(date)
      .find((system) => system.name === name)?.id;
    if (!id) throw new Error(`no world ${name}`);
    return planetFactLines(starMap().planetOn(id, date), AIR).find(
      (one) => one.label === label,
    );
  };

  it('knows no air where the file has no planet', () => {
    expect(row('EC821-387D', 'Atmosphere')).toMatchObject({
      text: 'Not Recorded',
      unpublished: false,
    });
  });

  it('marks air when only its pressure has no published source', () => {
    expect(starMap().planetOn('coromodir', new Date()).unpublished).toEqual(
      expect.not.arrayContaining(['taint']),
    );
    expect(row('Coromodir', 'Atmosphere')?.unpublished).toBe(true);
  });

  it('marks temperature and water each by their own source', () => {
    expect(row('Mirfak', 'Temperature')?.unpublished).not.toBe(
      row('Mirfak', 'Water')?.unpublished,
    );
  });
});
