/**
 * A retractable blade that hits rolls one more critical check where it struck
 * (TWGameManager.java:12576-12586), and can break: 10 or more on 2d6
 * (TWRulesPhysical.java:121-123, TWGameManager.java:12605-12612,
 * Entity.java:14632-14651, MegaMek 48fcb2f64a1b).
 */
import { GameEventType, MovementType } from '@/types/gameplay';
import { carriedPhysicalWeapons } from '@/utils/gameplay/physicalAttacks/carriedWeapons';

import { closeQuarters } from './meleeBattle';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 35 tons, retractable blade in the right arm. */
const GURKHA = 'battlemechs/5-civil-war/advanced/Gurkha GUR-8G';

/**
 * Gurkha swings its blade at the Atlas; `rolls` are the two break dice and
 * `critical` the two of the blade's own critical check.
 */
function swing(
  attackDie: number,
  rolls: readonly [number, number],
  critical: readonly [number, number] = [1, 1],
) {
  const battle = closeQuarters(GURKHA, ATLAS);
  const { session } = battle;
  for (const id of ['target', 'attacker']) {
    hasMoved(session, id, MovementType.Stationary, 0);
  }
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'retractable-blade');
  // Attack, attack, two location dice, then on a hit the critical check, its
  // slot and the break dice: each die is a pair's first face.
  const slot = critical[0] + critical[1] >= 8 ? [1, 1] : [];
  battle.load(
    [
      attackDie,
      attackDie,
      3,
      3,
      ...(attackDie === 6 ? [...critical, ...slot] : []),
      ...rolls,
    ].flatMap((die) => [die, 3]),
  );
  session.advancePhase();
  const { events, currentState } = session.getSession();
  const unit = currentState.units.attacker;
  expect(
    events.find(({ type }) => type === GameEventType.PhysicalAttackResolved),
  ).toMatchObject({ payload: { hit: attackDie === 6 } });
  return {
    criticals: events.filter(
      ({ type }) => type === GameEventType.CriticalHitResolved,
    ),
    damaged: carriedPhysicalWeapons(unit.criticalSlotManifest)[0].damaged,
    destroyed: events.filter(
      ({ type }) => type === GameEventType.ComponentDestroyed,
    ),
  };
}

describe('a retractable blade', () => {
  it('breaks on a 10 after it hits', () => {
    const { damaged, destroyed } = swing(6, [5, 5]);
    expect(damaged).toBe(true);
    expect(destroyed).toMatchObject([
      { payload: { unitId: 'attacker', componentName: 'Retractable Blade' } },
    ]);
  });

  it('rolls a critical where it struck, though the armor held', () => {
    const { criticals } = swing(6, [1, 1], [4, 4]);
    expect(criticals).toMatchObject([{ payload: { unitId: 'target' } }]);
  });

  it.each([
    ['a 9 after a hit', 6, [5, 4]],
    ['a miss', 1, [6, 6]],
  ] as const)('holds on %s', (_case, attackDie, rolls) => {
    const { damaged, destroyed } = swing(attackDie, rolls);
    expect(damaged).toBe(false);
    expect(destroyed).toEqual([]);
  });
});
