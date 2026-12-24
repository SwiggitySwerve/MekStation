import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';

import {
  acquisitionModifiers,
  DEFAULT_RATINGS,
  getPlanetaryModifiers,
} from '../planetaryModifiers';

const total = (mods: readonly { value: number }[]) =>
  mods.reduce((sum, { value }) => sum + value, 0);

describe('getPlanetaryModifiers', () => {
  it('makes a planet nobody has rated 2 harder, as MekHQ does', () => {
    expect(total(getPlanetaryModifiers(DEFAULT_RATINGS))).toBe(2);
  });

  it('is easiest on an advanced planet with the best output', () => {
    expect(
      total(
        getPlanetaryModifiers({
          tech: 'Advanced',
          industry: 'A',
          output: 'A',
        }),
      ),
    ).toBe(-3);
  });

  it.each([
    { tech: 'Regressed', industry: 'A', output: 'A' },
    { tech: 'A', industry: 'F', output: 'A' },
    { tech: 'A', industry: 'A', output: 'F' },
  ] as const)('finds nothing on a planet without industry: %o', (ratings) => {
    // The easiest part needs a 2 and two dice never pass 12.
    expect(total(getPlanetaryModifiers(ratings))).toBeGreaterThan(12);
  });
});

describe('acquisitionModifiers', () => {
  beforeAll(loadStarMap);

  const at = (
    currentSystemId: string | undefined,
    options: Partial<ICampaign['options']> = {},
  ) => ({
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId,
    options: {
      ...createDefaultCampaignOptions(),
      planetAffectsParts: true,
      ...options,
    },
  });

  it.each([
    ['terra', 'clan-er-medium-laser', 6],
    [undefined, 'clan-er-medium-laser', 6],
    ['strana-mechty', 'clan-er-medium-laser', 1],
    ['terra', 'medium-laser', 2],
  ])('on %s a %s is %i harder to find', (system, part, harder) => {
    expect(total(acquisitionModifiers(at(system), part))).toBe(harder);
  });

  it('takes the ratings the planet has on that date', () => {
    const harder = (date: string) =>
      total(
        acquisitionModifiers(
          { ...at('terra'), currentDate: new Date(date) },
          'medium-laser',
        ),
      );
    expect(harder('3025-01-01')).toBe(2);
    expect(harder('3026-01-01')).toBe(0);
    expect(harder('3045-01-01')).toBe(-2);
  });

  it('takes the default for a planet nobody has rated', () => {
    const { currentDate } = at('argos');
    expect(starMap().planetOn('argos', currentDate).ratings).toBeUndefined();
    expect(total(acquisitionModifiers(at('argos'), 'medium-laser'))).toBe(2);
  });

  it('leaves the Clan penalty out when it is off', () => {
    expect(
      total(
        acquisitionModifiers(
          at('terra', { clanPartsPenalty: false }),
          'clan-er-medium-laser',
        ),
      ),
    ).toBe(2);
  });

  it('is nothing until the campaign turns it on', () => {
    const { planetAffectsParts: _, ...older } = createDefaultCampaignOptions();
    expect(
      acquisitionModifiers({ ...at('terra'), options: older }, 'medium-laser'),
    ).toEqual([]);
  });
});
