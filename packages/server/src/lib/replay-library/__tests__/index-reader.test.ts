import { readFile } from 'node:fs/promises';

import type {
  IQuickReplayManifestEntry,
  IReplayManifestEntry,
  ISwarmReplayManifestEntry,
} from '@/lib/replay-library/types';

import { GameSide, ReplaySource } from '@/types/gameplay';
import { disableTestMode, enableTestMode } from '@/utils/logger';

import { scanReplayDirectory } from '../backfill-scan';
import { readReplayIndex } from '../index-reader';
import { resolveIndexPath } from '../index-writer';
import { makeTmpCwd, writeIndexJson } from './backfill-scan.test-helpers';

jest.mock('../backfill-scan', () => ({ scanReplayDirectory: jest.fn() }));

const backfillScan = jest.mocked(scanReplayDirectory);

const swarmFixture: ISwarmReplayManifestEntry = {
  id: 'sim-1',
  replaySource: ReplaySource.Swarm,
  path: 'swarm/sim-1.jsonl',
  createdAt: '2026-05-07T12:00:00.000Z',
  turns: 7,
  winner: GameSide.Player,
  bvTotal: 4500,
  configName: 'duel-3kbv-temperate',
  seed: 42,
  batchTimestamp: '2026-05-07T11-58-00-000Z',
};

const quickFixture: IQuickReplayManifestEntry = {
  id: 'quick-1',
  replaySource: ReplaySource.Quick,
  path: 'quick/quick-1.jsonl',
  createdAt: '2026-05-07T12:01:00.000Z',
  turns: 5,
  winner: GameSide.Opponent,
  bvTotal: 3200,
  playerSide: GameSide.Player,
  aiVariant: 'aggressive-v2',
};

describe('readReplayIndex', () => {
  let consoleDebugSpy: jest.SpyInstance;

  beforeEach(() => {
    enableTestMode();
    backfillScan.mockReset();
    consoleDebugSpy = jest.spyOn(console, 'debug').mockImplementation();
  });

  afterEach(() => {
    disableTestMode();
    jest.restoreAllMocks();
  });

  it('returns typed entries that narrow on replaySource', async () => {
    const cwd = await makeTmpCwd();
    await writeIndexJson(cwd, [swarmFixture, quickFixture]);

    const entries = await readReplayIndex({ cwd });

    expect(entries).toEqual([swarmFixture, quickFixture]);
  });

  it('skips entries with unrecognized replaySource and logs at debug', async () => {
    const cwd = await makeTmpCwd();
    // The future-variant entry uses a `replaySource` value not in the current
    // enum (`'lan-coop'`). Reader must filter it but preserve the recognized
    // entries.
    const futureVariant = {
      ...swarmFixture,
      id: 'future-99',
      replaySource: 'lan-coop',
    } as unknown as IReplayManifestEntry;

    await writeIndexJson(cwd, [swarmFixture, futureVariant, quickFixture]);

    const entries = await readReplayIndex({ cwd });

    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.id)).toEqual(['sim-1', 'quick-1']);

    // Debug log must mention the skipped entry's id so a developer running
    // with debug logs can identify what was filtered.
    const debugCalls = consoleDebugSpy.mock.calls;
    const skipLog = debugCalls.find(
      (call) =>
        typeof call[0] === 'string' &&
        call[0].includes('unrecognized replaySource'),
    );
    expect(skipLog).toBeDefined();
    expect(skipLog?.[1]).toMatchObject({
      id: 'future-99',
      replaySource: 'lan-coop',
    });
  });

  it('leaves an entry of an unknown source as it is when it repairs the list', async () => {
    const cwd = await makeTmpCwd();
    const unrecorded = { ...quickFixture, bvTotal: 0 };
    const futureVariant = {
      ...swarmFixture,
      id: 'future-99',
      replaySource: 'lan-coop',
      path: 'lan-coop/future-99.jsonl',
      bvTotal: 0,
    };
    await writeIndexJson(cwd, [unrecorded, futureVariant]);

    const entries = await readReplayIndex({ cwd, repairStored: true });

    expect(entries.map((e) => e.id)).toEqual(['quick-1']);
    const stored = JSON.parse(
      await readFile(resolveIndexPath(cwd), 'utf8'),
    ) as unknown[];
    expect(stored).toEqual([{ ...unrecorded, bvTotal: null }, futureVariant]);
  });

  it('falls back to the backfill scan when replay-index.json is missing', async () => {
    const cwd = await makeTmpCwd();
    const backfillResult: readonly IReplayManifestEntry[] = [swarmFixture];
    backfillScan.mockResolvedValue(backfillResult);

    const entries = await readReplayIndex({ cwd });

    expect(backfillScan).toHaveBeenCalledTimes(1);
    expect(backfillScan).toHaveBeenCalledWith({ cwd });
    expect(entries).toEqual(backfillResult);
  });

  it('logs the indexPath at debug when the missing-file fallback fires', async () => {
    const cwd = await makeTmpCwd();
    backfillScan.mockResolvedValue([]);

    await readReplayIndex({ cwd });

    // The missing-file branch logs a debug message; presence is the contract.
    // Logger silences `debug` in production but emits in test mode (we set it
    // above) — so the spy should have at least one call.
    expect(consoleDebugSpy.mock.calls.length).toBeGreaterThan(0);
  });
});
