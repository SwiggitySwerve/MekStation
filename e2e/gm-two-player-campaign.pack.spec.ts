/**
 * Ten co-op missions of one campaign, one after another, through the screens:
 * the host is game master in Command HQ, two guests fight, the host concedes.
 * Along the way the browsers reload, a battle everybody left goes out of the
 * server's memory and cannot be read back at first, one guest drops out of a
 * battle and the other commands for them until they come back, a launch is cut
 * short, one campaign day passes, the game master corrects the funds and the
 * date while a battle runs, and the server is killed over and over: between
 * missions, in mid-battle, with an altered battle record, as a concession
 * commits before the battle is counted, and after the game master corrects the
 * ninth battle at the end.
 *
 * E2E-37, E2E-56: every battle ends once in its log, on every screen and in
 * the campaign's receipts, however often the server restarts.
 * E2E-38: the finished battle reaches the campaign many times over (several
 * reads at once after the last kill, the browsers' own reads, every battle
 * read again at the end) and is recorded once.
 * E2E-54: after every mission the seats, forces, unit owners, journal chain,
 * receipts and the contract's count are read from the screens and, read-only,
 * from the run's own databases.
 * E2E-52: so are both guests' places and the campaign's revision in the next
 * mission.
 * E2E-53: the ally's 'Mech is a design of the players' own; every battle, also
 * after the kills, fields it with its own armor.
 * E2E-68: a battle whose record was altered is blocked with a sentence for
 * everybody, and the campaign's own session goes on.
 * E2E-46: one day is one command in the journal, with the new campaign and the
 * passed day as its two events, and reaches both guests as those two.
 * E2E-45, E2E-60: the question before a correction names the campaign days,
 * the change of the balance and how many transactions and battles are lost;
 * after it the campaign stands as if the corrected result had counted the first
 * time, and the lost battle does not come back.
 *
 * Not shown here. E2E-45: that a rewind of the battle alone is refused once the
 * campaign has its receipt (rewindCommitRoute.test.ts). E2E-60: a preview of
 * the affected days one by one, of derived event families, projections and
 * artifacts, and private audit evidence.
 *
 * Needs scripts/e2e/relaunching-server.mjs and Linux (/proc) for the kills.
 *
 * @tags @restart-pack @coop @E2E-37 @E2E-38 @E2E-45 @E2E-46 @E2E-52 @E2E-53 @E2E-54 @E2E-56 @E2E-60 @E2E-68
 */

import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import Database from 'better-sqlite3';

import locust from '../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import {
  concede,
  cutLaunchShort,
  expectOnlyHostCanConcede,
  expectWatchingMission,
  joinSession,
  launchAndWatch,
  pickForces,
  startCoopMissionCampaign,
  takeFirstTurn,
  type ICoopMissionCampaign,
} from './helpers/coopMission';
import {
  armScopedFault,
  e2eRunId,
  releaseUnattendedMatch,
} from './helpers/gmTwoPlayerMatchFlow';
import {
  awaitServerRestart,
  killAndRelaunchServer,
  readServerStartMs,
} from './helpers/serverRestartEvidence';
import {
  battleAdvance,
  battlePhase,
  declineActivation,
} from './helpers/sharedBattle';
import { shownDate } from './helpers/shownDate';

/** The ally's own Locust has one point less here than the stock one. */
const OWN_LEFT_ARM = locust.armor.allocation.LEFT_ARM - 1;

