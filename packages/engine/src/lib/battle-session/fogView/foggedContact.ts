/** What a panel may say of an enemy unit in a battle that arrives as a view. */
import type { IGameState, IUnitGameState } from '@/types/gameplay';
import type { IFoggedContact } from '@/utils/gameplay/viewerTokenVisibility';

import { aeroState } from '@/utils/gameplay/aerospace/flightStatus';

const total = (points: Readonly<Record<string, number>> = {}): number =>
  Object.values(points).reduce((sum, each) => sum + each, 0);

function armorPercent({ armor, startingArmor }: IUnitGameState): number | null {
  const full = total(startingArmor);
  return full > 0 ? Math.round((100 * total(armor)) / full) : null;
}

/**
 * The card of an enemy the viewer does not know fully, or `null` when it has
 * a record sheet: an own unit, or one in sight and known exactly.
 */
export function foggedContactOf(
  { fogView, units }: Pick<IGameState, 'fogView' | 'units'>,
  unitId: string,
): IFoggedContact | null {
  const contact = fogView?.contacts[unitId];
  if (!contact) return null;
  const lastKnown = contact.lastKnown ?? null;
  if (!contact.seen)
    return { lastKnown, seenOnTurn: contact.turn, told: contact.told };
  const unit = units[unitId];
  if (contact.detail === 'exact' || !unit) return null;
  const flight = aeroState(unit);
  return {
    lastKnown,
    inSight: {
      identified: contact.detail === 'identified',
      armorPercent: armorPercent(unit),
      ...(flight && {
        flight: {
          altitude: flight.altitude,
          velocity: flight.currentVelocity,
        },
      }),
    },
  };
}
