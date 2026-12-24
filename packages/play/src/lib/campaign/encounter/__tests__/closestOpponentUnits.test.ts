import {
  opponentCount,
  selectClosestOpponentUnits,
} from '../materializeCampaignMissionEncounter.forceUnits';

const VALUES: Readonly<Record<string, number>> = {
  'locust-lct-1v': 432,
  'hunchback-hbk-4g': 1041,
  'marauder-mad-3r': 1363,
  'atlas-as7-d': 1897,
};

const against = (playerBV: number, count: number, fewest?: number) =>
  selectClosestOpponentUnits({
    battleValueOf: (unitRef) => VALUES[unitRef]!,
    count,
    fewest,
    playerBV,
  }).map(({ unitRef }) => unitRef);

it.each([
  [1041, 'hunchback-hbk-4g'],
  [1897, 'atlas-as7-d'],
  [300, 'locust-lct-1v'],
  [1250, 'marauder-mad-3r'],
])('meets one unit worth %i with the closest design', (bv, design) => {
  expect(against(bv, 1)).toEqual([design]);
});

it('matches the total of a lance, with a design more than once', () => {
  expect(against(4 * 1041, 4)).toEqual(Array(4).fill('hunchback-hbk-4g'));
  expect(against(1897 + 432, 2)).toEqual(['locust-lct-1v', 'atlas-as7-d']);
});

it('fields fewer designs only when it may and that is closer', () => {
  // A 'Mech and a platoon.
  expect(against(1041 + 60, 2)).toEqual(['locust-lct-1v', 'locust-lct-1v']);
  expect(against(1041 + 60, 2, 1)).toEqual(['hunchback-hbk-4g']);
});

it('answers platoons and squads with no opponent of their own', () => {
  const refs = (...unitRefs: string[]) =>
    opponentCount(unitRefs.map((unitRef) => ({ unitRef })));
  expect(refs('atlas-as7-d', 'vehicles:tank', 'infantry:foot')).toBe(2);
  expect(refs('infantry:foot', 'battlearmor:elemental')).toBe(1);
});
