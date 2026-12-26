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
import {
  type IEdgeSpend,
  spendAircraftEdge,
} from '../spaModifiers/edgeTriggers';
import { shockPilotingModifier } from '../tasers';
import { avionicsPenalty, effectiveSafeThrust } from './state';

/** +2 for flying in air, less 1 for a fighter or small craft. */
const ATMOSPHERIC_FIGHTER_MODIFIER = 1;

/**
 * Modifiers to the control target number: damage this phase / 20 (MegaMek
 * TWGameManager.java:17899), then avionics, pilot hits, velocity above twice
 * safe thrust, over-thrust, atmospheric flight and quirks
 * (Aero.java:1489-1594). `causes` is the sum of what the turn's causes add.
 */
export function aerospaceControlModifier(input: {
  readonly state: Pick<
    IAerospaceCombatState,
    | 'armorByArc'
    | 'avionicsDamaged'
    | 'avionicsHits'
    | 'baseSafeThrust'
    | 'currentVelocity'
    | 'engineHits'
    | 'flight'
    | 'thrustPenalty'
  >;
  readonly causes: number;
  readonly pilotWounds: number;
  /** It stands on the ground, where flying in air adds nothing. */
  readonly grounded?: boolean;
  readonly unitQuirks?: readonly string[];
  readonly abilities?: readonly string[];
}): number {
  const { state, causes, pilotWounds } = input;
  const safeThrust = effectiveSafeThrust(state);
  return (
    causes +
    avionicsPenalty(state) +
    pilotWounds +
    (state.flight?.overThrust ? 1 : 0) +
    Math.max(0, state.currentVelocity - 2 * safeThrust) +
    (input.grounded ? 0 : ATMOSPHERIC_FIGHTER_MODIFIER) +
    calculateControlRollQuirkModifier(input.unitQuirks, input.abilities)
  );
}

