/**
 * Ten co-op missions of one campaign, one after another, through the screens:
 * the host is game master in Command HQ, the guest fights, the host concedes.
 * Along the way both browsers reload, the guest closes the page and comes
 * back, a launch is cut short, one campaign day passes, the game master
 * corrects the funds while a battle runs and the server is
 * killed three times: between missions, in mid-battle and as a concession
 * commits, before the battle is counted.
 *
 * E2E-38: the finished battle reaches the campaign many times over (several
 * reads at once after the last kill, the browsers' own reads, every battle
 * read again at the end) and is recorded once.
 * E2E-54: after every mission the seats, forces, unit owners, journal chain,
 * receipts and the contract's count are read from the screens and, read-only,
 * from the run's own databases.
 *
 * Needs scripts/e2e/relaunching-server.mjs and Linux (/proc) for the kills.
 *
 * @tags @restart-pack @coop @E2E-38 @E2E-54
 */

import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import Database from 'better-sqlite3';

import {
  concede,
  cutLaunchShort,
  expectOnlyHostCanConcede,
  joinSession,
  launchAndWatch,
  pickForces,
  startCoopMissionCampaign,
  takeFirstTurn,
  type ICoopMissionCampaign,
} from './helpers/coopMission';
import { armScopedFault, e2eRunId } from './helpers/gmTwoPlayerMatchFlow';
import {
  awaitServerRestart,
  killAndRelaunchServer,
  readServerStartMs,
} from './helpers/serverRestartEvidence';
import { declineActivation } from './helpers/sharedBattle';

interface ICampaignRecord {
  readonly body: {
    readonly currentDate: string;
    readonly gmInterventionEvents?: readonly {
      readonly publicSummary: string;
    }[];
    readonly coopSession: { readonly matchId: string };
    readonly processedBattleIds?: readonly string[];
    readonly forces: readonly (readonly [
      string,
      { readonly name: string; readonly unitIds: readonly string[] },
    ])[];
    readonly rosterProjection: {
      readonly units: readonly {
        readonly unitId: string;
        readonly unitRef: string;
        readonly pilotId: string;
      }[];
      readonly pilots: readonly {
        readonly pilotId: string;
        readonly campaignMissions: number;
      }[];
    };
  };
}

interface IMatchMeta {
  readonly hostPlayerId: string;
  readonly unitBootstrap: readonly {
    readonly unitId: string;
    readonly side: string;
    readonly ownerPlayerId?: string;
  }[];
  readonly coopMission: {
    readonly sessionId: string;
    readonly deployingPlayerIds: readonly string[];
    readonly acceptedHead: {
      readonly branchId: string;
      readonly revision: number;
    };
  };
}

interface IJournalEvent {
  readonly command_id: string;
  readonly branch_id: string;
  readonly stream_revision: number;
  readonly event_type: string;
  readonly previous_stream_event_digest: string | null;
  readonly event_digest: string;
  readonly payload_json: string;
}

/** Rows of one of this run's server databases, over a read-only connection. */
function readRows<T>(
  file: 'mekstation.db' | 'multiplayer-matches.db',
  sql: string,
  ...parameters: readonly string[]
): T[] {
  const db = new Database(`.sisyphus/e2e-runtime/${e2eRunId()}/${file}`, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    return db.prepare(sql).all(...parameters) as T[];
  } finally {
    db.close();
  }
}

const journal = (campaignId: string): IJournalEvent[] =>
  readRows(
    'mekstation.db',
    `SELECT command_id, branch_id, stream_revision, event_type,
            previous_stream_event_digest, event_digest, payload_json
     FROM event_journal_events
     WHERE stream_type = 'campaign' AND stream_id = ?
     ORDER BY stream_revision`,
    campaignId,
  );

/** The battle ids of the journal's result receipts, in journal order. */
const receipts = (campaignId: string): string[] =>
  journal(campaignId)
    .filter((event) => event.event_type === 'BattleResultRecorded')
    .map(
      (event) =>
        (
          JSON.parse(event.payload_json) as {
            campaignEvent: { payload: { battleId: string } };
          }
        ).campaignEvent.payload.battleId,
    );

