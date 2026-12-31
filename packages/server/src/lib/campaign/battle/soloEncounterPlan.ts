/**
 * Read-only encounter planning for review and both launch checks.
 * Persisting a match always requires a new authenticated launch transaction.
 */
import type Database from 'better-sqlite3';

import type {
  ISoloCampaignAccess,
  SoloHead,
} from '@/types/campaign/SoloCampaign';
import type { IGameConfig } from '@/types/gameplay';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
  type ISoloSource,
} from '@/lib/campaign/authority/soloAuthority';
import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { deriveBattleSeed } from '@/lib/campaign/fastForward/deriveBattleSeed';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { readStrictCampaignLaunchPrecedence } from '@/lib/multiplayer/server/campaignProgressionReaders.durable';
import { getEncounterService } from '@/services/encounter/EncounterService';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import {
  soloBattleSettingsSchema,
  soloEncounterSelectionSchema,
  type SoloEncounterSelection,
  type SoloLaunch,
} from '@/types/campaign/SoloEncounter';
import {
  EncounterStatus,
  validateEncounter,
  type IEncounter,
} from '@/types/encounter';
import { hashState } from '@/utils/events/hashUtils';
import {
  reviewHouseRules,
  validateBattleFlags,
  type IHouseRuleReview,
} from '@/utils/gameplay/houseRules';
import { assertUsableBoard } from '@/utils/gameplay/importedBoard';

import { readSoloDeployment } from './soloDeployment';
import { readSoloMission, assertSoloDeploymentAvailable } from './soloScenario';

interface ISoloEncounterPlan extends Pick<
  ReturnType<typeof readSoloDeployment>,
  'staging' | 'prepare'
> {
  readonly preview: ISoloEncounterPreview;
  readonly config: IGameConfig & { readonly seed: number };
  readonly encounter: IEncounter;
}

export class StaleBattleReviewError extends Error {
  constructor(
    readonly rules: IHouseRuleReview,
    readonly head: SoloHead,
  ) {
    super('Battle rules changed. Review the new settings.');
  }
}

export function planSoloEncounter(
  db: Database.Database,
  source: ISoloSource,
  selection: SoloEncounterSelection,
  submitted?: SoloLaunch,
): ISoloEncounterPlan {
  const { record, head } = source;
  const { campaignId, body } = record;
  const { scenarioId, encounterId, forceId } = selection;
  const rules = reviewHouseRules(source.selection);
  if (submitted) {
    if (rules.digest !== submitted.rulesDigest)
      throw new StaleBattleReviewError(rules, head);
    assertSoloOperationHead(head, submitted.expected);
  }
  const gate = readStrictCampaignLaunchPrecedence(db, campaignId);
  if (gate.kind !== 'clear')
    throw new Error(
      'Campaign progression is blocked: ' +
        (gate.kind === 'blocked' ? gate.reason : gate.kind),
    );
  const { mission, contractId } = readSoloMission(db, record, selection);
  const resolved = getEncounterService().getEncounterWithForces(encounterId);
  const encounter = resolved?.encounter;
  if (
    !encounter ||
    encounter.status !== EncounterStatus.Ready ||
    encounter.gameSessionId
  )
    throw new Error('Encounter is unavailable or already linked');
  assertUsableBoard(encounter.mapConfig);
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
    throw new SoloOperationConflict('scenario');
  const { rosterDigest, prepare, rosterIds, pilotIds, staging } =
    readSoloDeployment(source, resolved, forceId, selection.rosterUnitIds);
  if (submitted && submitted.rosterDigest !== rosterDigest)
    throw new SoloOperationConflict('roster');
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
      contractId,
    }),
    seed,
    houseRules: rules.recorded,
  };
  return { preview, prepare, config, encounter, staging };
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
  return previewSoloDeployment(access, input).preview;
}

/** Capture the staged ids from the same force rows used in the review. */
export function previewSoloDeployment(
  access: ISoloCampaignAccess,
  input: unknown,
): Pick<ISoloEncounterPlan, 'preview' | 'staging'> {
  const db = soloDatabase();
  return db
    .transaction(() => {
      const { preview, staging } = planSoloEncounter(
        db,
        readSoloSource(db, access),
        soloEncounterSelectionSchema.parse(input),
      );
      return { preview, staging };
    })
    .deferred();
}
