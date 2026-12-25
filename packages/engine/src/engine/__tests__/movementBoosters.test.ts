/**
 * MASC and Supercharger in a player's battle: the extra MP, the check before
 * the move and the damage of a failure (MegaMek 48fcb2f64
 * MovePathHandler.java:2456-2470, 1868-1900; TWGameManager.java:6568-6678).
 */
import type {
  Facing,
  ICriticalHitResolvedPayload,
  IGameUnit,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { forecastAcceptedMove } from '@/utils/gameplay/movement/acceptedMoveForecast';
import { forecastPsrTargetNumber } from '@/utils/gameplay/movement/movementCheckForecast';
import { TACOPS_SPRINT } from '@/utils/gameplay/movement/movementRuleIds';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

import { catalogTurnUnit } from '../adapters/__tests__/catalogTurnUnit.test-support';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';

const MECHS = 'battlemechs/';
/** Walk 8, MASC. */
const MERCURY = `${MECHS}2-star-league/advanced/Mercury MCY-99.json`;
/** MASC, and Endo Steel in the last two slots of each leg. */
const HERMES = `${MECHS}2-star-league/advanced/Hermes HER-1Sb.json`;
/** Walk 5, Supercharger. */
const HACHIWARA = `${MECHS}4-clan-invasion/standard/Hachiwara HCA-3T.json`;
/** Walk 5, both. */
const EXTERMINATOR = `${MECHS}2-star-league/standard/Exterminator EXT-4DX.json`;
/** Quad, walk 8, MASC. */
const SNOW_FOX = `${MECHS}3-succession-wars/advanced/Snow Fox 2.json`;
const MARAUDER = `${MECHS}3-succession-wars/standard/Marauder MAD-3R.json`;

const GRID = createMinimalGrid(17);
const MASC = PSRTrigger.MASCFailure;
const SUPERCHARGER = PSRTrigger.SuperchargerFailure;

/** A battle in the Movement phase; `dice` are the next dice, then 4s. */
function battle(
  rel: string,
  dice: number[],
  pilot: Partial<Pick<IGameUnit, 'abilities' | 'edgePointsRemaining'>> = {},
  optionalRules: string[] = [],
  grid = GRID,
) {
  const player = { ...catalogTurnUnit(rel), id: 'p' };
  const opponent = {
    ...catalogTurnUnit(MARAUDER, GameSide.Opponent),
    id: 'o',
    position: { q: 0, r: 17 },
  };
  let queue: number[] = [];
  const session = new InteractiveSession(
    17,
    30,
    new SeededRandom(8),
    grid,
    [player],
    [opponent],
    [player, opponent].map(({ id, side }) => ({
      id,
      name: id,
      side,
      unitRef: id,
      pilotRef: id,
      gunnery: 4,
      piloting: 5,
      ...(id === 'p' ? pilot : {}),
    })),
    {},
    () => queue.shift() ?? 4,
    optionalRules,
    ['elimination'],
    8,
  );
  toMovement(session);
  queue = [...dice];
  return session;
}

function toMovement(session: InteractiveSession): void {
  const { turn, phase } = session.getState();
  for (let i = 0; i < 12; i++) {
    const now = session.getState();
    if (
      now.phase === GamePhase.Movement &&
      (phase !== GamePhase.Movement || now.turn > turn)
    )
      return;
    session.advancePhase();
  }
  throw new Error('No movement phase');
}

/** Turn one hexside, clear of the opponent, and spend the rest going ahead. */
function move(
  session: InteractiveSession,
  mp: number,
  movementType = MovementType.Run,
) {
  const { position, facing } = session.getState().units.p;
  const heading = ((facing + 1) % 6) as Facing;
  const path = [position];
  while (path.length < mp)
    path.push(hexNeighbor(path[path.length - 1], heading));
  const before = session.getSession().events.length;
  session.applyMovement(
    'p',
    path[path.length - 1],
    heading,
    movementType,
    path,
  );
  return session.getSession().events.slice(before);
}

type Events = ReturnType<typeof move>;

const checks = (events: Events) =>
  events
    .filter((event) => event.type === GameEventType.PSRResolved)
    .map((event) => event.payload as IPSRResolvedPayload)
    .map(({ reasonCode, targetNumber, passed }) => [
      reasonCode,
      targetNumber,
      passed,
    ]);
const criticals = (events: Events) =>
  events
    .filter((event) => event.type === GameEventType.CriticalHitResolved)
    .map((event) => event.payload as ICriticalHitResolvedPayload);
const moved = (events: Events) =>
  events.some((event) => event.type === GameEventType.MovementDeclared);

/** What the move screen warns of, for a run costing `mpCost`. */
function boosterForecast(session: InteractiveSession, mpCost: number) {
  const unit = session.getState().units.p;
  return forecastAcceptedMove({
    session: session.getSession(),
    unit,
    grid: GRID,
    capability: session.getMovementCapability('p')!,
    movementType: MovementType.Run,
    facing: unit.facing,
    to: unit.position,
    validated: { path: [unit.position], mpCost, heatGenerated: 2 },
  }).checks;
}

function expectReplaysTheSame(session: InteractiveSession): void {
  const { id, events, currentState } = session.getSession();
  expect(hydrateGameSessionFromEvents(id, events).currentState).toEqual(
    currentState,
  );
}

it('gives an armed MASC twice the walking MP to run with', () => {
  const start = () => battle(MERCURY, [2, 2]);
  expect(start().getState().units.p.hasMASC).toBe(true);
  expect(moved(move(start(), 12))).toBe(true);
  expect(moved(move(start(), 13))).toBe(false);

  const session = start();
  session.activateMovementEnhancement('p', 'MASC');
  expect(moved(move(session, 17))).toBe(false);
  // No booster may be used while evading (MoveStep.java:2510-2513).
  expect(moved(move(session, 13, MovementType.Evade))).toBe(false);
  const events = move(session, 16);
  expect(checks(events)).toEqual([[MASC, 3, true]]);
  expect(moved(events)).toBe(true);
  expectReplaysTheSame(session);
});

it('rolls nothing for a booster the move did not need, and does not wear it', () => {
  const session = battle(MERCURY, [1, 1]);
  session.activateMovementEnhancement('p', 'MASC');
  const events = move(session, 12);
  expect(checks(events)).toEqual([]);
  expect(moved(events)).toBe(true);

  toMovement(session);
  expect(session.getState().units.p.mascTurnsUsed).toBe(0);
});

it('adds the sprint piloting rolls when a sprint runs on MASC', () => {
  const session = battle(MERCURY, [6, 6], {}, [TACOPS_SPRINT]);
  session.activateMovementEnhancement('p', 'MASC');
  const events = move(session, 18, MovementType.Sprint);

  expect(moved(events)).toBe(true);
  expect(
    events
      .filter((event) => event.type === GameEventType.PSRTriggered)
      .map((event) => (event.payload as { reasonCode?: string }).reasonCode),
  ).toEqual([
    MASC,
    PSRTrigger.SprintingWithBooster,
    PSRTrigger.SprintingWithBooster,
  ]);
  expect(session.getState().units.p.pendingPSRs).toHaveLength(2);
  expectReplaysTheSame(session);
});

it('adds the ground to the fast sprint roll, not to the booster roll', () => {
  const grid = createMinimalGrid(17);
  const session = battle(MERCURY, [6, 6], {}, [TACOPS_SPRINT], grid);
  const { position, facing } = session.getState().units.p;
  let end = position;
  for (let i = 0; i < 17; i++)
    end = hexNeighbor(end, ((facing + 1) % 6) as Facing);
  const key = `${end.q},${end.r}`;
  grid.hexes.set(key, { ...grid.hexes.get(key)!, terrain: 'sand' });
  session.activateMovementEnhancement('p', 'MASC');
  const events = move(session, 18, MovementType.Sprint);

  expect(
    events
      .filter((event) => event.type === GameEventType.PSRTriggered)
      .map((event) => event.payload as IPSRTriggeredPayload)
      .filter((psr) => psr.reasonCode === PSRTrigger.SprintingWithBooster)
      .map((psr) => [psr.reason, psr.noGround]),
  ).toEqual([
    ['Sprinting with MASC or Supercharger', undefined],
    ['Booster used in a sprint', true],
  ]);
  const pilot = session.getState().units.p;
  expect(
    (pilot.pendingPSRs ?? []).map((psr) =>
      forecastPsrTargetNumber(psr, {
        state: pilot,
        unit: { piloting: 5 },
        optionalRules: undefined,
        ground: { grid },
      }),
    ),
    // Both take the sprint's +2; the sand under the last hex counts once.
  ).toEqual([8, 7]);
});

it('raises the target number when MASC is used turn after turn', () => {
  const session = battle(MERCURY, [6, 6]);
  session.activateMovementEnhancement('p', 'MASC');
  move(session, 13);
  toMovement(session);

  expect(session.getState().units.p).toMatchObject({
    activeMASC: false,
    mascTurnsUsed: 1,
  });
  session.activateMovementEnhancement('p', 'MASC');
  expect(boosterForecast(session, 13)).toMatchObject([{ targetNumber: 5 }]);
});

it('hurts both legs when MASC fails, and lets the unit plot again', () => {
  const session = battle(MERCURY, [1, 1]);
  session.activateMovementEnhancement('p', 'MASC');
  const before = session.getState().units.p;
  const events = move(session, 16);

  expect(checks(events)).toEqual([[MASC, 3, false]]);
  expect(criticals(events).map((hit) => hit.location)).toEqual([
    'left_leg',
    'right_leg',
  ]);
  expect(moved(events)).toBe(false);
  const after = session.getState().units.p;
  expect(after).toMatchObject({
    position: before.position,
    prone: false,
    lockState: before.lockState,
    hasMASC: true,
  });
  expectReplaysTheSame(session);

  // Already rolled this turn: the second plot is not checked again.
  // Each hurt leg took 1 MP off the walk of 8 (BipedMek.java:123-151).
  expect(moved(move(session, 13))).toBe(false);
  const second = move(session, 12);
  expect(checks(second)).toEqual([]);
  expect(moved(second)).toBe(true);
});

it('hurts a working part of each leg, never its Endo Steel', () => {
  // In each leg the first pair finds Endo Steel and the next one an actuator.
  const session = battle(HERMES, [1, 1, 1, 5, 1, 1, 1, 6, 1, 2]);
  session.activateMovementEnhancement('p', 'MASC');
  const { walkMP } = session.getMovementCapability('p')!;
  expect(
    criticals(move(session, walkMP * 2)).map((hit) => hit.componentName),
  ).toEqual(['Hip', 'Upper Leg Actuator']);
});

it('destroys a Supercharger that fails, with the engine hits it rolled', () => {
  const session = battle(HACHIWARA, [1, 1, 4, 4]);
  session.activateMovementEnhancement('p', 'Supercharger');
  const events = move(session, 10);

  expect(checks(events)).toEqual([[SUPERCHARGER, 3, false]]);
  expect(criticals(events).map((hit) => hit.componentType)).toEqual([
    'equipment',
    'engine',
  ]);
  const unit = session.getState().units.p;
  expect(unit).toMatchObject({
    hasSupercharger: false,
    activeSupercharger: false,
    prone: false,
    destroyed: false,
  });
  expect(unit.componentDamage?.engineHits).toBe(1);
  expect(session.getMovementCapability('p')?.runMP).toBe(8);
  expect(moved(move(session, 10))).toBe(false);
  expect(moved(move(session, 8))).toBe(true);
  expectReplaysTheSame(session);
});

it.each([
  [[3, 4], 0],
  [[4, 4], 1],
  [[5, 5], 2],
  [[6, 6], 3],
])('takes engine hits from a failed Supercharger on %j', (dice, hits) => {
  const session = battle(HACHIWARA, [1, 1, ...dice]);
  session.activateMovementEnhancement('p', 'Supercharger');
  const events = move(session, 10);
  expect(criticals(events)).toHaveLength(1 + hits);
  const unit = session.getState().units.p;
  expect(unit.componentDamage?.engineHits ?? 0).toBe(hits);
  expect(unit.destroyed).toBe(hits === 3);
});

it('hurts all four legs of a quad when MASC fails', () => {
  const session = battle(SNOW_FOX, [1, 1]);
  session.activateMovementEnhancement('p', 'MASC');
  const { walkMP } = session.getMovementCapability('p')!;
  const events = move(session, walkMP * 2);
  expect(criticals(events).map((hit) => hit.location)).toEqual([
    'left_leg',
    'right_leg',
    'left_arm',
    'right_arm',
  ]);
});

it('gives nothing for a MASC lost to a critical hit or with its location', () => {
  const session = battle(MERCURY, []);
  const unit = session.getState().units.p;
  const centerTorso = unit.criticalSlotManifest?.center_torso ?? [];
  const slot = centerTorso.findIndex(
    (entry) => entry.componentName === 'ISMASC',
  );
  const runMP = (lost: Partial<typeof unit>) =>
    resolveRuntimeMovementCapability(
      { ...unit, activeMASC: true, ...lost },
      session.getMovementCapability('p')!,
    )?.runMP;
  expect(runMP({})).toBe(16);
  expect(runMP({ destroyedLocations: ['center_torso'] })).toBe(12);
  expect(
    runMP({
      criticalSlotManifest: {
        ...unit.criticalSlotManifest,
        center_torso: centerTorso.map((entry, index) =>
          index === slot ? { ...entry, destroyed: true } : entry,
        ),
      },
    }),
  ).toBe(12);
});

it('uses one booster for a single-boost move and both beyond it', () => {
  const arm = (dice: number[]) => {
    const session = battle(EXTERMINATOR, dice);
    session.activateMovementEnhancement('p', 'MASC');
    session.activateMovementEnhancement('p', 'Supercharger');
    return session;
  };
  const { walkMP } = arm([]).getMovementCapability('p')!;
  expect(checks(move(arm([6, 6]), walkMP * 2))).toEqual([
    [SUPERCHARGER, 3, true],
  ]);
  const both = Math.ceil(walkMP * 2.5);
  expect(checks(move(arm([6, 6, 6, 6]), both))).toEqual([
    [MASC, 3, true],
    [SUPERCHARGER, 3, true],
  ]);
  // A failed MASC ends the attempt before the Supercharger is rolled.
  expect(checks(move(arm([1, 1]), both))).toEqual([[MASC, 3, false]]);
});

it('spends Edge once to roll a failed check again', () => {
  const session = battle(
    MERCURY,
    [1, 1, 5, 5],
    projectAssignedPilotAbilities({
      abilities: [
        { abilityId: 'edge_when_masc_fails', acquiredDate: '3050-01-01' },
      ],
    }),
  );
  session.activateMovementEnhancement('p', 'MASC');
  const events = move(session, 16);
  expect(checks(events)).toEqual([
    [MASC, 3, false],
    [MASC, 3, true],
  ]);
  expect(criticals(events)).toEqual([]);
  expect(moved(events)).toBe(true);
  expect(session.getState().units.p.edgePointsRemaining).toBe(0);
  expectReplaysTheSame(session);
});

it('warns of the check before the move is locked', () => {
  const session = battle(MERCURY, []);
  session.activateMovementEnhancement('p', 'MASC');
  expect(boosterForecast(session, 12)).toEqual([]);
  expect(boosterForecast(session, 13)).toMatchObject([
    { reasonCode: MASC, targetNumber: 3, step: 0 },
  ]);
});

it('ends a bot turn even when every booster check fails', () => {
  const session = battle(EXTERMINATOR, Array(400).fill(1));
  session.activateMovementEnhancement('p', 'MASC');
  session.activateMovementEnhancement('p', 'Supercharger');
  session.runAITurn(GameSide.Player, 'p');
  const { lockState, destroyed } = session.getState().units.p;
  expect(destroyed || lockState === 'locked').toBe(true);
});
