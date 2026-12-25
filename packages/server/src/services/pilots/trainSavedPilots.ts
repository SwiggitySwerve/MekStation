/**
 * Takes the experience of the training a campaign save pays for. Runs inside
 * the transaction that stores the campaign, on the same database, so either
 * both are written or neither. The money was judged before
 * (`savedMoneyRefusal`).
 */
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import { pilotHeldBySoloWorkspace } from '@/api-routes/legacySoloWorkspaceGuard';
import { savedTrainings } from '@/lib/campaign/finances/savedMoneyRefusal';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import { getPilotService } from './PilotService';

/** Thrown to undo the save; its message is for the player. */
export class SavedTrainingError extends Error {}

export function trainSavedPilots(
  stored: SerializedCampaignBody,
  incoming: SerializedCampaignBody,
  hosted: boolean,
): void {
  const service = getPilotService();
  for (const { pilotId, skill, rating } of savedTrainings(
    stored,
    incoming,
    hosted,
  )) {
    const pilot = service.getPilot(pilotId);
    if (
      !pilot ||
      pilotHeldBySoloWorkspace(getSQLiteService().getDatabase(), pilotId)
    )
      throw new SavedTrainingError('This pilot cannot be trained here.');
    if (pilot.skills[skill] !== rating + 1)
      throw new SavedTrainingError(
        `${pilot.name}'s skill has changed. Reload the page and look again.`,
      );
    const terms = {
      traits: stored.rosterProjection?.pilots.find(
        (one) => one.pilotId === pilotId,
      )?.traits,
      xpCostMultiplier: stored.options.xpCostMultiplier,
    };
    const result =
      skill === 'gunnery'
        ? service.improveGunnery(pilotId, terms)
        : service.improvePiloting(pilotId, terms);
    if (!result.success)
      throw new SavedTrainingError(result.error ?? 'The training failed.');
  }
}
