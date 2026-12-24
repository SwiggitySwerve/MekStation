/**
 * The gas effusers and filtration implants in a battle (IO p.79; MegaMek
 * 48fcb2f64, ToxinAttackAction.java, PheromoneAttackAction.java,
 * ConvInfantry.java:2786-2801).
 */
import { describe, expect, it } from '@jest/globals';

import type { IGameSession, IGameUnit } from '@/types/gameplay';

import { buildWeaponAttackSession } from '@/engine/__tests__/attackSessionFixtures';
import { catalogUnit } from '@/engine/adapters/__tests__/catalogTurnUnit.test-support';
import { adaptInfantryConstruction } from '@/engine/adapters/CompendiumAdapter.smallUnits';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runPhysicalAttackPhase } from '@/simulation/runner/phases/physicalAttack';
import { Facing, GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { RangeBracket } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateToHit } from '@/utils/gameplay/toHit';
import { buildWeaponAttackAttackerToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { getEligiblePhysicalAttacks } from '..';
import { advancePhase, hydrateGameSessionFromEvents } from '../../gameSession';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '../../gameSessionPhysical';
import { makeInfantryUnit } from '../../gameState/__tests__/initialization.combatState.fixtures';

/** Every die shows 6, so every attack hits. */
const sixes = () => ({
  dice: [6, 6] as const,
  total: 12,
  isSnakeEyes: false,
  isBoxcars: true,
});

const hex = { q: 0, r: 0 };

function platoonDetails(
  abilities: readonly string[],
  extra: Record<string, unknown> = {},
): Partial<IGameUnit> {
  return {
    unitType: UnitType.INFANTRY,
    infantryInit: { ...makeInfantryUnit(), ...extra },
    abilities,
    gunnery: 4,
    armorByLocation: { platoon: 0 },
    structureByLocation: { platoon: 28 },
  };
}

function battle(
  attacker: readonly string[],
  defender: Partial<IGameUnit> = platoonDetails([]),
): IGameSession {
  const session = buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: hex,
        facing: Facing.South,
        details: platoonDetails(attacker),
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: hex,
        facing: Facing.Northwest,
        details: defender,
      },
    ],
  });
  return advancePhase(session);
}

function attack(session: IGameSession, type: string): IGameSession {
  const context = {
    attackerTonnage: 0,
    pilotingSkill: 5,
    componentDamage: {
      engineHits: 0,
      gyroHits: 0,
      sensorHits: 0,
      lifeSupport: 0,
      cockpitHit: false,
      actuators: {},
      weaponsDestroyed: [],
      heatSinksDestroyed: 0,
      jumpJetsDestroyed: 0,
    },
  };
  const declared = declarePhysicalAttack(session, 'p1', 'e1', type, context);
  return resolveAllPhysicalAttacks(declared, new Map([['p1', context]]), sixes);
}

function troopers(session: IGameSession, id: string): number {
  const unit = session.currentState.units[id];
  return unit.combatState?.kind === 'platoon'
    ? unit.combatState.state.survivingTroopers
    : 0;
}

function resolved(session: IGameSession) {
  return session.events.findLast(
    (event) => event.type === GameEventType.PhysicalAttackResolved,
  )?.payload as { hit: boolean; toHitNumber: number; location?: string };
}

describe('toxin gas', () => {
  it('kills a quarter of the gassing troopers, not doubled in the open', () => {
    const before = battle(['gas_effuser_toxin']);
    const after = attack(before, 'toxin-gas');
    expect(resolved(after)).toMatchObject({ hit: true, toHitNumber: 4 });
    const lost = troopers(before, 'e1') - troopers(after, 'e1');
    expect(lost).toBe(Math.round(troopers(before, 'p1') * 0.25));
    const replayed = hydrateGameSessionFromEvents(after.id, after.events);
    expect(troopers(replayed!, 'e1')).toBe(troopers(after, 'e1'));
  });

  it.each([
    ['filtration implants', platoonDetails(['filtration_implants'])],
    ['sealed suits', platoonDetails([], { sealedSuits: true })],
  ])('does nothing against %s', (_, defender) => {
    const before = battle(['gas_effuser_toxin'], defender);
    const after = attack(before, 'toxin-gas');
    expect(resolved(after).hit).toBe(false);
    expect(troopers(after, 'e1')).toBe(troopers(before, 'e1'));
  });

  it('needs the effuser', () => {
    const before = battle(['gas_effuser_pheromone']);
    expect(resolved(attack(before, 'toxin-gas')).hit).toBe(false);
  });
});

