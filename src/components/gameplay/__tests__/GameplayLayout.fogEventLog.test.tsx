/**
 * Fog of war on the live battle event log (fog-of-war spec, Event
 * Visibility Classes + Event Redaction Rules). The log shows what the
 * viewer could see when each event happened: a hidden enemy's movement,
 * heat and damage never appear, and its destruction appears only in the
 * reduced `{unitId}` form. Stored events stay untouched.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import {
  createDamageAppliedEvent,
  createHeatGeneratedEvent,
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { isOwnedGameSession } from '@/utils/gameplay/gameSessionEvents';

// A pass-through spy: on the client only the event-log projection
// (fogEventProjection.ts) calls the filter, once per event it folds.
jest.mock('@/lib/multiplayer/server/fogOfWar', () => {
  const actual = jest.requireActual('@/lib/multiplayer/server/fogOfWar');
  return {
    ...actual,
    filterEventForPlayer: jest.fn(actual.filterEventForPlayer),
  };
});
const filterSpy = filterEventForPlayer as jest.MockedFunction<
  typeof filterEventForPlayer
>;

const HIDDEN = 'unit-opponent-1';
const SEEN = 'unit-opponent-2';
const OWN = 'unit-player-1';

/**
 * Deploy rows put the player at r=+5 and opponents at r=-5 (distance 10,
 * inside the default 10-hex sensor range). HIDDEN walks north to r=-8
 * (distance 13) and acts out of sight; SEEN stays put and acts in sight.
 */
function startSession(fogOfWar: boolean): IGameSession {
  const demo = createDemoSession();
  const hunchback = demo.units.find((unit) => unit.id === HIDDEN)!;
  const units = [
    ...demo.units,
    { ...hunchback, id: SEEN, name: 'Wolverine WVR-6R' },
  ];
  return startGame(
    createGameSession({ ...demo.config, fogOfWar }, units, {
      id: 'fog-log-game',
    }),
    GameSide.Player,
  );
}

function buildSession(fogOfWar: boolean): IGameSession {
  const created = startSession(fogOfWar);
  const gameId = created.id;
  let sequence = created.events.length;
  const next = (): number => sequence++;
  const turn = 1;
  const acted: IGameEvent[] = [
    createMovementDeclaredEvent({
      gameId,
      sequence: next(),
      turn,
      unitId: HIDDEN,
      from: { q: -2, r: -5 },
      to: { q: -2, r: -8 },
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      heatGenerated: 1,
    }),
    createMovementLockedEvent(gameId, next(), turn, HIDDEN),
    createHeatGeneratedEvent({
      gameId,
      sequence: next(),
      turn,
      phase: GamePhase.Heat,
      unitId: HIDDEN,
      amount: 7,
      source: 'weapons',
      newTotal: 17,
    }),
    createDamageAppliedEvent({
      gameId,
      sequence: next(),
      turn,
      phase: GamePhase.WeaponAttack,
      unitId: HIDDEN,
      location: 'center_torso',
      damage: 9,
      armorRemaining: 0,
      structureRemaining: 4,
      locationDestroyed: false,
    }),
    createUnitDestroyedEvent({
      gameId,
      sequence: next(),
      turn,
      phase: GamePhase.WeaponAttack,
      unitId: HIDDEN,
      cause: 'damage',
    }),
    createHeatGeneratedEvent({
      gameId,
      sequence: next(),
      turn,
      phase: GamePhase.Heat,
      unitId: SEEN,
      amount: 4,
      source: 'weapons',
      newTotal: 11,
    }),
    createHeatGeneratedEvent({
      gameId,
      sequence: next(),
      turn,
      phase: GamePhase.Heat,
      unitId: OWN,
      amount: 2,
      source: 'weapons',
      newTotal: 6,
    }),
  ];
  return hydrateGameSessionFromEvents(gameId, [...created.events, ...acted]);
}

function layoutFor(session: IGameSession): React.ReactElement {
  return (
    <GameplayLayout
      session={session}
      selectedUnitId={null}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={createDemoWeapons()}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      playerSide={GameSide.Player}
    />
  );
}

const eventRows = (): string[] =>
  screen
    .getAllByTestId('event-row')
    .map((row) => `${row.textContent} ${row.title}`);

function renderLog(session: IGameSession): string[] {
  render(layoutFor(session));
  fireEvent.click(screen.getByTestId('event-log-toggle'));
  return eventRows();
}

