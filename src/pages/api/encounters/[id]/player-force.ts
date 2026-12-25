/**
 * Encounters API - Player Force
 *
 * PUT /api/encounters/[id]/player-force - Set player force
 * DELETE /api/encounters/[id]/player-force - Clear player force
 */

import { encounterForceRoute } from '@/api-routes/encounterForceRoute';

export default encounterForceRoute({
  side: 'player',
  set: (service, id, forceId) => service.setPlayerForce(id, forceId),
  clear: (service, id) =>
    service.updateEncounter(id, { playerForceId: undefined }),
});
