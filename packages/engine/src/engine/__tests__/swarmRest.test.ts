/**
 * The rest of the swarm rules (MegaMek 48fcb2f64): riders of a flyer that dies
 * in the air, what a platoon's beast, implants and weapons change, which beasts
 * bar which attack, and what the computer does with a swarm.
 */
import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import recorded from '@/lib/events/replay/__fixtures__/swarmedHostFled.recorded.json';
import { COMBAT_MISSION_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatMissionBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { swarmDamage } from '@/utils/gameplay/battlearmor/swarmDamage';
import { resolveSwarmDamage } from '@/utils/gameplay/battlearmor/swarmSession';
import { createVTOLCrashCheckEvent } from '@/utils/gameplay/gameEvents';
import { createSwarmAttachedEvent } from '@/utils/gameplay/gameEvents/battleArmorSwarm';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { resolveAllAttacks } from '@/utils/gameplay/gameSessionAttackResolution';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexNeighbors } from '@/utils/gameplay/hexMath';
import { exitProgress } from '@/utils/gameplay/objectives/battleMission';
import {
  platoonMayAttackLegs,
  platoonMaySwarm,
} from '@/utils/gameplay/physicalAttacks/antiMek';
import { swarmFacts } from '@/utils/gameplay/physicalAttacks/swarmAttack';

import { chooseAIShakeOffOrder } from '../aiShakeOffSwarm';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  adapted,
  catalogBattle,
  pilot,
  place,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { recordEvent } from './recordEvent';
import { attach } from './swarmBattle.test-helpers';

const ELEMENTAL = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';
const DONKEY = 'infantry/beast-infantry-donkey-needler';
const TANK = 'vehicles/Manticore Heavy Tank';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const SKULKER = 'vehicles/Skulker Wheeled Scout Tank (C3M)';

/** A VTOL any swarm hit destroys. */
const thinVtol = (): CatalogUnitFile =>
  ({
    ...readCatalogUnit('vehicles/Aeron Strike VTOL'),
    // Two points of structure at each place, so the hit itself destroys it.
    tonnage: 20,
    armor: {
      type: 'STANDARD',
      byLocation: { FRONT: 0, RIGHT: 0, LEFT: 0, REAR: 0, ROTOR: 0 },
    },
  }) as unknown as CatalogUnitFile;

/** A squad with no jump jets. */
const WALKERS = 'battlearmor/Angerona Scout Suit (Sqd5)';

const session = (battle: ICatalogBattle): IGameSession =>
  battle.session.getSession();
const units = (battle: ICatalogBattle) => session(battle).currentState.units;

/** The log with the flyer `altitude` levels over its hex. */
function lifted(log: IGameSession, altitude: number): IGameSession {
  return appendEvent(
    log,
    createVTOLCrashCheckEvent(
      {
        gameId: log.id,
        sequence: log.events.length,
        turn: log.currentState.turn,
        phase: log.currentState.phase,
      },
      {
        unitId: 'target',
        altitude: 0,
        altitudeAfter: altitude,
        fallDamage: 0,
        result: 'dropped',
      },
    ),
  );
}

const dismounts = (log: IGameSession) =>
  log.events
    .filter(({ type }) => type === GameEventType.SwarmDismounted)
    .map(({ payload }) => payload);

/** The swarm's own damage destroys the VTOL `altitude` levels up. */
function shotDown(
  squad: string | CatalogUnitFile,
  altitude: number,
  setting: ICatalogBattleSetting = { attackerPilot: { piloting: 0 } },
) {
  const battle = attach(catalogBattle(squad, 0, thinVtol(), [], setting));
  const before = lifted(session(battle), altitude);
  const after = resolveSwarmDamage(before, () => 3);
  expect(after.currentState.units.target.destroyed).toBe(true);
  return { before, after };
}

