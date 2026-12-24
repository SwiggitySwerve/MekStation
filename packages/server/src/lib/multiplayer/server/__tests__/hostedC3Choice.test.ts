/**
 * A hosted player chooses a C3 link: the host records it and every player
 * hears of it, as they do of the links the battle opens with.
 */
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import {
  CREW_MATCH,
  CrewBattle,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
});

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
});

const hears = (playerId: string) =>
  battle.sockets
    .get(playerId)!
    .frames.some(
      (frame: IServerMessage) =>
        frame.kind === 'Event' &&
        (frame.event as { type?: string }).type ===
          GameEventType.C3NetworkChosen,
    );

describe('a C3 link chosen in a hosted battle', () => {
  it('is recorded and told to every player', async () => {
    const refs: Record<string, string> = {
      'unit-host': 'grand-dragon-drg-7k',
      'unit-ally': 'atlas-as7-cm',
    };
    battle = await CrewBattle.open({
      teams: true,
      meta: (meta) => ({
        ...meta,
        unitBootstrap: meta.unitBootstrap?.map((unit) => ({
          ...unit,
          unitRef: refs[unit.unitId] ?? unit.unitRef,
        })),
      }),
    });
    const links = () =>
      battle.state.c3Network?.networks.map((network) =>
        network.members.map((member) => member.entityId),
      ) ?? [];
    expect(links()).toEqual([['unit-ally', 'unit-host']]);

    const leave = {
      kind: 'ChooseC3Network',
      unitId: 'unit-host',
      peerId: null,
    } as const;
    expect(refusals(await battle.order('rival', leave))).not.toEqual([]);
    expect(refusals(await battle.order('host', leave))).toEqual([]);
    await battle.idle();

    expect(links()).toEqual([]);
    const recorded = await battle.store.getEvents(CREW_MATCH);
    expect(recorded.map((event) => event.type)).toContain(
      GameEventType.C3NetworkChosen,
    );
    expect(['host', 'ally', 'guest', 'rival'].filter(hears)).toEqual([
      'host',
      'ally',
      'guest',
      'rival',
    ]);
  });
});
