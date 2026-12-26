/**
 * A player gives an order and loses the page before the answer. The real
 * client and a durable host settle what became of it, and it happens once.
 */
import type { ILastOrder, ILastOrderStore } from '@/lib/multiplayer/lastOrder';
import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IClientMessage } from '@/types/multiplayer/Protocol';

import { connect, type IClientWebSocket } from '@/lib/multiplayer/client';
import { recoverActiveMatches } from '@/lib/multiplayer/server/MatchRecovery';

import type { ServerMatchHost } from '../ServerMatchHost';

import {
  current,
  MATCH_ID,
  registerViewerHeadMatch,
} from './viewerHeadMatch.test-helpers';

registerViewerHeadMatch();

/** What the tab keeps; the server tests run without a browser. */
function tabStore(): ILastOrderStore {
  let kept: string | null = null;
  return {
    read: () => (kept ? (JSON.parse(kept) as ILastOrder) : null),
    write: (last) => {
      kept = last && JSON.stringify(last);
    },
  };
}

/** How long the stored record of the battle is. */
const recorded = async (): Promise<number> =>
  (await current().files.store().getEvents(MATCH_ID)).length;

let pages = 0;

/** A page of the guest's tab, on a line that may break in either direction. */
async function openPage(
  host: ServerMatchHost,
  lastOrder: ILastOrderStore,
  line: { losesOrders?: true; losesAnswers?: true } = {},
) {
  const { playerId } = current().guest;
  const key = `last-order-${++pages}`;
  const told: ILastOrder[] = [];
  let work = Promise.resolve();
  let joined = false;
  const handle = async (message: IClientMessage): Promise<void> => {
    if (message.kind === 'SessionJoin') {
      await host.handleSessionJoin(
        server,
        playerId,
        undefined,
        MATCH_ID,
        message.deliveryCursor,
        message.replayFidelityReaderMaxVersion,
        message.streamGeneration,
      );
      joined = true;
    } else if (message.kind === 'DeliveryAck') {
      await host.handleDeliveryAck(
        playerId,
        message.deliverySequence,
        message.streamGeneration,
      );
    } else if (message.kind === 'Intent' && !line.losesOrders) {
      await host.handleIntent(message, key, playerId, 'socket');
    }
  };
  const page: IClientWebSocket = {
    readyState: 1,
    send: (data) => {
      work = work.then(() => handle(JSON.parse(data) as IClientMessage));
    },
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
  };
  const server: IMatchSocket = {
    readyState: 1,
    send: (data: string) => {
      if (!joined || !line.losesAnswers) page.onmessage?.({ data });
    },
    close: () => undefined,
  };
  const client = connect(
    'ws://in-memory/x',
    MATCH_ID,
    { playerId, token: 'tok' },
    { socketFactory: () => page, reconnect: false, lastOrder },
  );
  client.on('event', () => undefined);
  client.on('lastOrder', (last) => told.push(last as ILastOrder));
  expect(await host.admitSocket(server, playerId, key, true)).not.toBeNull();
  page.onopen?.({});
  const settle = async (): Promise<void> => {
    let done;
    do {
      done = work;
      await done;
    } while (done !== work);
  };
  await settle();
  expect(client.isReady()).toBe(true);
  return {
    told,
    settle,
    async endPhase(): Promise<void> {
      client.send({ kind: 'AdvancePhase' });
      await settle();
    },
    reload(): void {
      client.close();
      host.detachSocket(server);
    },
  };
}

/** The host after the server started again, with the other player back. */
async function restarted(): Promise<ServerMatchHost> {
  const { files, gm } = current();
  const { hosts } = await recoverActiveMatches(files.reopen());
  const host = hosts.get(MATCH_ID);
  if (!host) throw new Error('The match was not recovered');
  const socket = {
    readyState: 1,
    send: () => undefined,
    close: () => undefined,
  };
  expect(await host.admitSocket(socket, gm.playerId)).not.toBeNull();
  return host;
}

describe.each([false, true])(
  'the last order (server restarted: %s)',
  (restart) => {
    const comeBack = async (tab: ILastOrderStore) => {
      const host = restart ? await restarted() : current().host;
      return openPage(host, tab);
    };

    it('was accepted, and is not carried out again', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesAnswers: true });
      const before = await recorded();
      await page.endPhase();
      const after = await recorded();
      expect(after).toBeGreaterThan(before);
      expect(tab.read()?.answer).toBeUndefined();
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
      expect(await recorded()).toBe(after);
    });

    it('never arrived, and is carried out once now', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesOrders: true });
      const before = await recorded();
      await page.endPhase();
      expect(await recorded()).toBe(before);
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
      const once = await recorded();
      expect(once).toBeGreaterThan(before);
      back.reload();
      await comeBack(tab);
      expect(await recorded()).toBe(once);
    });

    it('never arrived, and was missed: the battle went on without it', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesOrders: true });
      await page.endPhase();
      const { gm } = current();
      const before = await recorded();
      await gm.submit(gm.envelope('gm-1', { kind: 'AdvancePhase' }, gm.head()));
      const after = await recorded();
      expect(after).toBeGreaterThan(before);
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
      expect(await recorded()).toBe(after);
    });
  },
);
