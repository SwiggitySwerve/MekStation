/** Minefields in a player's battle: catalog units moved as a player moves them. */
import type {
  IDamageAppliedPayload,
  IGameEvent,
  IRepresentedMinefieldState,
} from '@/types/gameplay';

import { applyMovementMinefieldEffects } from '@/simulation/runner/phases/movementMines';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { mineBlow } from '@/utils/gameplay/minefields/vehicleMineEvents';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const SCORPION = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';

const CONVENTIONAL: IRepresentedMinefieldState = {
  type: 'conventional',
  damagePerLeg: 6,
  source: 'scenario',
};

/**
 * A battle with a minefield one hex ahead of the attacker, stopped in the
 * Movement phase. Deployment is fixed, so a first battle tells where that is.
 */
function minedBattle(
  attacker: string | CatalogUnitFile,
  minefield: IRepresentedMinefieldState = CONVENTIONAL,
) {
  const at = (battle: ICatalogBattle) =>
    battle.session.getSession().currentState.units[battle.attacker.id].position;
  const scout = catalogBattle(attacker, 6);
  const mined = { q: at(scout).q, r: at(scout).r - 1 };
  const battle = catalogBattle(attacker, 6, undefined, [], {
    minefields: { [`${mined.q},${mined.r}`]: minefield },
  });
  const state = () => battle.session.getSession().currentState;
  while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
  const walkIn = (dice: readonly number[]) => {
    const from = battle.session.getSession().events.length;
    battle.load(dice);
    battle.session.applyMovement(
      battle.attacker.id,
      mined,
      state().units[battle.attacker.id].facing,
      MovementType.Walk,
    );
    return battle.session.getSession().events.slice(from);
  };
  return { battle, mined, state, walkIn };
}

/** The state a reload folds from the log must be the live one. */
function expectReplayMatches(battle: ICatalogBattle): void {
  const session = battle.session.getSession();
  const replayed = deriveState(session.id, session.events);
  expect(replayed.units).toEqual(session.currentState.units);
  expect(replayed.minefields).toEqual(session.currentState.minefields);
}

const TRACKED = 'vehicles/Demolisher Heavy Tank (Defensive)';
const HOVER = 'vehicles/Beagle Hover Scout';
const VTOL = 'vehicles/Aeron Strike VTOL';

describe('a minefield in a player battle', () => {
  it('rolls when a Mech walks in and damages both legs', () => {
    const { battle, state, walkIn } = minedBattle(LOCUST);
    const before = state().units[battle.attacker.id];

    const events = walkIn([6, 6]);

    const hits = events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload as { location: string; damage: number });
    expect(hits.map((hit) => hit.location)).toEqual(
      expect.arrayContaining(['left_leg', 'right_leg']),
    );
    const after = state().units[battle.attacker.id];
    expect(after.armor.left_leg).toBeLessThan(before.armor.left_leg);
    expect(after.armor.right_leg).toBeLessThan(before.armor.right_leg);
    expectReplayMatches(battle);
  });

  it('deals a random field’s strength in blows of five and shows the field', () => {
    const { battle, mined, state, walkIn } = minedBattle(LOCUST, {
      type: 'conventional',
      damagePerLeg: 0,
      density: 10,
      hidden: true,
      source: 'scenario',
    });
    const blows = walkIn([6, 6, 1, 6])
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload as { location: string; damage: number });
    expect(blows.map(({ location, damage }) => [location, damage])).toEqual([
      ['right_leg', 5],
      ['left_leg', 5],
    ]);
    const field = state().minefields?.[`${mined.q},${mined.r}`];
    expect(field).toMatchObject({ hidden: false, revealed: true });
    expectReplayMatches(battle);
  });

  // The kick table from the front (Minefield.java:73-74, QuadMek.java:570-578).
  it("strikes a quad's front legs", () => {
    const struck = (minefield: Partial<IRepresentedMinefieldState>) => {
      const { battle, walkIn } = minedBattle(SCORPION, {
        ...CONVENTIONAL,
        ...minefield,
      });
      const events = walkIn([6, 6, 1, 6]);
      expectReplayMatches(battle);
      return events
        .filter((event) => event.type === GameEventType.DamageApplied)
        .map((event) => (event.payload as { location: string }).location);
    };
    expect(struck({ damagePerLeg: 0, density: 10 })).toEqual([
      'left_arm',
      'right_arm',
    ]);
    // A field that strikes every leg strikes all four.
    expect(struck({})).toEqual([
      'left_leg',
      'right_leg',
      'left_arm',
      'right_arm',
    ]);
  });

  it('does nothing when the detonation roll misses', () => {
    const { battle, walkIn } = minedBattle(LOCUST);
    const events = walkIn([3, 3]);
    expect(
      events.filter((event) => event.type === GameEventType.DamageApplied),
    ).toEqual([]);
    expectReplayMatches(battle);
  });

  it('damages the structure of a leg without a piloting check', () => {
    const { battle, walkIn } = minedBattle(LOCUST, {
      ...CONVENTIONAL,
      damagePerLeg: 9,
    });
    const events = walkIn([6, 6, 1, 1, 1, 1]);
    const [hit] = events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload as IDamageAppliedPayload);
    expect(hit).toMatchObject({ location: 'left_leg', structureRemaining: 3 });
    expect(events.map((event) => event.type)).not.toContain(
      GameEventType.PSRTriggered,
    );
    expectReplayMatches(battle);
  });
});

