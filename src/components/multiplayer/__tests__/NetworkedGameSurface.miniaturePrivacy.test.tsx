/**
 * Hosted boards never request a battle miniature body. NetworkedGameSurface
 * mounts HexMapDisplay without the BattleMiniatures provider, so a hostile
 * whose GameCreated construction is redacted for this audience (or one that is
 * fully visible with fog off) keeps the procedural kit and is never sent to
 * the miniature loader.
 *
 * @spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';

import type { IGameCreatedPayload, IGameEvent } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { loadBattleParts } from '@/components/gameplay/battleMiniatures/loadBattleParts';
import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { filterEventForPlayer } from '@/lib/multiplayer/server/fogOfWar';
import { GameEventType } from '@/types/gameplay';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

jest.mock('@/components/gameplay/battleMiniatures/loadBattleParts', () => ({
  loadBattleParts: jest.fn(),
}));

const loader = jest.mocked(loadBattleParts);

const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'spectator-1',
    side: 'spectator',
    seatNumber: 1,
    occupant: { playerId: 'pid_watcher', displayName: 'Watcher' },
    kind: 'spectator',
    ready: true,
  },
];

/** A stock pair whose hostile carries owner-only construction (mounted weapon
 * locations), so a fogged audience receives a redacted GameCreated unit. */
function authoritative() {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    { id: 'match-miniature-privacy', createdAt: '2026-12-17T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  session = advancePhase(session);
  const events = session.events.map((event) => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: {
        ...payload,
        units: payload.units.map((unit) =>
          unit.id === 'opponent-1'
            ? { ...unit, weaponLocationById: { 'hostile-weapon': 'RA' } }
            : unit,
        ),
      },
    } as IGameEvent;
  });
  return { state: session.currentState, events };
}

function hostileCreated(events: readonly IGameEvent[]) {
  const created = events.find((e) => e.type === GameEventType.GameCreated);
  return (created?.payload as IGameCreatedPayload).units.find(
    (unit) => unit.id === 'opponent-1',
  );
}

async function renderFor(
  events: readonly IGameEvent[],
  playerId: string,
  spectator: boolean,
) {
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(events)}
      mirrorEvents={events}
      seats={SEATS}
      playerId={playerId}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      spectator={spectator}
    />,
  );
  // Let any provider effect and its dynamic loader import settle.
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.getByTestId('networked-game-surface')).toBeInTheDocument();
}

describe('NetworkedGameSurface - hosted miniature privacy', () => {
  beforeEach(() => loader.mockReset());

  it('keeps the shared player board procedural even with a verified personal roster', async () => {
    const { session, deployment } = open({
      sequencedTurns: true,
      damaged: false,
    });
    render(
      <NetworkedGameSurface
        fitViewport
        mirrorSession={session}
        mirrorEvents={session.events}
        seats={SEATS}
        playerId="pid_host"
        status="ready"
        pausedInfo={null}
        closedInfo={null}
        intentError={null}
        onClearIntentError={jest.fn()}
        onSendGameIntent={jest.fn(() => true)}
        playerAdapted={deployment.playerAdapted}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId(/^(desktop|compact)-battle$/)).toBeVisible();
    expect(loader).not.toHaveBeenCalled();
  });

  it('never requests a body for a hostile redacted for a fogged participant', async () => {
    const { state, events } = authoritative();
    const filtered = events
      .map((e) =>
        filterEventForPlayer(e, 'pid_host', state, { fogOfWar: true }),
      )
      .filter((e): e is IGameEvent => e !== null);
    expect(hostileCreated(filtered)?.weaponLocationById).toBeUndefined();
    await renderFor(filtered, 'pid_host', false);
    expect(loader).not.toHaveBeenCalled();
  });

  it('never requests a body for a hostile redacted for a fogged spectator', async () => {
    const { state, events } = authoritative();
    const filtered = events
      .map((e) =>
        filterEventForPlayer(e, 'pid_watcher', state, { fogOfWar: true }),
      )
      .filter((e): e is IGameEvent => e !== null);
    expect(hostileCreated(filtered)?.weaponLocationById).toBeUndefined();
    await renderFor(filtered, 'pid_watcher', true);
    expect(loader).not.toHaveBeenCalled();
  });

  it('never requests a body even when fog is off and nothing is redacted', async () => {
    const { state, events } = authoritative();
    const unfiltered = events
      .map((e) =>
        filterEventForPlayer(e, 'pid_watcher', state, { fogOfWar: false }),
      )
      .filter((e): e is IGameEvent => e !== null);
    expect(hostileCreated(unfiltered)?.weaponLocationById).toEqual({
      'hostile-weapon': 'RA',
    });
    await renderFor(unfiltered, 'pid_watcher', true);
    expect(loader).not.toHaveBeenCalled();
  });
});
