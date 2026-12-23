/**
 * Seeded duel setup and shared probes for the generation-recovery and
 * journal-publication-recovery suites. Not a test file.
 *
 * `withDuel` seeds a rewindable duel past Movement on real SQLite files,
 * enables combat journal authority, switches to fake timers and closes
 * every warm guest wire it opened. The remaining helpers issue an order
 * the server never receives, deliver a client's resends, and read whether
 * store, live host and journal agree on the head. Suites still call
 * `installWarmReconnectEnvironment()` themselves.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';

import type { DurableMatchStore } from '../DurableMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import {
  endWarmReconnectCase,
  installWarmReconnectTimers,
} from './warmReconnectEnvironment.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_GUEST,
  WARM_RECONNECT_MATCH_ID,
} from './warmReconnectMatch.test-helpers';
import {
  createWarmReconnectFiles,
  journalRevision,
  type IWarmReconnectFiles,
} from './warmReconnectStorage.test-helpers';
import {
  createWarmReconnectWire,
  type ISentIntent,
  type IWarmReconnectWire,
} from './warmReconnectWire.test-helpers';

const MATCH_ID = WARM_RECONNECT_MATCH_ID;
const GUEST = WARM_RECONNECT_GUEST;

/** Connection key the GM seat's intents arrive on. */
export const DUEL_GM_CONNECTION = 'gm-seat';

export interface IDuelContext {
  readonly files: IWarmReconnectFiles;
  readonly host: ServerMatchHost;
  readonly targetRevision: number;
  /** Open a warm guest client on `host` (or a stand-in) and join it. */
  readonly openGuest: (host?: ServerMatchHost) => Promise<IWarmReconnectWire>;
}

/** Seeded duel past Movement, journal authority on, fake timers running. */
export async function withDuel(
  run: (ctx: IDuelContext) => Promise<void>,
): Promise<void> {
  const files = await createWarmReconnectFiles();
  _setCombatJournalAuthorityModeForTests('enabled');
  const wires: IWarmReconnectWire[] = [];
  try {
    const { host, targetRevision } = await startRewindableDuel(
      files.store(),
      true,
    );
    installWarmReconnectTimers();
    await run({
      files,
      host,
      targetRevision,
      openGuest: async (target = host) => {
        const wire = createWarmReconnectWire(target, {
          matchId: MATCH_ID,
          playerId: GUEST,
          token: 'test-guest-token',
        });
        wires.push(wire);
        await wire.join();
        return wire;
      },
    });
  } finally {
    for (const wire of wires) wire.close();
    await endWarmReconnectCase(files);
  }
}

/** Issue an order the server never receives; return its stamped intent. */
export function issueLostOrder(
  wire: IWarmReconnectWire,
  order: 'AdvancePhase' | 'Concede',
): ISentIntent {
  if (order === 'Concede')
    wire.client.send({ kind: 'Concede', side: 'opponent' });
  else wire.client.send({ kind: 'AdvancePhase' });
  const sent = wire.sentIntents().at(-1);
  if (!sent) throw new Error('The client stamped no intent');
  expect(wire.client.lifecycle().pendingIntentCount).toBe(1);
  return sent;
}

/** Deliver every intent the client wrote on its newest socket. */
export async function deliverResends(
  host: ServerMatchHost,
  wire: IWarmReconnectWire,
): Promise<{ readonly count: number; readonly frames: IServerMessage[] }> {
  const resends = wire
    .latest()
    .writes.filter(
      (frame): frame is ISentIntent =>
        frame.kind === 'Intent' && !!frame.intentId,
    );
  const frames: IServerMessage[] = [];
  for (const retry of resends)
    frames.push(
      ...(await host.handleIntent(retry, wire.latest().connectionKey, GUEST)),
    );
  return { count: resends.length, frames };
}

export interface IHostCounts {
  readonly store: number;
  readonly host: number;
  readonly journal: number | null;
}

/** Read each source independently. An unjournalled duel has no third head. */
export async function counts(
  store: DurableMatchStore,
  host: ServerMatchHost,
  journalAuthority = true,
): Promise<IHostCounts> {
  return {
    store: (await store.getEvents(MATCH_ID)).length,
    host: host.getSessionForTests().events.length,
    journal: journalAuthority ? journalRevision(MATCH_ID) : null,
  };
}

export const agreeing = (length: number): IHostCounts => ({
  store: length,
  host: length,
  journal: length,
});
