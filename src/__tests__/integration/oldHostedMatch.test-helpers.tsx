/**
 * A hosted match of release v2.1.3 (six phases, no `sequencedTurns`), stored in
 * today's match store, recovered by today's host and shown by today's screen
 * to every player at once.
 *
 * `fixtures/match-v2.1.3-*.saved` were written by that release's own match
 * store and match host. The log only grows, so its first N events are the
 * match as the server held it at that moment.
 */
import '@/lib/p2p/localBattleHost';
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React, { useMemo } from 'react';

import type { IClientWebSocket } from '@/lib/multiplayer/client';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import { useMultiplayerSession } from '@/hooks/useMultiplayerSession';
import {
  bindMultiplayerSocketConnection,
  type IWireMatchSocket,
} from '@/lib/multiplayer/server/bindMultiplayerSocketConnection';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { recoverActiveMatches } from '@/lib/multiplayer/server/MatchRecovery';
import { useLobbyBattleRoster } from '@/pages-modules/multiplayer/useLobbyMovementCapabilities';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  type GameEventType,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';

export interface IOldMatch {
  readonly meta: IMatchMeta;
  readonly events: readonly IGameEvent[];
}

export function savedMatch(name: 'pairs' | 'fog' | 'team'): IOldMatch {
  return JSON.parse(
    readFileSync(
      join(__dirname, `fixtures/match-v2.1.3-${name}.saved`),
      'utf8',
    ),
  ) as IOldMatch;
}

/** One connection: what one end sends, the other receives. */
function link(playerId: string, host: ServerMatchHost, sent: unknown[]) {
  const listeners: Record<string, ((data?: unknown) => void)[]> = {};
  const client: IClientWebSocket = {
    readyState: 1,
    send: (data) => {
      const message = JSON.parse(data) as { kind: string; intent?: unknown };
      if (message.kind === 'Intent') sent.push(message.intent);
      listeners.message?.forEach((listen) => listen(data));
    },
    close: () => listeners.close?.forEach((listen) => listen()),
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
  };
  const socket = {
    readyState: 1,
    send: (data: string) => queueMicrotask(() => client.onmessage?.({ data })),
    close: () => client.onclose?.({}),
    on(event: string, listen: (data?: unknown) => void) {
      (listeners[event] ??= []).push(listen);
      return this;
    },
  } as unknown as IWireMatchSocket;
  void bindMultiplayerSocketConnection({
    socket,
    matchId: host.matchId,
    verifiedPlayerId: playerId,
    registry: { getOrCreate: async () => host },
  }).then(() => client.onopen?.({}));
  return client;
}

function Player({
  playerId,
  host,
  sent,
}: {
  readonly playerId: string;
  readonly host: ServerMatchHost;
  readonly sent: unknown[];
}) {
  const auth = useMemo(() => ({ playerId, token: 'token' }), [playerId]);
  const session = useMultiplayerSession('ws://old', host.matchId, auth, {
    socketFactory: () => link(playerId, host, sent),
  });
  const seats = session.lobbyState?.seats;
  const roster = useLobbyBattleRoster(session.mirrorSession, seats, playerId);
  if (!seats) return null;
  // As the lobby page does it.
  return (
    <NetworkedGameSurface
      fitViewport
      compactAvailability
      mirrorSession={session.mirrorSession}
      mirrorEvents={session.mirrorEvents}
      seats={seats}
      away={session.lobbyState?.away}
      disconnectedSlots={session.lobbyState?.disconnectedSlots}
      playerId={playerId}
      hostPlayerId={session.lobbyState?.hostPlayerId}
      onAway={session.sendIntent}
      status={session.status as 'ready'}
      pausedInfo={session.pausedInfo}
      closedInfo={session.closedInfo}
      intentError={session.intentError}
      onClearIntentError={session.clearIntentError}
      onSendGameIntent={session.sendGameIntent}
      clientLifecycle={session.clientLifecycle}
      projectionSignal={session.projectionSignal}
      movementCapabilities={roster?.capabilities}
      playerAdapted={roster?.playerAdapted}
    />
  );
}

export const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

/** What one player sees and presses. */
export class Seat {
  readonly sent: { kind: string; [key: string]: unknown }[] = [];
  constructor(
    readonly playerId: string,
    readonly root: HTMLElement,
  ) {}
  find = (selector: string) =>
    this.root.querySelector<HTMLButtonElement>(selector);
  byId = (id: string) => this.find(`[data-testid="${id}"]`);
  click = async (selector: string) => {
    await waitFor(() => {
      const control = this.find(selector);
      if (!control)
        throw new Error(`${this.playerId}: ${selector} is not on the screen`);
      if (control.disabled)
        throw new Error(`${this.playerId}: ${selector} is disabled`);
    });
    fireEvent.click(this.find(selector)!);
    await settle();
  };
  clickId = (id: string) => this.click(`[data-testid="${id}"]`);
  /** Taps one of the units on the map. */
  tap = (unitId: string) => this.clickId(`unit-token-${unitId}`);
}