/** Every match this co-op session launched, oldest first. */
const sessionMatches = (
  sessionId: string,
): { match_id: string; status: string; meta_json: string }[] =>
  readRows(
    'multiplayer-matches.db',
    `SELECT match_id, status, meta_json FROM mp_matches
     WHERE json_extract(meta_json, '$.coopMission.sessionId') = ?
     ORDER BY created_at`,
    sessionId,
  );

/** The one battle of the session that is not over. */
function openMatchId(sessionId: string): string {
  const open = sessionMatches(sessionId).filter(
    (match) => match.status !== 'completed',
  );
  expect(open).toHaveLength(1);
  return open[0].match_id;
}

const gameEndings = (matchId: string): number =>
  readRows<{ n: number }>(
    'multiplayer-matches.db',
    `SELECT COUNT(*) AS n FROM mp_match_events
     WHERE match_id = ? AND json_extract(event_json, '$.type') = 'game_ended'`,
    matchId,
  )[0].n;

async function readCampaign(
  request: APIRequestContext,
  campaignId: string,
): Promise<ICampaignRecord> {
  const response = await request.get(`/api/campaigns/${campaignId}`, {
    headers: { 'X-MekStation-Lifecycle-Rules': '2' },
  });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as ICampaignRecord;
}

/** Who sits where, which force holds which unit and who flies it. */
async function readStanding(request: APIRequestContext, campaignId: string) {
  const { body } = await readCampaign(request, campaignId);
  return {
    seats: readRows<{ participant_id: string; seat: string }>(
      'mekstation.db',
      `SELECT participant_id, seat, session_id, revoked_at
       FROM campaign_session_participant
       WHERE campaign_id = ? ORDER BY seat`,
      campaignId,
    ),
    forces: body.forces.map(([id, force]) => ({
      id,
      name: force.name,
      unitIds: force.unitIds,
    })),
    units: body.rosterProjection.units.map(({ unitId, unitRef, pilotId }) => ({
      unitId,
      unitRef,
      pilotId,
    })),
  };
}

/** The campaign socket frames a page sends and receives, as text. */
function recordFrames(
  page: Page,
  frames: { readonly sent: string[]; readonly received: string[] },
): void {
  page.on('websocket', (socket) => {
    socket.on('framesent', ({ payload }) => frames.sent.push(String(payload)));
    socket.on('framereceived', ({ payload }) =>
      frames.received.push(String(payload)),
    );
  });
}

/**
 * A restart can outlast the battle page's own reconnects; it then offers
 * Try Again. Ends with the battle live on this page again.
 */
async function rejoinBattle(page: Page): Promise<void> {
  const retry = page.getByRole('button', { name: 'Try again' });
  const live = page.getByText('Tactical match is up to date.');
  await expect(retry.or(live).first()).toBeVisible({ timeout: 60_000 });
  if (await retry.isVisible()) await retry.click();
  await expect(live).toBeVisible({ timeout: 30_000 });
}

