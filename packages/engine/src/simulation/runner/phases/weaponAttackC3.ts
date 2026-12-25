export { hasPlaytest3C3SpotterLineOfSightRule } from '@/utils/gameplay/c3Network/spotterRule';

export { isFlightPathAffectedByINarcECM } from '@/utils/gameplay/missileGuidance';

// Preserve the runner API while all live callers use the same C3 network.
export {
  canUnitParticipateInC3,
  pruneInactiveC3Networks,
  hydrateC3NetworkStateFromGameState as hydrateC3StateForAttack,
} from '@/utils/gameplay/c3Network/stateHydration';
export {
  normalizeC3CriticalText,
  criticalLocationFromC3SourceLocation,
  criticalSlotTextMatchesC3Role,
  isC3EquipmentDestroyedByCriticalManifest,
  hasUsableC3EquipmentForRole,
} from '@/utils/gameplay/c3Network/equipment';
