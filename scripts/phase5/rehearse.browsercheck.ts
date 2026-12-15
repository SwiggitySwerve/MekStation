/**
 * Exercise the offline command as a different process. The campaign and
 * hosted files and the browser export are all freshly generated.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { GameEngine } from '@/engine/GameEngine';
import { seedCoopCampaign } from '@/lib/multiplayer/server/__tests__/coopMissionCreate.fixture';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  deriveServerAdaptedUnits,
} from '@/lib/multiplayer/server/matchUnitBootstrap';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  captureBrowserStores,
  serializeBrowserSnapshot,
} from '@/services/persistence/cutover/browser';
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import { FileRecordKind } from '@/services/persistence/cutover/files';
import { proof } from '@/services/persistence/cutover/rehearsal/rehearsalSources';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';

const run = (request: unknown) =>
  spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/phase5/rehearse.ts'],
    {
      input: JSON.stringify(request),
      encoding: 'utf8',
      timeout: 120000,
    },
  );
const marker = 'never-print-this-credential';
const at = '2026-12-14T12:00:00.000Z';

test('the CLI refuses incomplete inputs without printing the supplied secrets', () => {
  const response = run({
    copies: { campaign: marker },
    owners: [{ campaignId: 'abc', credential: marker }],
  });
  assert.equal(response.status, 1);
  assert.ok(![response.stdout, response.stderr].join('').includes(marker));
  assert.match(response.stderr, /input/i);
});

test('the CLI holds a sound staged copy for the GM and refuses an unconverted browser campaign', async () => {
  const base = mkdtempSync(join(tmpdir(), 'mekstation-rules-review-'));
  try {
    const root = join(base, 'copies');
    mkdirSync(root);
    const campaign = join(root, 'campaign.db');
    getSQLiteService({ path: campaign }).initialize();
    await seedCoopCampaign('awaiting');
    resetSQLiteService();
    const before = readFileSync(campaign);
    const copies = {
      copiesOnly: true,
      writersStopped: true,
      campaign,
      matches: null,
      files: null,
      browser: null,
      output: join(base, 'output'),
    };
    const held = run({ copies });
    assert.equal(held.status, 3, held.stderr + ' ' + held.stdout);
    const summary = JSON.parse(held.stdout);
    assert.equal(summary.clean, true);
    assert.equal(summary.activationReady, false);
    assert.equal(summary.awaitingReview, 1);
    const report = JSON.parse(readFileSync(summary.report, 'utf8'));
    assert.equal(report.activationReady, false);
    assert.deepEqual(report.reviewRequired, ['awaiting']);
    assert.deepEqual(report.blockers, []);
    const browser = join(root, 'local.json');
    const localStorage = memoryStorage({
      'campaign-unclaimed': JSON.stringify({
        state: {
          id: 'unclaimed',
          name: marker,
          processedBattleIds: [],
          pendingBattleOutcomes: [],
        },
      }),
    });
    const captured = await captureBrowserStores({
      localStorage,
      indexedDB: null,
    });
    assert.ok(captured.ok);
    const profile = serializeBrowserSnapshot(captured.snapshot);
    writeFileSync(browser, profile);
    const blocked = run({ copies: { ...copies, browser } });
    assert.equal(blocked.status, 2, blocked.stderr + ' ' + blocked.stdout);
    const details = JSON.parse(blocked.stdout);
    const contents = readFileSync(details.report, 'utf8');
    const failure = JSON.parse(contents);
    assert.equal(details.activationReady, false);
    assert.equal(failure.clean, false);
    assert.equal(failure.stages.converted.browser.exact, true);
    assert.equal(failure.stages.restored.browser.exact, true);
    assert.deepEqual(failure.reviewRequired, ['awaiting', 'unclaimed']);
    assert.deepEqual(failure.blockers, [
      { code: 'browser-campaign-unconverted', id: 'unclaimed' },
    ]);
    assert.ok(
      ![blocked.stdout, blocked.stderr, contents].join('').includes(marker),
    );
    assert.deepEqual(readFileSync(campaign), before);
    assert.equal(readFileSync(browser, 'utf8'), profile);
  } finally {
    resetSQLiteService();
    rmSync(base, { recursive: true, force: true });
  }
});

test('one rehearsal verifies an active host, local match and matching recording after two real browser restarts', async () => {
  const base = mkdtempSync(join(tmpdir(), 'mekstation-rehearsal-'));
  try {
    const source = join(base, 'copies');
    const files = join(source, 'files');
    mkdirSync(files, { recursive: true });
    const campaign = join(source, 'campaign.db');
    const matches = join(source, 'matches.db');
    const browser = join(source, 'profile.json');
    const service = getSQLiteService({ path: campaign });
    service.initialize();
    const meta: IMatchMeta = {
      matchId: 'hosted',
      hostPlayerId: 'host',
      playerIds: ['host', 'guest'],
      sideAssignments: [
        { playerId: 'host', side: 'player' },
        { playerId: 'guest', side: 'opponent' },
      ],
      status: 'active',
      createdAt: at,
      updatedAt: at,
      config: { mapRadius: 6, turnLimit: 12 },
      unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 6),
    };
    const gameUnits = meta.unitBootstrap!.map((unit) => ({
      id: unit.unitId,
      unitRef: unit.unitRef,
      pilotRef: unit.pilotRef!,
      name: unit.unitRef,
      side: unit.side === 'player' ? GameSide.Player : GameSide.Opponent,
      gunnery: unit.gunnery!,
      piloting: unit.piloting!,
    }));
    const roster = createGameSession(
      {
        ...meta.config,
        seed: 42,
        optionalRules: [],
        victoryConditions: ['destruction'],
      },
      gameUnits,
      { id: 'roster', createdAt: at },
    );
    const adapted = await deriveServerAdaptedUnits(roster, () => null);
    assert.equal(adapted.length, 2);
    const playerUnits = adapted.filter((unit) => unit.side === GameSide.Player);
    const opponentUnits = adapted.filter(
      (unit) => unit.side === GameSide.Opponent,
    );
    const live = new GameEngine({
      ...meta.config,
      seed: 42,
    }).createInteractiveSession(playerUnits, opponentUnits, gameUnits);
    // Suspend after initiative and movement, before either side can end the battle.
    live.advancePhase();
    live.runAITurn(GameSide.Player);
    live.runAITurn(GameSide.Opponent);
    live.advancePhase();
    const local = live.getSession();
    assert.equal(live.isGameOver(), false);
    assert.ok(
      local.events.some(
        (event) => event.type === GameEventType.MovementDeclared,
      ),
    );
    assert.ok(
      local.events.some(
        (event) => event.type === GameEventType.InitiativeRolled,
      ),
    );
    const store = new DurableMatchStore({
      path: matches,
      capabilityDb: () => service.getDatabase(),
    });
    try {
      // Build the usual host session with the installed catalog. A normal
      // lobby resolves its unit references over HTTP, unavailable offline.
      const bootstrap = await buildMatchHostBootstrapFromMeta({
        ...meta,
        unitBootstrap: [],
      });
      const hosted = buildHostSession({
        ...bootstrap,
        gameUnits,
        playerUnits,
        opponentUnits,
      }).session.getSession();
      await store.createMatch(meta, hosted.events);
    } finally {
      store.getDatabase().close();
      resetSQLiteService();
    }
    const name = local.id + '.jsonl';
    const recording = join(files, name);
    async function saveLocal(events: readonly IGameEvent[]) {
      const factory = new IDBFactory();
      const log = new MatchLogStorage({
        indexedDB: factory,
        scheduleFrame: (run) => run(),
        now: () => at,
      });
      await log.upsertMatchMetadata({
        matchId: local.id,
        hostPeerId: null,
        guestPeerId: null,
        status: 'active',
      });
      for (const event of events) await log.appendEvent(local.id, event);
      await log.flushPendingWrites();
      log.close();
      const snapshot = await captureBrowserStores({
        localStorage: null,
        indexedDB: factory,
      });
      assert.ok(snapshot.ok);
      writeFileSync(browser, serializeBrowserSnapshot(snapshot.snapshot));
      writeFileSync(
        recording,
        events.map((e) => JSON.stringify(e) + '\n').join(''),
      );
      return snapshot.snapshot.proof;
    }
    const snapshotProof = await saveLocal(local.events);
    const copies = {
      copiesOnly: true,
      writersStopped: true,
      campaign,
      matches,
      browser,
      output: join(base, 'output'),
      files: {
        root: files,
        records: [{ path: name, kind: FileRecordKind.ReplayLog }],
      },
    };
    const originals = () =>
      [campaign, matches, browser, recording].map((name) => readFileSync(name));
    const before = originals();
    const response = run({ copies });
    assert.equal(response.status, 0, response.stderr + ' ' + response.stdout);
    const result = JSON.parse(response.stdout);
    assert.equal(result.activationReady, true);
    const { proofHash, ...report } = JSON.parse(
      readFileSync(result.report, 'utf8'),
    );
    assert.deepEqual(report.blockers, []);
    assert.equal(proofHash, result.proofHash);
    assert.equal(proofHash, proof(report));
    assert.equal(report.clean, true);
    assert.equal(report.activationReady, true);
    assert.equal(report.repeated, true);
    for (const copy of [report.stages.converted, report.stages.restored]) {
      assert.equal(copy.files.records, 1);
      assert.equal(copy.browser.battles, 1);
      assert.equal(copy.browser.exact, true);
      assert.equal(copy.browser.proof, snapshotProof);
      assert.equal(copy.hosted.active, 1);
    }
    assert.deepEqual(originals(), before);
    // The file is structurally valid, yet disagrees with the browser's
    // original opening. No complete report may authorize that combination.
    const altered = local.events.map((event, index) =>
      index === 0 ? { ...event, id: event.id + '-other' } : event,
    );
    writeFileSync(
      recording,
      altered.map((e) => JSON.stringify(e) + '\n').join(''),
    );
    const changed = originals();
    const blocked = run({
      copies,
      owners: [{ campaignId: 'absent', credential: marker }],
    });
    assert.equal(blocked.status, 2, blocked.stderr);
    const summary = JSON.parse(blocked.stdout);
    assert.equal(summary.clean, false);
    assert.ok(summary.blockers > 0);
    assert.notEqual(summary.report, result.report);
    const contents = readFileSync(summary.report, 'utf8');
    assert.ok(
      ![blocked.stdout, blocked.stderr, contents].join('').includes(marker),
    );
    const { proofHash: blockedHash, ...failure } = JSON.parse(contents);
    assert.equal(blockedHash, proof(failure));
    assert.ok(
      failure.blockers.some(
        (issue: { code: string }) => issue.code === 'recording-conflict',
      ),
    );
    assert.deepEqual(originals(), changed);
    // The two sources agree. They still cannot prove the next roll when a
    // played local battle is missing its recorded initiative draws.
    const stripped = local.events.map((event) => {
      if (event.type !== GameEventType.InitiativeRolled) return event;
      const { rolls: _rolls, ...payload } = event.payload as {
        rolls?: unknown;
      };
      return { ...event, payload } as IGameEvent;
    });
    await saveLocal(stripped);
    const strippedSources = originals();
    const refused = run({ copies });
    assert.equal(refused.status, 2, refused.stderr + ' ' + refused.stdout);
    const refusedReport = JSON.parse(
      readFileSync(JSON.parse(refused.stdout).report, 'utf8'),
    );
    assert.equal(refusedReport.clean, false);
    assert.deepEqual(refusedReport.blockers, [
      {
        code: 'browser-continuation',
        id: local.id,
        reason: 'unresolved-provenance',
      },
    ]);
    assert.deepEqual(originals(), strippedSources);
    assert.equal(
      JSON.parse(readFileSync(result.report, 'utf8')).proofHash,
      proofHash,
    );
  } finally {
    resetSQLiteService();
    rmSync(base, { recursive: true, force: true });
  }
});
