/**
 * Only the local source issues launch receipts and commits accepted actions.
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';

import {
  createGridFromTerrainPreset,
  seedHexTerrainFromGrid,
} from '@/engine/GameEngine.helpers';
import {
  readSoloAuthority,
  readSoloSource,
  resolveSoloSource,
  sameSoloHead,
  soloDatabase,
  type ISoloSource,
} from '@/lib/campaign/authority/soloAuthority';
import { deriveBattleSeed } from '@/lib/campaign/fastForward/deriveBattleSeed';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { readStrictCampaignLaunchPrecedence } from '@/lib/multiplayer/server/campaignProgressionReaders.durable';
import {
  readSoloBattle,
  insertSoloBattle,
  advanceSoloBattle,
  type ISoloBattleRecord,
} from '@/services/campaignPersistence/SoloBattleStore';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import {
  buildEncounterMeta,
  buildGameConfigFromEncounter,
} from '@/services/encounter/encounterToGameSession';
import { isContract } from '@/types/campaign/Mission';
import {
  soloBattleSettingsSchema,
  soloEncounterSelectionSchema,
  soloLaunchSchema,
  type SoloEncounterSelection,
  type SoloLaunch,
} from '@/types/campaign/SoloEncounter';
import { EncounterStatus, validateEncounter } from '@/types/encounter';
import { GameStatus, GameSide } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { DEVELOPMENT_MATCH_PREFIX } from '@/utils/gameplay/battleOpening';
import {
  reviewHouseRules,
  validateBattleFlags,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';

import { campaignActivation } from './campaignAction';
import {
  playCampaignBattle,
  stepCampaignAutomation,
} from './campaignAutomation';
import {
  createCampaignBattle,
  recoverCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattle,
} from './campaignBattle';
import { readCampaignBattleRecord } from './campaignBattleRecord';
import { readSoloDeployment } from './soloDeployment';
import { readSoloMission, assertSoloDeploymentAvailable } from './soloScenario';

export class StaleBattleReviewError extends Error {
  constructor(
    readonly rules: IHouseRuleReview,
    readonly head: SoloHead,
  ) {
    super('Battle rules changed. Review the new settings.');
  }
}

function planEncounter(
  db: Database.Database,
  source: ISoloSource,
  selection: SoloEncounterSelection,
  submitted?: SoloLaunch,
) {
  const { record, head } = source;
  const { campaignId, body } = record;
  const { missionId, scenarioId, encounterId, forceId } = selection;
  const rules = reviewHouseRules(source.selection);
  if (submitted) {
    if (rules.digest !== submitted.rulesDigest)
      throw new StaleBattleReviewError(rules, head);
    if (!sameSoloHead(head, submitted.expected))
      throw new Error('Campaign changed. Refresh readiness.');
  }
  const gate = readStrictCampaignLaunchPrecedence(db, campaignId);
  if (gate.kind !== 'clear')
    throw new Error(
      'Campaign progression is blocked: ' +
        (gate.kind === 'blocked' ? gate.reason : gate.kind),
    );
  const mission = readSoloMission(db, record, selection);
  const encounter = getEncounterService().getEncounter(encounterId);
  if (
    !encounter ||
    encounter.status !== EncounterStatus.Ready ||
    encounter.gameSessionId
  )
    throw new Error('Encounter is unavailable or already linked');
  soloBattleSettingsSchema.parse({
    rngSeed: body.rngSeed,
    mapConfig: encounter.mapConfig,
    victoryConditions: encounter.victoryConditions,
  });
  const validation = validateEncounter(encounter);
  if (!validation.valid) throw new Error(validation.errors.join(', '));
  validateBattleFlags(encounter.optionalRules);
  const seed = deriveBattleSeed(resolveCampaignSeed(body), scenarioId);
  const scenarioDigest = hashState({
    campaignId,
    mission,
    scenarioId,
    seed,
    encounter,
  });
  if (submitted && submitted.scenarioDigest !== scenarioDigest)
    throw new Error('Scenario changed. Review the encounter.');
  const { rosterDigest, prepare, rosterIds, pilotIds } = readSoloDeployment(
    source,
    encounter,
    forceId,
  );
  if (submitted && submitted.rosterDigest !== rosterDigest)
    throw new Error('Roster changed. Review the deployment.');
  assertSoloDeploymentAvailable(
    db,
    campaignId,
    scenarioId,
    rosterIds,
    pilotIds,
  );
  const preview = {
    rules,
    optionalRules: encounter.optionalRules,
    request: {
      campaignId,
      selection,
      expected: head,
      rulesDigest: rules.digest,
      scenarioDigest,
      rosterDigest,
    },
  };
  const config = {
    ...buildGameConfigFromEncounter(encounter, {
      campaignId,
      scenarioId,
      contractId: isContract(mission) ? missionId : null,
    }),
    seed,
    houseRules: rules.recorded,
  };
  return { preview, prepare, config, encounter };
}

export interface ISoloEncounterPreview {
  readonly rules: IHouseRuleReview;
  readonly optionalRules: readonly string[];
  readonly request: Omit<SoloLaunch, 'launchId'>;
}

export function previewSoloEncounter(
  access: ISoloCampaignAccess,
  input: unknown,
): ISoloEncounterPreview {
  const db = soloDatabase();
  return db
    .transaction(
      () =>
        planEncounter(
          db,
          readSoloSource(db, access),
          soloEncounterSelectionSchema.parse(input),
        ).preview,
    )
    .deferred();
}

// Remember one accepted digest per open database. Never cache access,
// session objects, or a checksum supplied by a caller. Both paths verify
// the stored bytes and reconstruct the dice cursor from the event log.
const verifiedHistory = new WeakMap<Database.Database, string>();

function recover(db: Database.Database, record: ISoloBattleRecord) {
  const battle =
    verifiedHistory.get(db) === record.save.digest
      ? readCampaignBattleRecord(record.save)
      : recoverCampaignBattle(record.save);
  const { session } = battle;
  const encounter = getEncounterRepository().getEncounterById(
    record.encounterId,
  );
  const expected =
    session.currentState.status === GameStatus.Completed
      ? EncounterStatus.Completed
      : EncounterStatus.Launched;
  // Completed encounter rows can be removed independently of their history.
  const linked = encounter
    ? encounter.gameSessionId === record.matchId &&
      encounter.status === expected
    : expected === EncounterStatus.Completed;
  if (
    session.id !== record.matchId ||
    session.config.campaignId !== record.campaignId ||
    session.config.encounterId !== record.encounterId ||
    !linked
  )
    throw new Error('Stored solo encounter and match disagree');
  verifiedHistory.set(db, record.save.digest);
  return battle;
}

function admitLaunch(
  db: Database.Database,
  access: ISoloCampaignAccess,
  request: SoloLaunch,
  fingerprint: string,
) {
  const source = readSoloAuthority(db, access);
  const { campaignId, launchId, selection } = request;
  if (campaignId !== access.campaignId)
    throw new Error('Launch belongs to a different campaign');
  const original = readSoloBattle(db, campaignId, source.ownerId, { launchId });
  if (original) {
    if (original.fingerprint !== fingerprint)
      throw new Error('Launch ID reused with different inputs');
    return { kind: 'retry', battle: recover(db, original) } as const;
  }
  return {
    kind: 'new',
    ownerId: source.ownerId,
    ...planEncounter(db, resolveSoloSource(source), selection, request),
  } as const;
}

export async function launchSoloEncounter(
  access: ISoloCampaignAccess,
  input: unknown,
): Promise<ICampaignBattle> {
  const db = soloDatabase();
  const request = soloLaunchSchema.parse(input);
  const fingerprint = hashState(request);
  const admit = () => admitLaunch(db, access, request, fingerprint);
  const first = db.transaction(admit).deferred();
  if (first.kind === 'retry') return first.battle;
  const deployment = await first.prepare();
  return db
    .transaction(() => {
      const final = admit();
      if (final.kind === 'retry') return final.battle;
      if (final.ownerId !== first.ownerId)
        throw new Error('Solo owner changed during launch');
      const { config, encounter } = final;
      const grid = createGridFromTerrainPreset(
        config.mapRadius,
        encounter.mapConfig.terrain,
      );
      const battle = createCampaignBattle({
        deployment,
        matchId: DEVELOPMENT_MATCH_PREFIX + randomUUID(),
        startedAt: new Date().toISOString(),
        config,
        encounterMeta: buildEncounterMeta(encounter),
        hexTerrain: seedHexTerrainFromGrid(grid),
      });
      const { session } = battle;
      insertSoloBattle(db, {
        campaignId: request.campaignId,
        ownerId: final.ownerId,
        launchId: request.launchId,
        fingerprint,
        encounterId: encounter.id,
        matchId: session.id,
        save: saveCampaignBattle(battle),
      });
      const link = getEncounterService().linkGameSession(
        encounter.id,
        session.id,
        session.events,
      );
      if (!link.success)
        throw new Error('Encounter link failed: ' + link.error);
      return battle;
    })
    .immediate();
}

function loadRecord(
  db: Database.Database,
  access: ISoloCampaignAccess,
  matchId: string,
) {
  const { ownerId } = readSoloAuthority(db, access);
  const record = readSoloBattle(db, access.campaignId, ownerId, { matchId });
  if (!record) throw new Error('Solo battle unavailable');
  return record;
}

export function loadSoloBattle(
  access: ISoloCampaignAccess,
  matchId: string,
): ICampaignBattle {
  const db = soloDatabase();
  return db
    .transaction(() => recover(db, loadRecord(db, access, matchId)))
    .deferred();
}

/** Combat may run for many turns. Recheck access and compare the previous
 * digest in the write transaction without holding a write lock during AI. */
