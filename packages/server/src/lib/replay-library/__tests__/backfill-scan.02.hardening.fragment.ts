import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { makeTempFolder } from '@/test-utils/tempFolders';

import {
  GameSide,
  ReplaySource,
  gameCreatedEvent,
  gameEndedEvent,
  makeTmpCwd,
  path,
  scanReplayDirectory,
  setupBackfillScanTestMode,
  teardownBackfillScanTestMode,
  turnStartedEvent,
  writeNDJSON,
} from './backfill-scan.test-helpers';

describe('scanReplayDirectory', () => {
  let consoleDebugSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleDebugSpy = setupBackfillScanTestMode();
  });

  afterEach(() => {
    teardownBackfillScanTestMode();
  });

  it('skips files with no GameCreated event and logs at debug', async () => {
    const cwd = await makeTmpCwd();

    await writeNDJSON(
      path.join(cwd, 'simulation-reports', 'swarm', 'corrupt.jsonl'),
      [
        turnStartedEvent('corrupt', 1, 1),
        gameEndedEvent('corrupt', GameSide.Player, { turns: 1 }),
      ],
    );
    await writeNDJSON(
      path.join(cwd, 'simulation-reports', 'swarm', 'healthy.jsonl'),
      [
        gameCreatedEvent('healthy', [{ id: 'u1', bv: 999 }]),
        gameEndedEvent('healthy', GameSide.Opponent, { turns: 3 }),
      ],
    );

    const entries = await scanReplayDirectory({ cwd });
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('healthy');

    const skipLog = consoleDebugSpy.mock.calls.find(
      (call) =>
        typeof call[0] === 'string' &&
        call[0].includes('without GameCreated event'),
    );
    expect(skipLog).toBeDefined();
    expect(skipLog?.[1]).toMatchObject({ gameId: 'corrupt' });
  });

  it('returns an empty array when simulation-reports/ is empty', async () => {
    const cwd = await makeTmpCwd();
    const entries = await scanReplayDirectory({ cwd });
    expect(entries).toEqual([]);
  });

  it('returns an empty array when simulation-reports/ does not exist', async () => {
    // Use a tmp parent without creating `simulation-reports/` inside.
    const cwd = makeTempFolder('replay-library-backfill-missing-');
    const entries = await scanReplayDirectory({ cwd });
    expect(entries).toEqual([]);
  });

  it('covers encounter partition layout (encounterMeta round-trip)', async () => {
    const cwd = await makeTmpCwd();

    await writeNDJSON(
      path.join(cwd, 'simulation-reports', 'encounter', 'enc-1.jsonl'),
      [
        gameCreatedEvent(
          'enc-1',
          [
            { id: 'u1', bv: 1500 },
            { id: 'u2', bv: 1700 },
          ],
          {
            encounterMeta: {
              encounterId: 'encounter-alpha',
              encounterName: "Wolf's Dragoons vs Clan Jade Falcon",
              templateType: 'skirmish',
              playerForceSummary: "Wolf's Dragoons (3200 BV, 4 units)",
              opponentSummary: 'Clan Jade Falcon (3200 BV, 4 units)',
            },
          },
        ),
        gameEndedEvent('enc-1', GameSide.Opponent, { turns: 8 }),
      ],
    );

    const entries = await scanReplayDirectory({ cwd });

    expect(entries).toHaveLength(1);
    const entry = entries[0];
    if (entry.replaySource !== ReplaySource.Encounter) {
      throw new Error('expected encounter narrowing');
    }
    expect(entry.id).toBe('enc-1');
    expect(entry.path).toBe('encounter/enc-1.jsonl');
    expect(entry.bvTotal).toBe(3200);
    expect(entry.turns).toBe(8);
    expect(entry.winner).toBe(GameSide.Opponent);
    expect(entry.encounterId).toBe('encounter-alpha');
    expect(entry.encounterName).toBe("Wolf's Dragoons vs Clan Jade Falcon");
    expect(entry.templateType).toBe('skirmish');
    expect(entry.playerForceSummary).toBe("Wolf's Dragoons (3200 BV, 4 units)");
    expect(entry.opponentSummary).toBe('Clan Jade Falcon (3200 BV, 4 units)');
  });

  it('keeps the campaign link when a campaign battle is re-indexed', async () => {
    const cwd = await makeTmpCwd();
    await writeNDJSON(
      path.join(cwd, 'simulation-reports', 'encounter', 'enc-c.jsonl'),
      [
        gameCreatedEvent('enc-c', [], {
          config: { campaignId: 'campaign-1', houseRules: {} },
        }),
      ],
    );

    const [entry] = await scanReplayDirectory({ cwd });

    expect(entry).toMatchObject({
      replaySource: ReplaySource.Encounter,
      campaign: { campaignId: 'campaign-1' },
    });
  });

  it('encounter entry without encounterMeta falls back to empty strings + null template', async () => {
    const cwd = await makeTmpCwd();

    await writeNDJSON(
      path.join(cwd, 'simulation-reports', 'encounter', 'enc-bare.jsonl'),
      [
        gameCreatedEvent('enc-bare', [{ id: 'u1', bv: 500 }]),
        gameEndedEvent('enc-bare', GameSide.Player, { turns: 1 }),
      ],
    );

    const entries = await scanReplayDirectory({ cwd });
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    if (entry.replaySource !== ReplaySource.Encounter) {
      throw new Error('expected encounter narrowing');
    }
    expect(entry.encounterId).toBe('');
    expect(entry.encounterName).toBe('');
    expect(entry.templateType).toBeNull();
    expect(entry.playerForceSummary).toBe('');
    expect(entry.opponentSummary).toBe('');
  });
});
