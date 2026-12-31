import { planetFactLines } from '../planetFactLines';

const AIR = { atmosphere: 'standard' } as const;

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

  it('keeps a value of 0 and says what is missing', () => {
    expect(line('Temperature', { celsius: 0 })).toBe(
      'Cold, 0\u00a0°C at the equator',
    );
    expect(line('Water', { water: 0 })).toBe('0% water');
    expect(line('Gravity', {})).toBe('Not Recorded');
    expect(line('Temperature', {})).toBe('Not Recorded');
    expect(line('Water', {})).toBe('Not Recorded');
    expect(line('Life', {})).toBe('Not Recorded');
    expect(line('Life', { life: 'none' })).toBe('No life');
  });
});
