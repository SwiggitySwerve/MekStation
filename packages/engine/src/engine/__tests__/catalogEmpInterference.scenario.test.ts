/**
 * Interference from an EMP mine: +2 to the unit's own attacks, and 5 heat a
 * turn for a unit that tracks heat (MegaMek 48fcb2f64
 * ComputeAttackerToHitMods.java:252-255, HeatResolver.java:132-135,
 * EMPMineEffectResolver.java:285-289).
 */
import type {
  IAttackDeclaredPayload,
  IHeatPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { computeHeatAccounting } from '@/simulation/runner/phases/postCombatHeatAccounting';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { standingHeat } from '@/utils/gameplay/heat';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TANK = 'vehicles/Demolisher Heavy Tank (Defensive)';

/**
 * The attacker walks one hex onto an EMP mine, rolls 7 (interference) for
 * three turns and then fires at the enemy.
 */
function pulsed(attackerFile: string) {
  const at = (battle: ICatalogBattle) =>
    battle.session.getSession().currentState.units[battle.attacker.id];
  const scout = at(catalogBattle(attackerFile, 6)).position;
  const mined = { q: scout.q, r: scout.r - 1 };
  const battle = catalogBattle(attackerFile, 6, undefined, [], {
    minefields: {
      [`${mined.q},${mined.r}`]: {
        type: 'emp',
        damagePerLeg: 0,
        setting: 0,
        source: 'scenario',
      },
    },
  });
  const state = () => battle.session.getSession().currentState;
  while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
  battle.load([3, 4, 3]);
  battle.session.applyMovement(
    battle.attacker.id,
    mined,
    at(battle).facing,
    MovementType.Walk,
  );
  battle.nextWeaponPhase();
  const unit: IUnitGameState = at(battle);
  const from = battle.session.getSession().events.length;
  battle.session.applyAttack(battle.attacker.id, battle.target.id, [
    [...battle.attacker.weapons].sort((a, b) => b.longRange - a.longRange)[0]
      .id,
  ]);
  battle.nextWeaponPhase();
  const events = battle.session.getSession().events.slice(from);
  const declared = events.find(
    (event) => event.type === GameEventType.AttackDeclared,
  )?.payload as IAttackDeclaredPayload;
  return {
    battle,
    unit,
    modifiers: declared.modifiers,
    empHeat: events
      .filter((event) => event.type === GameEventType.HeatGenerated)
      .map((event) => event.payload as IHeatPayload)
      .filter((heat) => heat.source === 'emp_interference')
      .map((heat) => heat.amount),
  };
}

const interference = expect.objectContaining({
  name: 'EMP Interference',
  value: 2,
});

it('hampers a Mech’s aim and heats it, in the battle and on a reload', () => {
  const { battle, unit, modifiers, empHeat } = pulsed(ATLAS);

  expect(unit.empInterferenceTurns).toBe(3);
  expect(modifiers).toContainEqual(interference);
  expect(empHeat).toEqual([5]);
  const session = battle.session.getSession();
  expect(deriveState(session.id, session.events).units).toEqual(
    session.currentState.units,
  );
});

it('counts the heat in the forecast and in the simulator', () => {
  const { unit } = pulsed(ATLAS);
  const calm = { ...unit, empInterferenceTurns: 0 };
  const generated = (of: IUnitGameState) =>
    computeHeatAccounting({ unit: of, unitId: of.id }).generated;

  expect(standingHeat(unit) - standingHeat(calm)).toBe(5);
  expect(generated(unit) - generated(calm)).toBe(5);
});

it('hampers a vehicle’s aim without any heat', () => {
  const { unit, modifiers, empHeat } = pulsed(TANK);

  expect(unit.empInterferenceTurns).toBe(3);
  expect(modifiers).toContainEqual(interference);
  expect(empHeat).toEqual([]);
  expect(standingHeat(unit)).toBe(0);
});
