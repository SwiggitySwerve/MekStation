/** The other units of a shared hex: each opens the orders menu for itself. */
import type { IGameplayLayoutViewProps } from '../GameplayLayout.render';
import type { IMapMenuRequest } from '../HexMapDisplay/useMapMenuTrigger';
import type { IMapMenuItem } from './MapMenu';

import { isTokenVisibleToViewer } from '../fogVisibility';

export function stackItems(
  { eventActorLookup, tokens }: IGameplayLayoutViewProps,
  request: IMapMenuRequest,
  open: (request: IMapMenuRequest) => void,
): readonly IMapMenuItem[] {
  return (request.unitIds ?? []).flatMap((id) => {
    const unit = tokens.find(({ unitId }) => unitId === id);
    if (!unit || id === request.unitId) return [];
    return [
      {
        id: `unit-${id}`,
        label: isTokenVisibleToViewer(unit)
          ? (eventActorLookup[id] ?? unit.name)
          : 'Unknown Contact',
        detail: 'Also Here',
        keepOpen: true,
        run: () => open({ ...request, unitId: id }),
      },
    ];
  });
}