describe('mines under units that are moved for them', () => {
  const damagedLegs = (
    events: readonly { type: GameEventType; payload: unknown }[],
    unitId: string,
  ) =>
    events
      .filter((event) => event.type === GameEventType.DamageApplied)
      .map((event) => event.payload as { unitId: string; location: string })
      .filter((hit) => hit.unitId === unitId && hit.location.endsWith('_leg'))
      .map((hit) => hit.location);

  it('goes off under a Mech pushed into the hex', () => {
    const scout = catalogBattle(ATLAS, 1, LOCUST);
    const at = scout.session.getSession().currentState.units.target.position;
    const behind = `${at.q},${at.r - 1}`;
    const battle = catalogBattle(ATLAS, 1, LOCUST, [], {
      minefields: { [behind]: CONVENTIONAL },
    });
    const { session } = battle;
    while (session.getSession().currentState.phase !== GamePhase.PhysicalAttack)
      session.advancePhase();
    const from = session.getSession().events.length;
    session.completePhysicalAttack('target');
    session.applyPhysicalAttack('attacker', 'target', 'push');
    // Each physical die takes two draws; keep them high to the end.
    battle.load(Array<number>(20).fill(6));
    session.advancePhase();

    const events = session.getSession().events.slice(from);
    expect(damagedLegs(events, 'target')).toEqual(['left_leg', 'right_leg']);
    expectReplayMatches(battle);
  });

  it('goes off under a unit the computer moves', () => {
    const everywhere: Record<string, IRepresentedMinefieldState> = {};
    for (let q = -20; q <= 20; q++)
      for (let r = -20; r <= 20; r++) everywhere[`${q},${r}`] = CONVENTIONAL;
    // The setup dice are 3s, which set nothing off on the way in.
    const battle = catalogBattle(LOCUST, 6, LOCUST, [], {
      minefields: everywhere,
    });
    const { session } = battle;
    while (session.getSession().currentState.phase !== GamePhase.Movement)
      session.advancePhase();
    const from = session.getSession().events.length;
    battle.load(Array<number>(40).fill(6));
    session.runAITurn(GameSide.Opponent, 'target');

    const events = session.getSession().events.slice(from);
    expect(damagedLegs(events, 'target')).toContain('left_leg');
    expectReplayMatches(battle);
  });

  it('leaves inferno heat on the unit, in the log as in the battle', () => {
    const { battle, state, walkIn } = minedBattle(LOCUST, {
      type: 'inferno',
      damagePerLeg: 0,
      density: 10,
    });
    walkIn([6, 6]);
    expect(state().units[battle.attacker.id].pendingExternalHeat).toBe(10);
    expect(state().units[battle.attacker.id].infernoBurning).toBe(true);
    expectReplayMatches(battle);
  });

  it('records the loss of a unit the mine destroys', () => {
    const { battle, state, walkIn } = minedBattle(LOCUST, {
      ...CONVENTIONAL,
      damagePerLeg: 60,
    });
    walkIn(Array<number>(40).fill(6));
    expect(state().units[battle.attacker.id].destroyed).toBe(true);
    expectReplayMatches(battle);
  });

  it('leaves the wreck in the mined hex, not where it was going', () => {
    const { battle, mined, state } = minedBattle(LOCUST, {
      ...CONVENTIONAL,
      damagePerLeg: 60,
    });
    const id = battle.attacker.id;
    battle.load(Array<number>(40).fill(6));
    battle.session.applyMovement(
      id,
      { q: mined.q, r: mined.r - 3 },
      state().units[id].facing,
      MovementType.Walk,
    );

    expect(state().units[id]).toMatchObject({
      destroyed: true,
      position: mined,
      hexesMovedThisTurn: 1,
    });
    expectReplayMatches(battle);
  });
});

