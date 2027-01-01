/**
 * A guest's page sends a proposal again after a lost connection. The server
 * says how it stands, to its sender alone, and commits nothing twice. Over the
 * real sockets, host and SQLite journal.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { GmArbitrationMode } from '@/types/campaign/CoopCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { ICampaignSessionMembershipPort } from '../bindCampaignSyncConnection';
import type { ICampaignHostRegistryEntry } from '../CampaignHostRegistry';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const CAMPAIGN_ID = 'campaign-repeat';
const MATCH_ID = 'match-repeat';
const START = 1_000_000;
const COST = 50_000;

let dir: string;
let registry: CampaignHostRegistry;
let entry: ICampaignHostRegistryEntry;
let removed: Set<string>;
let seatless: Set<string>;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 600; i += 1) await Promise.resolve();
};
/** Everybody is a member until they lose their seat or are removed. */
const membership = {
  isActive: (_campaign: string, _session: string, playerId: string) =>
    !removed.has(playerId) && !seatless.has(playerId),
  isRevoked: (_campaign: string, _session: string, playerId: string) =>
    removed.has(playerId),
  bind: () => ({ kind: 'bound' as const }),
  revoke: () => false,
} as unknown as ICampaignSessionMembershipPort;

async function connect(playerId: string): Promise<MockWireSocket> {
  const socket = new MockWireSocket();
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    logger: quietLogger,
    grantChannel: null,
    membership,
  });
  socket.inbound({
    kind: 'CampaignJoin',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId,
    role: playerId === 'pid_gm' ? 'host' : 'guest',
  });
  await flush();
  return socket;
}

async function open(arbitrationMode: GmArbitrationMode = 'host-review') {
  entry = await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    arbitrationMode,
    state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: START },
  });
}

const order = (id: string, amount = COST) => ({
  proposalId: id,
  campaignId: CAMPAIGN_ID,
  proposingPlayerId: 'pid_guest',
  ts: '2026-12-31T00:00:00.000Z',
  intent: {
    kind: 'SpendFunds',
    campaignId: CAMPAIGN_ID,
    intentId: `intent-${id}`,
    payload: { amount, reason: 'Ammo' },
  },
});
async function propose(
  socket: MockWireSocket,
  proposal: ReturnType<typeof order>,
  playerId = 'pid_guest',
): Promise<void> {
  socket.inbound({
    kind: 'CampaignProposal',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId,
    proposal,
  });
  await flush();
}
async function decide(
  gm: MockWireSocket,
  id: string,
  decision: 'approve' | 'veto' = 'approve',
): Promise<void> {
  gm.inbound({
    kind: 'CampaignDecision',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: 'pid_gm',
    proposalId: id,
    decision,
  });
  await flush();
}

const spends = async () =>
  (await entry.host.getEventLog().getCampaignEvents(1)).filter(
    (event) => event.type === 'FundsChanged',
  ).length;
const kinds = (socket: MockWireSocket) => socket.sent.map(({ kind }) => kind);
const results = (socket: MockWireSocket): unknown[] =>
  socket.sent.flatMap((message: IServerMessage) =>
    message.kind === 'CampaignDecision' ? [message.result] : [],
  );

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'repeat-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  registry = new CampaignHostRegistry();
  removed = new Set();
  seatless = new Set();
});
afterEach(async () => {
  registry.dispose(MATCH_ID);
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true });
});

describe('a proposal that is sent again', () => {
  it('is answered to its sender alone, as it stands', async () => {
    await open();
    const gm = await connect('pid_gm');
    const other = await connect('pid_other');
    const first = await connect('pid_guest');
    await propose(first, order('p'));
    first.close();
    await flush();
    const guest = await connect('pid_guest');
    for (const socket of [gm, other, guest]) socket.sent.length = 0;

    await propose(guest, order('p'));
    expect(results(guest)).toEqual([{ status: 'pending', proposalId: 'p' }]);
    expect(entry.arbiter.getPendingProposals()).toHaveLength(1);
    expect([...gm.sent, ...other.sent]).toEqual([]);

    await decide(gm, 'p');
    for (const socket of [gm, other, guest]) socket.sent.length = 0;
    await propose(guest, order('p'));
    expect(results(guest)).toEqual([
      expect.objectContaining({ status: 'committed', proposalId: 'p' }),
    ]);
    expect([...gm.sent, ...other.sent]).toEqual([]);
    expect(await spends()).toBe(1);
  });

  it('says nothing about it to another player, without a seat or for another order', async () => {
    await open();
    const gm = await connect('pid_gm');
    const other = await connect('pid_other');
    const guest = await connect('pid_guest');
    await propose(guest, order('p'));
    await decide(gm, 'p');
    for (const socket of [gm, other, guest]) socket.sent.length = 0;

    await propose(other, order('p'), 'pid_other');
    await propose(
      other,
      { ...order('p'), proposingPlayerId: 'pid_other' },
      'pid_other',
    );
    await propose(guest, order('p', 2 * COST));
    seatless.add('pid_guest');
    await propose(guest, order('p'));
    expect(guest.sent.at(-1)).toMatchObject({
      reason: 'campaign-not-a-member',
    });
    removed.add('pid_guest');
    await propose(guest, order('p'));
    expect(
      [...gm.sent, ...other.sent, ...guest.sent].filter(
        ({ kind }) => kind !== 'Error' && kind !== 'Close',
      ),
    ).toEqual([]);
    expect(await spends()).toBe(1);
  });

  it('is answered while the campaign waits for the game master', async () => {
    await open();
    const gm = await connect('pid_gm');
    const guest = await connect('pid_guest');
    await propose(guest, order('p'));
    await decide(gm, 'p');
    gm.close();
    await flush();
    guest.sent.length = 0;
    await propose(guest, order('p'));
    expect(kinds(guest)).toEqual(['CampaignDecision']);
    // A new one is not taken, as before.
    await propose(guest, order('p2'));
    expect(guest.sent.at(-1)).toMatchObject({ code: 'MATCH_PAUSED' });
  });

  it('commits once when both copies wait for the host', async () => {
    await open('auto-approve');
    await connect('pid_gm');
    const guest = await connect('pid_guest');
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    void entry.host.runBatchExclusive(() => held);
    await propose(guest, order('p'));
    await propose(guest, order('p'));
    guest.sent.length = 0;
    release();
    await flush();
    expect(await spends()).toBe(1);
    expect(
      results(guest).every(
        (result) => (result as { status: string }).status === 'committed',
      ),
    ).toBe(true);
    expect(kinds(guest)).not.toContain('Error');
  });
});
