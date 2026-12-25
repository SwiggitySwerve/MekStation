/**
 * Encounters API - Opponent Force
 *
 * PUT /api/encounters/[id]/opponent-force - Set opponent force. With
 *   `generated`, the force is Generate Scenario's new opponent and the one it
 *   replaces may be deleted.
 * DELETE /api/encounters/[id]/opponent-force - Clear opponent force
 */

import { encounterForceRoute } from '@/api-routes/encounterForceRoute';
import { replaceGeneratedOpponent } from '@/services/encounter/generatedOpponent';
import { logger } from '@/utils/logger';

interface IGeneratedOpponentBody {
  readonly generated?: { readonly replacesForceId?: unknown } | null;
}

/** Refuses a `generated` that is not an object, or names no force id. */
function generatedError(body: unknown): string | undefined {
  const { generated } = body as IGeneratedOpponentBody;
  if (generated === undefined) return undefined;
  const replaces = generated?.replacesForceId;
  return typeof generated !== 'object' ||
    generated === null ||
    (replaces !== undefined && typeof replaces !== 'string')
    ? 'Invalid generated opponent.'
    : undefined;
}

export default encounterForceRoute({
  side: 'opponent',
  bodyError: generatedError,
  set: (service, id, forceId, body) => {
    const result = service.setOpponentForce(id, forceId);
    const { generated } = body as IGeneratedOpponentBody;
    if (result.success && generated) {
      const replaces = generated.replacesForceId;
      // The new opponent is saved; a failed clean-up only leaves the old one.
      try {
        replaceGeneratedOpponent(
          id,
          forceId,
          typeof replaces === 'string' ? replaces : undefined,
        );
      } catch (error) {
        logger.error('Could not clear the replaced opponent:', error);
      }
    }
    return result;
  },
  clear: (service, id) => service.clearOpponentForce(id),
});
