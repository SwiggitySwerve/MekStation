/** A skirmish on its own page: automatic steps against stepping by hand. */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { deserialize, serialize } from 'node:v8';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import GameSessionPage from '@/pages/gameplay/games/[id]';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import {
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { createMovementInterruptedEvent } from '@/utils/gameplay/gameEvents/movementInterrupted';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import locust from '../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import awesome from '../../../../../public/data/units/battlemechs/2-star-league/standard/Awesome AWS-8Q.json';

if (typeof globalThis.structuredClone === 'undefined')
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T,>(value: T): T => deserialize(serialize(value)),
    configurable: true,
  });

const mockRouter = {
  query: { id: 'automatic-steps' },
  asPath: '/gameplay/games/automatic-steps',
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/pages-modules/gameplay/games/GameSessionPage.lifecycle', () => ({
  ...jest.requireActual(
    '@/pages-modules/gameplay/games/GameSessionPage.lifecycle',
  ),
  useGameSessionLifecycle: jest.fn(),
}));
jest.mock('@/hooks/useP2PCommandGate', () => ({
  useP2PCommandGate: () => undefined,
}));
jest.mock('../../HexMapDisplay/HexMapDisplay', () => {
  const { useBattleSurface } = jest.requireActual<
    typeof import('../../compactBattle/BattleSurface')
  >('../../compactBattle/BattleSurface');
  return { HexMapDisplay: () => useBattleSurface()?.hud ?? null };
});

const MINE = 'mine';

function start(seed: number): InteractiveSession {
  const mine = {
    ...adaptUnitFromData(JSON.parse(JSON.stringify(locust)), {
      side: GameSide.Player,
    }),
    id: MINE,
  };
  const theirs = {
    ...adaptUnitFromData(JSON.parse(JSON.stringify(awesome)), {
      side: GameSide.Opponent,
    }),
    id: 'theirs',
  };
  const units = [mine, theirs].map((unit) => ({
    id: unit.id,
    name: unit.id === MINE ? 'Locust' : 'Awesome',
    unitRef: unit.id,
    side: unit.side!,
    pilotRef: unit.id,
    gunnery: 3,
    piloting: 4,
  }));
  return new GameEngine({
    sequencedTurns: true,
    seed,
    turnLimit: 8,
    mapRadius: 6,
  }).createInteractiveSession([mine], [theirs], units);
}

const store = () => useGameplayStore.getState();

/** The same orders either way: the planner moves and shoots, melee passes. */
function choose(battle: InteractiveSession): void {
  act(() => {
    if (pendingInitiativeWinner(battle.getSession())) {
      store().handleAction('choose-order', { firstMover: GameSide.Opponent });
      return;
    }
    if (battle.getState().phase === GamePhase.PhysicalAttack) {
      store().handleAction('pass-activation', { unitId: MINE });
      return;
    }
    battle.runAITurn(GameSide.Player, MINE);
    store().setSession(battle.getSession());
  });
}

const press = () =>
  act(() => screen.getByTestId('sp-advance-phase-button').click());

const playersChoice = (battle: InteractiveSession): boolean =>
  battle.getActiveUnitId() === MINE ||
  pendingInitiativeWinner(battle.getSession()) === GameSide.Player;

function play(seed: number, automatic: boolean) {
  useTacticalSettingsStore.getState().setAutomaticSteps(automatic);
  const battle = start(seed);
  store().setInteractiveSession(battle);
  render(<GameSessionPage />);
  let presses = 0;
  while (!battle.isGameOver()) {
    if (playersChoice(battle)) choose(battle);
    else {
      presses += 1;
      press();
    }
  }
  cleanup();
  return { battle, presses };
}

/** Local events are stamped with a fresh id and the clock. */
const record = (battle: InteractiveSession) =>
  battle
    .getSession()
    .events.map(({ type, turn, phase, sequence, actorId, payload }) => ({
      ...{ type, turn, phase, sequence, actorId, payload },
    }));

afterEach(() => {
  cleanup();
  store().reset();
  useAnimationQueue.getState().reset();
  useTacticalSettingsStore.getState().resetToDefaults();
});

it.each([3, 21])(
  'records the same battle as stepping by hand (seed %i)',
  (seed) => {
    const byHand = play(seed, false);
    store().reset();
    useAnimationQueue.getState().reset();
    const automatic = play(seed, true);
    expect(record(automatic.battle)).toEqual(record(byHand.battle));
    expect(automatic.presses).toBeLessThan(byHand.presses / 2);
  },
);

