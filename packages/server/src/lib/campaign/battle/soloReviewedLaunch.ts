/**
 * The desk can refresh the rules and head of a review. Its deployment,
 * scenario and launch identity stay fixed until cancellation or settlement.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import type { SavedSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import type { SoloLaunch } from '@/types/campaign/SoloEncounter';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import { hashState } from '@/utils/events/hashUtils';

export function matchReviewedLaunch(
  stage: SavedSoloOperation,
  request: Omit<SoloLaunch, 'launchId'>,
): SoloLaunch {
  if (
    stage.rosterDigest !== request.rosterDigest ||
    stage.scenarioDigest !== request.scenarioDigest
  )
    throw new SoloOperationConflict('deployment');
  return { ...request, launchId: stage.settings.commandId };
}

export function assertReviewedLaunch(
  stage: SavedSoloOperation | undefined,
  request: SoloLaunch,
): void {
  if (
    !stage ||
    stage.settings.commandId !== request.launchId ||
    hashState(stage.selection) !== hashState(request.selection)
  )
    throw new Error('Launch does not match the reviewed operation');
  matchReviewedLaunch(stage, request);
}
