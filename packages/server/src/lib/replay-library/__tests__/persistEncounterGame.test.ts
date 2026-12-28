import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { makeTempFolder } from '@/test-utils/tempFolders';
import { ScenarioTemplateType } from '@/types/encounter/EncounterInterfaces';
import {
  GameEventType,
  GamePhase,
  GameSide,
  ReplaySource,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';

import { readReplayIndex } from '../index-reader';
import {
  buildEncounterManifestEntry,
  persistEncounterGame,
  type IPersistEncounterGameInput,
} from '../persistEncounterGame';
import {
  toRecordableGameCreatedFixture,
  unit,
  writerEvents,
} from './replayWriterFixtures';

const FIXTURE_GAME_ID = 'encounter-test-1';

const { gameCreatedEvent, turnStartedEvent } = writerEvents(FIXTURE_GAME_ID);

// Convenience: a baseline encounter input with sensible defaults so each
// test can override only the fields it cares about.
function makeBaseInput(
  overrides: Partial<IPersistEncounterGameInput> = {},
): Omit<IPersistEncounterGameInput, 'cwd'> {
  return {
    gameId: FIXTURE_GAME_ID,
    events: [],
    winner: 'player',
    encounterId: 'enc-row-1',
    encounterName: 'Storming the Citadel',
    templateType: ScenarioTemplateType.Skirmish,
    playerForceSummary: "Wolf's Dragoons (4500 BV, 4 units)",
    opponentSummary: 'Clan Jade Falcon (5200 BV, 5 units)',
    ...overrides,
  };
}

describe('buildEncounterManifestEntry', () => {
  it('builds an IEncounterReplayManifestEntry with replaySource=Encounter discriminant', () => {
    const events: IGameEvent[] = [
      gameCreatedEvent([unit('p1', 1500), unit('o1', 1700)]),
      turnStartedEvent(1, 1),
      turnStartedEvent(2, 2),
    ];

    const entry = buildEncounterManifestEntry(makeBaseInput({ events }));

    expect(entry.replaySource).toBe(ReplaySource.Encounter);
    expect(entry.id).toBe(FIXTURE_GAME_ID);
    expect(entry.path).toBe(`encounter/${FIXTURE_GAME_ID}.jsonl`);
  });

  it('preserves templateType=null for free-form / custom encounters', () => {
    const entry = buildEncounterManifestEntry(
      makeBaseInput({ templateType: null }),
    );
    expect(entry.templateType).toBeNull();
  });

  it.each([
    ['player', GameSide.Player],
    ['opponent', GameSide.Opponent],
    ['draw', null],
    [null, null],
  ] as const)('reads the winner string %j as %j', (winner, expected) => {
    const entry = buildEncounterManifestEntry(makeBaseInput({ winner }));
    expect(entry.winner).toBe(expected);
  });

  it('records unknown BV when no GameCreated event is present', () => {
    const entry = buildEncounterManifestEntry(
      makeBaseInput({ events: [turnStartedEvent(0, 1)] }),
    );
    expect(entry.bvTotal).toBeNull();
  });

  it('marks a campaign battle only when its opening records house rules', () => {
    const opening = (extra: Record<string, unknown>): IGameEvent => {
      const event = gameCreatedEvent([]);
      const payload = event.payload as IGameCreatedPayload;
      return {
        ...event,
        payload: { ...payload, config: { ...payload.config, ...extra } },
      } as IGameEvent;
    };
    const campaignOf = (event: IGameEvent) =>
      buildEncounterManifestEntry(makeBaseInput({ events: [event] })).campaign;

    expect(
      campaignOf(opening({ campaignId: 'campaign-1', houseRules: {} })),
    ).toEqual({ campaignId: 'campaign-1' });
    // Publication does not check such an opening's campaignId.
    expect(campaignOf(opening({ campaignId: 'claimed' }))).toBeUndefined();
    expect(campaignOf(opening({ houseRules: {} }))).toBeUndefined();
  });
});

describe('persistEncounterGame (Node env)', () => {
  let cwd: string;

  beforeEach(() => {
    // Each test gets its own tmpdir so concurrent tests don't trip the
    // file-mutex in `appendManifestEntry`.
    cwd = makeTempFolder('mekstation-encounter-pr2-');
  });

  it('happy path: writes file under tmpdir, appends manifest, returns persisted=true with the right discriminator', async () => {
    const events: IGameEvent[] = [
      toRecordableGameCreatedFixture(
        gameCreatedEvent([unit('p1', 1500), unit('o1', 1700)]),
      ),
      turnStartedEvent(1, 1),
    ];

    const result = await persistEncounterGame({
      ...makeBaseInput({ events }),
      cwd,
    });

    expect(result.persisted).toBe(true);
    expect(result.path).toBe(
      path.resolve(
        cwd,
        'simulation-reports',
        'encounter',
        `${FIXTURE_GAME_ID}.jsonl`,
      ),
    );
    expect(result.manifestEntry).toMatchObject({
      replaySource: ReplaySource.Encounter,
      id: FIXTURE_GAME_ID,
      path: `encounter/${FIXTURE_GAME_ID}.jsonl`,
      bvTotal: 3200,
      encounterId: 'enc-row-1',
      encounterName: 'Storming the Citadel',
      templateType: ScenarioTemplateType.Skirmish,
      playerForceSummary: "Wolf's Dragoons (4500 BV, 4 units)",
      opponentSummary: 'Clan Jade Falcon (5200 BV, 5 units)',
    });
    // Manifest entry was appended to replay-index.json.
    expect(await readReplayIndex({ cwd })).toEqual([result.manifestEntry]);

    const written = await readFile(result.path!, 'utf-8');
    const parsed = written
      .split('\n')
      .map((line) => JSON.parse(line) as IGameEvent);
    expect(parsed.map((event) => event.type)).toEqual([
      GameEventType.GameCreated,
      GameEventType.TurnStarted,
    ]);
    for (const event of parsed) {
      expect(event.replaySource).toBe(ReplaySource.Encounter);
    }
  });

  it('test env without cwd: no-op (jest-jsdom guard)', async () => {
    const result = await persistEncounterGame(
      makeBaseInput({ events: [gameCreatedEvent([])] }),
      // no cwd — explicitly omitted
    );
    expect(result.persisted).toBe(false);
    expect(result.path).toBeNull();
    expect(result.manifestEntry).toBeNull();
  });

  it('preserves an explicit non-Encounter replaySource on a sample event (does not overwrite)', async () => {
    const fixedEvent: IGameEvent = {
      ...turnStartedEvent(0, 1),
      replaySource: ReplaySource.Campaign,
    };
    const events: IGameEvent[] = [gameCreatedEvent([]), fixedEvent];

    const result = await persistEncounterGame({
      ...makeBaseInput({ events }),
      cwd,
    });

    const written = await readFile(result.path!, 'utf-8');
    const parsed = written
      .split('\n')
      .map((line) => JSON.parse(line) as IGameEvent);
    // GameCreated didn't have a source → stamped Encounter
    expect(parsed[0].replaySource).toBe(ReplaySource.Encounter);
    // Fixed event already had Campaign → preserved
    expect(parsed[1].replaySource).toBe(ReplaySource.Campaign);
  });

  it('writes nothing when the opening has no payload', async () => {
    const malformed = { ...gameCreatedEvent([]) } as unknown as Record<
      string,
      unknown
    >;
    delete malformed.payload;

    await expect(
      persistEncounterGame({
        ...makeBaseInput({ events: [malformed as unknown as IGameEvent] }),
        cwd,
      }),
    ).rejects.toThrow();

    expect(existsSync(path.join(cwd, 'simulation-reports'))).toBe(false);
  });
});
