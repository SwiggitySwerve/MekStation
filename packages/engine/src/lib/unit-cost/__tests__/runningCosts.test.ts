/** MekHQ's monthly running costs, worked out by hand from unit/Unit.java. */
import { readFileSync } from 'node:fs';

import { unitRunningCosts } from '../runningCosts';

const unit = (path: string): object =>
  JSON.parse(readFileSync(`public/data/units/${path}.json`, 'utf8')) as object;

describe('unitRunningCosts', () => {
  it('prices an Atlas AS7-D: parts and ammunition, no fuel, hydrogen made', () => {
    expect(
      unitRunningCosts(unit('battlemechs/2-star-league/standard/Atlas AS7-D')),
    ).toEqual({
      spareParts: 100 * 10,
      // 2 t AC/20 at 10000, 2 t LRM 20 at 30000, 1 t SRM 6 at 27000.
      ammunition: (2 * 10_000 + 2 * 30_000 + 27_000) / 4,
      fuel: 0,
      hydrogenMade: 280,
    });
  });

  it('charges a combustion tank a tenth of its engine weight in fuel', () => {
    expect(
      unitRunningCosts(unit('vehicles/Scorpion Light Tank (Armor)')),
    ).toEqual({
      spareParts: 25 * 8,
      // 1 t AC/5 at 4500 and half a ton of machine gun rounds at 500.
      ammunition: (4_500 + 500) / 4,
      // A rating 100 combustion engine weighs 6 t.
      fuel: 0.6 * 1_000 * 4,
      // Ferro-fibrous armor is rating E.
      technology: { rating: 'E' },
    });
  });

  it('burns four times an aerospace fighter fuel tonnage in hydrogen', () => {
    expect(unitRunningCosts(unit("aerospace/Corsair (Bob) 'Roswell'"))).toEqual(
      {
        spareParts: 50 * 15,
        // 4 t rotary AC/5 at 12000 and 1 t streak SRM 6 at 54000.
        ammunition: (4 * 12_000 + 54_000) / 4,
        fuel: 0,
        hydrogenUsed: 5 * 4,
        hydrogenMade: 280,
        // The rotary autocannons are rating E.
        technology: { rating: 'E' },
      },
    );
  });

  it('prices an infantry platoon by how it moves, with no fuel', () => {
    expect(
      unitRunningCosts(unit('infantry/clan-foot-point-anti-mech-laser')),
    ).toEqual({
      spareParts: 3 * 0.002 * 10_000,
      ammunition: 0,
      fuel: 0,
      technology: { rating: 'E', clan: true },
    });
  });

  it('prices battle armor at a ton a suit, with no fuel', () => {
    expect(
      unitRunningCosts(
        unit('battlearmor/Elemental Battle Armor [AP Gauss](Sqd5)'),
      ),
    ).toEqual({
      spareParts: 5 * 10,
      ammunition: 0,
      fuel: 0,
      // AP Gauss is rating F.
      technology: { rating: 'F', clan: true },
    });
  });

  it('burns a military DropShip 1.84 t a day for 15 days, making none', () => {
    const costs = unitRunningCosts(unit('capital/Achilles (2582)'));
    expect(costs?.spareParts).toBe(4_500 * 15);
    expect(costs?.hydrogenUsed).toBeCloseTo(27.6);
    expect(costs?.hydrogenMade).toBeUndefined();
  });

  // Each expectation is MegaMek's own getTechRating and isClan for the design.
  it.each<[string, { rating?: string; clan?: boolean }]>([
    // Mixed on an Inner Sphere chassis: only its Clan weapons are rated F.
    ['battlemechs/3-succession-wars/advanced/Shadow Hawk C', { rating: 'F' }],
    // Mixed on a Clan chassis, which only `componentTechBases` says.
    [
      'battlemechs/3-succession-wars/experimental/Atlas C',
      { rating: 'F', clan: true },
    ],
    // Only its LB 2-X autocannons are above D.
    ['vehicles/AC-2 Carrier (LB-X)', { rating: 'E' }],
    // Everything on it is D or lower.
    ['battlemechs/2-star-league/standard/Atlas AS7-D', {}],
  ])('rates %s by all it carries', (path, expected) => {
    const technology = unitRunningCosts(unit(path))?.technology;
    expect(technology?.rating).toBe(expected.rating);
    expect(technology?.clan).toBe(expected.clan);
  });

  it('gives no rating when an unknown item could outrank what is known', () => {
    const carrier = unit('vehicles/AC-2 Carrier (LB-X)') as {
      equipment: object[];
    };
    const rated = (path: object) =>
      unitRunningCosts({
        ...path,
        equipment: [...carrier.equipment, { id: 'x', name: 'Homemade Gun' }],
      })?.technology?.rating;
    expect(rated(carrier)).toBeUndefined();
    // F is the highest there is, so it stays certain.
    expect(rated({ ...carrier, engine: { type: 'XXL', rating: 240 } })).toBe(
      'F',
    );
  });

  it('has no answer for a building', () => {
    expect(unitRunningCosts({ unitType: 'Building' })).toBeUndefined();
  });
});