describe('pheromone gas', () => {
  it('gives the target +1 to hit for the battle, once, and replays', () => {
    const before = battle(['gas_effuser_pheromone']);
    const after = attack(before, 'pheromone-gas');
    expect(resolved(after).hit).toBe(true);
    expect(troopers(after, 'e1')).toBe(troopers(before, 'e1'));

    const number = (session: IGameSession) =>
      calculateToHit(
        buildWeaponAttackAttackerToHitState(session.currentState.units.e1, 4),
        {
          movementType: before.currentState.units.p1.movementThisTurn,
          hexesMoved: 0,
          prone: false,
          immobile: false,
          partialCover: false,
        },
        RangeBracket.Short,
        1,
      ).finalToHit;
    expect(number(after)).toBe(number(before) + 1);
    const replayed = hydrateGameSessionFromEvents(after.id, after.events);
    expect(number(replayed!)).toBe(number(after));

    const { p1, e1 } = after.currentState.units;
    expect(
      getEligiblePhysicalAttacks(p1, e1, {
        attackerTonnage: 0,
        attackerPilotingSkill: 5,
      }),
    ).toMatchObject([
      {
        attackType: 'pheromone-gas',
        restrictionsFailed: ['TargetAlreadyImpaired'],
      },
      // A platoon's orders against a 'Mech stay listed, and refused.
      { attackType: 'leg-attack', restrictionsFailed: ['TargetNotMek'] },
      { attackType: 'swarm', restrictionsFailed: ['SquadCannotClimb'] },
    ]);
  });
});

describe('the computer', () => {
  it.each([
    ['gas_effuser_toxin', 'toxin-gas'],
    ['gas_effuser_pheromone', 'pheromone-gas'],
  ])('releases its %s in a simulated battle', (ability, attackType) => {
    const session = battle([ability]);
    const random = new SeededRandom(7);
    const events = [...session.events];
    const after = runPhysicalAttackPhase({
      state: session.currentState,
      botPlayer: new BotPlayer(random),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: session.id,
      random,
    });
    const declared = events.find(
      (event) => event.type === GameEventType.PhysicalAttackDeclared,
    );
    expect(declared?.payload).toMatchObject({ attackerId: 'p1', attackType });
    const target = after.units.e1.combatState;
    const hit = events.some(
      (event) =>
        event.type === GameEventType.PhysicalAttackResolved &&
        (event.payload as { hit: boolean }).hit,
    );
    if (target?.kind !== 'platoon') throw new Error('no platoon');
    // The same outcome in the simulator's state and in a replay of its events.
    const replayed = hydrateGameSessionFromEvents(session.id, events);
    expect(replayed.currentState.units.e1.combatState).toEqual(target);
    if (attackType === 'pheromone-gas')
      expect(target.state.pheromoneImpaired ?? false).toBe(hit);
    else expect(target.state.survivingTroopers < 28).toBe(hit);
  });
});

it('records the sealed suits of a catalog platoon', () => {
  const suits = (rel: string) =>
    adaptInfantryConstruction(catalogUnit(rel)).infantryInit.sealedSuits;
  expect(suits('infantry/beast-infantry-hipposaur-auto-rifle-srm.json')).toBe(
    true,
  );
  expect(
    suits('infantry/clan-foot-infantry-ad-hoc-point.json'),
  ).toBeUndefined();
});
