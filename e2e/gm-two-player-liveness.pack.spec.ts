/**
 * GM + two-player LIVENESS pack (E2E-35, E2E-65): what the server does
 * when a participant's connection is lost.
 *
 * E2E-35: "WHEN one player disconnects THEN healthy clients SHALL
 * continue eligible delivery while convergence-dependent progression
 * remains paused until catch-up or audited removal." Two rows, because
 * the two channels follow different policies:
 *  - the campaign channel keeps delivering committed facts and refuses
 *    only the day advance, once the campaign has moved past what the
 *    absent player applied (a player who left fully caught up does not
 *    block the next advance until something else commits);
 *  - a tactical match pauses as a whole, so the healthy player is told of
 *    the pause and no command commits until the absent one is back.
 *
 * E2E-65: "WHEN the GM disconnects beyond the liveness policy THEN GM
 * authority actions and progression SHALL pause and neither tactical
 * player SHALL be promoted." The GM's socket stays open and goes silent,
 * so it is the server's heartbeat timeout that ends it (60 to 80 s). The
 * row covers campaign progression; it launches no battle.
 *
 * The campaign rows speak the production campaign socket from Node, one
 * socket per participant. No row kills the server.
 *
 * @tags @liveness-pack @E2E-35 @E2E-65
 */

import { expect, test } from '@playwright/test';
import path from 'node:path';

import { openSqliteEvidenceReader } from './fixtures/sqliteEvidenceReader';
import {
  openCampaignSyncSocket,
  type ICampaignSyncClient,
  type IWireFrame,
} from './helpers/campaignJournalSocket';
import {
  openRecoverableCampaign,
  type IRecoveryClient,
  type IRecoveryDrive,
} from './helpers/gmTwoPlayerAuthorityRecovery';
import {
  deleteIdentities,
  e2eRunId,
  hostOwnedUnitId,
  launchOneVersusOne,
  openContextPage,
  tapErrorFrames,
} from './helpers/gmTwoPlayerMatchFlow';
import { sendOrder } from './helpers/gmTwoPlayerOrders';

/** The server's own limit (`Protocol.ts`): a client silent for this long is lost. */
const HEARTBEAT_TIMEOUT_MS = 60_000;

/** A campaign drive plus the Node sockets a row opened on it. */
interface ICampaignRig {
  readonly drive: IRecoveryDrive;
  readonly open: (
    who: IRecoveryClient,
    options?: { readonly silent?: boolean; readonly lastSeq?: number },
  ) => Promise<ICampaignSyncClient>;
  readonly close: () => Promise<void>;
}

async function openRig(
  input: Parameters<typeof openRecoverableCampaign>[0],
): Promise<ICampaignRig> {
  const drive = await openRecoverableCampaign(input);
  const sockets: ICampaignSyncClient[] = [];
  return {
    drive,
    async open(who, options) {
      const isGm = who === drive.gm;
      const socket = await openCampaignSyncSocket({
        origin: input.baseURL,
        matchId: drive.session.matchId,
        playerId: who.identity.playerId,
        wireToken: who.identity.wireToken,
        role: isGm ? 'host' : 'guest',
        ...(isGm ? {} : { roomCode: drive.session.roomCode }),
        answerHeartbeats: options?.silent !== true,
        lastSeq: options?.lastSeq,
      });
      sockets.push(socket);
      return socket;
    },
    async close() {
      for (const socket of sockets) socket.close();
      await drive.fixture.cleanup();
    },
  };
}

/** The first frame after `mark` that matches, waiting for it to arrive. */
async function frameAfter(
  client: ICampaignSyncClient,
  mark: number,
  matches: (frame: IWireFrame) => boolean,
): Promise<IWireFrame> {
  let found: IWireFrame | undefined;
  await expect
    .poll(
      () => {
        found = client.frames.slice(mark).find(matches);
        return found === undefined
          ? client.frames.slice(mark).map((f) => f.reason ?? f.kind)
          : 'found';
      },
      { timeout: 20_000 },
    )
    .toBe('found');
  return found!;
}

