import { loadStarMap } from '@/lib/starmap/starMap';
import { CampaignType } from '@/types/campaign/CampaignType';

import { homeFaction, homeFactionChoices, isEnemyOfHome } from '../homeFaction';

const day = (text: string) => new Date(`${text}T00:00:00Z`);
const names = (type: CampaignType, date: string) =>
  homeFactionChoices(type, day(date)).map(({ name }) => name);
const davion = {
  factionId: 'Davion',
  campaignType: CampaignType.HOUSE_COMMAND,
};

beforeAll(loadStarMap);

describe('the House or Clan a campaign serves', () => {
  it('is the named one, and none for a campaign that keeps its type', () => {
    expect(homeFaction(davion)).toBe('Davion');
    expect(
      homeFaction({ ...davion, factionId: CampaignType.HOUSE_COMMAND }),
    ).toBeUndefined();
    expect(
      homeFaction({ ...davion, campaignType: CampaignType.MERCENARY }),
    ).toBeUndefined();
  });

  it('offers the realms of the day', () => {
    const houses = names(CampaignType.HOUSE_COMMAND, '3025-01-01');
    expect(houses).toEqual(
      expect.arrayContaining(['Davion', 'Steiner', 'Liao', 'Marik', 'Kurita']),
    );
    expect(houses).not.toContain('ComStar');
    expect(names(CampaignType.CLAN, '3050-01-01')).toEqual(
      expect.arrayContaining(['Wolf', 'Jade Falcon', 'Ghost Bear']),
    );
    expect(names(CampaignType.MERCENARY, '3025-01-01')).toEqual([]);
  });

  it('knows who is at war with it', () => {
    const at = (origin: string | undefined, date: string) =>
      isEnemyOfHome(davion, origin, day(date));
    expect(at('Liao', '3029-01-01')).toBe(true);
    expect(at('Steiner', '3029-01-01')).toBe(false);
    expect(at('Davion', '3064-01-01')).toBe(false);
    expect(at(undefined, '3029-01-01')).toBe(false);
  });
});
