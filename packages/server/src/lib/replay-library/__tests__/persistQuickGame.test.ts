import { sha256 } from 'js-sha256';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { makeTempFolder } from '@/test-utils/tempFolders';
import {
  GameEventType,
  GamePhase,
  GameSide,
  ReplaySource,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';

import { buildQuickManifestEntry, persistQuickGame } from '../persistQuickGame';
import {
  toRecordableGameCreatedFixture,
  unit,
  writerEvents,
} from './replayWriterFixtures';

const FIXTURE_GAME_ID = 'quick-test-1';

const { gameCreatedEvent, turnStartedEvent } = writerEvents(FIXTURE_GAME_ID);

/** Writer fixtures use canonical units; pure metadata tests retain legacy BV. */
function recordableGameCreatedEvent(units: readonly IGameUnit[]): IGameEvent {
  return toRecordableGameCreatedFixture(gameCreatedEvent(units));
}

describe('buildQuickManifestEntry', () => {
  const baseInput = {
    gameId: FIXTURE_GAME_ID,
    aiVariant: 'aggressive-v2',
  };

  it('builds an IQuickReplayManifestEntry with replaySource=Quick discriminant', () => {
    const events: IGameEvent[] = [
      gameCreatedEvent([unit('p1', 1500), unit('o1', 1700)]),
      turnStartedEvent(1, 1),
      turnStartedEvent(2, 2),
    ];

    const entry = buildQuickManifestEntry({
      ...baseInput,
      events,
      winner: 'player',
    });

    expect(entry.replaySource).toBe(ReplaySource.Quick);
    expect(entry.id).toBe(FIXTURE_GAME_ID);
    expect(entry.path).toBe(`quick/${FIXTURE_GAME_ID}.jsonl`);
    expect(entry.playerSide).toBe(GameSide.Player);
    expect(entry.aiVariant).toBe('aggressive-v2');
  });

  it('extracts winner=Player from "player" winner string', () => {
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events: [],
      winner: 'player',
    });
    expect(entry.winner).toBe(GameSide.Player);
  });

  it('extracts winner=Opponent from "opponent" winner string', () => {
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events: [],
      winner: 'opponent',
    });
    expect(entry.winner).toBe(GameSide.Opponent);
  });

  it('collapses winner="draw" and winner=null to null', () => {
    expect(
      buildQuickManifestEntry({ ...baseInput, events: [], winner: 'draw' })
        .winner,
    ).toBeNull();
    expect(
      buildQuickManifestEntry({ ...baseInput, events: [], winner: null })
        .winner,
    ).toBeNull();
  });

  it('counts turn_started events as turns', () => {
    const events: IGameEvent[] = [
      gameCreatedEvent([]),
      turnStartedEvent(1, 1),
      turnStartedEvent(2, 2),
      turnStartedEvent(3, 3),
    ];
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events,
      winner: 'player',
    });
    expect(entry.turns).toBe(3);
  });

  it('uses terminal turns and event turns when explicit TurnStarted events are absent', () => {
    const terminal: IGameEvent = {
      ...turnStartedEvent(1, 3),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'destruction', turns: 3 },
    };
    expect(
      buildQuickManifestEntry({
        ...baseInput,
        events: [gameCreatedEvent([]), terminal],
        winner: 'player',
      }).turns,
    ).toBe(3);
    const phase = {
      ...turnStartedEvent(1, 4),
      type: GameEventType.PhaseChanged,
      payload: {},
    };
    expect(
      buildQuickManifestEntry({
        ...baseInput,
        events: [gameCreatedEvent([]), phase],
        winner: null,
      }).turns,
    ).toBe(4);
  });

  it('falls back to turns=0 when no turn_started events', () => {
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events: [gameCreatedEvent([])],
      winner: null,
    });
    expect(entry.turns).toBe(0);
  });

  it('sums bv from GameCreated.payload.units', () => {
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events: [gameCreatedEvent([unit('p1', 1500), unit('o1', 1700)])],
      winner: 'player',
    });
    expect(entry.bvTotal).toBe(3200);
  });

  it('records unknown BV when no GameCreated event is present', () => {
    const entry = buildQuickManifestEntry({
      ...baseInput,
      events: [turnStartedEvent(0, 1)],
      winner: 'player',
    });
    expect(entry.bvTotal).toBeNull();
  });

  it('falls back to aiVariant="unknown" when input is empty string', () => {
    const entry = buildQuickManifestEntry({
      gameId: FIXTURE_GAME_ID,
      events: [],
      winner: null,
      aiVariant: '',
    });
    expect(entry.aiVariant).toBe('unknown');
  });
});

