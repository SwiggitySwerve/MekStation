import type { IGameUnit } from '@/types/gameplay';
import type { ILastKnownInspectorView } from '@/types/gameplay/TacticalInspectorInterfaces';
import type { OpponentIntelTier } from '@/types/gameplay/TacticalShellInterfaces';
import type { IFoggedContact } from '@/utils/gameplay/viewerTokenVisibility';

import { assertNoLeakedSecrets } from '@/lib/battle-session/intelGuardrails';

/** The ghost of an opponent fog hides from the viewer right now. */
export type InspectorFogContact = IFoggedContact;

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
    ...fogContact,
  };
  assertNoLeakedSecrets(view, tier);
  return view;
}
