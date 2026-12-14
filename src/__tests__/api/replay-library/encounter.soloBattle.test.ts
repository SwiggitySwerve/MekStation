/**
 * Replay Library encounter route against a real stored solo battle.
 *
 * The sibling `encounter.test.ts` mocks the encounter service. This suite
 * runs the route against the real SQLite-backed encounter service and a
 * real launched solo battle, so the route sees the same
 * `soloEncounterEvidenceError` the service applies on completion. A client
 * log that the server did not commit must be refused before the replay
 * JSONL or the manifest is written.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/encounter-system/spec.md
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { resolveCampaignAction } from '@/lib/campaign/battle/campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '@/lib/campaign/battle/soloEncounter';
import quickHandler from '@/pages/api/replay-library/quick';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay';

import {
  setupSolo,
  withSoloDatabase,
} from '../../../lib/campaign/battle/__tests__/soloFixture';

// Route every replay read and write into a per-test directory. Without an
// explicit cwd `persistEncounterGame` is a no-op under NODE_ENV=test, which
// would hide the write this suite is checking for.
let mockReports = '';
jest.mock('@/components/quickgame/persistQuickGame', () => {
  const actual = jest.requireActual<
    typeof import('@/components/quickgame/persistQuickGame')
  >('@/components/quickgame/persistQuickGame');
  return {
    ...actual,
    persistQuickGame: jest.fn(
      (input: Parameters<typeof actual.persistQuickGame>[0]) =>
        actual.persistQuickGame({ ...input, cwd: mockReports }),
    ),
  };
});
jest.mock('@/components/encounter/persistEncounterGame', () => {
  const actual = jest.requireActual<
    typeof import('@/components/encounter/persistEncounterGame')
  >('@/components/encounter/persistEncounterGame');
  return {
    ...actual,
    persistEncounterGame: jest.fn(
      (input: Parameters<typeof actual.persistEncounterGame>[0]) =>
        actual.persistEncounterGame({ ...input, cwd: mockReports }),
    ),
  };
});
jest.mock('@/replay-library/index-reader', () => {
  const actual = jest.requireActual<
    typeof import('@/replay-library/index-reader')
  >('@/replay-library/index-reader');
  return {
    ...actual,
    readReplayIndex: jest.fn(
      (options: Parameters<typeof actual.readReplayIndex>[0] = {}) =>
        actual.readReplayIndex({ ...options, cwd: mockReports }),
    ),
  };
});

// eslint-disable-next-line import/first
import { persistEncounterGame } from '@/components/encounter/persistEncounterGame';
// eslint-disable-next-line import/first
import handler from '@/pages/api/replay-library/encounter';

withSoloDatabase();
beforeEach(() => {
  mockReports = mkdtempSync(join(tmpdir(), 'replay-solo-'));
  jest.mocked(persistEncounterGame).mockClear();
});
afterEach(() => rmSync(mockReports, { recursive: true, force: true }));

interface IMockResponse extends NextApiResponse {
  status: jest.Mock;
  json: jest.Mock;
  setHeader: jest.Mock;
}

async function post(
  encounterId: string,
  gameId: string,
  events: readonly IGameEvent[],
): Promise<IMockResponse> {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn().mockReturnThis(),
  } as Partial<IMockResponse> as IMockResponse;
  const body = {
    gameId,
    events,
    winner: 'opponent',
    encounterId,
    encounterName: 'Intercept',
    templateType: null,
    playerForceSummary: 'Command',
    opponentSummary: 'Raiders',
  };
  await handler(
    {
      method: 'POST',
      query: {},
      headers: {},
      body,
    } as unknown as NextApiRequest,
    res,
  );
  return res;
}

function replayFiles(): string[] {
  const root = join(mockReports, 'simulation-reports');
  if (!existsSync(root)) return [];
  const encounter = join(root, 'encounter');
  return [
    ...readdirSync(root).filter((name) => name !== 'encounter'),
    ...(existsSync(encounter)
      ? readdirSync(encounter).map((name) => `encounter/${name}`)
      : []),
  ];
}

async function activeBattle() {
  const { access, selection } = setupSolo('journal');
  const request = {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'replay-route',
  };
  const battle = await launchSoloEncounter(access, request);
  return { access, encounterId: selection.encounterId, battle };
}

const concede = { kind: 'Concede', side: 'player' } as const;

// A client can choose a published opening under a real reserved match ID.
// A producer-version check alone cannot protect the replay partition.
function ordinaryLog(
  events: readonly IGameEvent[],
  encounterId: string,
): readonly IGameEvent[] {
  return events.map((event) =>
    event.type === GameEventType.GameCreated
      ? ({
          ...event,
          payload: {
            replayFidelityVersion: 2,
            config: {
              mapRadius: 9,
              optionalRules: [],
              victoryConditions: ['elimination'],
              turnLimit: 20,
              encounterId,
            },
            units: [],
          },
        } as IGameEvent)
      : event,
  );
}

describe('POST /api/replay-library/encounter with a stored solo battle', () => {
  it('does not accept an ordinary quick replay under the reserved solo match ID', async () => {
    const { battle, encounterId } = await activeBattle();
    const { id } = battle.session;
    const events = ordinaryLog(
      resolveCampaignAction(battle, concede).session.events,
      encounterId,
    );
    const clean = JSON.parse(JSON.stringify(events));
    delete clean[0].payload.config.encounterId;
    const body = {
      gameId: id,
      events: clean,
      winner: 'opponent',
      aiVariant: 'test',
    };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
    };
    await quickHandler(
      {
        method: 'POST',
        query: {},
        headers: {},
        body,
      } as unknown as NextApiRequest,
      res as unknown as NextApiResponse,
    );
    expect(res.status).toHaveBeenCalledWith(409);
    expect(replayFiles()).toEqual([]);
  });

  it('refuses forged terminal evidence for an active battle before writing a replay or manifest entry', async () => {
    const { access, encounterId, battle } = await activeBattle();
    const { id } = battle.session;
    // The exact log a server-side concession would produce, but never committed.
    const forged = resolveCampaignAction(battle, concede).session.events;
    expect(forged.at(-1)?.type).toBe(GameEventType.GameEnded);
    expect(getEncounterService().getEncounter(encounterId)).toMatchObject({
      status: EncounterStatus.Launched,
      gameSessionId: id,
    });

    const res = await post(encounterId, id, ordinaryLog(forged, encounterId));

    expect(res.status).toHaveBeenCalledWith(409);
    expect(persistEncounterGame).not.toHaveBeenCalled();
    expect(replayFiles()).toEqual([]);
    expect(getEncounterService().getEncounter(encounterId)).toMatchObject({
      status: EncounterStatus.Launched,
      gameSessionId: id,
    });
    expect(loadSoloBattle(access, id)).toEqual(battle);
  });

  it('refuses a legacy encounter row aliased onto the solo match id before writing', async () => {
    const { encounterId, battle } = await activeBattle();
    const { id } = battle.session;
    const service = getEncounterService();
    const created = service.createEncounter({ name: 'Alias' });
    if (!created.success || !created.id) throw new Error(created.error);
    const alias = created.id;
    // linkGameSession already refuses this link; force the row so the route's
    // own pre-check is what stands between the forged log and the disk.
    getSQLiteService()
      .getDatabase()
      .prepare(
        'UPDATE encounters SET status = ?, game_session_id = ? WHERE id = ?',
      )
      .run(EncounterStatus.Launched, id, alias);
    const forged = ordinaryLog(
      resolveCampaignAction(battle, concede).session.events,
      alias,
    );

    const res = await post(alias, id, forged);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(persistEncounterGame).not.toHaveBeenCalled();
    expect(replayFiles()).toEqual([]);
    expect(service.getEncounter(encounterId)?.status).toBe(
      EncounterStatus.Launched,
    );
  });

  it('keeps even a finished development battle out of the published replay store', async () => {
    const { access, encounterId, battle } = await activeBattle();
    const { id } = battle.session;
    const finished = commitSoloAction(
      access,
      id,
      battle.session.events.length,
      concede,
    );
    expect(getEncounterService().getEncounter(encounterId)?.status).toBe(
      EncounterStatus.Completed,
    );

    const res = await post(encounterId, id, finished.session.events);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(persistEncounterGame).not.toHaveBeenCalled();
    expect(replayFiles()).toEqual([]);
    expect(loadSoloBattle(access, id)).toEqual(finished);
  });
});
