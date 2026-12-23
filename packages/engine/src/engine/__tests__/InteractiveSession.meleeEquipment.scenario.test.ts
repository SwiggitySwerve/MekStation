/**
 * Melee equipment in a player's battle: catalog units through
 * `catalogBattle`, then an `InteractiveSession` physical attack.
 */
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';
import {
  createCriticalHitResolvedEvent,
  createHeatGeneratedEvent,
} from '@/utils/gameplay/gameEvents';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

/** 30 tons, 8 jump jets and a partial wing. */
const WING_MEK = 'battlemechs/5-civil-war/standard/Spider SDR-8X';

/** 75 tons, no melee weapons; given Triple Strength Myomer below. */
const PUNCHER = 'battlemechs/5-civil-war/advanced/Marauder MAD-6L';

/** The catalog unit with standard Triple Strength Myomer. */
function withTSM(file: string): CatalogUnitFile {
  return {
    ...readCatalogUnit(file),
    movement: { walk: 4, jump: 0, hasTSM: true },
  };
}

/** The two units adjacent, in the physical attack phase. */
function closeQuarters(
  attacker: string | CatalogUnitFile,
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

/** Declare the attack, roll sixes to resolve it, and read the result. */
function strike(
  battle: ICatalogBattle,
  attackType: PhysicalAttackType,
  limb: PhysicalAttackLimb,
): IGameEvent | undefined {
  const from = battle.session.getSession().events.length;
  // The other side may hold the first activation; it passes.
  battle.session.completePhysicalAttack('target');
  battle.session.applyPhysicalAttack('attacker', 'target', attackType, limb);
  battle.load([6, 6]);
  battle.session.advancePhase();
  return battle.session
    .getSession()
    .events.slice(from)
    .find((e) => e.type === GameEventType.PhysicalAttackResolved);
}

function heatAttacker(battle: ICatalogBattle, heat: number): void {
  recordEvent(battle.session, (game, sequence) =>
    createHeatGeneratedEvent(
      game.id,
      sequence,
      game.currentState.turn,
      GamePhase.PhysicalAttack,
      'attacker',
      heat,
      'weapons',
      heat,
    ),
  );
}

describe('Triple Strength Myomer punch (PunchAttackAction.java:395-425)', () => {
  it('doubles the rounded punch of a 75 ton Mek at heat 9: 16', () => {
    const battle = closeQuarters(withTSM(PUNCHER));
    heatAttacker(battle, 9);
    expect(strike(battle, 'punch', 'rightArm')).toMatchObject({
      payload: { hit: true, damage: 16 },
    });
  });
});

describe('claws and talons', () => {
  it('punch with claws for a seventh of the weight (65 tons: 10)', () => {
    const battle = closeQuarters(
      'battlemechs/4-clan-invasion/standard/Morpheus MRP-3W',
    );
    expect(strike(battle, 'punch', 'rightArm')).toMatchObject({
      payload: { hit: true, damage: 10 },
    });
  });

  it('kick half again as hard with talons (30 tons: 9)', () => {
    const battle = closeQuarters('battlemechs/6-dark-age/experimental/Vixen 6');
    expect(strike(battle, 'kick', 'rightLeg')).toMatchObject({
      payload: { hit: true, damage: 9 },
    });
  });
});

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
