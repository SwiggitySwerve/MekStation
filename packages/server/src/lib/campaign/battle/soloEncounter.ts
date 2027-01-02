/**
 * Only the local source issues launch receipts and commits accepted actions.
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import {
  readSoloAuthority,
  resolveSoloSource,
  soloSelectionResult,
  soloDatabase,
  type ISoloAuthority,
} from '@/lib/campaign/authority/soloAuthority';
import { assertWorkspaceOwner } from '@/lib/campaign/authority/soloWorkspace';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import { soloEncounterLinkIssue } from '@/lib/campaign/battle/soloEncounterLink';
import { assertReviewedLaunch } from '@/lib/campaign/battle/soloReviewedLaunch';
import {
  readSoloBattle,
  insertSoloBattle,
  advanceSoloBattle,
  type ISoloBattleRecord,
} from '@/services/campaignPersistence/SoloBattleStore';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { findSoloWorkspace } from '@/services/campaignPersistence/SoloWorkspaceStore';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { buildEncounterMeta } from '@/services/encounter/encounterToGameSession';
import {
  soloEncounterSelectionSchema,
  soloLaunchSchema,
  type SoloEncounterSelection,
  type SoloLaunch,
} from '@/types/campaign/SoloEncounter';
import { GameStatus, GameSide } from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { isGeneratedBoard } from '@/utils/gameplay/battlefield/origin';
import { DEVELOPMENT_MATCH_PREFIX } from '@/utils/gameplay/battleOpening';
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import {
  reviewHouseRules,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';
import { UnusableBoardError } from '@/utils/gameplay/importedBoard';
import { layMinefields } from '@/utils/gameplay/minefields/minefieldSetting';
import { battleMissionOpening } from '@/utils/gameplay/objectives/battleMission';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import {
  createEncounterGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { entryAt } from '@/utils/indexed';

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
import { planSoloEncounter } from './soloEncounterPlan';

export {
  previewSoloEncounter,
  previewSoloDeployment,
  StaleBattleReviewError,
} from './soloEncounterPlan';

function recover(record: ISoloBattleRecord) {
  const battle = recoverCampaignBattle(record.save);
  const { session } = battle;
  const encounter = getEncounterRepository().getEncounterById(
    record.encounterId,
  );
  if (
    session.id !== record.matchId ||
    session.config.campaignId !== record.campaignId ||
    session.config.encounterId !== record.encounterId ||
    soloEncounterLinkIssue(
      encounter,
      record.matchId,
      session.currentState.status,
    ) !== null
  )
    throw new Error('Stored solo encounter and match disagree');
  return battle;
}

interface ISoloEncounterSnapshot {
  readonly source: ISoloAuthority;
  readonly rules: IHouseRuleReview | null;
  readonly history?: ICampaignBattle;
  /** The deployment under review, as it would launch now. */
  readonly plan?: Pick<
    ReturnType<typeof planSoloEncounter>,
    'preview' | 'encounter' | 'staging'
  >;
  /** Why there is no plan, where the encounter's stored map is the reason. */
  readonly unusableBoard?: string;
}

/**
 * Read a desk from one SQLite snapshot. Authenticate here, never
 * accept an authority record or digest from the caller. A broken deployment
 * can still be withdrawn. An invalid battle history must fail the whole read.
 */
export function readSoloEncounterSnapshot(
  access: ISoloCampaignAccess,
  key?: { launchId: string; selection: SoloEncounterSelection },
): ISoloEncounterSnapshot {
  const db = soloDatabase();
  if (!db.inTransaction)
    throw new Error('A campaign read transaction is required');
  const source = readSoloAuthority(db, access);
  const selection = soloSelectionResult(source);
  // A snapshot's future settings can be newer than this client. Never
  // substitute defaults or soften verification of the journal projection.
  if (!selection.success && source.journalState) throw selection.error;
  const rules = selection.success ? reviewHouseRules(selection.data) : null;
  if (!key) return { source, rules };
  const saved = readSoloBattle(db, access.campaignId, source.ownerId, key);
  if (saved) return { source, rules, history: recover(saved) };
  if (!selection.success) return { source, rules };
  try {
    const plan = planSoloEncounter(
      db,
      { ...source, selection: selection.data },
      soloEncounterSelectionSchema.parse(key.selection),
    );
    return { source, rules, plan };
  } catch (error) {
    return {
      source,
      rules,
      ...(error instanceof UnusableBoardError && {
        unusableBoard: error.message,
      }),
    };
  }
}