// TWGameManager.java:24055-24075, SwarmShakeOffHandler.java.
describe('a swarmed flyer destroyed in the air', () => {
  it('drops a platoon for 3D6', () => {
    const { before, after } = shotDown(PLATOON, 4);
    expect(dismounts(after)).toMatchObject([
      { cause: 'target_destroyed', dismountDamage: 9 },
    ]);
    expect(after.currentState.units.attacker.structure.platoon).toBeLessThan(
      before.currentState.units.attacker.structure.platoon ?? 0,
    );
  });

  it('drops each trooper who cannot fly the height of the flyer', () => {
    const { after } = shotDown(WALKERS, 4);
    expect(dismounts(after)).toMatchObject([
      { cause: 'target_destroyed', dismountDamage: 4 },
    ]);
    expect(
      after.events.filter(({ type }) => type === GameEventType.DamageApplied)
        .length,
    ).toBeGreaterThanOrEqual(5);
  });

  it('leaves a jumping squad unhurt', () => {
    const { before, after } = shotDown(ELEMENTAL, 4);
    expect(dismounts(after)).toMatchObject([
      { cause: 'target_destroyed', dismountDamage: 0 },
    ]);
    expect(after.currentState.units.attacker.armor).toEqual(
      before.currentState.units.attacker.armor,
    );
  });

  it('leaves a platoon with powered flight unhurt', () => {
    const { after } = shotDown(PLATOON, 4, {
      attackerPilot: { piloting: 0, abilities: ['pl_flight'] },
    });
    expect(dismounts(after)).toMatchObject([
      { cause: 'target_destroyed', dismountDamage: 0 },
    ]);
  });

  it('records nothing when it dies on the ground', () => {
    const { after } = shotDown(WALKERS, 0);
    expect(dismounts(after)).toEqual([]);
  });

  it('hurts the riders when weapons fire brings it down', () => {
    const battle = attach(
      catalogBattle(WALKERS, 0, thinVtol(), [], {
        attackerPilot: { piloting: 0 },
        friend: ATLAS,
      }),
    );
    battle.nextWeaponPhase();
    const { weapons } = adapted(ATLAS, GameSide.Player, 'friend');
    battle.session.applyAttack(
      'friend',
      'target',
      weapons.filter(({ name }) => name.includes('LRM')).map(({ id }) => id),
    );
    const fired = resolveAllAttacks(lifted(session(battle), 3), () => ({
      dice: [4, 4],
      total: 8,
      isSnakeEyes: false,
      isBoxcars: false,
    }));
    expect(fired.currentState.units.target.destroyed).toBe(true);
    expect(dismounts(fired)).toMatchObject([
      { cause: 'target_destroyed', dismountDamage: 3 },
    ]);
  });

  it('records it once when the resolvers run again', () => {
    const { after } = shotDown(PLATOON, 2);
    expect(dismounts(resolveSwarmDamage(after, () => 3))).toHaveLength(1);
  });
});

/** A platoon's state as a battle adapts it from `file`. */
function platoonOf(file: CatalogUnitFile) {
  const battle = catalogBattle(file, 0);
  const { attacker, target } = units(battle);
  if (attacker.combatState?.kind !== 'platoon') throw new Error('No platoon');
  return {
    battle,
    attacker,
    target,
    state: attacker.combatState.state,
  };
}

const withFacts = (file: string, facts: object): CatalogUnitFile =>
  ({ ...readCatalogUnit(file), ...facts }) as CatalogUnitFile;

// InfantryWeaponHandler.java:123-275: the swarm is the platoon's own fire.
describe("a platoon's swarm damage", () => {
  const men = ({ state }: ReturnType<typeof platoonOf>) =>
    state.survivingTroopers;

  it('adds TSM implants to each trooper', () => {
    const plain = platoonOf(readCatalogUnit(PLATOON));
    const implanted = platoonOf(
      withFacts(PLATOON, { augmentations: ['tsm_implant'] }),
    );
    const { damagePerTrooper = 0 } = plain.state;
    expect(swarmDamage(plain.attacker)).toBe(
      Math.round(damagePerTrooper * men(plain)),
    );
    expect(swarmDamage(implanted.attacker)).toBe(
      Math.round((damagePerTrooper + 0.14) * men(implanted)),
    );
  });

  it('adds enhanced prosthetic weapons with their ability', () => {
    const armed = platoonOf(
      withFacts(PLATOON, {
        augmentations: ['pl_enhanced'],
        prostheticEnhancements: { prostheticEnhancement1: 'LASER' },
        prostheticEnhancementCounts: { prostheticEnhancement1: 2 },
      }),
    );
    const plain = platoonOf(readCatalogUnit(PLATOON));
    expect(swarmDamage(armed.attacker)).toBeGreaterThan(
      swarmDamage(plain.attacker),
    );
  });

  it("adds the beast's own damage once", () => {
    const branth = platoonOf(
      readCatalogUnit('infantry/beast-infantry-branth-auto-rifle'),
    );
    const { damagePerTrooper = 0 } = branth.state;
    expect(swarmDamage(branth.attacker)).toBe(
      Math.round(damagePerTrooper * men(branth)) + 1,
    );
  });

  it('is nothing with a weapon that cannot pierce armor', () => {
    const donkey = platoonOf(readCatalogUnit(DONKEY));
    expect(donkey.state.damagePerTrooper).toBeGreaterThan(0);
    expect(swarmDamage(donkey.attacker)).toBe(0);
  });

  // Compute.java:5951-5968, ConvInfantry.java:2334-2351.
  it('hits 2 better on a leg or as a swarm with grapplers', () => {
    const toHit = (facts: object, attack: 'swarm' | 'leg-attack') => {
      const { battle } = platoonOf(withFacts(PLATOON, facts));
      battle.session.applyPhysicalAttack('attacker', 'target', attack);
      const declared = session(battle).events.find(
        ({ type }) => type === GameEventType.PhysicalAttackDeclared,
      );
      return (declared?.payload as { toHitNumber: number }).toHitNumber;
    };
    const grapplers = {
      augmentations: ['pl_enhanced'],
      prostheticEnhancements: {
        prostheticEnhancement1: 'GRAPPLER',
        prostheticEnhancement2: 'CLIMBING_CLAWS',
      },
      prostheticEnhancementCounts: {
        prostheticEnhancement1: 1,
        prostheticEnhancement2: 1,
      },
    };
    for (const attack of ['swarm', 'leg-attack'] as const) {
      expect(toHit(grapplers, attack)).toBe(toHit({}, attack) - 2);
    }
  });
});

