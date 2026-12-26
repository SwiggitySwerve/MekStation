import type { IEncounter } from '@/types/encounter';

import { encounterForceName } from '../encounterForceName';

const MISSION = 'Objective Raid for House Marik';
const named = (
  name: string,
  player: string,
  opponent: string,
  faction?: string,
) =>
  ({
    name,
    playerForce: { forceName: player },
    opponentForce: { forceName: opponent },
    ...(faction && { opForConfig: { faction } }),
  }) as unknown as IEncounter;

it.each([MISSION, `${MISSION}: Base Attack`])(
  'names the company and the enemy without the mission of "%s"',
  (name) => {
    const encounter = named(
      name,
      `Walk The Long Way Home ${MISSION} Lance`,
      `${MISSION} OpFor`,
    );
    expect(encounterForceName(encounter, 'player')).toBe(
      'Walk The Long Way Home',
    );
    expect(encounterForceName(encounter, 'opponent')).toBe('OpFor');
  },
);

it('names the enemy by its faction where the encounter has one', () => {
  const encounter = named(MISSION, 'Alpha', `${MISSION} OpFor`, 'House Liao');
  expect(encounterForceName(encounter, 'opponent')).toBe('House Liao');
});

it('leaves out the encounter that tells one enemy force from another', () => {
  const encounter = named(
    `${MISSION}: Base Attack`,
    `Gray Dawn ${MISSION} Company`,
    `House Liao (${MISSION}: Base Attack)`,
  );
  expect(encounterForceName(encounter, 'opponent')).toBe('House Liao');
  expect(encounterForceName(encounter, 'player')).toBe('Gray Dawn');
});

it('keeps every name a player gave', () => {
  const encounter = named('Ridge Skirmish', 'Fire Lance', 'Reds (North)');
  expect(encounterForceName(encounter, 'player')).toBe('Fire Lance');
  expect(encounterForceName(encounter, 'opponent')).toBe('Reds (North)');
  expect(
    encounterForceName({ name: 'Ridge Skirmish' }, 'player'),
  ).toBeUndefined();
});
