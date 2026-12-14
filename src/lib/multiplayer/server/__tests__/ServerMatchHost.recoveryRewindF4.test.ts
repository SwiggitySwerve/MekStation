/**
 * Focused regression suite for F4 (Phase 2 authoritative multiplayer recovery & rewind):
 * 1. Digest-divergence rebuild preserves host `d6Roller` / RollCapture and pre-divergence config.
 * 2. Live GM rewind rebuild preserves exact pre-rewind `config` (including absent `seed`),
 *    deterministic RNG from `journalRandomSeed`, and matches post-restart recovery config.
 * 3. `ServerMatchHost.recover` aligns `journalRandomSeed` with finite `config.seed` when
 *    present without synthesizing `config.seed` when absent.
 * 4. `rebuildSessionFromEvents` accepts optional `meta.coopMission` so co-op bound built-ins
 *    rebuild from their verified assigned copies and refuse tampered copies.
 */

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IInteractiveSessionRuntimeContext } from '@/engine/InteractiveSession.runtime';
import type {
  IGameCreatedPayload,
  IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { buildGmCombatRewindCommitDeps } from '@/pages-modules/api/rewindCommitDeps';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  getNodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import { SeededD6Roller } from '@/simulation/core';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';
import { withStateOutsideEventLog } from '@/utils/gameplay/__tests__/eventLogFault.test-helpers';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import type { IMatchMeta } from '../IMatchStore';

import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import * as matchJournalAuthority from '../matchJournalAuthority';
import {
  rebuildSessionFromEvents,
  recoverActiveMatches,
} from '../MatchRecovery';
import { foldMatchSession } from '../MatchSessionProjector';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  recoverServerInteractiveSession,
} from '../matchUnitBootstrap';
import { RollCapture, SeededDiceRoller } from '../RollCapture';
import { ServerMatchHost } from '../ServerMatchHost';

const AT = '2026-12-12T12:00:00.000Z';

interface IInspectableSession {
  readonly runtimeContext: IInteractiveSessionRuntimeContext;
}

interface IInspectableHost {
  readonly session: InteractiveSession;
  readonly journalRandomSeed: number;
}

function runtimeContextOf(
  session: InteractiveSession,
): IInteractiveSessionRuntimeContext {
  return (session as unknown as IInspectableSession).runtimeContext;
}

function internalHostOf(host: ServerMatchHost): IInspectableHost {
  return host as unknown as IInspectableHost;
}

function makeMeta(
  matchId: string,
  overrides: Partial<IMatchMeta> = {},
): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: {
      mapRadius: 4,
      turnLimit: 8,
      optionalRules: ['tacops_los1'],
      contractId: 'contract-f4',
      scenarioId: 'scenario-f4',
      encounterId: 'encounter-f4',
    },
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 4),
    ...overrides,
  };
}