// InfantryMount.java:49-53, TestInfantry.java:676-692.
describe('beast mounts and anti-Mek attacks', () => {
  const platoon = { motion: 'BEAST', encumberingArmor: false, fieldGuns: 0 };

  it('lets a very large beast attack legs but not swarm', () => {
    const elephant = { ...platoon, beastMount: 'Beast:Elephant' };
    expect(platoonMayAttackLegs(elephant)).toBe(true);
    expect(platoonMaySwarm(elephant)).toBe(false);
    const horse = { ...platoon, beastMount: 'Beast:Horse' };
    expect(platoonMayAttackLegs(horse)).toBe(true);
    expect(platoonMaySwarm(horse)).toBe(true);
    const hipposaur = { ...platoon, beastMount: 'Beast:Hipposaur' };
    expect(platoonMayAttackLegs(hipposaur)).toBe(false);
    expect(platoonMaySwarm(hipposaur)).toBe(false);
  });

  it('carries the difference into the battle', () => {
    const { attacker, target, state, battle } = platoonOf(
      withFacts('infantry/beast-infantry-elephant-needler-srm', {
        platoon: { squadSize: 2, squadCount: 10, totalTroopers: 20 },
      }),
    );
    expect(state.cannotLegAttack).toBeUndefined();
    expect(swarmFacts(attacker, target)?.cannotClimb).toBe(true);
    battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
    expect(
      session(battle).events.some(
        ({ type }) => type === GameEventType.PhysicalAttackDeclared,
      ),
    ).toBe(true);
  });
});

function computerDeclares(battle: ICatalogBattle) {
  const from = session(battle).events.length;
  battle.session.runAITurn(GameSide.Player);
  return session(battle)
    .events.slice(from)
    .filter(({ type }) => type === GameEventType.PhysicalAttackDeclared)
    .map(({ payload }) => payload);
}

// Princess.java:1844-1850 and 1884, 2019-2034.
describe('a computer squad that is swarming', () => {
  const letGo = [{ targetId: 'target', attackType: 'stop-swarm' }];

  it('holds on while it does damage', () => {
    const battle = attach(
      catalogBattle(PLATOON, 0, undefined, [], {
        attackerPilot: { piloting: 0 },
      }),
    );
    battle.nextWeaponPhase();
    expect(computerDeclares(battle)).toEqual([]);
  });

  it('lets go when it does none', () => {
    const battle = attach(
      catalogBattle(DONKEY, 0, undefined, [], {
        attackerPilot: { piloting: 0 },
      }),
    );
    battle.nextWeaponPhase();
    expect(computerDeclares(battle)).toMatchObject(letGo);
  });

  it('lets go when it is withdrawing', () => {
    const battle = attach(catalogBattle(ELEMENTAL, 0));
    battle.nextWeaponPhase();
    battle.session.declareWithdrawal('attacker', 'south');
    expect(computerDeclares(battle)).toMatchObject(letGo);
  });
});

/** A battle in the movement phase after `squad` attached to the tank. */
function driving(squad: string): ICatalogBattle {
  const battle = attach(
    catalogBattle(squad, 0, TANK, [], { attackerPilot: { piloting: 0 } }),
  );
  for (let step = 0; step < 10; step += 1) {
    battle.session.advancePhase();
    if (session(battle).currentState.phase === GamePhase.Movement) break;
  }
  return battle;
}