/** Committed batches for one host command; refused commands leave none. */
function committed(drive: IRecoveryDrive, intentId: string): number {
  const evidence = drive.fixture.openEvidence('app');
  try {
    return evidence.select(
      'SELECT command_id FROM event_journal_batches WHERE stream_type = ? AND stream_id = ? AND command_id = ?',
      [
        'campaign',
        drive.session.campaignId,
        `campaign-intent:${drive.session.campaignId}:${intentId}`,
      ],
    ).length;
  } finally {
    evidence.close();
  }
}

/** The durable seat rows of this campaign session. */
function seats(drive: IRecoveryDrive) {
  const evidence = drive.fixture.openEvidence('app');
  try {
    return evidence.select<{
      participant_id: string;
      seat: string;
      revoked_at: string | null;
    }>(
      'SELECT participant_id, seat, revoked_at FROM campaign_session_participant WHERE campaign_id = ? AND session_id = ?',
      [drive.session.campaignId, drive.session.matchId],
    );
  } finally {
    evidence.close();
  }
}

/** Send a host command and return the event it delivers to `observer`. */
async function commit(
  drive: IRecoveryDrive,
  gm: ICampaignSyncClient,
  observer: ICampaignSyncClient,
  command: 'AllocateSalvage' | 'AdvanceDay' | 'RemoveParticipant',
  intentId: string,
  participantId = '',
): Promise<number> {
  const mark = observer.frames.length;
  const { campaignId } = drive.session;
  if (command === 'AllocateSalvage') {
    gm.sendHostIntent(command, intentId, { value: 0 }, campaignId);
  } else if (command === 'AdvanceDay') {
    gm.sendHostIntent(command, intentId, { days: 1 }, campaignId);
  } else {
    gm.sendHostIntent(command, intentId, { participantId }, campaignId);
  }
  const delivered = await frameAfter(
    observer,
    mark,
    (frame) => frame.kind === 'CampaignEvent' && frame.eventSequence !== null,
  );
  await expect.poll(() => committed(drive, intentId)).toBe(1);
  return delivered.eventSequence!;
}

/** Report `revision` as applied, which is what the day advance waits for. */
function acknowledge(
  drive: IRecoveryDrive,
  client: ICampaignSyncClient,
  revision: number,
): void {
  client.sendFrame({
    kind: 'CampaignAck',
    campaignId: drive.session.campaignId,
    revision,
  });
}

/** Try to advance the day and prove it was refused for `absent`. */
async function expectAdvanceHeld(
  drive: IRecoveryDrive,
  gm: ICampaignSyncClient,
  intentId: string,
  absent: string,
): Promise<void> {
  const mark = gm.frames.length;
  gm.sendHostIntent(
    'AdvanceDay',
    intentId,
    { days: 1 },
    drive.session.campaignId,
  );
  const refusal = await frameAfter(gm, mark, (frame) => frame.kind === 'Error');
  expect(refusal.code).toBe('CAMPAIGN_NOT_CONVERGED');
  expect(refusal.reason).toContain(`${absent}:`);
  expect(committed(drive, intentId)).toBe(0);
}