export interface IOpenMatch {
  readonly host: ServerMatchHost;
  readonly store: DurableMatchStore;
  readonly seats: Readonly<Record<string, Seat>>;
  readonly opened: number;
  readonly state: () => ReturnType<
    ServerMatchHost['getSessionForTests']
  >['currentState'];
  readonly unit: (id: string) => IUnitGameState;
  /** Events the host recorded since the match was opened here. */
  readonly recorded: (type: GameEventType, actorId?: string) => IGameEvent[];
}

const open: { store: DurableMatchStore; host: ServerMatchHost }[] = [];

export async function openMatch(
  { meta, events }: IOldMatch,
  count: number,
): Promise<IOpenMatch> {
  const store = new DurableMatchStore({ path: ':memory:' });
  await store.createMatch(meta);
  for (const event of events.slice(0, count))
    await store.appendEvent(meta.matchId, event);
  // v2.1.3 sent every event of an open match to every player, refused moves
  // too, and stored the number each player got it under.
  if (!meta.config.fogOfWar)
    for (const playerId of meta.playerIds)
      await store.appendViewerDeliveryRecords(
        events.slice(0, count).map(({ sequence }, deliverySequence) => ({
          matchId: meta.matchId,
          playerId,
          deliverySequence,
          authoritySequence: sequence,
        })),
      );
  const recovered = await recoverActiveMatches(store);
  expect(recovered.failed).toEqual([]);
  const host = recovered.hosts.get(meta.matchId);
  if (!host) throw new Error('The old match was not recovered');
  open.push({ store, host });
  const seats: Record<string, Seat> = {};
  for (const playerId of meta.playerIds) {
    const root = document.body.appendChild(document.createElement('div'));
    const seat = new Seat(playerId, root);
    seats[playerId] = seat;
    render(<Player playerId={playerId} host={host} sent={seat.sent} />, {
      container: root,
    });
  }
  const state = () => host.getSessionForTests().currentState;
  expect(state().sequencedTurns).toBeFalsy();
  for (const seat of Object.values(seats))
    await waitFor(
      () =>
        expect(
          seat.find(
            '[data-testid="desktop-battle"],[data-testid="compact-battle"]',
          ),
        ).toBeInTheDocument(),
      { timeout: 10_000 },
    );
  await settle(150);
  const opened = host.getSessionForTests().events.length;
  return {
    host,
    store,
    seats,
    opened,
    state,
    unit: (id) => {
      const found = state().units[id];
      if (!found) throw new Error(`${id} is not in the battle`);
      return found;
    },
    recorded: (type, actorId) =>
      host
        .getSessionForTests()
        .events.slice(opened)
        .filter(
          (event) =>
            event.type === type &&
            (actorId === undefined || event.actorId === actorId),
        ),
  };
}

export async function closeMatches() {
  cleanup();
  document.body.replaceChildren();
  useAnimationQueue.getState().reset();
  for (const { store, host } of open.splice(0)) {
    await host.closeMatch();
    store.close();
  }
}

/** The page reads units and equipment from the public folder. */
export function servePublicFolder() {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      try {
        const text = readFileSync(
          join(process.cwd(), 'public', decodeURIComponent(pathname)),
          'utf8',
        );
        return {
          ok: true,
          status: 200,
          json: async (): Promise<unknown> => JSON.parse(text),
          text: async () => text,
        };
      } catch {
        return {
          ok: false,
          status: 404,
          json: async () => null,
          text: async () => '',
        };
      }
    },
  });
}

/**
 * jsdom never finishes a board animation, and a phase waits for them. Plain
 * functions, not jest.fn: a long match asks more than 100,000 times, and a
 * mock keeps every answer.
 */
export function reduceMotion() {
  const ignore = () => undefined;
  window.matchMedia = (query) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addListener: ignore,
    removeListener: ignore,
    addEventListener: ignore,
    removeEventListener: ignore,
    dispatchEvent: () => true,
  });
}

export function resize(width: number, height: number) {
  for (const [name, value] of [
    ['innerWidth', width],
    ['innerHeight', height],
  ] as const)
    Object.defineProperty(window, name, {
      configurable: true,
      writable: true,
      value,
    });
}