describe("a computer driver's shake-off", () => {
  const capability = { walkMP: 4, runMP: 6, jumpMP: 0 };

  /** The order for a drive of one hex, a turn and one more hex. */
  function order(squad: string, paved: boolean) {
    const battle = driving(squad);
    const unit = units(battle).target;
    const plain = createMinimalGrid(20);
    const grid = paved
      ? {
          ...plain,
          hexes: new Map(
            Array.from(plain.hexes, ([key, hex]) => [
              key,
              { ...hex, terrain: TerrainType.Pavement },
            ]),
          ),
        }
      : plain;
    const turned = (unit.facing + 1) % 6;
    const to = hexNeighbors(hexNeighbors(unit.position)[unit.facing]!)[turned]!;
    const moveEvent = {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: 'target',
        from: unit.position,
        to,
        facing: turned,
        movementType: MovementType.Run,
        mpUsed: 3,
        heatGenerated: 0,
      },
    } as unknown as IMovementEvent;
    const result = chooseAIShakeOffOrder(
      {
        session: session(battle),
        grid,
        unitId: 'target',
        unit,
        capability,
      },
      moveEvent,
    );
    return { result, to, at: unit.position };
  }

  it('drives on while it shakes when the drive risks nothing', () => {
    const { result, to } = order(ELEMENTAL, false);
    expect(result?.to).toEqual(to);
  });

  it('stays in its hex when the drive would owe a skid roll', () => {
    const { result, at } = order(ELEMENTAL, true);
    expect(result?.to).toEqual(at);
  });

  it('is not ordered against riders who do no damage', () => {
    expect(order(DONKEY, false).result).toBeNull();
  });
});

