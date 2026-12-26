/**
 * The Core house rules about legs, in a player's battle and in the simulator:
 * one roll for each damaged leg (CoreRulesPSR.checkLegActuatorPsrRolls), -1 to
 * stand up (CoreRulesPSR.standing) and 'Mechs without legs as immobile targets
 * (CoreRulesUnits.getDoesLegDestructionCauseImmobile), MegaMek 48fcb2f64.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { applyCriticalPSRTriggers } from '@/simulation/runner/phases/weaponAttackPsrTriggers';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { aimableLocations } from '@/utils/gameplay/aimedShots';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import {
  CORE_LEG_ROLLS,
  CORE_LEGLESS_IMMOBILE,
  CORE_STANDING_UP,
} from '@/utils/gameplay/coreRules';
import { withBattleCoreUnitRules } from '@/utils/gameplay/coreUnitRules';
import { resolveCriticalHits } from '@/utils/gameplay/criticalHitResolution';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSRResolution';
import { deriveState } from '@/utils/gameplay/gameState';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { catalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** A battle between two 'Mechs that plays these house rules. */
function battle(optionalRules: readonly string[]) {
  const { session, attacker, target } = catalogBattle(
    ATLAS,
    3,
    ATLAS,
    optionalRules,
  );
  return { log: session.getSession(), attacker, target };
}

/** Every actuator of these legs destroyed in one phase. */
function hitLegs(
  optionalRules: readonly string[],
  locations: readonly ('left_leg' | 'right_leg')[],
) {
  const { log, target } = battle(optionalRules);
  return {
    target,
    before: log,
    after: appendPhysicalCriticalChecks(log, {
      unitId: target.id,
      sourceUnitId: target.id,
      locations,
      hits: 4,
      d6Roller: () => 1,
      phase: GamePhase.WeaponAttack,
    }),
  };
}

const waiting = (unit: IUnitGameState) =>
  (unit.pendingPSRs ?? []).map(
    ({ reasonCode, additionalModifier, actuatorLeg }) => ({
      reasonCode,
      additionalModifier,
      actuatorLeg,
    }),
  );

describe('several actuator hits in one leg', () => {
  it('call for a roll each under Total Warfare, and record no leg', () => {
    const { after, target } = hitLegs([], ['left_leg']);
    const rolls = waiting(after.currentState.units[target.id]!);
    expect(rolls).toHaveLength(4);
    expect(JSON.stringify(after.events)).not.toContain('actuatorLeg');
  });

  it('call for the hardest one alone under the house rule', () => {
    const { after, target } = hitLegs([CORE_LEG_ROLLS], ['left_leg']);
    const [roll, ...others] = waiting(after.currentState.units[target.id]!);
    expect(others).toEqual([]);
    const all = after.events.flatMap((event) =>
      event.type === GameEventType.PSRTriggered
        ? [(event.payload as { additionalModifier: number }).additionalModifier]
        : [],
    );
    expect(all).toHaveLength(4);
    expect(roll).toMatchObject({
      additionalModifier: Math.max(...all),
      actuatorLeg: 'left_leg',
    });
    // A replay folds the record to the same rolls.
    expect(deriveState(after.id, after.events).units[target.id]).toEqual(
      after.currentState.units[target.id],
    );
  });

  it('leave each leg its own roll, and the dice follow', () => {
    const { after, target } = hitLegs(
      [CORE_LEG_ROLLS],
      ['left_leg', 'right_leg'],
    );
    expect(
      waiting(after.currentState.units[target.id]!).map(
        ({ actuatorLeg }) => actuatorLeg,
      ),
    ).toEqual(['left_leg', 'right_leg']);
    const resolved = resolvePendingPSRs(
      after,
      () => ({ dice: [6, 6], total: 12, isSnakeEyes: false, isBoxcars: true }),
      undefined,
    ).events.filter(({ type }) => type === GameEventType.PSRResolved);
    expect(resolved).toHaveLength(2);
  });

  it.each([
    [[], 4],
    [[CORE_LEG_ROLLS], 1],
  ])('wait alike in the simulator with %j', (optionalRules, count) => {
    const { before, after, target } = hitLegs(optionalRules, ['left_leg']);
    const unit = before.currentState.units[target.id]!;
    const { events } = resolveCriticalHits(
      target.id,
      'left_leg',
      unit.criticalSlotManifest!,
      unit.componentDamage ?? buildDefaultComponentDamageState(),
      () => 1,
      4,
      { target: unit, optionalRules },
    );
    const simulated = applyCriticalPSRTriggers(before.currentState, events)
      .units[target.id]!;
    expect(waiting(simulated)).toHaveLength(count);
    expect(waiting(simulated)).toEqual(
      waiting(after.currentState.units[target.id]!),
    );
  });
});

it('makes standing up 1 easier under the house rule', () => {
  const { log, target } = battle([]);
  const unitState = {
    ...log.currentState.units[target.id]!,
    prone: true,
  };
  const needed = (optionalRules: readonly string[]) =>
    projectStandUpPsr({
      unitState,
      unitPiloting: 5,
      optionalRules,
      grid: undefined,
    }).targetNumber!;
  expect(needed([CORE_STANDING_UP])).toBe(needed([]) - 1);
});

describe("a 'Mech without legs", () => {
  const legless = (
    optionalRules: readonly string[],
    destroyedLocations: readonly string[],
    isQuad = false,
  ) => {
    const { log, attacker, target } = battle(optionalRules);
    const { units } = log.currentState;
    return {
      shooter: units[attacker.id]!,
      victim: {
        ...units[target.id]!,
        destroyedLocations,
        isQuad,
      } as IUnitGameState,
    };
  };
  const BOTH = ['left_leg', 'right_leg'];

  it.each([
    ['two legs, Total Warfare', [], BOTH, false, false],
    ['two legs', [CORE_LEGLESS_IMMOBILE], BOTH, false, true],
    ['one leg', [CORE_LEGLESS_IMMOBILE], ['left_leg'], false, false],
    [
      'two arms',
      [CORE_LEGLESS_IMMOBILE],
      ['left_arm', 'right_arm'],
      false,
      false,
    ],
    ['two legs of four', [CORE_LEGLESS_IMMOBILE], BOTH, true, false],
    [
      'four legs of four',
      [CORE_LEGLESS_IMMOBILE],
      [...BOTH, 'left_arm', 'right_arm'],
      true,
      true,
    ],
  ])('short %s', (_name, rules, lost, isQuad, immobile) => {
    const { shooter, victim } = legless(rules, lost, isQuad);
    expect(buildWeaponAttackTargetToHitState(victim, false).immobile).toBe(
      immobile,
    );
    // Anyone may aim at an immobile target; the computer asks the same question.
    expect(
      aimableLocations(shooter, victim, { id: 'ml', name: 'Medium Laser' })
        .length > 0,
    ).toBe(immobile);
  });

  it('marks no unit when the rule is off', () => {
    const { log } = battle([]);
    const { units } = log.currentState;
    expect(withBattleCoreUnitRules(units, [])).toBe(units);
  });
});