function admitLaunch(
  db: Database.Database,
  access: ISoloCampaignAccess,
  request: SoloLaunch,
  fingerprint: string,
  requireWorkspace: boolean,
) {
  const source = readSoloAuthority(db, access);
  const { campaignId, launchId, selection } = request;
  if (campaignId !== access.campaignId)
    throw new Error('Launch belongs to a different campaign');
  const workspace = findSoloWorkspace(db, campaignId);
  if (requireWorkspace || workspace)
    assertWorkspaceOwner(workspace, source.ownerId);
  const original = readSoloBattle(db, campaignId, source.ownerId, { launchId });
  if (original) {
    if (original.fingerprint !== fingerprint)
      throw new Error('Launch ID reused with different inputs');
    return { kind: 'retry', battle: recover(original) } as const;
  }
  // A receipt survives review closure. A new launch must match the open
  // review on both sides of the unlocked preparation, even for direct calls.
  if (workspace)
    assertReviewedLaunch(readSoloOperation(db, campaignId), request);
  return {
    kind: 'new',
    reviewed: !!workspace,
    ownerId: source.ownerId,
    ...planSoloEncounter(db, resolveSoloSource(source), selection, request),
  } as const;
}

/**
 * Launches without an open review. Only tests call it: the game goes through
 * `launchSoloOperation`, which requires one.
 */
export function launchSoloEncounter(
  access: ISoloCampaignAccess,
  input: unknown,
): Promise<ICampaignBattle> {
  return launch(access, input, false);
}

export function launchSoloOperation(
  access: ISoloCampaignAccess,
  input: unknown,
): Promise<ICampaignBattle> {
  return launch(access, input, true);
}

async function launch(
  access: ISoloCampaignAccess,
  input: unknown,
  requireWorkspace: boolean,
): Promise<ICampaignBattle> {
  const db = soloDatabase();
  const request = soloLaunchSchema.parse(input);
  const fingerprint = hashState(request);
  const admit = (required: boolean) =>
    admitLaunch(db, access, request, fingerprint, required);
  const first = db.transaction(admit).deferred(requireWorkspace);
  if (first.kind === 'retry') return first.battle;
  const deployment = await first.prepare();
  const opened = db
    .transaction(() => {
      const final = admit(first.reviewed);
      if (final.kind === 'retry') return final;
      if (final.ownerId !== first.ownerId)
        throw new Error('Solo owner changed during launch');
      const { config, encounter } = final;
      const grid = createEncounterGrid({
        ...boardOfBattle(config),
        terrain: encounter.mapConfig.terrain,
        mapNumber: encounter.mapConfig.mapNumber,
        board: encounter.mapConfig.board,
        mission: recordedMission(config.victoryConditions),
      });
      const battle = createCampaignBattle({
        sequencedTurns: true,
        preferOpenStarts: isGeneratedBoard(encounter.mapConfig),
        deployment,
        matchId: DEVELOPMENT_MATCH_PREFIX + randomUUID(),
        startedAt: new Date().toISOString(),
        config,
        encounterMeta: buildEncounterMeta(encounter, deployment.gameUnits),
        hexTerrain: seedHexTerrainFromGrid(grid),
        minefields: layMinefields(
          grid,
          final.config.seed,
          encounter.mapConfig.minefields,
          convoyDeployRow(
            recordedMission(config.victoryConditions),
            config.mapRadius,
          ),
        ),
        ...battleMissionOpening(
          recordedMission(config.victoryConditions),
          grid,
          deployment.gameUnits,
        ),
      });
      const { session } = battle;
      const save = saveCampaignBattle(battle);
      insertSoloBattle(db, {
        campaignId: request.campaignId,
        ownerId: final.ownerId,
        launchId: request.launchId,
        fingerprint,
        encounterId: encounter.id,
        matchId: session.id,
        save,
      });
      const link = getEncounterService().linkGameSession(
        encounter.id,
        session.id,
        session.events,
      );
      if (!link.success)
        throw new Error('Encounter link failed: ' + link.error);
      return { kind: 'created', battle } as const;
    })
    .immediate();
  return opened.battle;
}

function loadRecord(
  db: Database.Database,
  access: ISoloCampaignAccess,
  matchId: string,
) {
  const source = readSoloAuthority(db, access);
  const record = readSoloBattle(db, access.campaignId, source.ownerId, {
    matchId,
  });
  if (!record) throw new Error('Solo battle unavailable');
  return { source, record };
}

/** The digest and battle must come from the same authenticated SQLite row. */
export function readSoloBattleSnapshot(
  access: ISoloCampaignAccess,
  matchId: string,
): {
  readonly source: ISoloAuthority;
  readonly battle: ICampaignBattle;
  readonly digest: string;
} {
  const db = soloDatabase();
  if (!db.inTransaction)
    throw new Error('A campaign read transaction is required');
  const { source, record } = loadRecord(db, access, matchId);
  return { source, battle: recover(record), digest: record.save.digest };
}

export function loadSoloBattle(
  access: ISoloCampaignAccess,
  matchId: string,
): ICampaignBattle {
  const db = soloDatabase();
  return db
    .transaction(() => recover(loadRecord(db, access, matchId).record))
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
      const { record } = loadRecord(db, access, matchId);
      if (record.save.events.length !== expectedEvents)
        throw new Error('Stale battle action');
      return { record, battle: recover(record) };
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
    if (pendingInitiativeWinner(battle.session) === GameSide.Opponent)
      return stepCampaignAutomation(battle);
    const active = campaignActivation(battle.session);
    if (
      !active ||
      entryAt(battle.session.currentState.units, active).side !==
        GameSide.Opponent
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
