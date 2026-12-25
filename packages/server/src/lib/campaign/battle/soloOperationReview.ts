/**
 * The review keeps the original, generated force identities. A launch
 * rechecks that the live campaign and encounter still match that review.
 */
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';
import type { SoloLaunch } from '@/types/campaign/SoloEncounter';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { SoloDeploymentCapacityError } from '@/lib/campaign/battle/soloDeploymentCapacity';
import { matchReviewedLaunch } from '@/lib/campaign/battle/soloReviewedLaunch';
import { acceptContract } from '@/lib/campaign/contractMarket';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { readSoloBattle } from '@/services/campaignPersistence/SoloBattleStore';
import {
  readSoloOperation,
  saveSoloOperation,
  closeSoloOperation,
  type SavedSoloOperation,
} from '@/services/campaignPersistence/SoloOperationStore';
import { getEncounterRepository } from '@/services/encounter/EncounterRepository';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import {
  soloOperationSchema,
  type SoloOperation,
} from '@/types/campaign/SoloOperations';
import { hashState } from '@/utils/events/hashUtils';

import type { ISoloSource } from '../authority/soloAuthority';

import {
  readSoloAuthority,
  readSoloSource,
  soloDatabase,
  assertSoloOperationHead,
} from '../authority/soloAuthority';
import { saveSoloProgress } from '../authority/soloProgress';
import { assertSoloWorkspace } from '../authority/soloWorkspace';
import { materializeSoloDeployment } from './materializeSoloDeployment';
import { previewSoloEncounter, previewSoloDeployment } from './soloEncounter';
export { matchReviewedLaunch } from '@/lib/campaign/battle/soloReviewedLaunch';
export { launchSoloOperation } from './soloEncounter';
import { soloContracts } from '@/lib/campaign/battle/soloOffers';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';

import { withdrawSoloStaging } from './soloOperationWithdrawal';

/** The desk's offers, with each person's pay read from the pilot vault. */
export const vaultSoloContracts = (
  body: Parameters<typeof soloContracts>[0],
): ReturnType<typeof soloContracts> =>
  soloContracts(body, buildPilotLookup(getPilotRepository().list()));

function acceptSoloOffer(
  access: ISoloCampaignAccess,
  source: ISoloSource,
  settings: SoloOperation,
): string {
  const { body } = source.record;
  const roster = body.rosterProjection;
  if (!roster || roster.activeMissionId)
    throw new Error('Another mission is pending');
  const offer = vaultSoloContracts(body).find(
    (item) => item.id === settings.offerId,
  );
  if (!offer) throw new SoloOperationConflict('expired');
  const scenarioId = 'scenario-' + offer.id;
  const campaign = acceptContract(deserializeCampaignBody(body), {
    ...offer,
    scenarioIds: [scenarioId],
  });
  const updatedAt = new Date().toISOString();
  saveSoloProgress(soloDatabase(), access, source, {
    ...body,
    ...serializeCampaign(campaign),
    updatedAt,
    rosterProjection: {
      ...roster,
      activeMissionId: offer.id,
      missions: [
        ...roster.missions,
        {
          id: offer.id,
          campaignId: body.id,
          missionNumber: roster.missionCount + 1,
          name: offer.name,
          result: 'pending',
          deployedUnitIds: settings.rosterUnitIds,
        },
      ],
    },
  });
  return scenarioId;
}

function reviewedLaunch(
  access: ISoloCampaignAccess,
  stage: SavedSoloOperation,
): SoloLaunch {
  const { request } = previewSoloEncounter(access, stage.selection);
  return matchReviewedLaunch(stage, request);
}

export function prepareSoloOperation(
  access: ISoloCampaignAccess,
  input: unknown,
): SoloLaunch {
  const settings = soloOperationSchema.parse(input);
  const db = soloDatabase();
  const { campaignId } = access;
  // Lazy repository initialization must survive a rollback of the first
  // review. These repositories remember that they installed their tables.
  assertSoloWorkspace(access);
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  return db
    .transaction(() => {
      assertSoloWorkspace(access);
      const prior = readSoloOperation(db, campaignId);
      if (prior) {
        if (prior.settings.commandId !== settings.commandId)
          throw new SoloOperationConflict('pending');
        if (hashState(prior.settings) !== hashState(settings))
          throw new Error('Review ID reused with different inputs');
        return reviewedLaunch(access, prior);
      }
      const source = readSoloSource(db, access);
      assertSoloOperationHead(source.head, settings.expected);
      SoloDeploymentCapacityError.check(
        settings.rosterUnitIds.length,
        settings.radius,
      );
      const scenarioId = acceptSoloOffer(access, source, settings);
      const selection = materializeSoloDeployment(access, {
        ...settings,
        missionId: settings.offerId,
        scenarioId,
      });
      const {
        preview: { request },
        staging,
      } = previewSoloDeployment(access, selection);
      saveSoloOperation(db, campaignId, {
        settings,
        selection,
        ...staging,
        rosterDigest: request.rosterDigest,
        scenarioDigest: request.scenarioDigest,
      });
      return { ...request, launchId: settings.commandId };
    })
    .immediate();
}

export function cancelSoloOperation(
  access: ISoloCampaignAccess,
  launchId: string,
): void {
  const db = soloDatabase();
  const { campaignId } = access;
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloAuthority(db, access);
    const stage = readSoloOperation(db, campaignId);
    const { body } = source.record;
    const roster = body.rosterProjection;
    if (
      !stage ||
      stage.settings.commandId !== launchId ||
      !roster ||
      roster.activeMissionId !== stage.selection.missionId ||
      readSoloBattle(db, campaignId, source.ownerId, { launchId })
    )
      throw new SoloOperationConflict('launched');
    const { missionId } = stage.selection;
    // Staging that another vault consumer adopted or edited stays in place.
    // Closing the review below detaches it from this campaign either way.
    withdrawSoloStaging(db, campaignId, stage);
    saveSoloProgress(db, access, source, {
      ...body,
      updatedAt: new Date().toISOString(),
      missions: body.missions.filter(([id]) => id !== missionId),
      rosterProjection: {
        ...roster,
        activeMissionId: null,
        missions: roster.missions.filter((row) => row.id !== missionId),
      },
    });
    closeSoloOperation(db, campaignId, launchId);
  }).immediate();
}