test('ten co-op missions in a row survive reloads and server kills, each counted once @E2E-38 @E2E-54', async ({
  browser,
  request,
}) => {
  test.setTimeout(600_000);
  const hostContext: BrowserContext = await browser.newContext();
  const guestContext: BrowserContext = await browser.newContext();
  const host = await hostContext.newPage();
  let guest = await guestContext.newPage();
  const hostFrames = { sent: [] as string[], received: [] as string[] };
  const guestFrames = { sent: [] as string[], received: [] as string[] };
  recordFrames(host, hostFrames);
  recordFrames(guest, guestFrames);

  try {
    const campaign: ICoopMissionCampaign = await startCoopMissionCampaign(
      host,
      guest,
      request,
      'Ten Missions',
    );
    const { campaignId, launchPath, missionsPath, roomCode } = campaign;
    const sessionId = (await readCampaign(request, campaignId)).body.coopSession
      .matchId;
    const token = await host.evaluate((id) => {
      const stored = sessionStorage.getItem(
        `mekstation.coopCampaign.token.${id}`,
      );
      return (JSON.parse(stored ?? '{}') as { wireToken?: string }).wireToken;
    }, sessionId);
    const asHost = { headers: { Authorization: `Bearer ${token}` } };
    const standing = await readStanding(request, campaignId);
    expect(standing.seats.map(({ seat }) => seat)).toEqual(['gm', 'player']);
    const [gm, player] = standing.seats.map((seat) => seat.participant_id);
    const second = standing.forces.find(({ name }) => name === 'Second Lance')!;
    expect(second.unitIds).toHaveLength(1);
    const guestUnit = standing.units.find(
      ({ unitId }) => unitId === second.unitIds[0],
    )!;

    const counted: string[] = [];
    let head = journal(campaignId);
    let acceptedRevision = 0;

    /** Both players pick, the host launches; returns the new match's id. */
    const launch = async (): Promise<string> => {
      await pickForces(host, guest, launchPath);
      await launchAndWatch(host);
      return openMatchId(sessionId);
    };

    /** The guest goes to the Missions page and plays to their first move. */
    const fight = async (): Promise<void> => {
      await guest.goto(missionsPath);
      await takeFirstTurn(guest);
    };

    /** Everything that must hold once the battle `matchId` is over. */
    const expectCounted = async (matchId: string): Promise<void> => {
      counted.push(matchId);
      const total = counted.length;
      for (const page of [host, guest]) {
        await page.goto(missionsPath);
        await expect(
          page.getByText(`0 / ${total}`, { exact: true }),
        ).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId(/^coop-battle-/)).toHaveCount(0);
      }
      const { body } = await readCampaign(request, campaignId);
      expect(body.processedBattleIds).toEqual(counted);
      expect(receipts(campaignId)).toEqual(counted);
      // Only the guest's pilot fought, once in every mission.
      for (const pilot of body.rosterProjection.pilots)
        expect(pilot.campaignMissions).toBe(
          pilot.pilotId === guestUnit.pilotId ? total : 0,
        );
      expect(await readStanding(request, campaignId)).toEqual(standing);

      const matches = sessionMatches(sessionId);
      expect(matches.map((match) => [match.match_id, match.status])).toEqual(
        counted.map((id) => [id, 'completed']),
      );
      expect(gameEndings(matchId)).toBe(1);
      const meta = JSON.parse(matches[total - 1].meta_json) as IMatchMeta;
      expect(meta.hostPlayerId).toBe(gm);
      expect(meta.coopMission.deployingPlayerIds).toEqual([player]);
      expect(
        meta.unitBootstrap.filter((unit) => unit.side === 'player'),
      ).toEqual([
        expect.objectContaining({
          unitId: guestUnit.unitId,
          ownerPlayerId: player,
        }),
      ]);
      expect(meta.coopMission.acceptedHead.branchId).toBe('root');
      expect(meta.coopMission.acceptedHead.revision).toBeGreaterThan(
        acceptedRevision,
      );
      acceptedRevision = meta.coopMission.acceptedHead.revision;

      // The journal only ever grows: one branch, no hole, an unbroken chain.
      const events = journal(campaignId);
      expect(events.slice(0, head.length)).toEqual(head);
      events.forEach((event, index) => {
        expect(event.branch_id).toBe('root');
        expect(event.stream_revision).toBe(index + 1);
        expect(event.previous_stream_event_digest).toBe(
          index === 0 ? null : events[index - 1].event_digest,
        );
      });
      head = events;
    };

    /** The host concedes, the guest sees it, and it counts. */
    const concedeAndCount = async (matchId: string): Promise<void> => {
      await concede(host);
      await expect(guest.getByText('Opponent wins')).toBeVisible();
      await expectCounted(matchId);
    };

    await test.step('mission 1: from launch to count', async () => {
      const matchId = await launch();
      await fight();
      await expectOnlyHostCanConcede(guest);
      await concedeAndCount(matchId);
    });

    await test.step('mission 2: the guest reloads in mid-battle', async () => {
      const matchId = await launch();
      await fight();
      await guest.reload();
      await expect(guest.getByText('Plot or stay')).toBeVisible();
      await concedeAndCount(matchId);
    });

    await test.step('mission 3: both browsers reload between missions', async () => {
      for (const page of [host, guest]) {
        await page.goto(missionsPath);
        await page.reload();
      }
      const matchId = await launch();
      await fight();
      await concedeAndCount(matchId);
    });

    await test.step('mission 4: the guest closes the page and returns', async () => {
      const matchId = await launch();
      await fight();
      await guest.close();
      guest = await guestContext.newPage();
      recordFrames(guest, guestFrames);
      // A new tab holds no sign-in: the way back is the room code.
      await joinSession(guest, roomCode);
      await guest.goto(missionsPath);
      await guest.getByRole('link', { name: 'Open Battle' }).click();
      await expect(guest.getByText('Plot or stay')).toBeVisible();
      await concedeAndCount(matchId);
    });

    await test.step('mission 5: the server is killed between missions', async () => {
      await killAndRelaunchServer(request);
      const matchId = await launch();
      await fight();
      await concedeAndCount(matchId);
    });

    await test.step('mission 6: the server is killed in mid-battle', async () => {
      const matchId = await launch();
      await fight();
      await killAndRelaunchServer(request);
      for (const page of [guest, host]) await rejoinBattle(page);
      // The same move is still the guest's, and an order is taken.
      await expect(guest.getByText('Plot or stay')).toBeVisible();
      await declineActivation(guest).click();
      await expect(guest.getByText('Plot or stay')).toBeHidden();
      expect(openMatchId(sessionId)).toBe(matchId);
      await concedeAndCount(matchId);
    });

    await test.step('mission 7: the launch is cut short and resumed', async () => {
      await pickForces(host, guest, launchPath);
      await cutLaunchShort(host, guest, missionsPath);
      await launchAndWatch(host);
      const matchId = openMatchId(sessionId);
      await fight();
      await concedeAndCount(matchId);
    });

    await test.step('one campaign day passes on both screens', async () => {
      await Promise.all(
        [host, guest].map((page) =>
          page.goto(`/gameplay/campaigns/${campaignId}`),
        ),
      );
      const date = (page: Page) => page.getByTestId('day-advance-current-date');
      const before = (await readCampaign(request, campaignId)).body.currentDate;
      const next = new Date(before);
      next.setUTCDate(next.getUTCDate() + 1);
      const day = next.toISOString().slice(0, 10);
      for (const page of [host, guest])
        await expect(date(page)).toHaveAttribute(
          'datetime',
          before.slice(0, 10),
        );
      hostFrames.sent.length = 0;
      guestFrames.received.length = 0;
      await host.getByTestId('advance-day-btn').click();
      for (const page of [host, guest])
        await expect(date(page)).toHaveAttribute('datetime', day);
      await expect
        .poll(
          async () =>
            (await readCampaign(request, campaignId)).body.currentDate,
        )
        .toContain(day);
      await expect(host.getByTestId('advance-day-btn')).toBeEnabled();
      // One save moves the date and does the day's work.
      expect(
        hostFrames.sent.filter((frame) => frame.includes('"AdvanceDay"')),
      ).toEqual([]);
      const dayFrames = guestFrames.received
        .map((frame) => /"(CampaignSnapshot|CampaignDayAdvanced)"/.exec(frame))
        .flatMap((match) => (match ? [match[1]] : []));
      expect(dayFrames.at(-1)).toBe('CampaignDayAdvanced');
      expect(dayFrames.at(-2)).toBe('CampaignSnapshot');
      expect(
        dayFrames.filter((kind) => kind === 'CampaignDayAdvanced'),
      ).toHaveLength(1);
    });

    await test.step('mission 8: the funds are corrected in mid-battle', async () => {
      const matchId = await launch();
      await fight();
      const corrections = async () =>
        (await readCampaign(request, campaignId)).body.gmInterventionEvents ??
        [];
      expect(await corrections()).toEqual([]);
      await host.goto(missionsPath);
      await host.getByTestId('campaign-nav-command-group').click();
      await host.getByRole('link', { name: 'GM Ledger' }).click();
      await host.getByTestId('gm-ledger-correction-type').selectOption('funds');
      await host.getByTestId('gm-ledger-amount').fill('1234');
      await host.getByTestId('gm-ledger-reason').fill('Table ruling');
      await host.getByTestId('gm-ledger-preview-btn').click();
      await host.getByTestId('gm-ledger-approve-btn').click();
      await expect(host.getByTestId('gm-ledger-approval-status')).toContainText(
        'Approved and applied',
      );
      await expect.poll(async () => (await corrections()).length).toBe(1);
      const [{ publicSummary }] = await corrections();
      expect(publicSummary).toContain('1,234');
      const funds = /[\d,]+(?= C-bills)/.exec(
        await host.getByTestId('gm-ledger-balance').innerText(),
      )?.[0];
      expect(funds).toBeTruthy();
      // The guest's battle goes on meanwhile.
      await expect(guest.getByText('Match Paused')).toHaveCount(0);
      await declineActivation(guest).click();
      await expect(guest.getByText('Plot or stay')).toBeHidden();
      await host.goto(missionsPath);
      await host.getByRole('link', { name: 'Open Battle' }).click();
      await concedeAndCount(matchId);
      for (const page of [host, guest]) {
        await page.goto(`/gameplay/campaigns/${campaignId}/finances`);
        await expect(page.getByTestId('finances-balance')).toContainText(
          funds!,
        );
      }
    });

    await test.step('mission 9: the server dies before the battle is counted', async () => {
      const matchId = await launch();
      await fight();
      const startedBefore = await readServerStartMs(request);
      await armScopedFault(request, 'process-exit-after-commit', matchId);
      await concede(host);
      await awaitServerRestart(request, startedBefore);
      expect(gameEndings(matchId)).toBe(1);
      // Everybody asks for the finished battle at once.
      const reads = await Promise.all(
        [
          `/api/multiplayer/matches/${matchId}`,
          `/api/multiplayer/matches/${matchId}`,
          `/api/multiplayer/matches/${matchId}`,
          `/api/multiplayer/matches/${sessionId}/battles`,
        ].map((path) => request.get(path, asHost)),
      );
      expect(reads.map((read) => read.status())).toEqual([200, 200, 200, 200]);
      // Both battle pages are shown the end; the host's page records it too.
      for (const page of [guest, host]) {
        const retry = page.getByRole('button', { name: 'Try again' });
        const over = page.getByText(
          /This hosted mission has finished|Opponent wins/,
        );
        await expect(retry.or(over).first()).toBeVisible({ timeout: 60_000 });
        if (await retry.isVisible()) await retry.click();
        await expect(over.first()).toBeVisible();
      }
      await expectCounted(matchId);
    });

    // Last of the ten, so that a fault here does not hide the others.
    await test.step('mission 10: the host reloads in mid-battle', async () => {
      const matchId = await launch();
      await fight();
      await host.reload();
      await expect(
        host.getByText('You are watching this battle as game master', {
          exact: false,
        }),
      ).toBeVisible();
      // The reloaded page shows Concede enabled for a moment before a pause
      // reaches it, so the proof is a guest order that the server takes.
      await expect(
        guest.getByText('Match Paused'),
        'the game master is back on the battle page, so the battle runs on',
      ).toHaveCount(0, { timeout: 30_000 });
      await declineActivation(guest).click();
      await expect(guest.getByText('Plot or stay')).toBeHidden();
      await concedeAndCount(matchId);
    });

    await test.step('every result delivered again changes nothing', async () => {
      const before = journal(campaignId);
      for (const matchId of counted) {
        const replies = await Promise.all(
          [0, 1, 2].map(async () => {
            const read = await request.get(
              `/api/multiplayer/matches/${matchId}`,
              asHost,
            );
            expect(read.status()).toBe(200);
            return (await read.json()) as {
              outcome: { matchId: string };
              onCampaign: boolean;
            };
          }),
        );
        expect(replies[0].outcome.matchId).toBe(matchId);
        expect(replies.map((reply) => reply.outcome)).toEqual(
          replies.map(() => replies[0].outcome),
        );
        expect(replies.every((reply) => reply.onCampaign)).toBe(true);
        // One receipt, in the only batch that records this battle.
        expect(
          new Set(
            before
              .filter(
                (event) =>
                  event.event_type === 'BattleResultRecorded' &&
                  event.payload_json.includes(matchId),
              )
              .map((event) => event.command_id),
          ).size,
        ).toBe(1);
      }
      expect(journal(campaignId)).toEqual(before);
      expect(receipts(campaignId)).toEqual(counted);
      expect(new Set(counted).size).toBe(10);
      expect(
        (await readCampaign(request, campaignId)).body.gmInterventionEvents,
      ).toHaveLength(1);
    });
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});
