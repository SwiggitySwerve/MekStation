import type { IGameplayLayoutViewProps } from './GameplayLayout.render';

/**
 * In the battle layout the game master's tools take the place of the unit's own
 * orders: a tap picks the unit to correct and plots nothing.
 */
export function withoutUnitOrders(
  view: IGameplayLayoutViewProps,
): IGameplayLayoutViewProps {
  return {
    ...view,
    planningPanel: undefined,
    intentComposer: undefined,
    composerDockContext: undefined,
    attackComposerContext: undefined,
    mpLegend: undefined,
    onMovementModeSelect: undefined,
  };
}