describe('live battle event log under fog of war', () => {
  it('shows no hidden-enemy movement, heat or damage, and a reduced destruction', () => {
    const session = buildSession(true);
    const storedEvents = session.events;
    const rows = renderLog(session).join('\n');

    expect(rows).not.toMatch(/Walked/);
    expect(rows).not.toMatch(/movement locked/i);
    expect(rows).not.toMatch(/Heat \+7/);
    expect(rows).not.toMatch(/total: 17/);
    expect(rows).not.toMatch(/took 9 damage/);
    expect(rows).toMatch(/✕ Hunchback HBK-4G destroyed/);
    expect(rows).not.toMatch(/cumulative damage|undefined/);

    // The count badge counts only what the viewer may see.
    expect(screen.getByTestId('event-log-count')).not.toHaveTextContent(
      `(${session.events.length})`,
    );
    // Display-only: the stored log is the same array, unmodified.
    expect(session.events).toBe(storedEvents);
    expect(session.events).toHaveLength(storedEvents.length);
  });

  it('keeps full detail for own-unit and visible-enemy events', () => {
    const rows = renderLog(buildSession(true)).join('\n');

    expect(rows).toMatch(/Heat \+2 from \w+ \(total: 6\)/);
    expect(rows).toMatch(/Heat \+4 from \w+ \(total: 11\)/);
  });

  it('shows every event with full detail when fog is off', () => {
    const session = buildSession(false);
    const rows = renderLog(session).join('\n');

    expect(rows).toMatch(/Walked \(3 MP\)/);
    expect(rows).toMatch(/Heat \+7 from \w+ \(total: 17\)/);
    expect(rows).toMatch(/took 9 damage/);
    expect(rows).toMatch(/✕ Hunchback HBK-4G destroyed \(cumulative damage\)/);
    expect(screen.getByTestId('event-log-count')).toHaveTextContent(
      `(${session.events.length})`,
    );
  });
});

describe('live battle event log as appendEvent grows the session', () => {
  it('resumes the fog checkpoint and recomputes on each append', () => {
    let session = startSession(true);
    // The real append path: an owned session gets the incremental fold.
    expect(isOwnedGameSession(session)).toBe(true);
    const gameId = session.id;
    const turn = 1;
    const append = (event: IGameEvent): void => {
      session = appendEvent(session, event);
    };
    append(
      createMovementDeclaredEvent({
        gameId,
        sequence: session.events.length,
        turn,
        unitId: HIDDEN,
        from: { q: -2, r: -5 },
        to: { q: -2, r: -8 },
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
      }),
    );
    append(
      createMovementLockedEvent(gameId, session.events.length, turn, HIDDEN),
    );

    const { rerender } = render(layoutFor(session));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    const before = session;
    const rowsBefore = eventRows();
    expect(rowsBefore.join('\n')).not.toMatch(/Heat \+4|Heat \+7/);

    // Same session again: the memo holds, nothing is refolded.
    filterSpy.mockClear();
    rerender(layoutFor(session));
    expect(filterSpy).not.toHaveBeenCalled();

    append(
      createHeatGeneratedEvent({
        gameId,
        sequence: session.events.length,
        turn,
        phase: GamePhase.Heat,
        unitId: HIDDEN,
        amount: 7,
        source: 'weapons',
        newTotal: 17,
      }),
    );
    append(
      createHeatGeneratedEvent({
        gameId,
        sequence: session.events.length,
        turn,
        phase: GamePhase.Heat,
        unitId: SEEN,
        amount: 4,
        source: 'weapons',
        newTotal: 11,
      }),
    );
    // What the hook keys on: a new array, the earlier events the same objects.
    expect(session.events).not.toBe(before.events);
    session.events
      .slice(0, before.events.length)
      .forEach((event, index) => expect(event).toBe(before.events[index]));

    filterSpy.mockClear();
    rerender(layoutFor(session));

    // Resumed: only the two appended events went through the filter.
    expect(filterSpy).toHaveBeenCalledTimes(2);
    expect(filterSpy.mock.calls.map(([event]) => event.id)).toEqual(
      session.events.slice(-2).map((event) => event.id),
    );
    const rowsAfter = eventRows().join('\n');
    expect(rowsAfter).toMatch(/Heat \+4 from \w+ \(total: 11\)/);
    expect(rowsAfter).not.toMatch(/Heat \+7|total: 17/);
    // The turn's opening steps had a row of their own until its first action.
    expect(eventRows()).toHaveLength(rowsBefore.length);
  });
});
