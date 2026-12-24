import 'fake-indexeddb/auto';
import type { Router } from 'next/router';

import { act, render } from '@testing-library/react';
import React from 'react';

import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import App from '@/pages/_app';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

jest.mock('@/styles/globals.css', () => ({}));
jest.mock('next/router', () => ({
  useRouter: () => ({
    route: '/',
    pathname: '/',
    events: { on: jest.fn(), off: jest.fn() },
  }),
}));
jest.mock('@/components/common/Layout', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/components/common/TopBar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/services/persistence/IndexedDBService', () => ({
  getIndexedDBService: () => ({ initialize: () => Promise.resolve() }),
}));
jest.mock('@/services/equipment/EquipmentRegistry', () => ({
  getEquipmentRegistry: () => ({ initialize: () => Promise.resolve() }),
}));

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

const Page = () => <p>Page</p>;
const router = {} as Router;

it('keeps a battle finished long ago when the app starts', async () => {
  const ended: IGameEvent = {
    id: 'old-battle-1',
    gameId: 'old-battle',
    sequence: 1,
    timestamp: '2020-01-01T00:00:00.000Z',
    type: GameEventType.GameEnded,
    turn: 1,
    phase: GamePhase.End,
    payload: { winner: GameSide.Player, reason: 'concede' },
  };
  const write = matchLogStorage.appendEvent('old-battle', ended);
  await matchLogStorage.flushPendingWrites();
  await write;
  await matchLogStorage.markMatchCompleted('old-battle', ended.timestamp);

  await act(async () => {
    render(<App Component={Page} pageProps={{}} router={router} />);
  });
  // Lets any work the start-up began on the database finish.
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

  expect(await matchLogStorage.getEventsForMatch('old-battle')).toHaveLength(1);
  expect(await matchLogStorage.getMatchMetadata('old-battle')).toEqual(
    expect.objectContaining({ status: 'completed' }),
  );
  matchLogStorage.close();
});
