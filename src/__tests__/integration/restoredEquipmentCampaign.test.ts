/**
 * A critical hit that the game master took back during a battle: the campaign
 * repairs, salvages and next fields the unit without it.
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { recordHit } from '@/engine/__tests__/recordHit';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { applyUnitDelta } from '@/lib/campaign/processors/postBattleProcessor.helpers';
import { GameSide } from '@/types/gameplay';
import { gmEquipmentCorrection } from '@/utils/gameplay/gmEquipmentCorrection';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CLAWS =
  'battlemechs/3-succession-wars/experimental/Crusader CRD-3R (Crael)';

it('repairs and salvages only what other hits destroyed', () => {
  const battle = catalogBattle(ATLAS, 3, CLAWS);
  const { session } = battle;
  const claw = recordHit(session, 'left_arm', 3);
  recordHit(session, 'right_arm', 8);
  const settled = () => {
    const delta = deriveCombatOutcome(session.getSession(), {
      capturedAt: '2026-12-25T00:00:00.000Z',
    }).unitDeltas.find(({ unitId }) => unitId === 'target')!;
    const damaged = applyUnitDelta(
      undefined,
      delta,
      'battle-1',
      '2026-12-25T00:00:00.000Z',
    );
    return {
      repairs: damaged.destroyedComponents.map(({ name, location }) => [
        name,
        location,
      ]),
      salvage: delta.destroyedComponents,
    };
  };
  expect(settled()).toEqual({
    repairs: [
      ['ISClaw', 'left_arm'],
      ['Medium Laser', 'right_arm'],
    ],
    salvage: ['ISClaw'],
  });

  const worked = gmEquipmentCorrection(session.getSession(), claw);
  if ('refusal' in worked) throw new Error(worked.refusal);
  session.applyGmCorrection(worked.correction);
  battle.nextWeaponPhase();
  session.concede(GameSide.Player);
  expect(settled()).toEqual({
    repairs: [['Medium Laser', 'right_arm']],
    salvage: [],
  });
});
