/**
 * Everything the servers load from the multiplayer TypeScript, as one module
 * graph. The membership and force-claim ports and the SQLite service must
 * share it with the registry, so they come from one entry. Hydration prebuilds
 * this file into the standalone image (packages/server/src/lib/server/serverRuntimeBundles.js);
 * `npm run dev` loads it through tsx.
 */
export {
  bootstrapMultiplayerServer,
  finishPutOffBattles,
  recoverPutOffBattle,
} from '@/lib/multiplayer/server/MatchHostRegistry';
export { bindMultiplayerSocketConnection } from '@/lib/multiplayer/server/bindMultiplayerSocketConnection';
export { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
export { createCampaignSessionMembershipPort } from '@/lib/multiplayer/server/campaignSessionMembershipPort';
export { clearStaleE2EFaultSentinels } from '@/lib/multiplayer/server/DurableMatchStore';
export { getSQLiteService } from '@/services/persistence/SQLiteService';
export { attachHomeDoor } from '@/lib/server/homeDoor';
export { watchTurnedOff } from '@/lib/server/homeDoorRegistry';
export { finishHostedWork } from '@/lib/server/finishHostedWork';
