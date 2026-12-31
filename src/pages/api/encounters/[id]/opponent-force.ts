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
import { provisionalAttempt } from '@/api-routes/provisionalAttempt';
import { replaceGeneratedOpponent } from '@/services/encounter/generatedOpponent';

interface IGeneratedOpponentBody {
  readonly generated?: Pick<IUpdateEncounterInput, 'mapConfig'> & {
    readonly attemptId?: unknown;
  };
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
    return generated
      ? replaceGeneratedOpponent(
          service,
          id,
          forceId,
          generated.mapConfig,
          provisionalAttempt(generated.attemptId),
        )
      : service.setOpponentForce(id, forceId);
  },
  clear: (service, id) => service.clearOpponentForce(id),
});
