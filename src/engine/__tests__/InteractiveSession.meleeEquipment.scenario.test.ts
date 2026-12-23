/**
 * Melee equipment in a player's battle: catalog units through
 * `catalogBattle`, then an `InteractiveSession` physical attack.
 */
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

/** 30 tons, 8 jump jets and a partial wing. */
const WING_MEK = 'battlemechs/5-civil-war/standard/Spider SDR-8X';

/** The two units adjacent, in the physical attack phase. */
function closeQuarters(
  attacker: string,
  optionalRules: readonly string[] = [],
): ICatalogBattle {
  const battle = catalogBattle(attacker, 1, undefined, optionalRules);
  while (
    battle.session.getSession().currentState.phase !== GamePhase.PhysicalAttack
  ) {
    battle.session.advancePhase();
  }
  return battle;
}

describe('jump jet attack', () => {
  it('cannot be declared with every jump jet destroyed', () => {
    const battle = closeQuarters(WING_MEK, ['tacops_jump_jet_attack']);
    for (let slotIndex = 0; slotIndex < 8; slotIndex++) {
      recordEvent(battle.session, (game, sequence) =>
        createCriticalHitResolvedEvent({
          gameId: game.id,
          sequence,
          turn: game.currentState.turn,
          phase: GamePhase.PhysicalAttack,
          unitId: 'attacker',
          location: 'left_torso',
          slotIndex,
          componentType: 'jump_jet',
          componentName: 'Jump Jet',
          effect: 'Jump jet destroyed',
          destroyed: true,
        }),
      );
    }
    battle.session.applyPhysicalAttack(
      'attacker',
      'target',
      'jump-jet-attack',
      'rightLeg',
    );
    expect(battle.session.getSession().events.map((e) => e.type)).not.toContain(
      GameEventType.PhysicalAttackDeclared,
    );
  });
});
