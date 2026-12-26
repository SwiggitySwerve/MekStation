/**
 * Fog of war on live movement rejections (fog-of-war spec, Event Redaction
 * Rules). A `MovementInvalid` event can name a hex an unseen enemy occupies
 * ("Committed movement path passes through occupied hex (q, r)", "Destination
 * hex is occupied"). Under fog the live log shows a display-only copy with a
 * safe reason and actionable details instead; the stored event is untouched.
 * Rejections that disclose nothing (InsufficientMP and the like) and the
 * fog-off log keep their raw text.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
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
import { useFogRedactedEvents } from '@/components/gameplay/GameplayLayout.fogEvents';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameSession,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { redactEventsForViewer } from '@/utils/gameplay/fogEventProjection';
import { createMovementInvalidEvent } from '@/utils/gameplay/gameEvents';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

// Pass-through spy, so a test can compare against the projection's own list.
jest.mock('@/utils/gameplay/fogEventProjection', () => {
  const actual = jest.requireActual('@/utils/gameplay/fogEventProjection');
  return {
    ...actual,
    redactEventsForViewer: jest.fn(actual.redactEventsForViewer),
  };
});
const projectionSpy = redactEventsForViewer as jest.MockedFunction<
  typeof redactEventsForViewer
>;

const OWN = 'unit-player-1';
const PATH_DETAIL =
  'Committed movement path passes through occupied hex (0, 2)';
const DEST_DETAIL = 'Destination hex is occupied';
const MP_DETAIL = 'Insufficient MP: needs 7, has 5';

function startSession(fogOfWar: boolean): IGameSession {
  const demo = createDemoSession();
  return startGame(
    createGameSession({ ...demo.config, fogOfWar }, demo.units, {
      id: 'fog-move-invalid-game',
    }),
    GameSide.Player,
  );
}

function invalid(
  gameId: string,
  sequence: number,
  reason: IMovementInvalidPayload['reason'],
  details: string,
  unitId = OWN,
): IGameEvent {
  return createMovementInvalidEvent({
    gameId,
    sequence,
    turn: 1,
    unitId,
    from: { q: 0, r: 5 },
    to: { q: 0, r: 1 },
    facing: Facing.North,
    movementType: MovementType.Walk,
    reason,
    details,
    mpCost: 3,
    heatGenerated: 1,
  });
}

function buildSession(
  fogOfWar: boolean,
  rejections: ReadonlyArray<[IMovementInvalidPayload['reason'], string]>,
): IGameSession {
  const created = startSession(fogOfWar);
  let sequence = created.events.length;
  const acted = rejections.map(([reason, details]) =>
    invalid(created.id, sequence++, reason, details),
  );
  return hydrateGameSessionFromEvents(created.id, [
    ...created.events,
    ...acted,
  ]);
}

const ALL: ReadonlyArray<[IMovementInvalidPayload['reason'], string]> = [
  ['DestinationOccupied', PATH_DETAIL],
  ['DestinationOccupied', DEST_DETAIL],
  ['InsufficientMP', MP_DETAIL],
];

function renderLog(
  session: IGameSession,
  props: Partial<React.ComponentProps<typeof GameplayLayout>> = {},
): string {
  render(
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
      {...props}
    />,
  );
  fireEvent.click(screen.getByTestId('event-log-toggle'));
  return screen
    .getAllByTestId('event-row')
    .map((row) => `${row.textContent} ${row.title}`)
    .join('\n');
}

const snapshot = (events: readonly IGameEvent[]): string =>
  JSON.stringify(events);

describe('live movement rejections under fog of war', () => {
  it('replaces occupancy and path disclosures in the rendered row, keeping the stored events', () => {
    const session = buildSession(true, ALL);
    const storedEvents = session.events;
    const before = snapshot(storedEvents);

    const rows = renderLog(session);

    expect(rows).not.toMatch(/occupied/i);
    expect(rows).not.toMatch(/\(0, 2\)/);
    expect(rows).toMatch(
      /Movement blocked: Movement is not legal\. Change the route or destination and try again\./,
    );
    // Non-sensitive reasons keep their raw text.
    expect(rows).toContain(`Movement blocked: ${MP_DETAIL}`);
    // Display-only: the stored log is the same array, byte-for-byte.
    expect(session.events).toBe(storedEvents);
    expect(snapshot(session.events)).toBe(before);
  });

  it('shows the raw rejection text when fog is off', () => {
    const rows = renderLog(buildSession(false, ALL));

    expect(rows).toContain(`Movement blocked: ${PATH_DETAIL}`);
    expect(rows).toContain(`Movement blocked: ${DEST_DETAIL}`);
    expect(rows).toContain(`Movement blocked: ${MP_DETAIL}`);
  });
});

describe('whose refused moves the live log shows', () => {
  const THEIRS = 'Path costs 7 MP, but only 5 MP is available';
  const battle = () => {
    const session = buildSession(false, [['InsufficientMP', MP_DETAIL]]);
    return hydrateGameSessionFromEvents(session.id, [
      ...session.events,
      invalid(
        session.id,
        session.events.length,
        'InsufficientMP',
        THEIRS,
        'unit-opponent-1',
      ),
    ]);
  };

  it("tells a player of their own, not of the enemy's, and keeps both stored", () => {
    const session = battle();
    const before = snapshot(session.events);
    const rows = renderLog(session);
    expect(rows).toContain(`Movement blocked: ${MP_DETAIL}`);
    expect(rows).not.toContain(THEIRS);
    expect(snapshot(session.events)).toBe(before);
  });

  it('tells a spectator of none', () => {
    expect(renderLog(battle(), { shellMode: 'spectator' })).not.toContain(
      'Movement blocked',
    );
  });
});

describe('useFogRedactedEvents movement rejection copies', () => {
  const hook = (session: IGameSession) =>
    renderHook(
      ({ current }: { current: IGameSession }) =>
        useFogRedactedEvents(current, GameSide.Player, null),
      { initialProps: { current: session } },
    );
  const invalids = (events: readonly IGameEvent[]) =>
    events.filter((event) => event.type === GameEventType.MovementInvalid);

  it('copies only the disclosing events, with a safe reason and no path cost', () => {
    const session = buildSession(true, ALL);
    const before = snapshot(session.events);
    const { result } = hook(session);

    const stored = invalids(session.events);
    const shown = invalids(result.current);
    expect(shown).toHaveLength(3);
    for (const index of [0, 1]) {
      expect(shown[index]).not.toBe(stored[index]);
      expect(shown[index].id).toBe(stored[index].id);
      expect(shown[index].payload).toEqual({
        unitId: OWN,
        from: { q: 0, r: 5 },
        to: { q: 0, r: 1 },
        facing: Facing.North,
        movementType: MovementType.Walk,
        reason: 'InvalidPath',
        details:
          'Movement is not legal. Change the route or destination and try again.',
      });
    }
    // InsufficientMP is the stored object itself.
    expect(shown[2]).toBe(stored[2]);
    expect(snapshot(session.events)).toBe(before);
  });

  it('keeps the memoized list and the copies stable across renders', () => {
    const session = buildSession(true, ALL);
    const { result, rerender } = hook(session);
    const first = result.current;
    rerender({ current: session });
    expect(result.current).toBe(first);
    // A new session object with the same events reuses each copy.
    rerender({ current: { ...session } });
    invalids(result.current).forEach((event, index) =>
      expect(event).toBe(invalids(first)[index]),
    );
  });

  it('returns the stored events unchanged when fog is off', () => {
    const session = buildSession(false, ALL);
    const { result } = hook(session);
    expect(result.current).toBe(session.events);
  });

  it('returns the fog projection itself when nothing needs redaction', () => {
    const session = buildSession(true, [['InsufficientMP', MP_DETAIL]]);
    projectionSpy.mockClear();
    const { result, rerender } = hook(session);
    const first = result.current;
    expect(projectionSpy).toHaveBeenCalledTimes(1);
    expect(first).toBe(projectionSpy.mock.results[0].value.delivered);
    rerender({ current: session });
    expect(result.current).toBe(first);
    expect(invalids(first)[0]).toBe(invalids(session.events)[0]);
  });
});
