import type { IGameUnit } from '@/types/gameplay';
import type { ILastKnownInspectorView } from '@/types/gameplay/TacticalInspectorInterfaces';
import type { OpponentIntelTier } from '@/types/gameplay/TacticalShellInterfaces';

import { assertNoLeakedSecrets } from '@/lib/battle-session/intelGuardrails';

/** The ghost of an opponent fog hides from the viewer right now. */
export type InspectorFogContact = Pick<ILastKnownInspectorView, 'lastKnown'>;

/**
 * The inspector view of an opponent fog hides: no live state, only the
 * identity the intel tier allows and the ghost the map draws.
 */
export function buildLastKnownProjection(
  gameUnit: IGameUnit,
  tier: OpponentIntelTier,
  fogContact: InspectorFogContact,
): ILastKnownInspectorView {
  const view: ILastKnownInspectorView = {
    kind: 'lastKnown',
    unitId: gameUnit.id,
    name: tier === 'silhouette' ? null : gameUnit.name,
    chassis: tier === 'exact' || tier === 'gm' ? gameUnit.unitRef : null,
    lastKnown: fogContact.lastKnown,
  };
  assertNoLeakedSecrets(view, tier);
  return view;
}
