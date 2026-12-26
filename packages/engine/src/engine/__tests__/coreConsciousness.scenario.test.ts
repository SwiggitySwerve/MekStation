/**
 * The Core house rule for a wounded pilot: one roll at the end of the phase
 * against all wounds (MegaMek 48fcb2f64 CoreRulesPilot.java:138-180).
 */
import type {
  IConsciousnessRolledPayload,
  IGameEvent,
  IGameSession,
  IPilotHitPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';
import { CORE_CONSCIOUSNESS } from '@/utils/gameplay/coreRules';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createCriticalHitResolvedEvent,
  createHeatGeneratedEvent,
} from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { appendPilotDamage } from '@/utils/gameplay/unitFall';

import { InteractiveSession } from '../InteractiveSession';
import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
  readCatalogUnit,
} from './catalogBattle';
import { recordEvent } from './recordEvent';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const TRIPOD = `battlemechs/6-dark-age/standard/'Battle Tripod' R-H3L-2X`;
const { Pilot, Gunner } = MECH_CREW_ROLES;

const battleOf = (
  on = true,
  setting: ICatalogBattleSetting = {},
  target = ATLAS,
) => catalogBattle(ATLAS, 3, target, on ? [CORE_CONSCIOUSNESS] : [], setting);

const game = ({ session }: ICatalogBattle) => session.getSession();
const targetOf = (battle: ICatalogBattle) =>
  game(battle).currentState.units.target;

/** A wound to the target's pilot now; every die of a roll it calls for is `face`. */
function hurt({ session }: ICatalogBattle, wounds = 1, face = 6): void {
  const context = Reflect.get(session, 'runtimeContext') as {
    setSession: (next: IGameSession) => void;
  };
  context.setSession(
    appendPilotDamage(
      {
        session: session.getSession(),
        unitId: 'target',
        d6Roller: () => face,
      } as unknown as Parameters<typeof appendPilotDamage>[0],
      wounds,
      'fall',
    ) as IGameSession,
  );
}

function reach(battle: ICatalogBattle, phase: GamePhase): void {
  while (game(battle).currentState.phase !== phase)
    battle.session.advancePhase();
}

const rollsIn = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.ConsciousnessRolled)
    .map(({ phase, payload }) => ({
      phase,
      ...(payload as IConsciousnessRolledPayload),
    }));
const rolls = (battle: ICatalogBattle) => rollsIn(game(battle).events);
const lastHit = (battle: ICatalogBattle) =>
  game(battle).events.findLast(({ type }) => type === GameEventType.PilotHit)!
    .payload as IPilotHitPayload;

it('rolls once for the two wounds of a phase, against both', () => {
  const battle = battleOf();
  hurt(battle);
  hurt(battle, 1, 1);
  expect(lastHit(battle)).toMatchObject({ consciousnessCheckRequired: false });
  expect(targetOf(battle).pilotConscious).toBe(true);

  battle.load([1, 3]);
  battle.session.advancePhase();
  expect(rolls(battle)).toEqual([
    {
      phase: GamePhase.WeaponAttack,
      unitId: 'target',
      targetNumber: 5,
      roll: 4,
      awake: false,
    },
  ]);
  expect(targetOf(battle).pilotConscious).toBe(false);
  expect(deriveState('replay', game(battle).events).units.target).toMatchObject(
    { pilotConscious: false, pilotWounds: 2 },
  );

  // Knocked out this turn, the pilot does not try to wake up in it.
  battle.nextWeaponPhase();
  expect(
    game(battle).events.filter(
      ({ type }) => type === GameEventType.PilotWakeUpRolled,
    ),
  ).toEqual([]);
  expect(rolls(battle)).toHaveLength(1);
});

it('rolls at once for each wound without the rule', () => {
  const battle = battleOf(false);
  expect(targetOf(battle)).not.toHaveProperty('coreConsciousness');
  hurt(battle, 2);
  expect(lastHit(battle)).toMatchObject({
    consciousnessCheckRequired: true,
    consciousnessCheckPassed: true,
  });
  battle.nextWeaponPhase();
  expect(rolls(battle)).toEqual([]);
});

it('rolls at once in the movement phase, one roll for all wounds', () => {
  const battle = battleOf();
  reach(battle, GamePhase.End);
  reach(battle, GamePhase.Movement);
  // An 8 stays awake against the 7 of a third wound.
  hurt(battle, 3, 4);
  expect(lastHit(battle)).toMatchObject({
    consciousnessCheckRequired: true,
    consciousnessCheckPassed: true,
  });
  battle.session.advancePhase();
  expect(rolls(battle)).toEqual([]);
});

