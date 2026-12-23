import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type {
  IFileInventory,
  IFileRecordRequest,
} from '@/services/persistence/cutover/files';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  FileHistoryStatus,
  FileRecordKind,
  analyzeFileHistory,
  inventoryFiles,
} from '@/services/persistence/cutover/files';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
/**
 * Read-only semantic reconciliation of prepared file copies: replay logs
 * and simulation snapshots through the replay admission and opening owners,
 * vault exports through the bundle owner, over synthetic trees in a fresh
 * temp directory.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/vault-sync/spec.md
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import { hashState } from '@/utils/events/hashUtils';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import {
  createGameSession,
  hydrateGameSessionFromEvents,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

const Kind = FileRecordKind;
const Status = FileHistoryStatus;
const CREATED_AT = '2026-12-14T00:00:00.000Z';
const CONFIG = {
  mapRadius: 7,
  turnLimit: 10,
  victoryConditions: ['elimination'],
  optionalRules: ['terrain:forest'],
};

let scratch: string;

beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'mek-file-history-'));
});

afterEach(async () => {
  await fs.rm(scratch, { recursive: true, force: true });
});

/** Legacy producer: no recorded rules or seed. */
function legacyLog(id: string, finished: boolean): IGameEvent[] {
  const started = startGame(
    hydrateGameSessionFromEvents(id, [
      { ...historicalBattleOpening(id, CONFIG), timestamp: CREATED_AT },
    ]),
    GameSide.Player,
  );
  return [
    ...(finished ? endGame(started, GameSide.Opponent, 'destruction') : started)
      .events,
  ];
}

/** Producer 3: complete recorded rules and seed. */
function recordedLog(id: string, seed: number): IGameEvent[] {
  return [
    ...startGame(
      createGameSession(
        { ...CONFIG, seed, houseRules: STANDALONE_HOUSE_RULES },
        [],
        { id, createdAt: CREATED_AT },
      ),
      GameSide.Player,
    ).events,
  ];
}

const ndjson = (events: readonly unknown[]) =>
  events.map((event) => JSON.stringify(event)).join('\n');

function withOpening(
  events: readonly IGameEvent[],
  edit: (payload: Record<string, unknown>) => Record<string, unknown>,
): IGameEvent[] {
  const [first, ...rest] = events;
  return [
    {
      ...first,
      payload: edit(
        JSON.parse(JSON.stringify(first.payload)) as Record<string, unknown>,
      ),
    } as IGameEvent,
    ...rest,
  ];
}

const SECRET_SIGNATURE = 'c2lnLXNlY3JldA==';
const SECRET_KEY = 'cHViLXNlY3JldA==';
const SECRET_PAYLOAD = 'payload-body-secret';

function bundle(version: string, itemCount = 1) {
  return JSON.stringify({
    metadata: {
      version,
      contentType: 'unit',
      itemCount,
      author: {
        displayName: 'Synthetic',
        publicKey: SECRET_KEY,
        friendCode: 'X',
      },
      createdAt: CREATED_AT,
      appVersion: '0.0.0-test',
    },
    payload: JSON.stringify([{ id: 'u1', note: SECRET_PAYLOAD }]),
    signature: SECRET_SIGNATURE,
  });
}

function snapshot(seed: number, events: readonly unknown[]) {
  return JSON.stringify(
    {
      seed,
      config: { mapRadius: 7 },
      events,
      violations: [{ invariant: 'x' }],
      timestamp: CREATED_AT,
    },
    null,
    2,
  );
}

const SR = 'simulation-reports';
const INDEX_PATH = `${SR}/replay-index.json`;
const SIM_PATH = `${SR}/swarm/sim-1.jsonl`;
const QUICK_PATH = `${SR}/quick/quick-9.jsonl`;
const LEGACY_PATH = `${SR}/games/2026-05-01T10-00-00-000Z/sim-77.jsonl`;
const EMPTY_PATH = `${SR}/swarm/empty.jsonl`;
const SNAPSHOT_PATH = 'snapshots/55_2026-12-14T00-00-00-000Z.json';
const BUNDLE_PATH = 'exports/lance.mekbundle';

function index(entries: readonly Record<string, unknown>[]) {
  return JSON.stringify(entries);
}

const INDEX_ENTRIES = [
  { id: 'sim-1', replaySource: 'swarm', path: 'swarm/sim-1.jsonl', seed: 55 },
  { id: 'quick-9', replaySource: 'quick', path: 'quick/quick-9.jsonl' },
];

