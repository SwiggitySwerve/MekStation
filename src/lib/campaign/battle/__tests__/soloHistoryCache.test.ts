/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { decideCommandBatch } from '@/lib/multiplayer/server/ServerMatchHostDecision';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { EncounterStatus } from '@/types/encounter';
import { GameSide, GameStatus } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { campaignActivation } from '../campaignAction';
import { chooseCampaignAction } from '../campaignAutomation';
import {
  CampaignActionRefused,
  recoverCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import { readCampaignBattleRecord } from '../campaignBattleRecord';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  stepSoloOpponent,
} from '../soloEncounter';
import {
  createSoloVerifiedHistoryCache,
  SOLO_VERIFIED_HISTORY_LIMIT,
} from '../soloHistoryCache';
import { restart, setupSolo, withSoloDatabase } from './soloFixture';

jest.mock('@/lib/multiplayer/server/ServerMatchHostDecision', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/ServerMatchHostDecision')
  >('@/lib/multiplayer/server/ServerMatchHostDecision');
  return { ...actual, decideCommandBatch: jest.fn(actual.decideCommandBatch) };
});

jest.mock('../campaignBattle', () => {
  const actual =
    jest.requireActual<typeof import('../campaignBattle')>('../campaignBattle');
  return {
    ...actual,
    recoverCampaignBattle: jest.fn(actual.recoverCampaignBattle),
  };
});

jest.mock('../campaignBattleRecord', () => {
  const actual = jest.requireActual<typeof import('../campaignBattleRecord')>(
    '../campaignBattleRecord',
  );
  return {
    ...actual,
    readCampaignBattleRecord: jest.fn(actual.readCampaignBattleRecord),
  };
});

const CACHE_LIMIT = SOLO_VERIFIED_HISTORY_LIMIT;

withSoloDatabase();

const decisions = jest.mocked(decideCommandBatch);
const fullProofs = jest.mocked(recoverCampaignBattle);
const recordReads = jest.mocked(readCampaignBattleRecord);

function clearCounters() {
  decisions.mockClear();
  fullProofs.mockClear();
  recordReads.mockClear();
}

it('keeps a recently verified match when only a different digest missed', () => {
  const cache = createSoloVerifiedHistoryCache(2);
  const db = {};
  cache.remember(db, 'first', 'a');
  cache.remember(db, 'second', 'b');
  expect(cache.has(db, 'first', 'a')).toBe(true);
  expect(cache.has(db, 'second', 'changed')).toBe(false);
  cache.remember(db, 'third', 'c');
  expect(cache.has(db, 'first', 'a')).toBe(true);
  expect(cache.has(db, 'second', 'b')).toBe(false);
  expect(cache.has({}, 'third', 'c')).toBe(false);
});

it('reuses the opening made by this launch, with byte checks on first load and a full proof on restart', async () => {
  const { access, selection } = setupSolo('snapshot', 'cache-launch');
  const opened = await launchSoloEncounter(access, {
    ...previewSoloEncounter(access, selection).request,
    launchId: 'cache-launch',
  });
  const id = opened.session.id;
  clearCounters();
  const restored = loadSoloBattle(access, id);
  expect(restored).toEqual(opened);
  expect(restored).not.toBe(opened);
  expect(recordReads).toHaveBeenCalledTimes(1);
  expect(fullProofs).not.toHaveBeenCalled();
  restart();
  expect(loadSoloBattle(access, id)).toEqual(opened);
  expect(fullProofs).toHaveBeenCalledTimes(1);
});

function advanceSoloStep(
  access: ReturnType<typeof setupSolo>['access'],
  battle: ICampaignBattle,
): ICampaignBattle {
  const winner = pendingInitiativeWinner(battle.session);
  const active = campaignActivation(battle.session);
  const opponentOwns =
    winner === GameSide.Opponent ||
    (active !== null &&
      battle.session.currentState.units[active]?.side === GameSide.Opponent);
  return opponentOwns
    ? stepSoloOpponent(access, battle.session.id, battle.session.events.length)
    : commitSoloAction(
        access,
        battle.session.id,
        battle.session.events.length,
        chooseCampaignAction(battle),
      );
}

