import type {
  ICriticalHitResolvedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { PROTO_WING_HIT_EFFECT } from '../protomech/criticalHits';
import { isProtoLocation } from '../protomech/liveProtection';

type ProtoMechEnvelope = Extract<
  NonNullable<IUnitGameState['combatState']>,
  { readonly kind: 'proto' }
>;

/**
 * Count a recorded critical on the ProtoMech's location, or a near miss on a
 * glider's wings. A destroyed piece of equipment is not a critical of its own.
 */
export function applyProtoMechCritical(
  combat: ProtoMechEnvelope,
  { componentType, effect, location }: ICriticalHitResolvedPayload,
): ProtoMechEnvelope {
  const { state } = combat;
  if (effect === PROTO_WING_HIT_EFFECT)
    return {
      kind: 'proto',
      state: { ...state, wingHits: (state.wingHits ?? 0) + 1 },
    };
  if (componentType === 'equipment' || !isProtoLocation(location))
    return combat;
  return {
    kind: 'proto',
    state: {
      ...state,
      critsHit: {
        ...state.critsHit,
        [location]: (state.critsHit?.[location] ?? 0) + 1,
      },
    },
  };
}