// TWGameManager.java:6411-6430.
describe('a swarmed unit that leaves the map', () => {
  it('takes the squad with it, so neither is left on the field', () => {
    const battle = attach(catalogBattle(ELEMENTAL, 0));
    place(battle.session, {
      attacker: { q: 0, r: -20 },
      target: { q: 0, r: -20 },
    });
    battle.session.declareWithdrawal('target', 'north');
    battle.session.advancePhase();

    expect(
      session(battle)
        .events.filter(({ type }) => type === GameEventType.UnitRetreated)
        .map(({ actorId }) => actorId),
    ).toEqual(['attacker', 'target']);
    expect(units(battle).attacker).toMatchObject({
      hasRetreated: true,
      capturedBy: 'target',
    });
    expect(units(battle).target.capturedBy).toBeUndefined();
    expect(units(battle).target.swarmedByUnitId).toBeUndefined();
    // Nothing is left on either side.
    expect(session(battle).currentState.result).toMatchObject({
      winner: 'draw',
    });
    const { unitDeltas } = deriveCombatOutcome(session(battle));
    expect(
      unitDeltas.map(({ unitId, exitReason, destroyed }) => [
        unitId,
        exitReason,
        destroyed,
      ]),
    ).toEqual([
      ['attacker', 'captured', false],
      ['target', 'retreated', false],
    ]);
  });

  // Pushed off, not fled: REMOVE_PUSHED (TWGameManager.java:4765-4775).
  it('captures nobody when a skid carries the unit off the map', () => {
    const bare = createHexGrid({ radius: 6 });
    const paved = {
      config: bare.config,
      hexes: new Map(
        Array.from(bare.hexes, ([key, hex]) => [
          key,
          { ...hex, terrain: TerrainType.Pavement },
        ]),
      ),
    };
    // A vehicle: a 'Mech falls first and throws the squad off.
    const battle = new InteractiveSession(
      6,
      30,
      new SeededRandom(7),
      paved,
      [adapted(SKULKER, GameSide.Player, 'host')],
      [
        adapted(ELEMENTAL, GameSide.Opponent, 'squad'),
        adapted(ATLAS, GameSide.Opponent, 'other'),
      ],
      [
        { ...pilot('host', GameSide.Player), piloting: 13 },
        pilot('squad', GameSide.Opponent),
        pilot('other', GameSide.Opponent),
      ],
      {},
      () => 4,
      [],
      ['elimination'],
      7,
      undefined,
      undefined,
      { sequencedTurns: false },
    );
    place(battle, {
      host: { q: 0, r: -2 },
      squad: { q: 0, r: -2 },
      other: { q: 0, r: 4 },
    });
    battle.advancePhase();
    recordEvent(battle, ({ id, currentState }, sequence) =>
      createSwarmAttachedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'squad',
        targetUnitId: 'host',
        rollTotal: 9,
        targetNumber: 5,
      }),
    );
    const to = { q: 1, r: -6 };
    const path = [-2, -3, -4, -5, -6].map((r) => ({ q: 0, r }));
    battle.applyMovement('host', to, Facing.Southeast, MovementType.Run, [
      ...path,
      to,
    ]);

    const after = battle.getState().units;
    expect(after.host).toMatchObject({ hasRetreated: true });
    expect(after.squad).toMatchObject({ hasRetreated: true });
    expect(after.squad.capturedBy).toBeUndefined();
    expect(
      deriveCombatOutcome(battle.getSession()).unitDeltas.find(
        ({ unitId }) => unitId === 'squad',
      )?.exitReason,
    ).toBe('retreated');
  });

  // MegaMek gives the captured squad no way it fled (:6428-6432).
  it('does not count the squad as through the edge it was bound for', () => {
    const battle = attach(catalogBattle(ELEMENTAL, 0));
    place(battle.session, {
      attacker: { q: 0, r: -20 },
      target: { q: 0, r: -20 },
    });
    battle.session.declareWithdrawal('attacker', 'north');
    battle.session.declareWithdrawal('target', 'north');
    battle.session.advancePhase();
    expect(units(battle).attacker.retreatTargetEdge).toBe('north');

    const exit = {
      edge: 'north' as const,
      percent: 100,
      unitIds: ['attacker'],
    };
    expect(
      exitProgress({
        units: units(battle),
        mission: {
          kind: 'convoy',
          attacker: 'player',
          crippledAtStart: [],
          exit,
        },
      }),
    ).toEqual({ through: 0, possible: 0, needed: 1 });
  });

  // Written by the code before an exit could say it was a capture.
  it('replays a log recorded without capturedBy as it was', () => {
    const events = recorded.events as unknown as readonly IGameEvent[];
    const registry = new ReplaySchemaRegistry({
      events: COMBAT_MISSION_BASELINE_SCHEMA_PACK,
    });
    const exits = events.filter(
      ({ type }) => type === GameEventType.UnitRetreated,
    );
    expect(exits).toHaveLength(1);
    for (const { type, payload } of exits)
      expect(() => registry.upcast(type, 1, payload)).not.toThrow();
    const state = hydrateGameSessionFromEvents(
      events[0]!.gameId,
      events,
    ).currentState;
    expect(JSON.parse(JSON.stringify(state))).toEqual(recorded.currentState);
  });

  it('reads a capture through the strict schema, and nothing but a unit id', () => {
    const registry = new ReplaySchemaRegistry({
      events: COMBAT_MISSION_BASELINE_SCHEMA_PACK,
    });
    const exit = { unitId: 'squad', retreatEdge: 'north', turn: 3 };
    expect(() =>
      registry.upcast('unit_retreated', 1, { ...exit, capturedBy: 'host' }),
    ).not.toThrow();
    expect(() =>
      registry.upcast('unit_retreated', 1, { ...exit, capturedBy: 5 }),
    ).toThrow();
  });
});

// A concession is MekStation's own end of a battle: only its units leave.
describe('a side that concedes while another side swarms it', () => {
  it('leaves that squad on the field, freed from its host', () => {
    const battle = new InteractiveSession(
      8,
      0,
      new SeededRandom(7),
      createMinimalGrid(8),
      [adapted(ATLAS, GameSide.Player, 'host')],
      [
        adapted(ELEMENTAL, GameSide.Opponent, 'squad'),
        adapted(ATLAS, GameSide.Third, 'third'),
      ],
      [
        pilot('host', GameSide.Player),
        pilot('squad', GameSide.Opponent),
        pilot('third', GameSide.Third),
      ],
      {},
      () => 3,
      [],
      ['elimination'],
      7,
      undefined,
      undefined,
      { sequencedTurns: false },
    );
    battle.advancePhase();
    recordEvent(battle, ({ id, currentState }, sequence) =>
      createSwarmAttachedEvent({
        gameId: id,
        sequence,
        turn: currentState.turn,
        phase: currentState.phase,
        unitId: 'squad',
        targetUnitId: 'host',
        rollTotal: 9,
        targetNumber: 5,
      }),
    );
    battle.concede(GameSide.Player);

    const state = battle.getSession().currentState;
    expect(state.units.host.hasRetreated).toBe(true);
    expect(state.units.squad.hasRetreated ?? false).toBe(false);
    expect(state.units.squad.isSwarming ?? false).toBe(false);
    // The two sides left standing fight on.
    expect(state.status).toBe(GameStatus.Active);
  });
});