async function launchAndComplete(
  fixture: ReturnType<typeof setupSolo>,
  launchId: string,
  extraSteps = 0,
  scenarioId?: string,
) {
  const selection = scenarioId
    ? fixture.newEncounter(scenarioId)
    : fixture.newEncounter();
  const request = {
    ...previewSoloEncounter(fixture.access, selection).request,
    launchId,
  };
  let battle = await launchSoloEncounter(fixture.access, request);
  for (let step = 0; step < extraSteps; step++) {
    battle = advanceSoloStep(fixture.access, battle);
  }
  battle = commitSoloAction(
    fixture.access,
    battle.session.id,
    battle.session.events.length,
    { kind: 'Concede', side: 'player' },
  );
  expect(battle.session.currentState.status).toBe(GameStatus.Completed);
  return { battle, request, selection };
}

it('avoids repeated command replay when alternating two completed matches on the same open database', async () => {
  const fixture = setupSolo('journal', 'cache-alt');
  const first = await launchAndComplete(fixture, 'alt-a', 1, 'scenario-A');
  const second = await launchAndComplete(fixture, 'alt-b', 1, 'scenario-B');
  expect(first.battle.commands.length).toBeGreaterThanOrEqual(2);
  expect(second.battle.commands.length).toBeGreaterThanOrEqual(2);

  // Prime match A, then alternate B -> A -> B -> A via loadSoloBattle and idempotent retry.
  expect(loadSoloBattle(fixture.access, first.battle.session.id)).toEqual(
    first.battle,
  );
  clearCounters();

  const targets: readonly ICampaignBattle[] = [
    second.battle,
    first.battle,
    second.battle,
    first.battle,
  ];
  for (const expected of targets) {
    expect(loadSoloBattle(fixture.access, expected.session.id)).toEqual(
      expected,
    );
  }
  expect(await launchSoloEncounter(fixture.access, second.request)).toEqual(
    second.battle,
  );
  expect(await launchSoloEncounter(fixture.access, first.request)).toEqual(
    first.battle,
  );

  // Zero full command replays, while every load still ran cryptographic record verification.
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(6);
});

it('retains at most one accepted digest per match when a battle advances', async () => {
  const fixture = setupSolo('journal', 'cache-single-digest');
  const request = {
    ...previewSoloEncounter(fixture.access, fixture.selection).request,
    launchId: 'single-digest',
  };
  const opened = await launchSoloEncounter(fixture.access, request);
  const matchId = opened.session.id;

  const afterFirst = advanceSoloStep(fixture.access, opened);
  const db = getSQLiteService().getDatabase();
  const firstRow = db
    .prepare('SELECT save FROM solo_battles WHERE match_id=?')
    .get(matchId) as { save: string };

  const afterSecond = advanceSoloStep(fixture.access, afterFirst);
  expect(afterSecond.commands.length).toBe(2);

  // Roll back the stored row to the earlier valid digest; the newer digest must have replaced it.
  db.prepare('UPDATE solo_battles SET save=? WHERE match_id=?').run(
    firstRow.save,
    matchId,
  );
  clearCounters();

  expect(loadSoloBattle(fixture.access, matchId)).toEqual(afterFirst);
  expect(fullProofs).toHaveBeenCalledTimes(1);
  expect(decisions).toHaveBeenCalledTimes(afterFirst.commands.length);
  expect(recordReads).toHaveBeenCalledTimes(1);
});

