import { loadStarMap } from '@/lib/starmap/starMap';
import { createContract } from '@/types/campaign/Mission';

import { battleFacts } from '../missionContractDisplay';

beforeAll(loadStarMap);

/** Salonika is a belt with no air entry in mm-data; Terra has one. */
it.each([
  ['salonika', 'Daylight, Clear, Air Not Recorded, Assumed'],
  ['terra', 'Daylight, Clear'],
])('briefs the conditions of a battle at %s', (systemId, conditions) => {
  const battle = {
    id: 'b',
    forceId: 'f',
    role: 'frontline',
    enemy: 'DC',
    scenarioType: 'standup_fight',
    isAttacker: true,
    conditions: { light: 'daylight', weather: 'clear', wind: 'none' },
    strengthPercent: 100,
  };
  const contract = createContract({
    id: 'c',
    name: 'c',
    employerId: 'CNC',
    targetId: 'CDS',
    systemId,
  });
  const facts = battleFacts(battle as never, {
    forces: new Map(),
    currentDate: new Date('3050-01-01T00:00:00.000Z'),
    missions: new Map([['c', { ...contract, battles: [battle] } as never]]),
  });
  expect(facts.find(({ label }) => label === 'Conditions')?.value).toBe(
    conditions,
  );
});