test('E2E-35 a lost player holds the day advance until catch-up or audited removal while others keep receiving @liveness-pack @E2E-35', async ({
  baseURL,
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const rig = await openRig({ browser, request, baseURL: baseURL ?? '' });
  try {
    const { drive } = rig;
    const absentId = drive.playerTwo.identity.playerId;
    const gm = await rig.open(drive.gm);
    const healthy = await rig.open(drive.playerOne);
    const lost = await rig.open(drive.playerTwo);

    // All three are level before one of them drops.
    const seen = await commit(drive, gm, lost, 'AllocateSalvage', 'all-here');
    acknowledge(drive, healthy, seen);
    acknowledge(drive, lost, seen);
    lost.close();

    const missed = await commit(
      drive,
      gm,
      healthy,
      'AllocateSalvage',
      'while-away',
    );
    acknowledge(drive, healthy, missed);
    await expectAdvanceHeld(drive, gm, 'held-while-away', absentId);

    // Back with its own cursor, the player is sent what it missed, and is
    // still waited for until it reports that applied.
    const returned = await rig.open(drive.playerTwo, { lastSeq: seen });
    await frameAfter(returned, 0, (frame) => frame.eventSequence === missed);
    await expectAdvanceHeld(drive, gm, 'held-until-applied', absentId);
    acknowledge(drive, returned, missed);
    const day = await commit(
      drive,
      gm,
      healthy,
      'AdvanceDay',
      'after-catch-up',
    );
    await frameAfter(returned, 0, (frame) => frame.eventSequence === day);
    acknowledge(drive, healthy, day);
    acknowledge(drive, returned, day);

    // Audited removal: the same hold, lifted by the GM's committed removal.
    returned.close();
    const second = await commit(
      drive,
      gm,
      healthy,
      'AllocateSalvage',
      'away-again',
    );
    acknowledge(drive, healthy, second);
    await expectAdvanceHeld(drive, gm, 'held-for-removal', absentId);
    const removal = await commit(
      drive,
      gm,
      healthy,
      'RemoveParticipant',
      'remove-absent',
      absentId,
    );
    acknowledge(drive, healthy, removal);
    await expect
      .poll(() =>
        seats(drive)
          .filter((row) => row.revoked_at !== null)
          .map((row) => row.participant_id),
      )
      .toEqual([absentId]);
    await commit(drive, gm, healthy, 'AdvanceDay', 'after-removal');
    expect((await rig.open(drive.playerTwo)).terminal).not.toBe('snapshot');
  } finally {
    await rig.close();
  }
});

test('E2E-35 a lost tactical player pauses the match until they are back @liveness-pack @E2E-35', async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const hostPage = await openContextPage(browser);
  const guestPage = await openContextPage(browser);
  const hostTap = tapErrorFrames(hostPage);
  const guestTap = tapErrorFrames(guestPage);
  let identityIds: readonly string[] = [];
  try {
    await hostTap.install();
    await guestTap.install();
    const launched = await launchOneVersusOne({
      browser,
      request,
      hostPage,
      guestPage,
      hostName: `LivenessHost-${Date.now()}`,
      guestName: `LivenessGuest-${Date.now()}`,
      hostPassword: 'LivenessHost123!',
      guestPassword: 'LivenessGuest123!',
    });
    identityIds = launched.identityIds;
    const { matchId } = launched.match;
    const unitId = await hostOwnedUnitId(hostPage);
    const events = (): number => {
      const reader = openSqliteEvidenceReader(
        path.resolve(
          '.sisyphus/e2e-runtime',
          e2eRunId(),
          'multiplayer-matches.db',
        ),
      );
      try {
        return reader.select(
          'SELECT sequence FROM mp_match_events WHERE match_id = ?',
          [matchId],
        ).length;
      } finally {
        reader.close();
      }
    };
    // The server keeps every order id for good, also those of an earlier try.
    const goProne = (): void =>
      sendOrder(
        { tap: hostTap, matchId, playerId: launched.hostToken.playerId },
        `liveness-${crypto.randomUUID()}`,
        { kind: 'GoProne', unitId },
      );

    const paused = hostPage.getByTestId('match-pause-overlay');
    await expect(paused).toHaveCount(0);
    const before = events();
    await guestTap.withReconnectHeld(async () => {
      await expect(paused).toBeVisible({ timeout: 20_000 });
      goProne();
      await expect
        .poll(() => hostTap.frames.map((frame) => frame.code))
        .toContain('MATCH_PAUSED');
      expect(events()).toBe(before);
    });

    await expect(paused).toHaveCount(0, { timeout: 30_000 });
    const guestHeld = guestTap.received.length;
    goProne();
    await expect.poll(events).toBeGreaterThan(before);
    await expect
      .poll(() =>
        guestTap.received
          .slice(guestHeld)
          .some((raw) => raw.includes('"kind":"Event"')),
      )
      .toBe(true);
  } finally {
    await deleteIdentities(request, identityIds);
    await hostPage.context().close();
    await guestPage.context().close();
  }
});