interface ICampaignRecord {
  readonly body: {
    readonly currentDate: string;
    readonly gmInterventionEvents?: readonly {
      readonly publicSummary: string;
    }[];
    readonly timeCascadeEvents?: readonly unknown[];
    readonly battleCorrections?: readonly unknown[];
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

/** Rewrites the match's newest stored event; returns what puts it back. */
function changeLastEvent(
  matchId: string,
  change: (json: string) => string,
): () => void {
  const [last] = readRows<{ sequence: number; event_json: string }>(
    'multiplayer-matches.db',
    `SELECT sequence, event_json FROM mp_match_events
     WHERE match_id = ? ORDER BY sequence DESC LIMIT 1`,
    matchId,
  );
  const write = (json: string): void => {
    const db = new Database(
      `.sisyphus/e2e-runtime/${e2eRunId()}/multiplayer-matches.db`,
      { fileMustExist: true, timeout: 10_000 },
    );
    try {
      const { changes } = db
        .prepare(
          `UPDATE mp_match_events SET event_json = ?
           WHERE match_id = ? AND sequence = ?`,
        )
        .run(json, matchId, last.sequence);
      expect(changes).toBe(1);
    } finally {
      db.close();
    }
  };
  write(change(last.event_json));
  return () => write(last.event_json);
}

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

/** What the match's log holds of one type of event, oldest first. */
const matchEvents = (
  matchId: string,
  type: string,
): { readonly payload: Readonly<Record<string, unknown>> }[] =>
  readRows<{ event_json: string }>(
    'multiplayer-matches.db',
    `SELECT event_json FROM mp_match_events
     WHERE match_id = ? AND json_extract(event_json, '$.type') = ?
     ORDER BY sequence`,
    matchId,
    type,
  ).map(
    ({ event_json }) =>
      JSON.parse(event_json) as { payload: Record<string, unknown> },
  );

const gameEndings = (matchId: string): number =>
  matchEvents(matchId, 'game_ended').length;

async function readCampaign(
  request: APIRequestContext,
  campaignId: string,
): Promise<ICampaignRecord> {
  const response = await request.get(`/api/campaigns/${campaignId}`, {
    headers: { 'X-MekStation-Lifecycle-Rules': '3' },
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
       WHERE campaign_id = ? ORDER BY bound_at`,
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

function connectedBattle(page: Page) {
  return page
    .getByTestId('tactical-lifecycle-message')
    .filter({ hasText: /^Connected$/ });
}

/**
 * A restart can outlast the battle page's own reconnects; it then offers
 * Try Again. Ends with the battle live on this page again.
 */
async function rejoinBattle(page: Page): Promise<void> {
  const retry = page.getByRole('button', { name: 'Try again' });
  const live = connectedBattle(page);
  await expect(retry.or(live).first()).toBeVisible({ timeout: 60_000 });
  if (await retry.isVisible()) await retry.click();
  await expect(live).toBeVisible({ timeout: 30_000 });
}

test('ten co-op missions in a row survive reloads and server kills, each counted once @E2E-37 @E2E-38 @E2E-45 @E2E-46 @E2E-52 @E2E-53 @E2E-54 @E2E-56 @E2E-60 @E2E-68', async ({
  browser,
  request,
}) => {
  test.setTimeout(600_000);
  const hostContext: BrowserContext = await browser.newContext();
  const guestContext: BrowserContext = await browser.newContext();
  const host = await hostContext.newPage();
  const allyContext: BrowserContext = await browser.newContext();
  const guest = await guestContext.newPage();
  let ally = await allyContext.newPage();
  const hostFrames = { sent: [] as string[], received: [] as string[] };
  const guestFrames = { sent: [] as string[], received: [] as string[] };
  const allyFrames = { sent: [] as string[], received: [] as string[] };
  recordFrames(host, hostFrames);
  recordFrames(guest, guestFrames);
  recordFrames(ally, allyFrames);

  try {
    const { armor } = locust;
    const model = `LCT-${Date.now()}`;
    const saved = await request.post('/api/units/custom', {
      data: {
        chassis: locust.chassis,
        variant: model,
        data: {
          ...locust,
          model,
          armor: {
            ...armor,
            allocation: { ...armor.allocation, LEFT_ARM: OWN_LEFT_ARM },
          },
        },
      },
    });
    expect(saved.status(), await saved.text()).toBe(201);
    const { data: design } = (await saved.json()) as { data: { id: string } };
    const campaign: ICoopMissionCampaign = await startCoopMissionCampaign(
      host,
      guest,
      request,
      'Ten Missions',
      ally,
      `${locust.chassis} ${model}`,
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
    expect(standing.seats.map(({ seat }) => seat)).toEqual([
      'gm',
      'player',
      'player',
    ]);
    const [gm, ...players] = standing.seats.map((seat) => seat.participant_id);
    // The guest fights with the second force, the ally with the third.
    const fielded = ['Second Lance', 'Third Lance'].map((name, index) => {
      const { unitIds } = standing.forces.find((force) => force.name === name)!;
      expect(unitIds).toHaveLength(1);
      const unit = standing.units.find(({ unitId }) => unitId === unitIds[0])!;
      return { ...unit, ownerPlayerId: players[index] };
    });

    expect(fielded[1].unitRef).toBe(design.id);

    const counted: string[] = [];
    let head = journal(campaignId);
    let acceptedRevision = 0;

    /** Everybody picks, the host launches; returns the new match's id. */
    const launch = async (): Promise<string> => {
      await pickForces(host, guest, launchPath, ally);
      await launchAndWatch(host);
      return openMatchId(sessionId);
    };

    /** Both guests open the battle; returns them in the order they move. */
    const fight = async (): Promise<readonly Page[]> => {
      await Promise.all([guest, ally].map((page) => page.goto(missionsPath)));
      return takeFirstTurn(guest, ally);
    };

    /** Everything that must hold once the battle `matchId` is over. */
    const expectCounted = async (matchId: string): Promise<void> => {
      counted.push(matchId);
      const total = counted.length;
      await Promise.all(
        [host, guest, ally].map(async (page) => {
          await page.goto(missionsPath);
          await expect(
            page.getByText(`0 / ${total}`, { exact: true }),
          ).toBeVisible({ timeout: 30_000 });
          await expect(page.getByTestId(/^coop-battle-/)).toHaveCount(0);
        }),
      );
      const { body } = await readCampaign(request, campaignId);
      expect(body.processedBattleIds).toEqual(counted);
      expect(receipts(campaignId)).toEqual(counted);
      // Only the two guests' pilots fought, once in every mission.
      for (const pilot of body.rosterProjection.pilots)
        expect(pilot.campaignMissions).toBe(
          fielded.some(({ pilotId }) => pilotId === pilot.pilotId) ? total : 0,
        );
      expect(await readStanding(request, campaignId)).toEqual(standing);

      const matches = sessionMatches(sessionId);
      expect(matches.map((match) => [match.match_id, match.status])).toEqual(
        counted.map((id) => [id, 'completed']),
      );
      expect(gameEndings(matchId)).toBe(1);
      const [{ payload: opening }] = matchEvents(matchId, 'game_created');
      expect(opening.units).toContainEqual(
        expect.objectContaining({
          id: fielded[1].unitId,
          unitRef: design.id,
          armorByLocation: expect.objectContaining({
            left_arm: OWN_LEFT_ARM,
            right_arm: armor.allocation.RIGHT_ARM,
          }),
        }),
      );
      const meta = JSON.parse(matches[total - 1].meta_json) as IMatchMeta;
      expect(meta.hostPlayerId).toBe(gm);
      expect([...meta.coopMission.deployingPlayerIds].sort()).toEqual(
        [...players].sort(),
      );
      expect(
        meta.unitBootstrap.filter((unit) => unit.side === 'player'),
      ).toHaveLength(fielded.length);
      for (const { unitId, ownerPlayerId } of fielded)
        expect(meta.unitBootstrap).toContainEqual(
          expect.objectContaining({ unitId, ownerPlayerId, side: 'player' }),
        );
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

    // The host stays in Command HQ. Both deployed guests lost their battle.
    const missionOutcome = (page: Page) =>
      battlePhase(page).getByText(
        page === host ? 'Opponent wins' : 'You lost',
        { exact: true },
      );

    /**
     * The host concedes, both guests see it, and it counts. The server refuses
     * it when the computer moved in the same moment, so the host tries again.
     */
    const concedeAndCount = async (matchId: string): Promise<void> => {
      await expect(async () => {
        if (gameEndings(matchId) === 0) await concede(host, 2_000);
        await expect
          .poll(() => gameEndings(matchId), { timeout: 3_000 })
          .toBe(1);
      }).toPass({ timeout: 30_000 });
      for (const page of [guest, ally]) {
        await expect(missionOutcome(page)).toBeVisible();
        await expect(battlePhase(page)).toHaveAttribute(
          'title',
          'Opponent wins',
        );
      }
      await expectCounted(matchId);
    };

    /**
     * The player whose turn it is lets the unit stay put or hold its fire, and
     * the server takes the order. A page a moment behind the server has its
     * click refused, so it is given again until the order is in the log.
     */
    const pass = async (
      matchId: string,
      page: Page,
      lock: 'movement_locked' | 'attack_locked' = 'movement_locked',
    ): Promise<void> => {
      const locks = () =>
        matchEvents(matchId, lock).filter(({ payload }) =>
          fielded.some(({ unitId }) => unitId === payload.unitId),
        ).length;
      const before = locks();
      await expect(async () => {
        if (locks() === before)
          await declineActivation(page).click({ timeout: 2_000 });
        expect(locks()).toBe(before + 1);
      }).toPass({ timeout: 20_000 });
    };

    await test.step('mission 1: from launch to count', async () => {
      const matchId = await launch();
      await fight();
      for (const page of [guest, ally]) await expectOnlyHostCanConcede(page);
      await concedeAndCount(matchId);
    });

    await test.step('mission 2: a guest reloads, then everybody leaves and comes back', async () => {
      const matchId = await launch();
      const order = await fight();
      const [mover] = order;
      await mover.reload();
      await expect(mover.getByText('Plot or stay')).toBeVisible();
      await pass(matchId, mover);

      const pages = [host, guest, ally];
      const battle = pages.map((page) => page.url());
      await Promise.all(pages.map((page) => page.goto('about:blank')));
      await releaseUnattendedMatch(request, matchId);
      const repair = changeLastEvent(matchId, (json) => `{${json}`);
      const damaged = guest.getByText(
        'The record of this match is damaged, so the server cannot open it. If it is repaired, the match opens here.',
      );
      try {
        await guest.goto(battle[1]);
        await expect(damaged.first()).toBeVisible({ timeout: 30_000 });
        await expect(
          guest.getByRole('link', { name: 'Open campaign' }),
        ).toBeVisible();
      } finally {
        repair();
      }
      // The guest's page gets the battle by itself; the others open it again.
      await Promise.all([
        expect(damaged).toHaveCount(0, { timeout: 30_000 }),
        host.goto(battle[0]),
        ally.goto(battle[2]),
      ]);
      expect(openMatchId(sessionId)).toBe(matchId);
      await pass(matchId, order[1]);
      await concedeAndCount(matchId);
    });

    await test.step('mission 3: every browser reloads between missions', async () => {
      await Promise.all(
        [host, guest, ally].map(async (page) => {
          await page.goto(missionsPath);
          await page.reload();
        }),
      );
      const matchId = await launch();
      await fight();
      await concedeAndCount(matchId);
    });

    await test.step('mission 4: the host reloads in mid-battle', async () => {
      const matchId = await launch();
      const [mover] = await fight();
      await host.reload();
      await expectWatchingMission(host);
      // The reloaded page shows Concede enabled for a moment before a pause
      // reaches it, so the proof is a guest order that the server takes.
      await expect(
        guest.getByText('Match Paused'),
        'the game master is back on the battle page, so the battle runs on',
      ).toHaveCount(0, { timeout: 30_000 });
      await pass(matchId, mover);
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
      const order = await fight();
      const pages = [host, guest, ally];
      await killAndRelaunchServer(request);
      await Promise.all([guest, ally, host].map(rejoinBattle));

      // An altered record blocks this battle alone, and says so.
      const battle = pages.map((page) => page.url());
      const restore = changeLastEvent(matchId, (json) => {
        const event = JSON.parse(json) as { turn: number };
        return JSON.stringify({ ...event, turn: event.turn + 1 });
      });
      try {
        await killAndRelaunchServer(request);
        await Promise.all(
          pages.map(async (page, index) => {
            await page.goto(battle[index]);
            await expect(
              page.getByRole('heading', { name: 'This Battle Cannot Go On' }),
            ).toBeVisible({ timeout: 30_000 });
          }),
        );
        await expect(
          host.getByText(/before the damage (is|are) fine/),
        ).toBeVisible();
        await guest.goto(missionsPath);
        await expect(
          guest.getByText(`0 / ${counted.length}`, { exact: true }),
        ).toBeVisible();
        expect(await readStanding(request, campaignId)).toEqual(standing);
      } finally {
        restore();
      }
      await killAndRelaunchServer(request);
      await Promise.all(pages.map((page, index) => page.goto(battle[index])));
      await Promise.all(pages.map(rejoinBattle));
      // The same move is still the same guest's, and orders are taken.
      for (const page of order) await pass(matchId, page);
      expect(openMatchId(sessionId)).toBe(matchId);
      await concedeAndCount(matchId);
    });

    await test.step('mission 7: the launch is cut short and resumed', async () => {
      await pickForces(host, guest, launchPath, ally);
      await cutLaunchShort(host, guest, missionsPath);
      await launchAndWatch(host);
      const matchId = openMatchId(sessionId);
      await fight();
      await concedeAndCount(matchId);
    });

    await test.step('one campaign day passes on every screen', async () => {
      await Promise.all(
        [host, guest, ally].map((page) =>
          page.goto(`/gameplay/campaigns/${campaignId}`),
        ),
      );
      const date = (page: Page) => page.getByTestId('day-advance-current-date');
      const before = (await readCampaign(request, campaignId)).body.currentDate;
      const next = new Date(before);
      next.setUTCDate(next.getUTCDate() + 1);
      const day = next.toISOString().slice(0, 10);
      for (const page of [host, guest, ally])
        await expect(date(page)).toHaveAttribute(
          'datetime',
          before.slice(0, 10),
        );
      hostFrames.sent.length = 0;
      guestFrames.received.length = 0;
      allyFrames.received.length = 0;
      const known = journal(campaignId).length;
      await host.getByTestId('advance-day-btn').click();
      for (const page of [host, guest, ally])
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
      for (const { received } of [guestFrames, allyFrames]) {
        const dayFrames = () =>
          received
            .map((frame) =>
              /"(CampaignSnapshot|CampaignDayAdvanced)"/.exec(frame),
            )
            .flatMap((match) => (match ? [match[1]] : []));
        await expect
          .poll(() => dayFrames().slice(-2))
          .toEqual(['CampaignSnapshot', 'CampaignDayAdvanced']);
        expect(
          dayFrames().filter((kind) => kind === 'CampaignDayAdvanced'),
        ).toHaveLength(1);
      }
      // The page may save once more around it; the day itself is one command.
      const added = journal(campaignId).slice(known);
      const passed = added.filter(
        ({ event_type }) => event_type === 'CampaignDayAdvanced',
      );
      expect(passed).toHaveLength(1);
      const batch = added.filter(
        ({ command_id }) => command_id === passed[0].command_id,
      );
      expect(batch.map(({ event_type }) => event_type)).toEqual([
        'CampaignSnapshotPublished',
        'CampaignDayAdvanced',
      ]);
      expect(batch[1].stream_revision).toBe(batch[0].stream_revision + 1);
    });

    await test.step('mission 8: the funds and the date are corrected in mid-battle', async () => {
      const matchId = await launch();
      const order = await fight();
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
      const before = (await readCampaign(request, campaignId)).body.currentDate;
      await host.getByTestId('gm-ledger-correction-type').selectOption('time');
      await host.getByTestId('gm-ledger-days').fill('1');
      await host.getByTestId('gm-ledger-reason').fill('Lost a day');
      await host.getByTestId('gm-ledger-preview-btn').click();
      await host.getByTestId('gm-ledger-approve-btn').click();
      const day = new Date(before);
      day.setUTCDate(day.getUTCDate() + 1);
      await expect
        .poll(async () => {
          const { body } = await readCampaign(request, campaignId);
          return [body.currentDate, body.timeCascadeEvents?.length];
        })
        .toEqual([day.toISOString(), 1]);
      // The day has its own costs, so the balance is read after it.
      const funds = /[\d,]+(?= C-bills)/.exec(
        await host.getByTestId('gm-ledger-balance').innerText(),
      )?.[0];
      expect(funds).toBeTruthy();
      // The guests' battle goes on meanwhile.
      await expect(guest.getByText('Match Paused')).toHaveCount(0);
      for (const page of order) await pass(matchId, page);
      await host.goto(missionsPath);
      await host.getByRole('link', { name: 'Open Battle' }).click();
      await concedeAndCount(matchId);
      await Promise.all(
        [host, guest, ally].map(async (page) => {
          await page.goto(`/gameplay/campaigns/${campaignId}/finances`);
          await expect(page.getByTestId('finances-balance')).toContainText(
            funds!,
          );
        }),
      );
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
      // Every battle page is shown the end; the host's page records it too.
      for (const page of [guest, ally, host]) {
        const retry = page.getByRole('button', { name: 'Try again' });
        const over = page
          .getByText('This hosted mission has finished.', { exact: true })
          .or(missionOutcome(page));
        await expect(retry.or(over).first()).toBeVisible({ timeout: 60_000 });
        if (await retry.isVisible()) await retry.click();
        await expect(over.first()).toBeVisible();
      }
      await expectCounted(matchId);
    });

    // Last: a fault here hides no other mission, and it fights on, so a wounded
    // MechWarrior might not deploy again.
    await test.step('mission 10: the ally drops, the guest commands for them, the ally returns', async () => {
      const matchId = await launch();
      const order = await fight();
      const allyUnit = fielded[1].unitId;
      const commanders = () =>
        matchEvents(matchId, 'unit_control_changed').map(({ payload }) => [
          payload.unitId,
          payload.controllerPlayerId,
          payload.reason,
        ]);
      await ally.close();
      await expect(guest.getByText('Match Paused')).toBeVisible();
      // The match waits a minute for the ally.
      await expect(guest.getByText('Match Paused')).toHaveCount(0, {
        timeout: 75_000,
      });
      const takenOver = [allyUnit, players[0], 'owner-disconnected'];
      expect(commanders()).toEqual([takenOver]);
      await pass(matchId, guest);
      ally = await allyContext.newPage();
      // A new tab holds no sign-in: the way back is the room code.
      await joinSession(ally, roomCode);
      await ally.goto(missionsPath);
      await ally.getByRole('link', { name: 'Open Battle' }).click();
      await expect(connectedBattle(ally)).toBeVisible();
      await pass(matchId, guest);
      // The unit is its owner's again from the next phase on.
      await battleAdvance(guest).click();
      await expect
        .poll(commanders)
        .toEqual([takenOver, [allyUnit, players[1], 'owner-returned']]);
      // Where the computer closed in, an early melee comes before the weapons.
      const phase = () =>
        matchEvents(matchId, 'phase_changed').at(-1)?.payload.toPhase;
      await expect(async () => {
        if (phase() === 'physical_attack')
          await battleAdvance(guest).click({ timeout: 2_000 });
        expect(phase()).toBe('weapon_attack');
      }).toPass({ timeout: 20_000 });
      for (const page of order)
        await pass(matchId, page === guest ? guest : ally, 'attack_locked');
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

    await test.step('the ninth battle is corrected, and the tenth is lost for good', async () => {
      const [corrected, lost] = counted.slice(-2);
      const kept = counted.slice(0, -1);
      await host.goto(missionsPath);
      await host.getByTestId('campaign-nav-command-group').click();
      await host.getByRole('link', { name: 'GM Ledger' }).click();
      await host
        .getByTestId('battle-correction-battle')
        .selectOption(corrected);
      await host
        .getByTestId('battle-correction-winner')
        .selectOption({ label: 'Your Company Won' });
      await host.getByTestId('battle-correction-reason').fill('Wrong side');
      await host.getByTestId('battle-correction-ask').click();
      // Both battles were fought on one day, and neither was paid for.
      const day = shownDate(
        (await readCampaign(request, campaignId)).body.currentDate,
      );
      const loss = host.getByTestId('battle-correction-loss');
      for (const fact of [
        new RegExp(`Campaign Day\\s*${day} → ${day}`),
        /Balance\s*0 C-bills/,
        /Transactions Lost\s*0/,
        /Later Battles That No Longer Count\s*1/,
      ])
        await expect(loss).toContainText(fact);
      await host.getByTestId('battle-correction-confirm').click();
      await expect(
        host.getByText('The battle was corrected and counted again.'),
      ).toBeVisible({ timeout: 30_000 });

      const expectCorrected = async (): Promise<void> => {
        await Promise.all(
          [host, guest, ally].map(async (page) => {
            await page.goto(missionsPath);
            await expect(
              page.getByText(`1 / ${kept.length - 1}`, { exact: true }),
            ).toBeVisible({ timeout: 30_000 });
            await expect(page.getByTestId(/^coop-battle-/)).toHaveCount(0);
          }),
        );
        const { body } = await readCampaign(request, campaignId);
        // The lost one stays on the list, so that it never counts again.
        expect(body.processedBattleIds).toEqual([
          ...kept.slice(0, -1),
          lost,
          corrected,
        ]);
        expect(body.battleCorrections).toEqual([
          expect.objectContaining({
            matchId: corrected,
            reason: 'Wrong side',
            before: expect.objectContaining({ winner: 'opponent' }),
            after: expect.objectContaining({ winner: 'player' }),
            lost: expect.objectContaining({ battleIds: [lost] }),
          }),
        ]);
        for (const pilot of body.rosterProjection.pilots)
          expect(pilot.campaignMissions).toBe(
            fielded.some(({ pilotId }) => pilotId === pilot.pilotId)
              ? kept.length
              : 0,
          );
        expect(await readStanding(request, campaignId)).toEqual(standing);
      };
      await expectCorrected();

      // Both results are stored still: neither may count after a restart.
      await killAndRelaunchServer(request);
      for (const matchId of [corrected, lost]) {
        const read = await request.get(
          `/api/multiplayer/matches/${matchId}`,
          asHost,
        );
        expect(read.status()).toBe(200);
      }
      await expectCorrected();
    });
  } finally {
    await Promise.all(
      [hostContext, guestContext, allyContext].map((each) => each.close()),
    );
  }
});
