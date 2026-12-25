/** One shot of a catalog battle's attacker in the engine of computer battles. */
import type { IGameEvent } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttack';
import { GameEventType } from '@/types/gameplay';
import { weaponsAboard } from '@/utils/gameplay/aerospace/podWeapons';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { ICatalogBattle } from './catalogBattle';

/** Sixes for the attack roll, then threes. */
class HitDice extends SeededRandom {
  private drawn = 0;
  override next(): number {
    return this.drawn++ < 2 ? 0.99 : 0.4;
  }
}

/** The events of a hit with this weapon, in the mode the computer chose. */
export function computerShot(
  { attacker, session, target }: ICatalogBattle,
  weaponId: string,
  mode?: WeaponFireMode,
): readonly IGameEvent[] {
  const live = session.getSession();
  const gunner = new BotPlayer(new SeededRandom(1));
  gunner.playAttackPhase = ({ unitId }) =>
    unitId === 'attacker'
      ? {
          type: GameEventType.AttackDeclared,
          payload: {
            attackerId: 'attacker',
            targetId: 'target',
            weapons: [weaponId],
            ...(mode ? { weaponModes: { [weaponId]: mode } } : {}),
          },
        }
      : null;
  const events: IGameEvent[] = [];
  runAttackPhase({
    state: live.currentState,
    botPlayer: gunner,
    grid: createRecoveredGridFromSession(live),
    invariantRunner: new InvariantRunner(),
    violations: [],
    events,
    gameId: live.id,
    random: new HitDice(1),
    weaponsByUnit: weaponsAboard(
      new Map([
        ['attacker', attacker.weapons],
        ['target', target.weapons],
      ]),
      live.currentState.units,
    ),
  });
  return events;
}
