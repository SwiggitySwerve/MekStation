import { loadStarMap } from '@/lib/starmap/starMap';
import { createContract, createMission } from '@/types/campaign/Mission';

import { missionBattleTerms, selectBattleOpponents } from '../battleOpponents';
import { opponentCount } from '../materializeCampaignMissionEncounter.forceUnits';

// The enemy is drawn from the faction tables, loaded with the star map.
beforeAll(loadStarMap);

const contract = createContract({
  id: 'mission-1',
  name: 'Raid',
  employerId: 'Davion',
  targetId: 'Kurita',
});

const draw = (date: string, playerBV: number) =>
  selectBattleOpponents({
    battle: missionBattleTerms(
      'mission-1',
      createMission({ id: 'mission-1', name: 'Own engagement' }),
      date,
    ),
    equipment: undefined,
    lances: undefined,
    playerBV,
    playerUnits: 4,
    seed: 'campaign-1:mission-1',
  });

it('takes the faction the mission is against, else pirates', () => {
  const enemy = (mission: Parameters<typeof missionBattleTerms>[1]) =>
    missionBattleTerms('mission-1', mission, '3025-01-01').enemy;
  expect(enemy(contract)).toBe('Kurita');
  expect(enemy(createMission({ id: 'mission-1', name: 'Own' }))).toBe('');
});

it('draws as strong as the player from what is built that year', () => {
  const total = (units: ReturnType<typeof draw>) =>
    units.reduce((sum, { bv }) => sum + bv, 0);
  expect(Math.abs(total(draw('3025-01-01', 4000)) - 4000)).toBeLessThan(600);
  expect(Math.abs(total(draw('3070-01-01', 8000)) - 8000)).toBeLessThan(1200);
  // The campaign's year decides what there is to meet.
  expect(draw('3025-01-01', 8000)).not.toEqual(draw('3070-01-01', 8000));
});

it('answers platoons and squads with no copy of a chosen design', () => {
  const refs = (...unitRefs: string[]) =>
    opponentCount(unitRefs.map((unitRef) => ({ unitRef })));
  expect(refs('atlas-as7-d', 'vehicles:tank', 'infantry:foot')).toBe(2);
  expect(refs('infantry:foot', 'battlearmor:elemental')).toBe(1);
});