it('stops for a new injury and lists every event it passed', () => {
  const battle = start(3);
  store().setInteractiveSession(battle);
  render(<GameSessionPage />);
  const strip = () => screen.queryByTestId('automatic-steps');
  const hurt = () =>
    battle
      .getSession()
      .events.some(
        ({ type, payload }) =>
          (type === GameEventType.DamageApplied &&
            'locationDestroyed' in payload &&
            payload.locationDestroyed === true &&
            payload.unitId === MINE) ||
          (type === GameEventType.PilotHit &&
            'unitId' in payload &&
            payload.unitId === MINE),
      );
  let atChoice = 0;
  while (!battle.isGameOver() && !hurt()) {
    atChoice = battle.getSession().events.length;
    choose(battle);
  }
  expect(battle.isGameOver()).toBe(false);
  expect(strip()).toHaveTextContent('Automatic steps stopped');
  expect(strip()).toHaveTextContent(/Locust: (Pilot wounded|.* lost)/);

  const events = battle.getSession().events.length;
  expect(events).toBeGreaterThan(atChoice);
  act(() =>
    screen
      .getByRole('button', { name: /Skipped Events/, expanded: false })
      .click(),
  );
  const list = screen.getByRole('region', { name: 'Skipped Events' });
  const passed = within(list).getAllByRole('listitem').length;
  expect(
    screen.getByRole('button', { name: /Skipped Events/, expanded: true }),
  ).toBeVisible();
  expect(passed).toBeGreaterThan(0);
  expect(list).toHaveTextContent(/Turn \d+ · /);
  // Waiting really waits: nothing moves until the player goes on.
  expect(battle.getSession().events).toHaveLength(events);
  // A unit may stand under the reasons, so they can be put away too.
  act(() => screen.getByRole('button', { name: 'Dismiss' }).click());
  expect(strip()).toBeNull();
});

it('leaves every step to the player once switched off', () => {
  const battle = start(3);
  store().setInteractiveSession(battle);
  render(<GameSessionPage />);
  choose(battle);
  expect(battle.getState().phase).not.toBe(GamePhase.Initiative);
  act(() => screen.getByRole('button', { name: /Skipped Events/ }).click());
  act(() =>
    screen.getByRole('button', { name: 'Turn Off Automatic Steps' }).click(),
  );
  expect(useTacticalSettingsStore.getState().automaticSteps).toBe(false);
  while (playersChoice(battle)) choose(battle);
  const { length } = battle.getSession().events;
  expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
  expect(battle.getSession().events).toHaveLength(length);
});

it('gives a unit that fell on the way back to the player with its MP left', () => {
  const battle = start(3);
  store().setInteractiveSession(battle);
  render(<GameSessionPage />);
  for (let step = 0; step < 6 && battle.getActiveUnitId() !== MINE; step++) {
    if (playersChoice(battle)) choose(battle);
    else press();
  }
  expect(battle.getState().phase).toBe(GamePhase.Movement);
  expect(store().ui.selectedUnitId).toBe(MINE);

  const before = battle.getSession();
  const { position, facing } = before.currentState.units[MINE];
  const fell = appendEvent(
    appendEvent(
      before,
      createMovementDeclaredEvent({
        gameId: before.id,
        sequence: before.events.length,
        turn: before.currentState.turn,
        unitId: MINE,
        from: position,
        to: position,
        facing,
        movementType: MovementType.Walk,
        mpUsed: 6,
        heatGenerated: 1,
      }),
    ),
    createMovementInterruptedEvent({
      gameId: before.id,
      sequence: before.events.length + 1,
      turn: before.currentState.turn,
      payload: {
        unitId: MINE,
        cause: 'fall',
        at: position,
        facing,
        hexesMoved: 2,
        mpSpent: 3,
        path: [position],
      },
    }),
  );
  jest.spyOn(battle, 'getSession').mockReturnValue(fell);
  // The committed order puts the unit down.
  act(() =>
    useGameplayStore.setState({
      session: fell,
      ui: { ...store().ui, selectedUnitId: null },
    }),
  );
  expect(store().ui.selectedUnitId).toBe(MINE);
});
