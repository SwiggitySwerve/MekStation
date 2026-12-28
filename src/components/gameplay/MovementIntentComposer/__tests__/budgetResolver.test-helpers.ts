import type React from 'react';

import type { BattleSurface } from '../../compactBattle/BattleSurface';
import type { IBudgetCheckForecast } from '../movementConsequences';

/** One skid check, as the resolver receives it. */
export const skid: IBudgetCheckForecast = {
  reason: 'Running on pavement while turning',
  reasonCode: 'skid',
  hex: { q: 3, r: -1 },
  step: 4,
  targetNumber: 7,
  additionalModifier: 1,
};

/** An orders panel whose commit bar is `commit`; nothing else is wired. */
export function surfaceWith(
  commit: HTMLElement | null,
  desktop = false,
): React.ContextType<typeof BattleSurface> {
  return {
    desktop,
    panel: 'orders',
    hud: null,
    map: null,
    facing: null,
    menu: null,
    commit,
    inspect: () => {},
    activeId: null,
    focusedId: null,
    movementActor: null,
    canFocus: () => false,
    focusUnit: () => {},
  };
}
