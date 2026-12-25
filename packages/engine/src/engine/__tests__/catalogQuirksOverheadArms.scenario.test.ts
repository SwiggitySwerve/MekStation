import type { IAIUnitState } from '@/simulation/ai/types';
/**
 * The arm weapons of a catalog unit with Overhead Arms shooting over a rise,
 * against the same unit read without the quirk. MegaMek 48fcb2f64
 * ComputeToHit.java:1040-1077.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { estimateAIAttackToHit } from '@/simulation/ai/AITargetToHitEstimate';
import { projectAIUnit } from '@/simulation/ai/AIUnitProjection';
import { evaluateRunnerShotSight } from '@/simulation/runner/phases/weaponAttackLineOfSight';
import { GameEventType } from '@/types/gameplay';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import { ATLAS, payloads, plain, unit } from './catalogQuirks.test-helpers';

const NAME = 'JagerMech III JM6-D3';
/** The hex in front of a target three hexes ahead. */
const RISE = { q: -2, r: -2 };

/** Each weapon's cover and simulator sight, by the location it is in. */
function shots(file: CatalogUnitFile) {
  const battle = catalogBattle(file, 3, ATLAS, [], { hills: [RISE] });
  const { session, attacker, target } = battle;
  const { currentState, events } = session.getSession();
  const at = (id: string) => currentState.units[id];
  const location = (id: string) => at(attacker.id).weaponLocationById![id];
  const guns = attacker.weapons.map(({ id }) => id);
  const grid = session.getGrid();
  const covered = guns.map((weaponId) => [
    weaponId,
    evaluateRunnerShotSight({
      currentState,
      events,
      grid,
      unitId: attacker.id,
      targetId: target.id,
      weaponId,
      location: location(weaponId),
      attackerPosition: at(attacker.id).position,
      targetPosition: at(target.id).position,
    }).losResult?.targetPartialCover === true,
  ]);
  battle.fire(guns, []);
  const declared = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1)!;
  const byLocation = (rows: readonly (readonly [string, boolean])[]) =>
    Object.fromEntries(rows.map(([id, value]) => [location(id), value]));
  return {
    simulated: byLocation(covered as [string, boolean][]),
    declared: byLocation(
      declared.weaponAttacks!.map((attack) => [
        attack.weaponId,
        (attack.modifiers ?? declared.modifiers).some(
          ({ name }) => name === 'Partial Cover',
        ),
      ]),
    ),
  };
}

it('shoots over a rise with its arm weapons only', () => {
  const without = shots(plain(NAME));
  const withArms = shots(unit(NAME));
  for (const path of ['simulated', 'declared'] as const) {
    for (const [location, covered] of Object.entries(without[path])) {
      expect(covered).toBe(true);
      expect(withArms[path][location]).toBe(!/arm/i.test(location));
    }
  }
});

it('the computer counts the extra height for its arm weapons', () => {
  /** The locations whose weapons the computer thinks shoot past cover. */
  const uncovered = (file: CatalogUnitFile) => {
    const battle = catalogBattle(file, 3, ATLAS, [], { hills: [RISE] });
    const { currentState, events } = battle.session.getSession();
    const grid = battle.session.getGrid();
    const [shooter, enemy] = [battle.attacker, battle.target].map((unit) =>
      projectAIUnit(currentState.units[unit.id]!, unit.weapons, 4, {}),
    ) as [IAIUnitState, IAIUnitState];
    const aiming = withAttackSight(shooter, [enemy], grid, {
      currentState,
      events,
    });
    return aiming.weapons
      .filter(
        (weapon) =>
          !estimateAIAttackToHit(aiming, enemy, { weapon, grid }).partialCover,
      )
      .map((weapon) => weapon.location);
  };
  expect(uncovered(plain(NAME))).toEqual([]);
  const arms = uncovered(unit(NAME));
  expect(arms.length).toBeGreaterThan(0);
  expect(arms.every((location) => /arm/i.test(location ?? ''))).toBe(true);
});
