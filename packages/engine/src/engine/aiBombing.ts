/**
 * How the computer loads and drops bombs, in a player's battle, a hosted one
 * and the simulator alike. MegaMek 48fcb2f64. It never strafes, as MegaMek's computer does not.
 */
import type { IBombLoad, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { IHexFireLog } from '@/utils/gameplay/hexAttack';

import { bombTargets } from '@/lib/battle-session/planning/bombRuns';
import { bombsForOneTurn, bombsToLoad } from '@/utils/gameplay/aerospace/bombs';
import {
  BOMBS_PER_THRUST,
  effectiveSafeThrust,
} from '@/utils/gameplay/aerospace/state';
import { planBombing, type IBombOrder } from '@/utils/gameplay/bombAttack';

import { sparedBy } from './aiHonor';

/** A bomber keeps this much safe thrust (TeamLoadOutGenerator.java:2213-2215). */
const LEAST_THRUST = 3;

/**
 * The bombs the computer takes aboard: half of what leaves the aircraft enough
 * thrust, or what a campaign's stores have, and on one aircraft of its side only. That is the low end of what
 * MegaMek draws at random, 50 to 90% on 10 to 30% of the bombers
 * (TeamLoadOutGenerator.java:2173-2226).
 */
export function chooseAIBombs(
  { currentState }: Pick<ICombatLog, 'currentState'>,
  unit: IUnitGameState,
): IBombLoad | undefined {
  if (unit.combatState?.kind !== 'aero') return undefined;
  const bomber = Object.values(currentState.units).find(
    (each) =>
      each.side === unit.side &&
      each.combatState?.kind === 'aero' &&
      (each.combatState.state.bombCapacity ?? 0) > 0,
  );
  if (bomber?.id !== unit.id) return undefined;
  const spare = effectiveSafeThrust(unit.combatState.state) - LEAST_THRUST;
  const most = Math.min(
    unit.combatState.state.bombCapacity ?? 0,
    spare * BOMBS_PER_THRUST,
  );
  const he = Math.min(Math.ceil(most / 2), bombsToLoad(unit, 'he'));
  return he > 0 ? { he, cluster: 0 } : undefined;
}

/**
 * The computer dives on the hex it flew over with the most foes in it, never
 * on as many friends, and drops everything there (FireControl.java:2256-2365).
 * MegaMek weighs that against its guns; a load of bombs outweighs those. A
 * crippled enemy it spares is no target (FireControl.java:3363-3368).
 */
export function chooseAIBombing(
  session: IHexFireLog,
  attackerId: string,
  /** The units its side sees. */
  known: Readonly<Record<string, IUnitGameState>>,
): IBombOrder | undefined {
  const attacker = session.currentState.units[attackerId];
  const load = bombsForOneTurn(attacker);
  if (!attacker || !load) return undefined;
  const spared = sparedBy(session, attacker.side);
  const wanted = Object.fromEntries(
    Object.entries(known).filter(([id]) => !spared.has(id)),
  );
  const [target] = bombTargets(wanted, attacker);
  const foes = target?.units.filter(({ side }) => side !== attacker.side);
  if (!target || !foes || foes.length * 2 <= target.units.length)
    return undefined;
  const order: IBombOrder = {
    attackerId,
    bombing: 'dive-bomb',
    drops: [{ hex: target.hex, ...load }],
  };
  const plan = planBombing(session, order);
  return plan.ok && plan.toHitNumber <= 12 ? order : undefined;
}
