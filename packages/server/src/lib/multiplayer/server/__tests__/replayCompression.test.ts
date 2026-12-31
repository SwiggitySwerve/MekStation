/**
 * Which messages `ws` may compress. Compressed length can betray a secret that
 * shares a message with text somebody else wrote, so only the parts of a
 * replay that hold nothing secret are.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { hostedFogBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GameEventType } from '@/types/gameplay';

import { send } from '../campaignSocketFrames';
import {
  BLUE,
  EYES,
  heldBy,
  hostOf,
  join,
  ledByWatcher,
  MASTER,
  MATCH,
  NOW,
  publish,
  RED,
  storeWith,
} from './fogStreams.test-helpers';

const record = hostedFogBattle(MATCH);

/** The kinds of the messages `playerId` gets, by whether they are compressed. */
async function sentTo(playerId: string, fogOfWar: boolean, steps = -1) {
  const store = await storeWith(record.slice(0, steps));
  if (playerId === MASTER) await ledByWatcher(store);
  const { config } = await store.getMatchMeta(MATCH);
  await store.updateMatchMeta(MATCH, { config: { ...config, fogOfWar } });
  const host = await hostOf(store);
  const kinds = { compressed: new Set<string>(), plain: new Set<string>() };
  const socket = await join(host, playerId, (data, options) => {
    const { kind } = JSON.parse(data) as IServerMessage;
    kinds[options?.compress === false ? 'plain' : 'compressed'].add(kind);
  });
  // A device confirms what it got, or the host stops sending.
  await host.handleDeliveryAck(playerId, heldBy(socket) - 1);
  await publish(host, store, record.at(steps)!);
  await host.closeMatch();
  expect(socket.sent.length).toBeGreaterThan(3);
  return kinds;
}

it.each([BLUE, RED, EYES])(
  'compresses only the replay for %s where nothing is hidden',
  async (playerId) => {
    const { compressed, plain } = await sentTo(playerId, false);
    expect([...compressed]).toEqual(['ReplayChunk']);
    expect(plain).toContain('LobbyUpdated');
    expect(plain).toContain('Event');
    expect(plain).not.toContain('ReplayChunk');
  },
);

it('leaves a replay with an order that is still secret as it is', async () => {
  const declared = record.findIndex(
    ({ type }) => type === GameEventType.AttackDeclared,
  );
  const { attackerId } = record[declared]!.payload as IAttackDeclaredPayload;
  const [own, other] = attackerId.startsWith('blue')
    ? [BLUE, RED]
    : [RED, BLUE];
  expect([...(await sentTo(own, false, declared + 1)).compressed]).toEqual([]);
  for (const playerId of [other, EYES])
    expect([
      ...(await sentTo(playerId, false, declared + 1)).compressed,
    ]).toEqual(['ReplayChunk']);
});

it.each([BLUE, RED, EYES, MASTER])(
  'compresses nothing for %s in a match with hidden information',
  async (playerId) => {
    const { compressed, plain } = await sentTo(playerId, true);
    expect([...compressed]).toEqual([]);
    expect(plain).toContain('ReplayChunk');
  },
);

it('compresses nothing of a campaign', () => {
  const socket = { readyState: 1, send: jest.fn(), close: jest.fn() };
  const message = { kind: 'Heartbeat', matchId: MATCH, ts: NOW } as const;
  send(socket, message);
  expect(socket.send.mock.calls).toEqual([
    [JSON.stringify(message), { compress: false }],
  ]);
});