describe('F4 authoritative multiplayer recovery, divergence rebuild, and rewind fidelity', () => {
  let dir: string;
  let store: DurableMatchStore;
  const hosts: ServerMatchHost[] = [];
  const realFetch = global.fetch;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mp-f4-recovery-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'journal.db') }).initialize();
    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    global.fetch = (async (input) => {
      const url = new URL(String(input), 'http://localhost');
      const body = readFileSync(
        path.join(process.cwd(), 'public', decodeURIComponent(url.pathname)),
        'utf8',
      );
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(body) as unknown,
      } as Response;
    }) as typeof fetch;
  });

  afterEach(async () => {
    await Promise.all(hosts.splice(0).map((host) => host.closeMatch()));
    matchJournalAuthority._setApplyCommittedForTests(null);
    matchJournalAuthority._setCombatJournalAuthorityModeForTests(null);
    jest.restoreAllMocks();
    global.fetch = realFetch;
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('F4.1: digest-divergence rebuild preserves host d6Roller/RollCapture and config without synthesizing seed', async () => {
    const matchId = 'f4-divergence-roller';
    const memStore = new InMemoryMatchStore({ quiet: true });
    const meta = makeMeta(matchId);
    await memStore.createMatch(meta);
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 1234,
    });
    const host = ServerMatchHost.create(matchId, memStore, {
      ...bootstrap,
      randomSeed: 4242,
      journalAuthority: true,
    });
    hosts.push(host);
    await host.whenOpeningSaved();

    matchJournalAuthority._setApplyCommittedForTests(
      (live, committed, deps) => {
        const applied = matchJournalAuthority.foldCommittedEvents(
          live,
          committed,
          deps,
        );
        return InteractiveSession.fromHydratedSession(
          withStateOutsideEventLog(applied.getSession(), (state) => ({
            ...state,
            turn: state.turn + 99,
          })),
          {
            random: new SeededRandom(deps.randomSeed),
            d6Roller: deps.d6Roller,
            playerUnits: deps.playerUnits,
            opponentUnits: deps.opponentUnits,
          },
        );
      },
    );

    const intent: IIntent = {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'host',
      intentId: 'f4-diverge-1',
      intent: { kind: 'AdvancePhase' },
    };
    await host.handleIntent(intent);
    expect(host.getLastJournalRecovery()?.kind).toBe('digest-divergence');

    const rebuilt = internalHostOf(host).session;
    const ctx = runtimeContextOf(rebuilt);
    expect(ctx.d6Roller).toBeDefined();
    expect(rebuilt.getSession().config.seed).toBeUndefined();
    expect(ctx.gameConfig.seed).toBeUndefined();
    expect(ctx.gameConfig.optionalRules).toEqual(['tacops_los1']);

    // Calling the rebuilt session's roller must route through host RollCapture.
    const captureSpy = jest.spyOn(RollCapture.prototype, 'd6');
    const rolled = ctx.d6Roller!();
    expect(captureSpy).toHaveBeenCalledTimes(1);
    expect(rolled).toBeGreaterThanOrEqual(1);
    expect(rolled).toBeLessThanOrEqual(6);
  });

  it('F4.2: live rewind rebuild preserves exact pre-rewind config (absent seed), deterministic journalRandomSeed RNG, and matches post-restart recovery', async () => {
    const matchId = 'f4-rewind-config';
    matchJournalAuthority._setCombatJournalAuthorityModeForTests('enabled');
    const meta = makeMeta(matchId);
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
      diceSeed: 777,
    });
    const initial = new InteractiveSession(
      bootstrap.mapRadius,
      bootstrap.turnLimit,
      new SeededRandom(4242),
      bootstrap.grid,
      bootstrap.playerUnits,
      bootstrap.opponentUnits,
      bootstrap.gameUnits,
      bootstrap.linkage,
      new SeededD6Roller(777).asD6Roller(),
      bootstrap.optionalRules,
    );
    for (
      let step = 0;
      step < 6 && initial.getState().phase !== GamePhase.Movement;
      step += 1
    ) {
      initial.advancePhase();
    }
    expect(initial.getState().phase).toBe(GamePhase.Movement);
    const prefix = [...initial.getSession().events];
    const targetRevision = prefix.length;
    initial.advancePhase();

    const createdPayload = prefix.find(
      (event) => event.type === GameEventType.GameCreated,
    )?.payload as IGameCreatedPayload;
    expect(createdPayload.config.seed).toBeUndefined();

    await store.createMatch(meta);
    const committedBatch = await store.appendCommandBatch(matchId, {
      commandId: 'opening-f4',
      actorId: 'host',
      expectedRevision: 0,
      events: initial.getSession().events,
    });
    expect(committedBatch.kind).toBe('committed');

    const db = getSQLiteService().getDatabase();
    const branches = new SQLiteEventHistoryBranchStore(db);
    const stream = matchStreamRef(matchId);
    const head = readEffectiveStreamHead(db, branches, stream);
    const effective = branches.readEffectiveHead(stream)!;

    const rewindResult = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta,
        priorHeadRevision: head.revision,
        nowIso: () => AT,
      }),
      {
        actorId: 'host',
        role: 'gm',
        gameId: matchId,
        ownedStateRefs: [`game:${matchId}`],
      },
      {
        matchId,
        targetRevision,
        expectedBranchId: head.branchId,
        expectedRevision: head.revision,
        expectedDigest: head.digest,
        expectedGeneration: effective.effectiveGeneration,
        actor: 'host',
        reason: 'f4 config preservation check',
      },
    );
    expect(rewindResult.kind).toBe('committed');
    if (rewindResult.kind !== 'committed') {
      throw new Error('Expected committed rewind');
    }

    const host = new ServerMatchHost(
      matchId,
      store,
      await recoverServerInteractiveSession(initial.getSession()),
      new SeededDiceRoller(new SeededRandom(777)),
      {
        recovered: true,
        randomSeed: 4242,
        diceSeed: 777,
        playerUnits: bootstrap.playerUnits,
        opponentUnits: bootstrap.opponentUnits,
        rollbackReader: { kind: 'legacy-compatible' },
      },
    );
    hosts.push(host);

    await host.rebuildFromActivatedBranch({
      branchId: rewindResult.activatedBranchId,
      effectiveRevision: targetRevision,
      effectiveGeneration: rewindResult.effectiveGeneration,
    });

    const liveSession = internalHostOf(host).session;
    const liveConfig = liveSession.getSession().config;
    const liveGameConfig = runtimeContextOf(liveSession).gameConfig;
    const foldedPrefix = foldMatchSession(matchId, prefix);

    // Pre-rewind config is preserved verbatim: absent seed stays absent.
    expect(liveConfig.seed).toBeUndefined();
    expect('seed' in liveConfig).toBe(false);
    expect(liveGameConfig.seed).toBeUndefined();
    expect('seed' in liveGameConfig).toBe(false);
    expect(liveConfig).toEqual(foldedPrefix.config);
    expect(liveConfig.optionalRules).toEqual(['tacops_los1']);
    expect(liveConfig.contractId).toBe('contract-f4');
    expect(liveConfig.scenarioId).toBe('scenario-f4');
    expect(liveConfig.encounterId).toBe('encounter-f4');

    // Deterministic RNG uses host.journalRandomSeed (4242), not default 0xc0ffee.
    const liveRandomSnapshot = (
      liveSession as unknown as { readonly random: SeededRandom }
    ).random.snapshot();
    expect(liveRandomSnapshot).toEqual(new SeededRandom(4242).snapshot());
    expect(liveRandomSnapshot).not.toEqual(
      new SeededRandom(0xc0ffee).snapshot(),
    );

    // Post-restart recovery produces the exact same config (including absent seed).
    const restarted = await recoverActiveMatches(store);
    const restartedHost = restarted.hosts.get(matchId);
    expect(restartedHost).toBeDefined();
    hosts.push(restartedHost!);
    expect(restartedHost!.getSessionForTests().config).toEqual(liveConfig);
    expect(restartedHost!.getSessionForTests().config.seed).toBeUndefined();
    expect('seed' in restartedHost!.getSessionForTests().config).toBe(false);
  });

  it('F4.2b: ServerMatchHost.recover aligns journalRandomSeed with finite config.seed without stamping absent seed', async () => {
    const seededId = 'f4-recover-seeded';
    const metaSeeded = makeMeta(seededId);
    await store.createMatch(metaSeeded);
    const bootstrap = await buildMatchHostBootstrapFromMeta(metaSeeded);
    const seededBase = new InteractiveSession(
      bootstrap.mapRadius,
      bootstrap.turnLimit,
      new SeededRandom(9876),
      bootstrap.grid,
      bootstrap.playerUnits,
      bootstrap.opponentUnits,
      bootstrap.gameUnits,
      bootstrap.linkage,
      new SeededD6Roller(9876).asD6Roller(),
      bootstrap.optionalRules,
    );
    const seededState = {
      ...seededBase.getSession(),
      config: { ...seededBase.getSession().config, seed: 9876 },
    };
    const hydratedSeeded = await recoverServerInteractiveSession(seededState);
    const recoveredSeeded = await ServerMatchHost.recover(
      seededId,
      store,
      hydratedSeeded,
    );
    hosts.push(recoveredSeeded);
    expect(recoveredSeeded.getSessionForTests().config.seed).toBe(9876);
    expect(internalHostOf(recoveredSeeded).journalRandomSeed).toBe(9876);

    const unseededId = 'f4-recover-unseeded';
    const metaUnseeded = makeMeta(unseededId);
    await store.createMatch(metaUnseeded);
    const hydratedUnseeded = await recoverServerInteractiveSession(
      seededBase.getSession(),
    );
    const recoveredUnseeded = await ServerMatchHost.recover(
      unseededId,
      store,
      hydratedUnseeded,
    );
    hosts.push(recoveredUnseeded);
    expect(recoveredUnseeded.getSessionForTests().config.seed).toBeUndefined();
    expect(internalHostOf(recoveredUnseeded).journalRandomSeed).toBe(0xc0ffee);
  });

  it('F4.3: rebuildSessionFromEvents honors meta.coopMission assignedCatalogUnits and refuses tampered copies', async () => {
    const matchId = 'f4-coop-rebuild';
    const campaignId = 'f4-coop-campaign';
    const unitId = 'player-1-atlas-as7-d';

    const db = getSQLiteService().getDatabase();
    const catalog = getNodeCanonicalUnitService();
    const atlas = catalog.getByIdSync('atlas-as7-d');
    if (!atlas) throw new Error('Atlas missing from canonical catalog');

    const assign = (data: unknown) =>
      writeCampaignUnitConstruction(db, {
        campaignId,
        unitId,
        unitRef: 'atlas-as7-d',
        unitSource: 'canonical',
        data: JSON.stringify(data),
      });
    const unit = {
      unitId,
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical' as const,
    };
    assign(atlas);
    const bound = readAssignedDesign(campaignId, unit);
    if (bound.kind !== 'bound') throw new Error('Assignment not bound');

    const coopMission: NonNullable<IMatchMeta['coopMission']> = {
      campaignId,
      sessionId: 'f4-coop-session',
      missionId: 'f4-coop-mission',
      acceptedHead: { branchId: 'main', revision: 1, effectiveGeneration: 1 },
      requestFingerprint: 'f4-coop-fp',
      assignedCatalogUnits: [
        { sessionUnitId: unitId, unit, digest: bound.digest },
      ],
    };
    const meta = makeMeta(matchId, { coopMission });
    const bootstrap = await buildMatchHostBootstrapFromMeta(meta);
    const initial = new InteractiveSession(
      bootstrap.mapRadius,
      bootstrap.turnLimit,
      new SeededRandom(42),
      bootstrap.grid,
      bootstrap.playerUnits,
      bootstrap.opponentUnits,
      bootstrap.gameUnits,
      bootstrap.linkage,
      new SeededD6Roller(42).asD6Roller(),
      bootstrap.optionalRules,
    );
    const events: readonly IGameEvent[] = JSON.parse(
      JSON.stringify(initial.getSession().events),
    );

    // Drop Atlas from the canonical catalog so only the assigned copy can satisfy rebuild.
    const originalGetById = catalog.getByIdSync;
    jest
      .spyOn(catalog, 'getByIdSync')
      .mockImplementation((id, options) =>
        id === 'atlas-as7-d' ? null : originalGetById(id, options),
      );

    // Passing meta.coopMission rebuilds from the verified assigned copy.
    const rebuilt = await rebuildSessionFromEvents(matchId, events, meta);
    expect(rebuilt.getMovementCapability(unitId)).not.toBeNull();
    expect(rebuilt.getUnitWeapons(unitId).length).toBeGreaterThan(0);
    expect(rebuilt.getSession().config.seed).toBeUndefined();
    expect(rebuilt.getSession().config.campaignId).toBe(campaignId);

    // Tampering with the assigned copy must refuse rather than silently falling back.
    for (const table of [
      'campaign_unit_construction',
      'campaign_unit_assignment',
    ]) {
      db.prepare(`DELETE FROM ${table} WHERE campaign_id = ?`).run(campaignId);
    }
    assign({ ...atlas, tonnage: 95 });

    await expect(
      rebuildSessionFromEvents(matchId, events, meta),
    ).rejects.toThrow(/missing or changed/);

    // Without meta, legacy behavior still works without requiring coopMission.
    const hydrated = hydrateGameSessionFromEvents(matchId, events);
    const withoutMeta = await rebuildSessionFromEvents(matchId, events);
    expect(withoutMeta.getSession().config).toEqual(hydrated.config);
  });
});