it('recomputes stored bytes, re-proves tampering or restart, binds digests to matchId, and never caches session objects', async () => {
  const fixture = setupSolo('journal', 'cache-integrity');
  const first = await launchAndComplete(fixture, 'int-a', 1, 'scenario-A');
  const second = await launchAndComplete(fixture, 'int-b', 1, 'scenario-B');
  const matchId = first.battle.session.id;
  const expected = JSON.parse(JSON.stringify(first.battle));

  // Mutating a returned battle object must never affect subsequent loads.
  const loaded = loadSoloBattle(fixture.access, matchId);
  Object.assign(loaded.deployment, { forceId: 'caller-tampered' });
  clearCounters();
  expect(loadSoloBattle(fixture.access, matchId)).toEqual(expected);
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(1);

  const db = getSQLiteService().getDatabase();
  const originalRow = db
    .prepare('SELECT save FROM solo_battles WHERE match_id=?')
    .get(matchId) as { save: string };
  const replace = db.prepare('UPDATE solo_battles SET save=? WHERE match_id=?');

  // 1) Tampered bytes with the SAME cached digest must still fail cryptographic recompute.
  const { digest, ...tamperedBody } = JSON.parse(originalRow.save);
  tamperedBody.commands[0].action = { kind: 'Concede', side: 'player' };
  replace.run(JSON.stringify({ ...tamperedBody, digest }), matchId);
  clearCounters();
  expect(() => loadSoloBattle(fixture.access, matchId)).toThrow(
    /Invalid campaign battle record/,
  );
  expect(recordReads).toHaveBeenCalledTimes(1);
  expect(fullProofs).toHaveBeenCalledTimes(0);

  // 2) Tampered bytes with a recomputed digest must miss cache and run full proof.
  replace.run(
    JSON.stringify({ ...tamperedBody, digest: hashState(tamperedBody) }),
    matchId,
  );
  clearCounters();
  expect(() => loadSoloBattle(fixture.access, matchId)).toThrow();
  expect(fullProofs).toHaveBeenCalledTimes(1);
  expect(decisions).toHaveBeenCalled();

  // Restore match A cleanly.
  replace.run(originalRow.save, matchId);
  expect(loadSoloBattle(fixture.access, matchId)).toEqual(expected);

  // 3) Transplanting match A's verified save into match B's row must miss cache (matchId-bound) and fail.
  const secondOriginal = db
    .prepare('SELECT save FROM solo_battles WHERE match_id=?')
    .get(second.battle.session.id) as { save: string };
  replace.run(originalRow.save, second.battle.session.id);
  clearCounters();
  expect(() =>
    loadSoloBattle(fixture.access, second.battle.session.id),
  ).toThrow(/Stored solo encounter and match disagree/);
  expect(fullProofs).toHaveBeenCalledTimes(1);
  replace.run(secondOriginal.save, second.battle.session.id);

  // 4) Restarting the database creates a new Database handle and requires full proof once.
  restart();
  clearCounters();
  expect(loadSoloBattle(fixture.access, matchId)).toEqual(expected);
  expect(fullProofs).toHaveBeenCalledTimes(1);
  expect(decisions).toHaveBeenCalledTimes(first.battle.commands.length);
  expect(recordReads).toHaveBeenCalledTimes(1);

  clearCounters();
  expect(loadSoloBattle(fixture.access, matchId)).toEqual(expected);
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(1);
});

