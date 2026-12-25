/**
 * A deployment stays under review until its launch, cancellation or
 * settlement. Its encounter and forces can be edited meanwhile, on their own
 * pages. The desk then shows the battle as it is now, and a launch names the
 * exact battle its review showed (`planSoloEncounter` compares the digests).
 */
import type { SavedSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import type { SoloLaunch } from '@/types/campaign/SoloEncounter';
import type { ISoloEditedBattle } from '@/types/campaign/SoloOperations';
import type { IEncounter } from '@/types/encounter';

import { hashState } from '@/utils/events/hashUtils';

/** The battle's settings, if anything about it is not as the review staged it. */
export function editedBattle(
  stage: SavedSoloOperation,
  request: Omit<SoloLaunch, 'launchId'>,
  { mapConfig: { board, ...mapConfig }, victoryConditions }: IEncounter,
): ISoloEditedBattle | undefined {
  return stage.rosterDigest === request.rosterDigest &&
    stage.scenarioDigest === request.scenarioDigest
    ? undefined
    : {
        mapConfig,
        victoryConditions,
        ...(board && { mapName: board.name }),
      };
}

/** Refuses a launch of anything but the deployment under review. */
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
}
