/** A target stuck in a swamp is easier to hit (Compute.java:3329-3331,
 * MegaMek 48fcb2f64a1b). */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { createUnitStuckEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions';
import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** The number to hit with the AC/20 at 5 hexes: declared, and on the map. */
function numbersAgainst(stuck: boolean) {
  const { session, attacker, target } = catalogBattle(ATLAS, 5);
  const before = session.getSession();
  const battle = stuck
    ? appendEvent(
        before,
        createUnitStuckEvent({
          gameId: before.id,
          sequence: before.events.length,
          turn: before.currentState.turn,
          phase: before.currentState.phase,
          unitId: target.id,
        }),
      )
    : before;
  const { units } = battle.currentState;
  const cannon = attacker.weapons.find((w) => w.name === 'AC/20')!;
  const grid = createRecoveredGridFromSession(battle);
  const map = projectCommittedAttack({
    input: {
      session: battle,
      grid,
      attackerId: attacker.id,
      targetId: target.id,
    },
    weaponAttacks: buildWeaponAttacks(
      [cannon.id],
      attacker.weapons,
      attacker.id,
      undefined,
      { attackerUnit: units[attacker.id] },
    ),
    targetHex: units[target.id].position,
  })?.weaponRangeOptions[0].toHitNumber;
  const declared = applyInteractiveSessionAttack({
    session: battle,
    weaponsByUnit: new Map([[attacker.id, attacker.weapons]]),
    attackerId: attacker.id,
    targetId: target.id,
    weaponIds: [cannon.id],
    grid,
  }).events.find((e) => e.type === GameEventType.AttackDeclared)
    ?.payload as IAttackDeclaredPayload;
  return { map, declared: declared.toHitNumber };
}

it('takes 2 off the number against a target stuck in a swamp', () => {
  const free = numbersAgainst(false);
  const stuck = numbersAgainst(true);

  expect(stuck.declared).toBe(free.declared - 2);
  expect(stuck.map).toBe(stuck.declared);
});
