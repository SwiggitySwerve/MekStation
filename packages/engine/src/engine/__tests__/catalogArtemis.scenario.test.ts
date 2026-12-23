/**
 * A working Artemis IV system adds 2 to the cluster roll of its launcher when
 * the rounds are Artemis-capable (MegaMek 48fcb2f64a1b,
 * MissileWeaponHandler.java:145-162).
 */
import type { IAttackResolvedPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';

import { catalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

const DRAGOON = 'battlemechs/2-star-league/advanced/Dragoon AEM-03';

/** Damage of its left arm LRM 15 on a cluster roll of 7. */
function volley(loseArtemis: boolean): number {
  const battle = catalogBattle(DRAGOON, 7);
  const { session, attacker } = battle;
  const slot = session
    .getSession()
    .currentState.units[attacker.id].criticalSlotManifest?.left_arm?.find(
      ({ componentName }) => /artemis/i.test(componentName),
    );
  if (!slot?.linkedCriticalWeaponId) throw new Error('No linked Artemis IV');
  if (loseArtemis) {
    recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) =>
      createCriticalHitResolvedEvent({
        gameId: id,
        sequence,
        turn,
        phase,
        unitId: attacker.id,
        location: 'left_arm',
        slotIndex: slot.slotIndex,
        componentType: 'equipment',
        componentName: slot.componentName,
        effect: 'equipment_destroyed',
        destroyed: true,
        flags: { linkedCriticalWeaponId: slot.linkedCriticalWeaponId },
      }),
    );
  }
  const { events } = battle.fire([slot.linkedCriticalWeaponId], [6, 6, 4, 3]);
  return (
    events.find(({ type }) => type === GameEventType.AttackResolved)
      ?.payload as IAttackResolvedPayload
  ).damage!;
}

it('adds 2 to the cluster roll of Artemis-capable rounds', () => {
  // 15 column: a 7 brings 9 missiles, a 9 brings 12.
  expect(volley(false)).toBe(12);
});

it('gives nothing once the Artemis system is destroyed', () => {
  expect(volley(true)).toBe(9);
});