function baseTree(): Record<string, string> {
  return {
    [INDEX_PATH]: index(INDEX_ENTRIES),
    [SIM_PATH]: ndjson(recordedLog('sim-1', 55)),
    [QUICK_PATH]: `${ndjson(legacyLog('quick-9', true))}\n`,
    [LEGACY_PATH]: ndjson(legacyLog('sim-77', false)),
    [EMPTY_PATH]: '',
    [SNAPSHOT_PATH]: snapshot(55, recordedLog('snap-1', 55)),
    [BUNDLE_PATH]: bundle('1.0.0'),
  };
}

function kindOf(relative: string): FileRecordKind {
  if (relative.endsWith('replay-index.json')) return Kind.ReplayIndex;
  if (relative.endsWith('.jsonl')) return Kind.ReplayLog;
  if (relative.endsWith('.mekbundle')) return Kind.VaultBundle;
  return Kind.SimulationSnapshot;
}

async function makeRoot(tree: Record<string, string>) {
  const root = path.join(scratch, 'copy');
  for (const [relative, contents] of Object.entries(tree)) {
    const target = path.join(root, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, contents);
  }
  const requests: IFileRecordRequest[] = Object.keys(tree).map((p) => ({
    path: p,
    kind: kindOf(p),
  }));
  const inventoried = await inventoryFiles(root, requests);
  if (!inventoried.ok) throw new Error(JSON.stringify(inventoried.failures));
  return { root, inventory: inventoried.inventory };
}

async function analyze(tree: Record<string, string>) {
  const { root, inventory } = await makeRoot(tree);
  return analyzeFileHistory(root, inventory);
}

function recordAt(
  report: Awaited<ReturnType<typeof analyzeFileHistory>>,
  recordPath: string,
) {
  const found = report.records.find((record) => record.path === recordPath);
  if (!found) throw new Error(`no record for ${recordPath}`);
  return found;
}

async function snapshotTree(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (dir: string) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        out[path.relative(root, full).split(path.sep).join('/')] = createHash(
          'sha256',
        )
          .update(await fs.readFile(full))
          .digest('hex');
      }
    }
  };
  await walk(root);
  return out;
}

