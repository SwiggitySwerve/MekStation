import React from 'react';

import { BattleOutlet, useBattleSurface } from './BattleSurface';

/**
 * What stands beside the unit: its orders, the effects of its move and the
 * words for the marks on the map. A phone has no room for them, as the map must
 * stay clear there, so they fold into the equipment menu. A change of place
 * draws them anew, which closes a question that was open.
 */
export function BesideUnit({
  children,
}: {
  readonly children: React.ReactNode;
}): React.ReactElement {
  return useBattleSurface()?.phone ? (
    <BattleOutlet into="equipment">{children}</BattleOutlet>
  ) : (
    <>{children}</>
  );
}
