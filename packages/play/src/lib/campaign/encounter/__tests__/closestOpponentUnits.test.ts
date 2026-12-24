import { selectClosestOpponentUnits } from '../materializeCampaignMissionEncounter.forceUnits';

const VALUES: Readonly<Record<string, number>> = {
  'locust-lct-1v': 432,
  'hunchback-hbk-4g': 1041,
  'marauder-mad-3r': 1363,
  'atlas-as7-d': 1897,
};

const against = (playerBV: number, count: number) =>
  selectClosestOpponentUnits({
    battleValueOf: (unitRef) => VALUES[unitRef]!,
    count,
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