test('E2E-65 a GM who goes silent is timed out, progression pauses and no player is promoted @liveness-pack @E2E-65', async ({
  baseURL,
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const rig = await openRig({ browser, request, baseURL: baseURL ?? '' });
  try {
    const { drive } = rig;
    const { campaignId } = drive.session;
    const gmId = drive.gm.identity.playerId;
    const playerOne = await rig.open(drive.playerOne);
    let playerTwo = await rig.open(drive.playerTwo);
    const silentSince = Date.now();
    const silentGm = await rig.open(drive.gm, { silent: true });

    const propose = (
      client: ICampaignSyncClient,
      who: IRecoveryClient,
      id: string,
    ): number => {
      const mark = client.frames.length;
      client.sendFrame({
        kind: 'CampaignProposal',
        proposal: {
          proposalId: id,
          campaignId,
          proposingPlayerId: who.identity.playerId,
          ts: new Date().toISOString(),
          intent: {
            kind: 'AllocateSalvage',
            campaignId,
            intentId: id,
            payload: { value: 0 },
          },
        },
      });
      return mark;
    };
    const answer = (client: ICampaignSyncClient, mark: number) =>
      frameAfter(
        client,
        mark,
        (frame) => frame.kind === 'Error' || frame.kind === 'CampaignDecision',
      );
    const expectPaused = async (
      client: ICampaignSyncClient,
      mark: number,
    ): Promise<void> => {
      const refusal = await answer(client, mark);
      expect(refusal.code).toBe('MATCH_PAUSED');
      expect(refusal.reason).toBe('campaign-paused-gm-absent');
    };

    // Inside the liveness window the silent GM still counts as present.
    const early = await answer(
      playerOne,
      propose(playerOne, drive.playerOne, 'gm-still-counted'),
    );
    expect(early.kind).toBe('CampaignDecision');

    await expect
      .poll(() => silentGm.isClosed(), { timeout: HEARTBEAT_TIMEOUT_MS * 2 })
      .toBe(true);
    expect(Date.now() - silentSince).toBeGreaterThan(HEARTBEAT_TIMEOUT_MS);
    expect(playerOne.isClosed() || playerTwo.isClosed()).toBe(false);

    await expectPaused(
      playerOne,
      propose(playerOne, drive.playerOne, 'gm-gone-one'),
    );
    // A player who reconnects does not resume the session.
    playerTwo.close();
    playerTwo = await rig.open(drive.playerTwo);
    await expectPaused(
      playerTwo,
      propose(playerTwo, drive.playerTwo, 'gm-gone-two'),
    );
    for (const [index, player] of [playerOne, playerTwo].entries()) {
      const mark = player.frames.length;
      player.sendHostIntent(
        'AdvanceDay',
        `promoted-${index}`,
        { days: 1 },
        campaignId,
      );
      await expectPaused(player, mark);
      expect(committed(drive, `promoted-${index}`)).toBe(0);
    }
    expect(
      seats(drive)
        .filter((row) => row.seat === 'gm' && row.revoked_at === null)
        .map((row) => row.participant_id),
    ).toEqual([gmId]);

    // The same GM returns: the pause lifts, and the authority is still theirs.
    const gm = await rig.open(drive.gm);
    const resumed = await answer(
      playerOne,
      propose(playerOne, drive.playerOne, 'gm-back'),
    );
    expect(resumed.kind).toBe('CampaignDecision');
    const mark = playerOne.frames.length;
    playerOne.sendHostIntent(
      'AdvanceDay',
      'player-after-return',
      { days: 1 },
      campaignId,
    );
    const notHost = await frameAfter(
      playerOne,
      mark,
      (frame) => frame.kind === 'Error',
    );
    expect(notHost.reason).toBe('campaign-host-intent-requires-host');
    expect(committed(drive, 'player-after-return')).toBe(0);
    await commit(drive, gm, playerOne, 'AdvanceDay', 'gm-advances-again');
  } finally {
    await rig.close();
  }
});
