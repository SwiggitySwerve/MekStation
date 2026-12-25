/** Expected values worked out by hand from MekHQ's tables (enemySkill.ts). */
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import { generateAtBContracts } from '../../contractMarket';
import { createSeededRandom } from '../../events/eventProbability';
import { contractEnemySkill } from '../enemySkill';

const on = (year: number): Date => new Date(Date.UTC(year, 5, 1));
const rate = (
  year: number,
  target: string,
  type: AtBContractType,
  employer = 'Davion',
  // Nobody lives at a system the map does not know: the world adds nothing.
  system = 'no-such-system',
): number => contractEnemySkill(on(year), { employer, target, type, system });

describe('contractEnemySkill', () => {
  beforeAll(async () => {
    await loadStarMap();
  });

  it('follows the year', () => {
    const raid = AtBContractType.OBJECTIVE_RAID;
    expect([3025, 3040, 3055].map((year) => rate(year, 'Liao', raid))).toEqual([
      0, 1, 2,
    ]);
  });

  it('gives the attacker of garrison work one more', () => {
    expect(rate(3055, 'Liao', AtBContractType.GARRISON_DUTY)).toBe(3);
  });

  it('counts the work, the employer and the world as importance', () => {
    const { PLANETARY_ASSAULT, PIRATE_HUNTING, RECON_RAID } = AtBContractType;
    expect(rate(3055, 'Liao', PLANETARY_ASSAULT)).toBe(3);
    expect(rate(3055, 'Liao', RECON_RAID, 'Kell Hounds')).toBe(1);
    expect(rate(3055, 'Liao', RECON_RAID, 'Davion', 'terra')).toBe(3);
    expect(rate(3055, 'Pirates', PIRATE_HUNTING)).toBe(0);
  });

  it('keeps a Clan at Veteran or better in any year', () => {
    expect(rate(3055, 'Wolf', AtBContractType.OBJECTIVE_RAID)).toBe(4);
    expect(rate(3055, 'Bandit Caste', AtBContractType.PIRATE_HUNTING)).toBe(3);
  });

  it('is on every offer of the market', () => {
    const campaign = createCampaign(
      'Test',
      'davion',
      undefined,
      CampaignType.MERCENARY,
    );
    const offers = generateAtBContracts(
      campaign,
      20,
      0,
      0,
      createSeededRandom(3),
    );
    for (const { enemySkill } of offers) {
      expect(enemySkill).toBeGreaterThanOrEqual(0);
      expect(enemySkill).toBeLessThanOrEqual(6);
    }
  });
});
