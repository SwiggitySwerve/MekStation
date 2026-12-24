/** The server saves a finished solo campaign battle to the Replay Library. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { executeSoloRequest } from '@/api-routes/soloCampaignCommands';
import { soloDatabase } from '@/lib/campaign/authority/soloAuthority';
import { registerSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { readReplayIndex } from '@/lib/replay-library/index-reader';
import { getEncounterService } from '@/services/encounter/EncounterService';
import {
  GameSide,
  GameStatus,
  ReplaySource,
  type IGameEvent,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { logger } from '@/utils/logger';

import { publishSoloReplay } from '../publishSoloReplay';
import {
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
} from '../soloEncounter';
import { setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

const repository = process.cwd();
let library: string;

beforeEach(async () => {
  library = await mkdtemp(path.join(tmpdir(), 'solo-replay-'));
  jest.spyOn(process, 'cwd').mockReturnValue(library);
  // The writer is a no-op under Jest unless it is told where to write.
  jest.replaceProperty(process.env, 'NODE_ENV', 'development');
});

afterEach(async () => {
  jest.restoreAllMocks();
  await rm(library, { recursive: true, force: true });
});

async function launch() {
  // The launch reads the unit catalog from the repository.
  jest.mocked(process.cwd).mockReturnValue(repository);
  const { access, selection } = setupSolo('snapshot', 'campaign-replay');
  const battle = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'replay-1',
  });
  // The command route serves verified workspaces only.
  soloDatabase()
    .transaction(() => registerSoloWorkspace(access, 'replay-test'))
    .immediate();
  jest.mocked(process.cwd).mockReturnValue(library);
  return { access, matchId: battle.session.id, battle };
}

/** An event without the library's source mark and the host's dice stamp. */
function recorded({ replaySource: _, ...event }: IGameEvent) {
  const { rolls: __, ...payload } = event.payload as { rolls?: unknown };
  return { ...event, payload };
}

const simulate = (
  access: Parameters<typeof executeSoloRequest>[0],
  matchId: string,
  expectedEvents: number,
) => executeSoloRequest(access, { kind: 'Simulate', matchId, expectedEvents });

const saved = (matchId: string) =>
  readFile(
    path.join(library, 'simulation-reports', 'encounter', `${matchId}.jsonl`),
    'utf8',
  );

it('lists a finished battle once, with the exact state of every event', async () => {
  const { access, matchId, battle } = await launch();
  await simulate(access, matchId, battle.session.events.length);
  const finished = loadSoloBattle(access, matchId);
  expect(finished.session.currentState.status).toBe(GameStatus.Completed);

  // Saving again keeps the one entry.
  await publishSoloReplay(access, finished);
  const [entry, ...more] = await readReplayIndex();
  expect(more).toEqual([]);
  expect(entry).toMatchObject({
    id: matchId,
    replaySource: ReplaySource.Encounter,
    campaign: { campaignId: access.campaignId },
    winner: finished.session.currentState.result?.winner,
  });

  const loaded = loadReplayLibraryNdjson(await saved(matchId), matchId);
  if (loaded.kind !== 'loaded') throw new Error('The replay did not load');
  // Only the host's dice stamp may differ from the stored events.
  expect(loaded.events.map(recorded)).toEqual(
    JSON.parse(JSON.stringify(finished.session.events.map(recorded))),
  );
  // The state keeps some events whole, source mark included.
  const unmarked = loaded.events.map(({ replaySource: _, ...event }) => event);
  expect(deriveState(matchId, unmarked)).toEqual(
    deriveState(matchId, finished.session.events),
  );
});

it('publishes nothing while the battle is still running', async () => {
  const { access, matchId, battle } = await launch();
  const expectedEvents = battle.session.events.length;
  const winner = pendingInitiativeWinner(battle.session);
  await executeSoloRequest(
    access,
    winner === GameSide.Opponent
      ? { kind: 'StepOpponent', matchId, expectedEvents }
      : {
          kind: 'Action',
          matchId,
          expectedEvents,
          action: {
            kind: 'AdvancePhase',
            ...(winner ? { firstMover: GameSide.Player } : {}),
          },
        },
  );
  const running = loadSoloBattle(access, matchId);
  expect(running.session.events.length).toBeGreaterThan(expectedEvents);
  expect(running.session.currentState.status).toBe(GameStatus.Active);

  expect(await readReplayIndex()).toEqual([]);
});

it('still refuses a client upload of a finished solo battle', async () => {
  const { access, matchId, battle } = await launch();
  await simulate(access, matchId, battle.session.events.length);
  const { session } = loadSoloBattle(access, matchId);

  expect(
    getEncounterService().canPublishEncounter(
      session.config.encounterId!,
      matchId,
      session.events,
    ),
  ).toBe(false);
});

it('finishes the battle even when the replay cannot be written', async () => {
  const logged = jest.spyOn(logger, 'error').mockImplementation(() => {});
  const { access, matchId, battle } = await launch();
  // A file where the folder has to go makes every write fail.
  await writeFile(path.join(library, 'simulation-reports'), '');

  await expect(
    simulate(access, matchId, battle.session.events.length),
  ).resolves.toHaveProperty('battle');

  expect(loadSoloBattle(access, matchId).session.currentState.status).toBe(
    GameStatus.Completed,
  );
  expect(logged).toHaveBeenCalled();
});
