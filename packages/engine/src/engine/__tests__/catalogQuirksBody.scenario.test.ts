/**
 * Quirks of a catalog unit's arms, legs, life support and computer, each
 * against the same unit read without its quirks. MegaMek 48fcb2f64:
 * PunchAttackAction.java:301-343, ClubAttackAction.java:551,
 * TWGameManager.java:17189, HeatResolver.java:479,867-873.
 */
import type { IPhysicalAttackDeclaredPayload } from '@/types/gameplay';

import { computeHeatAccounting } from '@/simulation/runner/phases/postCombatHeatAccounting';
import { GameEventType, GamePhase, type IHeatPayload } from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
  createHeatGeneratedEvent,
} from '@/utils/gameplay/gameEvents';
import { calculateDFADamageToAttacker } from '@/utils/gameplay/physicalAttacks';

import { catalogBattle, type CatalogUnitFile } from './catalogBattle';
import {
  ATLAS,
  payloads,
  plain,
  reach,
  unit,
} from './catalogQuirks.test-helpers';
import { recordEvent } from './recordEvent';

function punch(attacker: CatalogUnitFile, limb: 'leftArm' | 'rightArm') {
  const battle = catalogBattle(attacker, 1, ATLAS);
  reach(battle, GamePhase.PhysicalAttack);
  battle.session.completePhysicalAttack(battle.target.id);
  battle.session.applyPhysicalAttack(
    battle.attacker.id,
    battle.target.id,
    'punch',
    limb,
  );
  const declared = payloads<IPhysicalAttackDeclaredPayload>(
    battle,
    GameEventType.PhysicalAttackDeclared,
  ).at(-1);
  if (!declared) throw new Error('Not declared');
  return declared.toHitNumber;
}

describe('the arms of a catalog unit', () => {
  it('punches at +1 with an arm built without a hand', () => {
    // Its right arm ends in a hand and its left arm in a gun.
    const charger = plain('Charger CGR-1A1');
    expect(punch(charger, 'leftArm')).toBe(punch(charger, 'rightArm') + 1);
  });

  it('loses that +1 with a barrel fist', () => {
    const charger = unit('Charger CGR-1A1');
    expect(punch(charger, 'leftArm')).toBe(punch(charger, 'rightArm'));
  });

  it('punches at +2 with overhead arms', () => {
    expect(punch(unit('Dasher A'), 'rightArm')).toBe(
      punch(plain('Dasher A'), 'rightArm') + 2,
    );
  });
});

it('takes half of its own Death from Above with reinforced legs', () => {
  const taken = (file: CatalogUnitFile) => {
    const { session, attacker } = catalogBattle(file, 1, ATLAS);
    const state = session.getSession().currentState.units[attacker.id];
    return calculateDFADamageToAttacker({
      attackType: 'dfa',
      attackerTonnage: attacker.tonnage ?? 0,
      pilotingSkill: 5,
      componentDamage: state.componentDamage!,
      unitQuirks: state.unitQuirks,
    });
  };
  // 45 tons take 9.
  expect(taken(plain('Hollander II BZK-F5'))).toBe(9);
  expect(taken(unit('Hollander II BZK-F5'))).toBe(4);
});

describe('a combat computer', () => {
  const removed = (heatMade: number, file = unit('Juliano JLN-5A')) => {
    const battle = catalogBattle(file, 3, ATLAS);
    const state = () =>
      battle.session.getSession().currentState.units[battle.attacker.id];
    // The simulator's own heat phase takes off the same heat.
    const simulated = computeHeatAccounting({
      unit: { ...state(), pendingExternalHeat: heatMade },
      unitId: battle.attacker.id,
      declaredMovementHeat: 0,
    }).heatGenerationReduction;
    const guns = battle.attacker.weapons.filter(({ heat }) => heat > 0);
    battle.fire(heatMade > 0 ? guns.map(({ id }) => id) : [], [1, 1]);
    reach(battle, GamePhase.End);
    const played = payloads<IHeatPayload>(battle, GameEventType.HeatDissipated)
      .filter(({ unitId }) => unitId === battle.attacker.id)
      .at(-1)?.breakdown?.heatGenerationReduction;
    return { simulated, played };
  };

  it('takes 4 off a turn’s heat, but no more than the unit made', () => {
    expect(removed(12)).toEqual({ simulated: 4, played: 4 });
    // It walked, for 1 heat.
    expect(removed(0)).toEqual({ simulated: 0, played: 1 });
    expect(removed(12, plain('Juliano JLN-5A'))).toEqual({
      simulated: 0,
      played: 0,
    });
  });
});

describe('life support quirks', () => {
  /** Wounds a pilot with damaged life support takes when the turn ends this hot. */
  const wounds = (file: CatalogUnitFile, finalHeat: number) => {
    const battle = catalogBattle(file, 3, ATLAS);
    const { id } = battle.attacker;
    const state = () => battle.session.getSession().currentState.units[id];
    recordEvent(battle.session, (game, sequence) =>
      createCriticalHitResolvedEvent(
        game.id,
        sequence,
        game.currentState.turn,
        game.currentState.phase,
        id,
        'head',
        0,
        'life_support',
        'Life Support',
        'Life support hit',
        true,
      ),
    );
    reach(battle, GamePhase.Heat);
    // The walk to its place adds 1 more in the Heat phase.
    const heat =
      finalHeat -
      1 +
      (state().heatSinks ?? 10) * (state().heatSinkType === 'double' ? 2 : 1);
    recordEvent(battle.session, (game, sequence) =>
      createHeatGeneratedEvent(
        game.id,
        sequence,
        game.currentState.turn,
        GamePhase.Heat,
        id,
        heat,
        'external',
        heat,
      ),
    );
    battle.load([6, 6, 6, 6, 6, 6]);
    reach(battle, GamePhase.End);
    expect(state().heat).toBe(finalHeat);
    return state().pilotWounds;
  };

  it('keeps the pilot safe 5 heat longer when improved', () => {
    expect(wounds(plain('Xanthos XNT-3O'), 19)).toBe(1);
    expect(wounds(unit('Xanthos XNT-3O'), 19)).toBe(0);
    expect(wounds(unit('Xanthos XNT-3O'), 20)).toBe(1);
  });

  it('hurts the pilot 5 heat sooner when poor', () => {
    expect(wounds(plain('Gauntlet GTL-1O'), 14)).toBe(0);
    expect(wounds(unit('Gauntlet GTL-1O'), 9)).toBe(0);
    expect(wounds(unit('Gauntlet GTL-1O'), 10)).toBe(1);
  });
});