it('pays for heat and suffocation with one roll at the end of the End phase', () => {
  const battle = battleOf(true, {
    conditions: createEnvironmentalConditions({ atmosphere: 'vacuum' }),
  });
  reach(battle, GamePhase.Heat);
  recordEvent(battle.session, ({ id, currentState }, sequence) =>
    createCriticalHitResolvedEvent(
      id,
      sequence,
      currentState.turn,
      currentState.phase,
      'target',
      'head',
      0,
      'life_support',
      'Life Support',
      'life support hit',
      true,
    ),
  );
  recordEvent(battle.session, ({ id, currentState }, sequence) =>
    createHeatGeneratedEvent(
      id,
      sequence,
      currentState.turn,
      currentState.phase,
      'target',
      38,
      'external',
      38,
    ),
  );
  battle.session.advancePhase();
  expect(game(battle).currentState.phase).toBe(GamePhase.End);
  expect(lastHit(battle)).toMatchObject({
    source: 'heat',
    totalWounds: 1,
    consciousnessCheckRequired: false,
  });
  expect(rolls(battle)).toEqual([]);

  battle.session.advancePhase();
  expect(lastHit(battle)).toMatchObject({
    source: 'suffocation',
    totalWounds: 2,
    consciousnessCheckRequired: false,
  });
  expect(rolls(battle)).toMatchObject([
    { phase: GamePhase.End, targetNumber: 5, awake: true },
  ]);
});

it('asks nothing of a pilot who died or left before the phase ends', () => {
  const dead = battleOf();
  hurt(dead);
  hurt(dead, 5);
  dead.session.advancePhase();
  expect(targetOf(dead).destroyed).toBe(true);
  expect(rolls(dead)).toEqual([]);

  const gone = battleOf();
  hurt(gone);
  gone.session.ejectUnit('target');
  expect(targetOf(gone).hasEjected).toBe(true);
  gone.session.advancePhase();
  expect(rolls(gone)).toEqual([]);
});

it('still asks for the roll after a rewind to before it, once', () => {
  const battle = battleOf();
  hurt(battle);
  const wounded = game(battle).events.length;
  battle.session.advancePhase();
  expect(rolls(battle)).toHaveLength(1);
  const { id, events } = game(battle);
  const paid =
    events.findIndex(({ type }) => type === GameEventType.ConsciousnessRolled) +
    1;

  /** The battle as rewound to its first `count` events, played one phase on. */
  const from = (count: number) => {
    const saved = JSON.parse(
      JSON.stringify(events.slice(0, count)),
    ) as IGameEvent[];
    const session = InteractiveSession.fromHydratedSession(
      hydrateGameSessionFromEvents(id, saved),
      { random: new SeededRandom(7), d6Roller: () => 1 },
    );
    session.advancePhase();
    return rollsIn(session.getSession().events);
  };
  expect(from(wounded)).toMatchObject([{ targetNumber: 3, awake: false }]);
  // After the roll it is not asked for again.
  expect(from(paid)).toMatchObject([{ awake: true }]);
});

it('has each of a crew who is awake roll, by their own', () => {
  const battle = battleOf(true, {}, TRIPOD);
  hurt(battle);
  battle.load([3, 3, 1, 1]);
  battle.session.advancePhase();
  expect(rolls(battle)).toMatchObject([
    { crewRole: Pilot, roll: 6, awake: true },
    { crewRole: Gunner, roll: 2, awake: false },
  ]);
  expect(targetOf(battle)).toMatchObject({
    crewSeats: ['active', 'unconscious'],
    pilotConscious: true,
  });
});

it('asks nothing for a wound taken while out, also of one who then wakes', () => {
  const battle = battleOf();
  hurt(battle);
  battle.load([1, 1]);
  battle.nextWeaponPhase();
  reach(battle, GamePhase.End);
  hurt(battle);
  battle.load([6, 6]);
  battle.session.advancePhase();
  expect(targetOf(battle).pilotConscious).toBe(true);
  expect(rolls(battle)).toHaveLength(1);
});

it('lets a point of Edge replace the failed roll', () => {
  const battle = battleOf(true, {
    targetPilot: {
      abilities: ['edge_when_ko'],
      edgePointsRemaining: 1,
    } as never,
  });
  hurt(battle);
  battle.load([1, 1, 4, 4]);
  battle.session.advancePhase();
  expect(rolls(battle)).toMatchObject([
    { edgeSupersededRoll: 2, roll: 8, awake: true, edgePointsRemaining: 0 },
  ]);
  expect(targetOf(battle)).toMatchObject({
    pilotConscious: true,
    edgePointsRemaining: 0,
  });
});

it('is played by the simulator too', () => {
  const events = [1, 2, 3].flatMap((seed) => {
    const units = new Map(
      (
        [
          ['player-1', GameSide.Player, 3],
          ['opponent-1', GameSide.Opponent, 0],
        ] as const
      ).map(([id, side, r]) => [
        id,
        {
          runnerUnitId: id,
          side,
          position: { q: 0, r },
          fullUnit: readCatalogUnit(ATLAS),
          gunnery: 2,
          piloting: 6,
        },
      ]),
    );
    return new SimulationRunner(
      seed,
      undefined,
      undefined,
      undefined,
      undefined,
      units,
    ).run({
      seed,
      turnLimit: 20,
      unitCount: { player: 1, opponent: 1 },
      mapRadius: 6,
      optionalRules: [CORE_CONSCIOUSNESS],
    }).events;
  });
  const hits = events.filter(({ type }) => type === GameEventType.PilotHit);
  expect(hits.length).toBeGreaterThan(0);
  // Only a wound of the movement phase is rolled for at once.
  expect(
    hits.filter(
      ({ phase, payload }) =>
        phase !== GamePhase.Movement &&
        (payload as IPilotHitPayload).consciousnessCheckRequired,
    ),
  ).toEqual([]);
  expect(rollsIn(events).length).toBeGreaterThan(0);
});