it('never caches credentials, access checks, or encounter linkage, and preserves refused/stale command checks', async () => {
  const firstCampaign = setupSolo('journal', 'cache-auth-one');
  const secondCampaign = setupSolo('journal', 'cache-auth-two');
  const request = {
    ...previewSoloEncounter(firstCampaign.access, firstCampaign.selection)
      .request,
    launchId: 'auth-active',
  };
  const opened = await launchSoloEncounter(firstCampaign.access, request);
  const active = commitSoloAction(
    firstCampaign.access,
    opened.session.id,
    opened.session.events.length,
    chooseCampaignAction(opened),
  );
  const matchId = active.session.id;

  // Warm the cache for active match.
  expect(loadSoloBattle(firstCampaign.access, matchId)).toEqual(active);
  clearCounters();

  // Unauthorized credential must fail before reading the battle record.
  expect(() =>
    loadSoloBattle(
      { ...firstCampaign.access, credential: '0'.repeat(64) },
      matchId,
    ),
  ).toThrow(/owner/i);
  // Valid credential from another campaign must also be rejected.
  expect(() => loadSoloBattle(secondCampaign.access, matchId)).toThrow(
    /unavailable/i,
  );
  expect(recordReads).toHaveBeenCalledTimes(0);
  expect(fullProofs).toHaveBeenCalledTimes(0);

  // Breaking encounter linkage in SQLite must still fail even on a warm cache hit.
  const db = getSQLiteService().getDatabase();
  db.prepare('UPDATE encounters SET status=? WHERE id=?').run(
    EncounterStatus.Ready,
    firstCampaign.selection.encounterId,
  );
  expect(() => loadSoloBattle(firstCampaign.access, matchId)).toThrow(
    /Stored solo encounter and match disagree/,
  );
  db.prepare('UPDATE encounters SET status=? WHERE id=?').run(
    EncounterStatus.Launched,
    firstCampaign.selection.encounterId,
  );

  const relink = db.prepare(
    'UPDATE encounters SET game_session_id=? WHERE id=?',
  );
  for (const wrongMatch of [null, 'another-match']) {
    relink.run(wrongMatch, firstCampaign.selection.encounterId);
    expect(() => loadSoloBattle(firstCampaign.access, matchId)).toThrow(
      /Stored solo encounter and match disagree/,
    );
  }
  relink.run(matchId, firstCampaign.selection.encounterId);
  expect(loadSoloBattle(firstCampaign.access, matchId)).toEqual(active);
  expect(fullProofs).toHaveBeenCalledTimes(0);

  // Stale expectedEvents and refused commands must still throw without poisoning the cache.
  expect(() =>
    commitSoloAction(
      firstCampaign.access,
      matchId,
      active.session.events.length - 1,
      { kind: 'AdvancePhase' },
    ),
  ).toThrow(/Stale battle action/);
  expect(() =>
    commitSoloAction(
      firstCampaign.access,
      matchId,
      active.session.events.length,
      { kind: 'Concede', side: 'opponent' },
    ),
  ).toThrow(CampaignActionRefused);

  clearCounters();
  expect(loadSoloBattle(firstCampaign.access, matchId)).toEqual(active);
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(1);
});

it('evicts the least-recently-used match when the per-database bound is exceeded', async () => {
  const fixture = setupSolo('journal', 'cache-lru');
  const matches: ICampaignBattle[] = [];
  for (let i = 0; i < CACHE_LIMIT; i++) {
    const completed = await launchAndComplete(fixture, `lru-${i}`);
    matches.push(completed.battle);
  }

  // Touch matches[0] so it moves to MRU; matches[1] becomes the LRU entry.
  clearCounters();
  expect(loadSoloBattle(fixture.access, matches[0].session.id)).toEqual(
    matches[0],
  );
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(1);

  // Adding a (CACHE_LIMIT + 1)-th match must evict matches[1], not matches[0].
  const overflow = await launchAndComplete(fixture, `lru-${CACHE_LIMIT}`);
  clearCounters();

  for (const retained of [
    matches[0],
    matches[CACHE_LIMIT - 1],
    overflow.battle,
  ]) {
    expect(loadSoloBattle(fixture.access, retained.session.id)).toEqual(
      retained,
    );
  }
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);
  expect(recordReads).toHaveBeenCalledTimes(3);

  // matches[1] was evicted, so loading it must run full proof and re-cache it (evicting matches[2]).
  clearCounters();
  expect(loadSoloBattle(fixture.access, matches[1].session.id)).toEqual(
    matches[1],
  );
  expect(fullProofs).toHaveBeenCalledTimes(1);
  expect(decisions).toHaveBeenCalledTimes(matches[1].commands.length);
  expect(recordReads).toHaveBeenCalledTimes(1);

  // Immediately reloading matches[1] hits cache.
  clearCounters();
  expect(loadSoloBattle(fixture.access, matches[1].session.id)).toEqual(
    matches[1],
  );
  expect(fullProofs).toHaveBeenCalledTimes(0);
  expect(decisions).toHaveBeenCalledTimes(0);

  // matches[2] was evicted when matches[1] re-entered, so loading it runs full proof.
  clearCounters();
  expect(loadSoloBattle(fixture.access, matches[2].session.id)).toEqual(
    matches[2],
  );
  expect(fullProofs).toHaveBeenCalledTimes(1);
  expect(decisions).toHaveBeenCalledTimes(matches[2].commands.length);
});