describe('vehicles in a minefield', () => {
  const of = (events: readonly IGameEvent[], type: GameEventType) =>
    events.filter((event) => event.type === type);

  it('hurts a tracked tank and shakes its drive', () => {
    const { battle, walkIn } = minedBattle(TRACKED);
    const events = walkIn([6, 3]);
    // 6 points: a blow of 5 and a blow of 1.
    expect(
      of(events, GameEventType.DamageApplied).map(
        (event) => (event.payload as { damage: number }).damage,
      ),
    ).toEqual([5, 1]);
    expect(of(events, GameEventType.MotiveDamaged).length).toBeGreaterThan(0);
    expectReplayMatches(battle);
  });

  it.each([
    [[6, 5], 0],
    [[6, 6], 1],
  ])('needs 12 under a hovercraft: %j', (dice, blasts) => {
    const { battle, walkIn } = minedBattle(HOVER);
    const events = walkIn(dice);
    expect(of(events, GameEventType.DamageApplied).length > 0).toBe(
      blasts === 1,
    );
    expectReplayMatches(battle);
  });

  it('is not set off by a flying VTOL', () => {
    const { battle, walkIn } = minedBattle(VTOL);
    const events = walkIn([6, 6]);
    expect(of(events, GameEventType.MovementDeclared)).toHaveLength(1);
    expect(of(events, GameEventType.DamageApplied)).toEqual([]);
    expectReplayMatches(battle);
  });

  // A mine's hit has no damage type (TWGameManager.java:8155-8163).
  it('costs reflective armor no more than the mine does', () => {
    const tank = readCatalogUnit(TRACKED);
    const { battle, walkIn, state } = minedBattle({
      ...tank,
      armor: { ...(tank.armor as object), type: 'REFLECTIVE' },
    } as unknown as CatalogUnitFile);
    const total = () => {
      const unit = state().units[battle.attacker.id];
      return unit.combatState?.kind === 'vehicle'
        ? Object.values(unit.combatState.state.armor).reduce(
            (sum, points) => sum + points,
            0,
          )
        : 0;
    };
    const before = total();
    walkIn([6, 3]);
    expect(before - total()).toBe(6);
  });

  // Only a punch or a fall spares a rotor the division (TWDamageManager.java).
  it('does a tenth to a rotor it strikes', () => {
    const { battle, state } = minedBattle(VTOL);
    const unit = state().units[battle.attacker.id];
    const events = mineBlow(
      {
        gameId: battle.session.getSession().id,
        turn: 1,
        phase: GamePhase.Movement,
        history: battle.session.getSession().events,
        unit,
        // Two sixes on the front table strike the rotor.
        d6Roller: () => 6,
      },
      5,
    );
    const hit = of(events, GameEventType.DamageApplied)[0]!
      .payload as IDamageAppliedPayload;
    const rotor =
      unit.combatState?.kind === 'vehicle'
        ? (unit.combatState.state.armor as Readonly<Record<string, number>>)[
            'Rotor'
          ]!
        : 0;
    expect(hit.location).toBe('Rotor');
    expect(rotor - hit.armorRemaining).toBe(1);
  });

  it('is the same mine in the simulator', () => {
    const { battle, mined, state } = minedBattle(TRACKED);
    const events: IGameEvent[] = [];
    const dice = [6, 6];
    const after = applyMovementMinefieldEffects({
      currentState: state(),
      events,
      gameId: battle.session.getSession().id,
      grid: battle.session.getGrid(),
      unitId: battle.attacker.id,
      steps: [
        {
          kind: 'forward',
          index: 0,
          from: state().units[battle.attacker.id].position,
          to: mined,
        },
      ],
      // The mine goes off on 6 + 6; every later die is a 3.
      d6Roller: () => dice.shift() ?? 3,
    });
    expect(of(events, GameEventType.MotiveDamaged).length).toBeGreaterThan(0);
    expect(after.units[battle.attacker.id].armor).not.toEqual(
      state().units[battle.attacker.id].armor,
    );
  });
});