/** The target of a piloting roll of `unit` in `state`, with what `causes` add. */
export function controlRollTarget(
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  causes: number,
): number {
  return (
    (unit.piloting ?? 5) +
    // A tired crew's +1 is part of every piloting roll (Entity.java:8957).
    pilotingFatigueModifier(unit) +
    shockPilotingModifier(unit) +
    aerospaceControlModifier({
      state,
      causes,
      pilotWounds: unit.pilotWounds,
      grounded: isRepresentedAerospaceAirborne(unit) === false,
      unitQuirks: unit.unitQuirks,
      abilities: unit.abilities,
    })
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
  /** Altitudes lost with the control of the aircraft. */
  readonly altitudeLost?: number;
  /** Edge spent on another roll for the altitudes. */
  readonly edgeTrigger?: IEdgeSpend['edgeTrigger'];
  readonly edgePointsRemaining?: number;
}

interface IControlCause {
  readonly reason: string;
  /** What this cause adds to every control roll of the turn. */
  readonly modifier: number;
}

/**
 * What a recorded hit cost: its armor, and its structure after the halving,
 * with that of a gun's explosion (TWDamageManager.java:1587-1595).
 */
function damageTaken({
  damage,
  aerospaceEvents = [],
}: IDamageAppliedPayload): number {
  return aerospaceEvents.reduce(
    (sum, event) =>
      event.type === 'SIReduced'
        ? sum + event.damageApplied - (event.halvedFrom ?? 0)
        : sum,
    damage,
  );
}

/** The control rolls this turn's damage and critical hits call for. */
function damageControlTriggers(
  unitId: string,
  turnEvents: readonly IGameEvent[],
): readonly IControlCause[] {
  const damageByPhase = new Map<string, number>();
  const criticals: IControlCause[] = [];
  for (const event of turnEvents) {
    if (event.type !== GameEventType.DamageApplied) continue;
    const payload = event.payload as IDamageAppliedPayload;
    if (payload.unitId !== unitId || payload.damage <= 0) continue;
    // What its own thrust took from the structure is no damage of the phase.
    if (payload.phaseDamage === 0) continue;
    damageByPhase.set(
      event.phase,
      (damageByPhase.get(event.phase) ?? 0) + damageTaken(payload),
    );
    for (const critical of payload.aerospaceEvents ?? []) {
      if (critical.type !== 'ComponentDestroyed') continue;
      if (critical.component === 'avionics')
        criticals.push({ reason: 'avionics hit', modifier: 0 });
      if (critical.component === 'controlSurfaces')
        criticals.push({ reason: 'control surfaces hit', modifier: 0 });
    }
  }
  return [
    ...Array.from(damageByPhase.values(), (damage) => ({
      reason: `${damage} damage`,
      modifier: Math.floor(damage / 20),
    })),
    ...criticals,
  ];
}

/**
 * The control rolls a flight calls for: more thrust than structural integrity,
 * a velocity above twice the safe thrust, a descent of more than two altitudes
 * and a stall (MovePathHandler.java:1365-1409, IAero.java:353-427).
 */
function flightControlTriggers(
  state: IAerospaceCombatState,
): readonly IControlCause[] {
  const { currentSI, currentVelocity, flight, spheroid } = state;
  if (!flight || flight.path.length === 0) return [];
  const causes: IControlCause[] = [];
  if (flight.thrust > currentSI)
    causes.push({ reason: 'thrust above structural integrity', modifier: 0 });
  if (currentVelocity > 2 * effectiveSafeThrust(state))
    causes.push({ reason: 'too fast', modifier: 0 });
  if (flight.descent > 2)
    causes.push({ reason: 'steep descent', modifier: flight.descent });
  if (!spheroid && currentVelocity === 0)
    causes.push({ reason: 'stall', modifier: 0 });
  return causes;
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
 * out of control, then the heat roll. Losing control costs 1d6 altitudes
 * (TWGameManager.java:18706-18745); at 0 the aircraft crashes and rolls no
 * more. Edge rolls once more for a loss that would crash it, except after the
 * heat roll, whose loss MegaMek does not offer it for. MegaMek's random movement only spares an aircraft further rolls for
 * causes, which change nothing once it is out of control.
 */
export function aerospaceControlChecks(
  unit: IUnitGameState,
  turnEvents: readonly IGameEvent[],
  d6Roller: D6Roller,
): readonly IAerospaceControlCheck[] {
  if (unit.combatState?.kind !== 'aero' || unit.destroyed) return [];
  const { state } = unit.combatState;
  if (isRepresentedAerospaceAirborne(unit) === false || state.offMap) return [];
  // It flew off the map and is in control again (handleFlyOffs, :6449-6497).
  if (state.flight?.exit) return [];
  const piloting = unit.piloting ?? 5;
  const conscious = unit.pilotConscious;
  const startedOut = state.outOfControl === true;
  let outOfControl = startedOut;
  let { altitude } = state;
  const checks: IAerospaceControlCheck[] = [];
  const roll = (
    reason: string,
    targetNumber: number,
    after: (passed: boolean) => boolean,
    mayUseEdge = true,
  ) => {
    const rolled = roll2d6(d6Roller);
    const { total } = rolled;
    // An unconscious pilot fails every control roll.
    const passed = conscious && total >= targetNumber;
    const wasOut = outOfControl;
    outOfControl = after(passed);
    let altitudeLost =
      outOfControl && !wasOut && altitude > 0 ? d6Roller() : undefined;
    const edge =
      altitudeLost && mayUseEdge && altitude > 1 && altitudeLost >= altitude
        ? spendAircraftEdge(unit, 'edge_when_aero_alt_loss')
        : undefined;
    if (edge) altitudeLost = d6Roller();
    altitude -= altitudeLost ?? 0;
    checks.push({
      reason,
      targetNumber,
      roll: total,
      modifiers: targetNumber - piloting,
      dice: dicePair(rolled),
      passed,
      outOfControl,
      ...(altitudeLost ? { altitudeLost } : {}),
      ...edge,
    });
  };
  const target = (added: number) => controlRollTarget(unit, state, added);

  const causes = [
    ...flightControlTriggers(state),
    ...damageControlTriggers(unit.id, turnEvents),
  ];
  // Every roll carries what all the causes add (resolveControl, :18654-18668).
  const added = causes.reduce((sum, { modifier }) => sum + modifier, 0);
  for (const { reason } of causes) {
    if (outOfControl) break;
    roll(reason, target(added), (passed) => !passed);
  }
  const crashed = altitude <= 0 && state.altitude > 0;
  if (startedOut && conscious) roll('recovery', target(0), (passed) => !passed);
  const heatTarget = heatControlTarget(unit.heat);
  if (heatTarget !== undefined && !outOfControl && !crashed) {
    const hotDog = getHotDogHeatTargetNumberModifier(unit.abilities ?? []);
    roll(`${unit.heat} heat`, heatTarget + hotDog, (passed) => !passed, false);
  }
  return checks;
}
