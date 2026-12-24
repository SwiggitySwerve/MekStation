/**
 * Aerospace control roll: 2d6 against the pilot's piloting skill plus
 * modifiers (MegaMek TWGameManager.java:18622 resolveControl).
 */

import type {
  IDamageAppliedPayload,
  IGameEvent,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import type { IAerospaceCombatState } from './state';

import { isRepresentedAerospaceAirborne } from '../combatAirborne';
import { pilotingFatigueModifier } from '../crewFatigue';
import { dicePair, roll2d6, type D6Roller } from '../diceTypes';
import { calculateControlRollQuirkModifier } from '../quirkModifiers/pilotingQuirks';
import { getHotDogHeatTargetNumberModifier } from '../spaModifiers';
import { effectiveSafeThrust } from './state';

/** +2 for flying in air, less 1 for a fighter or small craft. */
const ATMOSPHERIC_FIGHTER_MODIFIER = 1;

/**
 * Modifiers to the control target number: damage this phase / 20 (MegaMek
 * TWGameManager.java:17899), then avionics, pilot hits, velocity above twice
 * safe thrust, atmospheric flight and quirks (Aero.java:1490-1594). Combat state holds
 * one avionics hit at most and does not record over-thrust, so those larger
 * MegaMek penalties cannot arise here.
 */
export function aerospaceControlModifier(input: {
  readonly state: Pick<
    IAerospaceCombatState,
    | 'armorByArc'
    | 'avionicsDamaged'
    | 'baseSafeThrust'
    | 'currentVelocity'
    | 'engineHits'
    | 'thrustPenalty'
  >;
  readonly damageThisPhase: number;
  readonly pilotWounds: number;
  readonly unitQuirks?: readonly string[];
  readonly abilities?: readonly string[];
}): number {
  const { state, damageThisPhase, pilotWounds } = input;
  const safeThrust = effectiveSafeThrust(state);
  return (
    Math.floor(damageThisPhase / 20) +
    (state.avionicsDamaged ? 1 : 0) +
    pilotWounds +
    Math.max(0, state.currentVelocity - 2 * safeThrust) +
    ATMOSPHERIC_FIGHTER_MODIFIER +
    calculateControlRollQuirkModifier(input.unitQuirks, input.abilities)
  );
}

export interface IAerospaceControlCheck {
  readonly reason: string;
  readonly targetNumber: number;
  readonly roll: number;
  /** What `targetNumber` adds to the piloting skill. */
  readonly modifiers: number;
  readonly dice: readonly [number, number];
  readonly passed: boolean;
  readonly outOfControl: boolean;
}

/** The control rolls this turn's damage and critical hits call for. */
function damageControlTriggers(
  unitId: string,
  turnEvents: readonly IGameEvent[],
): readonly { readonly reason: string; readonly damage: number }[] {
  const damageByPhase = new Map<string, number>();
  const criticals: { reason: string; damage: number }[] = [];
  for (const event of turnEvents) {
    if (event.type !== GameEventType.DamageApplied) continue;
    const payload = event.payload as IDamageAppliedPayload;
    if (payload.unitId !== unitId || payload.damage <= 0) continue;
    damageByPhase.set(
      event.phase,
      (damageByPhase.get(event.phase) ?? 0) + payload.damage,
    );
    for (const critical of payload.aerospaceEvents ?? []) {
      if (critical.type !== 'ComponentDestroyed') continue;
      if (critical.component === 'avionics')
        criticals.push({ reason: 'avionics hit', damage: 0 });
      if (critical.component === 'controlSurfaces')
        criticals.push({ reason: 'control surfaces hit', damage: 0 });
    }
  }
  return [
    ...Array.from(damageByPhase.values(), (damage) => ({
      reason: `${damage} damage`,
      damage,
    })),
    ...criticals,
  ];
}

/** Heat of 5 or more (TWGameManager.java:17332-17338). */
function heatControlTarget(heat: number): number | undefined {
  if (heat < 5) return undefined;
  return (
    5 +
    (heat >= 10 ? 1 : 0) +
    (heat >= 15 ? 1 : 0) +
    (heat >= 20 ? 1 : 0) +
    (heat >= 25 ? 2 : 0)
  );
}

/**
 * The End phase control rolls of one airborne aircraft, in order: a roll for
 * each cause while it is in control, a recovery roll if it started the turn
 * out of control, then the heat roll. With no altitude or velocity on the
 * board, MegaMek's altitude loss and random movement have nothing to act on.
 */
export function aerospaceControlChecks(
  unit: IUnitGameState,
  turnEvents: readonly IGameEvent[],
  d6Roller: D6Roller,
): readonly IAerospaceControlCheck[] {
  if (unit.combatState?.kind !== 'aero' || unit.destroyed) return [];
  const { state } = unit.combatState;
  if (isRepresentedAerospaceAirborne(unit) === false || state.offMap) return [];
  const piloting = unit.piloting ?? 5;
  const pilotWounds = unit.pilotWounds;
  const conscious = unit.pilotConscious;
  const startedOut = state.outOfControl === true;
  let outOfControl = startedOut;
  const checks: IAerospaceControlCheck[] = [];
  const roll = (
    reason: string,
    targetNumber: number,
    after: (passed: boolean) => boolean,
  ) => {
    const rolled = roll2d6(d6Roller);
    const { total } = rolled;
    // An unconscious pilot fails every control roll.
    const passed = conscious && total >= targetNumber;
    outOfControl = after(passed);
    checks.push({
      reason,
      targetNumber,
      roll: total,
      modifiers: targetNumber - piloting,
      dice: dicePair(rolled),
      passed,
      outOfControl,
    });
  };
  // A tired crew's +1 is part of every piloting roll (Entity.java:8957).
  const target = (damageThisPhase: number) =>
    piloting +
    pilotingFatigueModifier(unit) +
    aerospaceControlModifier({
      state,
      damageThisPhase,
      pilotWounds,
      unitQuirks: unit.unitQuirks,
      abilities: unit.abilities,
    });

  for (const { reason, damage } of damageControlTriggers(unit.id, turnEvents)) {
    if (outOfControl) break;
    roll(reason, target(damage), (passed) => !passed);
  }
  if (startedOut && conscious) roll('recovery', target(0), (passed) => !passed);
  const heatTarget = heatControlTarget(unit.heat);
  if (heatTarget !== undefined && !outOfControl) {
    const hotDog = getHotDogHeatTargetNumberModifier(unit.abilities ?? []);
    roll(`${unit.heat} heat`, heatTarget + hotDog, (passed) => !passed);
  }
  return checks;
}
