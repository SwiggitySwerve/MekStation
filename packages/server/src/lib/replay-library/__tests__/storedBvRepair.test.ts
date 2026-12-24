import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { buildEncounterManifestEntry } from '@/lib/replay-library/persistEncounterGame';
import { persistQuickGame } from '@/lib/replay-library/persistQuickGame';
import { GameSide, ReplaySource } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';

import { readReplayIndex } from '../index-reader';
import { appendManifestEntry } from '../index-writer';

it('repairs unknown, missing and unreadable recordings once and preserves confirmed zero', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'stored-bv-'));
  try {
    const reports = path.join(cwd, 'simulation-reports');
    await fs.mkdir(path.join(reports, 'quick'), { recursive: true });
    for (const id of ['zero', 'unknown', 'missing', 'unreadable']) {
      await appendManifestEntry(
        {
          id,
          replaySource: ReplaySource.Quick,
          path: `quick/${id}.jsonl`,
          createdAt: '',
          turns: 1,
          winner: null,
          bvTotal: 0,
          playerSide: GameSide.Player,
          aiVariant: 'test',
        },
        { cwd },
      );
      if (id !== 'missing')
        await fs.writeFile(
          path.join(reports, `quick/${id}.jsonl`),
          id === 'unreadable'
            ? 'unreadable'
            : JSON.stringify({
                type: 'game_created',
                payload: {
                  units: [],
                  ...(id === 'zero' ? { quickMeta: { bvTotal: 0 } } : {}),
                },
              }),
        );
    }
    const recordingPaths = ['zero', 'unknown', 'unreadable'].map((id) =>
      path.join(reports, `quick/${id}.jsonl`),
    );
    const originalRecordings = await Promise.all(
      recordingPaths.map((file) => fs.readFile(file, 'utf8')),
    );
    const first = await readReplayIndex({ cwd, repairStored: true });
    expect(
      await Promise.all(
        recordingPaths.map((file) => fs.readFile(file, 'utf8')),
      ),
    ).toEqual(originalRecordings);

    expect(first.find((row) => row.id === 'zero')?.bvTotal).toBe(0);
    for (const id of ['unknown', 'missing', 'unreadable'])
      expect(first.find((row) => row.id === id)?.bvTotal).toBeNull();
    const index = path.join(reports, 'replay-index.json');
    const before = await fs.readFile(index, 'utf8');
    await fs.writeFile(
      path.join(reports, 'quick/zero.jsonl'),
      'now unreadable',
    );
    await fs.writeFile(
      path.join(reports, 'quick/unknown.jsonl'),
      JSON.stringify({
        type: 'game_created',
        payload: { quickMeta: { bvTotal: 999 } },
      }),
    );
    expect(await readReplayIndex({ cwd, repairStored: true })).toEqual(first);
    expect(await fs.readFile(index, 'utf8')).toBe(before);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
});

// The 300-recording timing run is storedBvRepair.cost.test.ts, in the perf lane.
it('repairs recordings written by the production writer', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'stored-bv-prod-'));
  try {
    for (let i = 0; i < 4; i++) {
      const session = createGameSession(
        {
          mapRadius: 3,
          turnLimit: 1,
          victoryConditions: ['destruction'],
          optionalRules: [],
        },
        [],
      );
      const result = await persistQuickGame({
        gameId: session.id,
        events: session.events,
        winner: null,
        aiVariant: 'test',
        cwd,
        ...(i % 2 === 0 ? { bvTotal: 0 } : {}),
      });
      if (!result.manifestEntry)
        throw new Error('Production writer did not persist');
      await appendManifestEntry(
        { ...result.manifestEntry, bvTotal: 0 },
        { cwd },
      );
    }
    const first = await readReplayIndex({ cwd, repairStored: true });
    expect(first.filter((row) => row.bvTotal === 0)).toHaveLength(2);
    expect(first.filter((row) => row.bvTotal === null)).toHaveLength(2);
    expect(await readReplayIndex({ cwd, repairStored: true })).toEqual(first);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
});

it('counts the turns of a campaign battle, and of one listed with 0', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'stored-turns-'));
  try {
    // A battle taken turn by turn records no turn_started event.
    const events = [
      { type: 'game_created', turn: 0, payload: { units: [] } },
      { type: 'phase_changed', turn: 3, payload: {} },
    ] as unknown as readonly IGameEvent[];
    const entry = buildEncounterManifestEntry({
      gameId: 'battle',
      events,
      winner: 'player',
      encounterId: 'e',
      encounterName: 'Raid',
      templateType: null,
      playerForceSummary: '',
      opponentSummary: '',
    });
    expect(entry.turns).toBe(3);

    const reports = path.join(cwd, 'simulation-reports');
    await fs.mkdir(path.join(reports, 'encounter'), { recursive: true });
    await fs.writeFile(
      path.join(reports, entry.path),
      events.map((event) => JSON.stringify(event)).join('\n'),
    );
    await appendManifestEntry({ ...entry, turns: 0 }, { cwd });
    const [listed] = await readReplayIndex({ cwd, repairStored: true });
    expect(listed?.turns).toBe(3);
    expect((await readReplayIndex({ cwd }))[0]?.turns).toBe(3);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
});

it('names the units of a battle listed without its forces', async () => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'stored-forces-'));
  try {
    const opening = {
      type: 'game_created',
      turn: 0,
      payload: {
        units: [
          { name: 'Locust LCT-1V', side: 'player' },
          { name: 'Marauder MAD-3R', side: 'opponent' },
          { name: 'Atlas AS7-D', side: 'opponent' },
        ],
      },
    };
    const reports = path.join(cwd, 'simulation-reports');
    await fs.mkdir(path.join(reports, 'encounter'), { recursive: true });
    await fs.writeFile(
      path.join(reports, 'encounter/kept.jsonl'),
      JSON.stringify(opening),
    );
    for (const gameId of ['kept', 'lost'])
      await appendManifestEntry(
        buildEncounterManifestEntry({
          gameId,
          events: [{ ...opening, turn: 2 }] as unknown as readonly IGameEvent[],
          winner: 'player',
          encounterId: 'e',
          encounterName: 'Raid',
          templateType: null,
          playerForceSummary: 'force-1 (missing force)',
          opponentSummary: '(no opponent)',
        }),
        { cwd },
      );
    await readReplayIndex({ cwd, repairStored: true });
    // The repair is stored, so a plain read shows it too.
    expect(await readReplayIndex({ cwd })).toMatchObject([
      {
        id: 'kept',
        playerForceSummary: 'Locust LCT-1V (1 unit)',
        opponentSummary: 'Marauder MAD-3R, Atlas AS7-D (2 units)',
      },
      { id: 'lost', playerForceSummary: '', opponentSummary: '' },
    ]);
  } finally {
    await fs.rm(cwd, { recursive: true, force: true });
  }
});