describe('persistQuickGame (Node env)', () => {
  let cwd: string;

  beforeEach(() => {
    // Each test gets its own tmpdir so concurrent tests don't trip the
    // file-mutex in `appendManifestEntry`.
    cwd = makeTempFolder('mekstation-pr5-');
  });

  it('preserves supplied BV in the new replay metadata without mutating input events', async () => {
    const events = [gameCreatedEvent([]), turnStartedEvent(1, 1)];
    const before = JSON.stringify(events);
    const result = await persistQuickGame({
      gameId: FIXTURE_GAME_ID,
      events,
      winner: 'player',
      aiVariant: 'normal',
      bvTotal: 3909,
      cwd,
    });
    const saved = (await readFile(result.path!, 'utf8'))
      .split(String.fromCharCode(10))
      .map((line) => JSON.parse(line));
    expect(saved[0].payload.quickMeta.bvTotal).toBe(3909);
    expect(result.manifestEntry?.bvTotal).toBe(3909);
    expect(JSON.stringify(events)).toBe(before);
    const raw = await readFile(result.path!, 'utf8');
    const loaded = loadReplayLibraryNdjson(raw, `quick/${FIXTURE_GAME_ID}`);
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') throw new Error(JSON.stringify(loaded));
    expect(loaded.events).toEqual(saved);
    expect(loaded.sourceDigest).toBe(sha256(raw));
  });

  it('loads already-written quickMeta history without migrating its bytes', async () => {
    const created = gameCreatedEvent([]);
    const retained = {
      ...created,
      replaySource: ReplaySource.Quick,
      payload: { ...created.payload, quickMeta: { bvTotal: 3909 } },
    };
    // Noncanonical whitespace and trailing newline must remain evidence bytes.
    const raw = ` ${JSON.stringify(retained)} \n`;
    const loaded = loadReplayLibraryNdjson(raw, 'quick/retained');
    expect(loaded.kind).toBe('loaded');
    if (loaded.kind !== 'loaded') throw new Error(JSON.stringify(loaded));
    expect(loaded.events).toEqual([retained]);
    expect(loaded.sourceDigest).toBe(sha256(raw));
    expect(
      buildQuickManifestEntry({
        gameId: FIXTURE_GAME_ID,
        events: loaded.events,
        winner: null,
        aiVariant: 'normal',
      }).bvTotal,
    ).toBe(3909);
  });

  it.each([
    null,
    [],
    {},
    { bvTotal: '3909' },
    { bvTotal: -1 },
    { bvTotal: null },
    { bvTotal: 3909, unrecorded: true },
  ])(
    'blocks the whole persisted history for invalid quickMeta %j',
    async (quickMeta) => {
      const created = gameCreatedEvent([]);
      const result = await persistQuickGame({
        gameId: FIXTURE_GAME_ID,
        events: [created, turnStartedEvent(1, 1)],
        winner: null,
        aiVariant: 'normal',
        cwd,
      });
      // Deliberate malformed history enters below the guarded writer seam.
      await writeRawQuickMeta(result.path!, quickMeta);
      const raw = await readFile(result.path!, 'utf8');
      const loaded = loadReplayLibraryNdjson(raw, `quick/${FIXTURE_GAME_ID}`);
      expect(loaded.kind).toBe('blocked');
      if (loaded.kind !== 'blocked')
        throw new Error('Expected blocked history');
      expect(loaded.blockedLines).toEqual([
        expect.objectContaining({
          line: 1,
          reason: 'invalid-payload',
          eventType: 'game_created',
          evidenceDigest: sha256(raw.split('\n')[0]),
        }),
      ]);
      expect(loaded).not.toHaveProperty('events');
      expect(await readFile(result.path!, 'utf8')).toBe(raw);
    },
  );

  it('writes the event log to simulation-reports/quick/<gameId>.jsonl', async () => {
    const events: IGameEvent[] = [
      recordableGameCreatedEvent([unit('p1', 1500)]),
      turnStartedEvent(1, 1),
    ];

    const result = await persistQuickGame({
      gameId: FIXTURE_GAME_ID,
      events,
      winner: 'player',
      aiVariant: 'aggressive-v2',
      cwd,
    });

    expect(result.persisted).toBe(true);
    expect(result.path).toBe(
      path.resolve(
        cwd,
        'simulation-reports',
        'quick',
        `${FIXTURE_GAME_ID}.jsonl`,
      ),
    );

    const written = await readFile(result.path!, 'utf-8');
    const lines = written.split('\n');
    expect(lines).toHaveLength(events.length);
    expect(lines.map((line) => JSON.parse(line))).toMatchObject(events);
  });

  it('stamps replaySource=Quick on every persisted event', async () => {
    const events: IGameEvent[] = [
      gameCreatedEvent([]),
      turnStartedEvent(1, 1),
      turnStartedEvent(2, 2),
    ];

    const result = await persistQuickGame({
      gameId: FIXTURE_GAME_ID,
      events,
      winner: 'player',
      aiVariant: 'aggressive-v2',
      cwd,
    });

    const written = await readFile(result.path!, 'utf-8');
    const parsed = written
      .split('\n')
      .map((line) => JSON.parse(line) as IGameEvent);
    for (const event of parsed) {
      expect(event.replaySource).toBe(ReplaySource.Quick);
    }
  });

  it('preserves an explicit replaySource (does not overwrite)', async () => {
    const fixedEvent: IGameEvent = {
      ...turnStartedEvent(0, 1),
      // Future emitter sets a different source — post-stamp respects it.
      replaySource: ReplaySource.Campaign,
    };
    const events: IGameEvent[] = [gameCreatedEvent([]), fixedEvent];

    const result = await persistQuickGame({
      gameId: FIXTURE_GAME_ID,
      events,
      winner: 'player',
      aiVariant: 'aggressive-v2',
      cwd,
    });

    const written = await readFile(result.path!, 'utf-8');
    const parsed = written
      .split('\n')
      .map((line) => JSON.parse(line) as IGameEvent);
    // GameCreated didn't have a source → stamped Quick
    expect(parsed[0].replaySource).toBe(ReplaySource.Quick);
    // Fixed event already had Campaign → preserved
    expect(parsed[1].replaySource).toBe(ReplaySource.Campaign);
  });

  it('appends an IQuickReplayManifestEntry to replay-index.json', async () => {
    const events: IGameEvent[] = [
      recordableGameCreatedEvent([unit('p1', 1500), unit('o1', 1700)]),
      turnStartedEvent(1, 1),
    ];

    await persistQuickGame({
      gameId: FIXTURE_GAME_ID,
      events,
      winner: 'opponent',
      aiVariant: 'aggressive-v2',
      cwd,
    });

    const indexPath = path.resolve(
      cwd,
      'simulation-reports',
      'replay-index.json',
    );
    const entries = JSON.parse(await readFile(indexPath, 'utf-8')) as unknown[];
    expect(entries).toHaveLength(1);
    const entry = entries[0] as { replaySource: ReplaySource; id: string };
    expect(entry.replaySource).toBe(ReplaySource.Quick);
    expect(entry.id).toBe(FIXTURE_GAME_ID);
  });

  it('audit W5.2: a payload-less game_created throws BEFORE any write — no orphan JSONL, no manifest', async () => {
    const malformed = { ...gameCreatedEvent([]) } as unknown as Record<
      string,
      unknown
    >;
    delete malformed.payload;

    await expect(
      persistQuickGame({
        gameId: FIXTURE_GAME_ID,
        events: [malformed as unknown as IGameEvent],
        winner: 'player',
        aiVariant: 'aggressive-v2',
        cwd,
      }),
    ).rejects.toThrow();

    expect(existsSync(path.join(cwd, 'simulation-reports'))).toBe(false);
  });
});

/** Test-only untrusted bytes: no production writer can bypass its guard. */
async function writeRawQuickMeta(
  file: string,
  quickMeta: unknown,
): Promise<void> {
  const [first, ...rest] = (await readFile(file, 'utf8'))
    .split('\n')
    .map((line) => JSON.parse(line) as IGameEvent);
  const malformed = {
    ...first,
    payload: { ...first.payload, quickMeta },
  };
  await writeFile(
    file,
    [malformed, ...rest].map((event) => JSON.stringify(event)).join('\n'),
    'utf8',
  );
}