function play(
  access: ISoloCampaignAccess,
  matchId: string,
  expectedEvents: number,
  decide: (battle: ICampaignBattle) => ICampaignBattle,
) {
  const db = soloDatabase();
  const { record, battle } = db
    .transaction(() => {
      const record = loadRecord(db, access, matchId);
      if (record.save.events.length !== expectedEvents)
        throw new Error('Stale battle action');
      return { record, battle: recover(db, record) };
    })
    .deferred();
  if (battle.session.currentState.status !== GameStatus.Active)
    throw new Error('Battle is not active');
  const next = decide(battle);
  const save = saveCampaignBattle(next);
  db.transaction(() => {
    const source = readSoloAuthority(db, access);
    if (source.ownerId !== record.ownerId)
      throw new Error('Solo owner changed during play');
    advanceSoloBattle(db, record, save);
    if (next.session.currentState.status === GameStatus.Completed) {
      const result = getEncounterService().completeEncounter(
        record.encounterId,
        matchId,
        save.events,
      );
      if (!result.success)
        throw new Error('Encounter completion failed: ' + result.error);
    }
  }).immediate();
  verifiedHistory.set(db, save.digest);
  return next;
}

export function commitSoloAction(
  access: ISoloCampaignAccess,
  matchId: string,
  expectedEvents: number,
  action: unknown,
): ICampaignBattle {
  return play(access, matchId, expectedEvents, (battle) =>
    resolveCampaignAction(battle, action, GameSide.Player),
  );
}

export function stepSoloOpponent(
  access: ISoloCampaignAccess,
  matchId: string,
  expectedEvents: number,
): ICampaignBattle {
  return play(access, matchId, expectedEvents, (battle) => {
    const active = campaignActivation(battle.session);
    if (
      !active ||
      battle.session.currentState.units[active].side !== GameSide.Opponent
    )
      throw new Error('No opponent activation');
    return stepCampaignAutomation(battle);
  });
}

export function simulateSoloBattle(
  access: ISoloCampaignAccess,
  matchId: string,
  expectedEvents: number,
): ICampaignBattle {
  return play(access, matchId, expectedEvents, playCampaignBattle);
}
