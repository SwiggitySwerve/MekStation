import { generateContractName } from '@/lib/campaign/contracts/contractSelection';

import { factionCodesOf, factionNameOf, isClanFaction } from '../factionNames';
import { loadStarMap, starMap } from '../starMap';

const on = (day: string): Date => new Date(`${day}T00:00:00Z`);

beforeAll(async () => {
  await loadStarMap();
});

describe('diplomacy on a date', () => {
  const diplomacy = () => starMap().diplomacy;

  it('knows the wars and alliances of 3025 to 3072', () => {
    expect(diplomacy().isAtWar('FS', 'CC', on('3028-06-01'))).toBe(true);
    expect(diplomacy().isAllied('LA', 'FS', on('3028-06-01'))).toBe(true);
    expect(diplomacy().isAtWar('LA', 'DC', on('3025-06-01'))).toBe(true);
    expect(diplomacy().isAtWar('DC', 'LA', on('3052-01-01'))).toBe(false);
    // The invasion is declared against the Commonwealth, not its halves.
    expect(diplomacy().isAtWar('CW', 'FC', on('3052-01-01'))).toBe(true);
    expect(diplomacy().isAtWar('WOB', 'LA', on('3072-01-01'))).toBe(true);
  });

  it('counts a shared ally, a neutral and a guest', () => {
    // Both Stone's allies, with no alliance of their own.
    expect(diplomacy().isAllied('DC', 'LA', on('3075-01-01'))).toBe(true);
    expect(diplomacy().isNeutral('CS', 'FS', on('3025-01-01'))).toBe(true);
    expect(diplomacy().isNeutral('CS', 'PIR', on('3025-01-01'))).toBe(false);
    expect(diplomacy().containedIn('FWL', on('3060-01-01'))).toContainEqual(
      expect.objectContaining({ code: 'WOB', fraction: 0.1 }),
    );
  });

  it('knows who exists and who hires mercenaries', () => {
    const map = starMap();
    expect(map.isFactionActive('FRR', on('3025-01-01'))).toBe(false);
    expect(map.isFactionActive('FRR', on('3040-01-01'))).toBe(true);
    expect(map.usesMercenaries('CW', on('3055-01-01'))).toBe(false);
    expect(map.usesMercenaries('FS', on('3055-01-01'))).toBe(true);
  });
});

describe('the names a contract keeps', () => {
  it('maps the older names and the data names both ways', () => {
    expect(factionCodesOf('davion')).toEqual(['FS', 'FC']);
    expect(factionNameOf('CWE')).toBe('Wolf');
    expect(factionNameOf('CS')).toBe('ComStar');
    expect(factionNameOf('PIR')).toBe('Pirates');
    expect(factionCodesOf('Pirates')).toEqual(['PIR']);
    expect(factionCodesOf('Taurian Concordat')).toEqual(['TC']);
    expect(factionNameOf('TC')).toBe('Taurian Concordat');
    expect(isClanFaction('Clan Smoke Jaguar')).toBe(true);
    expect(isClanFaction('Davion')).toBe(false);
  });

  it('words a contract name for each kind of employer', () => {
    expect(
      [
        'Davion',
        'Wolf',
        'Clan Smoke Jaguar',
        'ComStar',
        'Free Rasalhague Republic',
      ].map((employer) => generateContractName('Raid', employer)),
    ).toEqual([
      'Raid for House Davion',
      'Raid for Clan Wolf',
      'Raid for Clan Smoke Jaguar',
      'Raid for ComStar',
      'Raid for the Free Rasalhague Republic',
    ]);
  });
});
