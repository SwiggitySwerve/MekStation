/**
 * Encounters API - Opponent Force
 *
 * PUT /api/encounters/[id]/opponent-force - Set opponent force. With
 *   `generated`, the force is Generate Scenario's new opponent, comes with its
 *   map, and the one it replaces may be deleted.
 * DELETE /api/encounters/[id]/opponent-force - Clear opponent force
 */

import type { IUpdateEncounterInput } from '@/types/encounter';

import { encounterForceRoute } from '@/api-routes/encounterForceRoute';
import { replaceGeneratedOpponent } from '@/services/encounter/generatedOpponent';
import { logger } from '@/utils/logger';

interface IGeneratedOpponentBody {
  readonly generated?: Pick<IUpdateEncounterInput, 'mapConfig'>;
}

export default encounterForceRoute({
  side: 'opponent',
  bodyError: (body) => {
    const { generated } = body as { readonly generated?: unknown };
    return generated === undefined ||
      (generated && typeof generated === 'object')
      ? undefined
      : 'Invalid generated opponent.';
  },
  set: (service, id, forceId, body) => {
    const { generated } = body as IGeneratedOpponentBody;
    if (!generated) return service.setOpponentForce(id, forceId);
    const replaced = service.getEncounter(id)?.opponentForce?.forceId;
    const { mapConfig } = generated;
    const result = service.setOpponentForce(id, forceId, { mapConfig });
    if (result.success) {
      // The new opponent is saved; a failed clean-up only leaves the old one.
      try {
        replaceGeneratedOpponent(id, forceId, replaced);
      } catch (error) {
        logger.error('Could not clear the replaced opponent:', error);
      }
    }
    return result;
  },
  clear: (service, id) => service.clearOpponentForce(id),
});