describe('analyzeFileHistory', () => {
  it('verifies finished, suspended, legacy, recorded and snapshot histories through the replay owners', async () => {
    const tree = baseTree();
    const { root, inventory } = await makeRoot(tree);
    const before = await snapshotTree(root);

    const report = await analyzeFileHistory(root, inventory);

    expect(report.input.status).toBe('matched');
    expect(report.clean).toBe(true);
    expect(report.records.map((record) => record.path)).toEqual(
      inventory.records.map((record) => record.path),
    );

    const sim = recordAt(report, SIM_PATH);
    expect(sim).toMatchObject({
      kind: Kind.ReplayLog,
      status: Status.Verified,
      issues: [],
      sha256: inventory.records.find((r) => r.path === SIM_PATH)?.sha256,
      indexedBy: { indexPath: INDEX_PATH, replaySource: 'swarm' },
    });
    if (sim.kind !== Kind.ReplayLog || !sim.stream) throw new Error('stream');
    const direct = loadReplayLibraryNdjson(tree[SIM_PATH], 'swarm/sim-1');
    if (direct.kind !== 'loaded') throw new Error('direct load blocked');
    expect(sim.stream).toEqual({
      streamId: 'swarm/sim-1',
      matchId: 'sim-1',
      firstSequence: direct.report.range.firstSequence,
      lastSequence: direct.report.range.lastSequence,
      eventCount: direct.report.range.eventCount,
      openingDigest: hashState(direct.events[0]),
      eventsSha256: hashState(direct.events),
      stateDigest: direct.report.stateDigest,
      schemaPipelineFingerprint: direct.report.schemaPipelineFingerprint,
      producerVersion: 3,
      recordedSeed: 55,
    });
    expect(sim.outcome).toEqual({
      state: 'suspended',
      lastSequence: direct.report.range.lastSequence,
      turns: expect.any(Number),
    });

    const quick = recordAt(report, QUICK_PATH);
    if (quick.kind !== Kind.ReplayLog) throw new Error('kind');
    expect(quick.status).toBe(Status.Verified);
    expect(quick.stream).toMatchObject({
      streamId: 'quick/quick-9',
      producerVersion: 2,
      recordedSeed: null,
    });
    expect(quick.outcome).toEqual({
      state: 'finished',
      winner: GameSide.Opponent,
      reason: 'destruction',
      turns: expect.any(Number),
    });

    const legacy = recordAt(report, LEGACY_PATH);
    if (legacy.kind !== Kind.ReplayLog) throw new Error('kind');
    expect(legacy).toMatchObject({ status: Status.Verified, indexedBy: null });
    expect(legacy.stream?.streamId).toBe(
      'simulation-reports/games/2026-05-01T10-00-00-000Z/sim-77',
    );

    expect(recordAt(report, EMPTY_PATH)).toMatchObject({
      status: Status.Empty,
      stream: null,
      outcome: null,
    });

    const snap = recordAt(report, SNAPSHOT_PATH);
    if (snap.kind !== Kind.SimulationSnapshot) throw new Error('kind');
    expect(snap).toMatchObject({
      status: Status.Verified,
      seed: 55,
      stream: { matchId: 'snap-1', producerVersion: 3, recordedSeed: 55 },
      outcome: { state: 'suspended' },
    });

    expect(recordAt(report, BUNDLE_PATH)).toMatchObject({
      kind: Kind.VaultBundle,
      status: Status.Verified,
      bundleVersion: '1.0.0',
      appVersion: '0.0.0-test',
      contentType: 'unit',
      itemCount: 1,
      versionCompatible: true,
    });
    expect(recordAt(report, INDEX_PATH)).toMatchObject({
      kind: Kind.ReplayIndex,
      status: Status.Verified,
      entryCount: 2,
    });

    expect(report.counts[Status.Verified]).toBe(6);
    expect(report.counts[Status.Empty]).toBe(1);
    expect(report.limits.length).toBeGreaterThan(0);
    expect(await snapshotTree(root)).toEqual(before);
    expect(await analyzeFileHistory(root, inventory)).toEqual(report);
  });

  it('never echoes record bodies or credentials', async () => {
    const report = await analyze(baseTree());
    const text = JSON.stringify(report);
    for (const secret of [
      SECRET_SIGNATURE,
      SECRET_KEY,
      SECRET_PAYLOAD,
      'terrain:forest',
      'elimination',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('rejects a log whose events name another match', async () => {
    const tree = baseTree();
    tree[QUICK_PATH] = ndjson(legacyLog('other-match', true));
    const report = await analyze(tree);
    expect(report.clean).toBe(false);
    expect(recordAt(report, QUICK_PATH)).toMatchObject({
      status: Status.WrongMatch,
      issues: [expect.objectContaining({ code: 'match-id', sequence: 0 })],
    });
  });

  it('rejects index cross links: wrong partition and seed', async () => {
    const tree = baseTree();
    tree[INDEX_PATH] = index([
      { ...INDEX_ENTRIES[0], seed: 99 },
      { id: 'quick-9', replaySource: 'swarm', path: 'quick/quick-9.jsonl' },
    ]);
    const report = await analyze(tree);
    expect(recordAt(report, SIM_PATH)).toMatchObject({
      status: Status.CrossLink,
      issues: [expect.objectContaining({ code: 'seed-mismatch' })],
    });
    expect(recordAt(report, QUICK_PATH)).toMatchObject({
      status: Status.CrossLink,
      issues: [expect.objectContaining({ code: 'partition-mismatch' })],
    });
  });

  it('rejects snapshot cross links: file name seed and recorded seed', async () => {
    const tree = baseTree();
    tree[SNAPSHOT_PATH] = snapshot(56, recordedLog('snap-1', 55));
    const report = await analyze(tree);
    const record = recordAt(report, SNAPSHOT_PATH);
    expect(record.status).toBe(Status.CrossLink);
    expect(record.issues.map((issue) => issue.code).sort()).toEqual([
      'filename-seed',
      'seed-mismatch',
    ]);
  });

  it('rejects a gap in a canonical log', async () => {
    const tree = baseTree();
    const [created, started] = legacyLog('sim-77', false);
    tree[LEGACY_PATH] = ndjson([created, { ...started, sequence: 4 }]);
    const report = await analyze(tree);
    expect(recordAt(report, LEGACY_PATH)).toMatchObject({
      status: Status.Gap,
      issues: [expect.objectContaining({ code: 'sequence-gap', sequence: 4 })],
    });
  });

  it('rejects a log that does not start with its opening', async () => {
    const tree = baseTree();
    const [, started] = legacyLog('sim-77', false);
    tree[LEGACY_PATH] = ndjson([{ ...started, sequence: 0 }]);
    const report = await analyze(tree);
    expect(recordAt(report, LEGACY_PATH)).toMatchObject({
      status: Status.Gap,
      issues: [expect.objectContaining({ code: 'missing-opening' })],
    });
  });

  it.each([
    [
      'rules',
      (p: Record<string, unknown>) => {
        const config = { ...(p.config as Record<string, unknown>) };
        delete config.houseRules;
        return { ...p, config };
      },
    ],
    [
      'seed',
      (p: Record<string, unknown>) => {
        const config = { ...(p.config as Record<string, unknown>) };
        delete config.seed;
        return { ...p, config };
      },
    ],
  ])('rejects a producer 3 opening without its %s', async (_name, edit) => {
    const tree = baseTree();
    tree[SIM_PATH] = ndjson(withOpening(recordedLog('sim-1', 55), edit));
    const report = await analyze(tree);
    expect(recordAt(report, SIM_PATH)).toMatchObject({
      status: Status.IncompleteOpening,
      stream: null,
      issues: [expect.objectContaining({ line: 1, eventType: 'game_created' })],
    });
  });

  it('rejects export metadata the vault owner refuses for other reasons', async () => {
    const tree = baseTree();
    tree[BUNDLE_PATH] = bundle('1.0.0', -1);
    const report = await analyze(tree);
    expect(recordAt(report, BUNDLE_PATH)).toMatchObject({
      status: Status.InvalidExport,
      versionCompatible: true,
      issues: [expect.objectContaining({ code: 'bundle-metadata' })],
    });
    expect(report.clean).toBe(false);
  });

  it('rejects an unresolved producer version and an older export major', async () => {
    const tree = baseTree();
    tree[LEGACY_PATH] = ndjson(
      withOpening(legacyLog('sim-77', false), (p) => ({
        ...p,
        replayFidelityVersion: REPLAY_FIDELITY_READER_MAX_VERSION + 1,
      })),
    );
    tree['exports/older.mekbundle'] = bundle('0.9.0');
    const report = await analyze(tree);
    expect(recordAt(report, LEGACY_PATH)).toMatchObject({
      status: Status.UnresolvedVersion,
      issues: [expect.objectContaining({ code: 'reload-required' })],
    });
    expect(recordAt(report, 'exports/older.mekbundle')).toMatchObject({
      status: Status.UnresolvedVersion,
      bundleVersion: '0.9.0',
      versionCompatible: false,
    });
    expect(report.clean).toBe(false);
  });

  it('marks ambiguous histories: duplicate match ids and events after the end', async () => {
    const tree = baseTree();
    tree[`${SR}/games/2026-05-02T00-00-00-000Z/sim-1.jsonl`] = ndjson(
      recordedLog('sim-1', 55),
    );
    const finished = legacyLog('quick-9', true);
    const ended = finished[finished.length - 1];
    tree[QUICK_PATH] = ndjson([
      ...finished,
      { ...ended, sequence: finished.length },
    ]);
    const report = await analyze(tree);
    for (const p of [
      SIM_PATH,
      `${SR}/games/2026-05-02T00-00-00-000Z/sim-1.jsonl`,
    ]) {
      expect(recordAt(report, p)).toMatchObject({
        status: Status.Ambiguous,
        issues: [expect.objectContaining({ code: 'duplicate-match-id' })],
      });
    }
    expect(recordAt(report, QUICK_PATH)).toMatchObject({
      status: Status.Ambiguous,
      issues: [expect.objectContaining({ code: 'multiple-endings' })],
    });
  });

  it('blocks an event the admission pipeline refuses', async () => {
    const tree = baseTree();
    const [created, started] = legacyLog('sim-77', false);
    tree[LEGACY_PATH] = ndjson([
      created,
      { ...started, payload: { firstSide: 'nobody' } },
    ]);
    const report = await analyze(tree);
    expect(recordAt(report, LEGACY_PATH)).toMatchObject({
      status: Status.Blocked,
      stream: null,
      issues: [
        expect.objectContaining({
          code: 'invalid-payload',
          line: 2,
          eventType: 'game_started',
          evidenceDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
        }),
      ],
    });
  });

  it('fails closed when the copy changed or became unreadable after inventory', async () => {
    const { root, inventory } = await makeRoot(baseTree());
    await fs.appendFile(path.join(root, ...LEGACY_PATH.split('/')), '\n');
    const changed = await analyzeFileHistory(root, inventory);
    expect(changed).toMatchObject({
      clean: false,
      records: [],
      input: { status: 'changed', changed: [LEGACY_PATH] },
    });

    await fs.rm(path.join(root, ...BUNDLE_PATH.split('/')));
    const unreadable = await analyzeFileHistory(root, inventory);
    expect(unreadable).toMatchObject({
      clean: false,
      records: [],
      input: {
        status: 'unreadable',
        failures: [expect.objectContaining({ path: BUNDLE_PATH })],
      },
    });
  });

  it('fails closed on an inventory that lists one path twice', async () => {
    const { root, inventory } = await makeRoot(baseTree());
    const doubled: IFileInventory = {
      ...inventory,
      records: [...inventory.records, inventory.records[0]],
    };
    const report = await analyzeFileHistory(root, doubled);
    expect(report).toMatchObject({
      clean: false,
      records: [],
      input: { status: 'unreadable' },
    });
  });
});
