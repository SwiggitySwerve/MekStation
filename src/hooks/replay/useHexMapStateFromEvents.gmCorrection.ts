import {
  type IGameEvent,
  type IGmCorrectionAppliedPayload,
  TokenUnitType,
} from '@/types/gameplay';

import {
  applyDamageAppliedToPips,
  applyLocationDestroyedToPips,
} from './useHexMapStateFromEvents.pips';
import {
  correctTroopers,
  type UnitAccumulator,
} from './useHexMapStateFromEvents.tokens';

/**
 * Sets the pip of a corrected location, which may improve it. The token holds
 * no full armor values, so a location with its structure whole and armor left
 * shows as partly damaged.
 */
function setCorrectedPip(
  acc: UnitAccumulator,
  {
    location,
    armor,
    structure,
  }: Pick<
    Extract<IGmCorrectionAppliedPayload, { family: 'damage' }>,
    'location' | 'armor' | 'structure'
  >,
): void {
  // An otherwise empty pip state holding only this location names its pip.
  const marked = applyLocationDestroyedToPips(
    undefined,
    acc.mechArchetype,
    location,
  );
  const pip = Object.entries(marked?.locations ?? {}).find(
    ([, state]) => state === 'destroyed',
  )?.[0];
  if (!pip) return;
  const corrected =
    structure === 0
      ? marked
      : applyDamageAppliedToPips(
          undefined,
          acc.mechArchetype,
          {
            unitId: acc.unitId,
            location,
            damage: 1,
            armorRemaining: armor,
            structureRemaining: structure,
            locationDestroyed: false,
          },
          acc.initialStructureByCode,
        );
  if (!corrected) return;
  const value = Object.entries(corrected.locations).find(
    ([name]) => name === pip,
  )?.[1];
  const held = acc.armorPipState ?? corrected;
  acc.armorPipState = {
    ...held,
    locations: { ...held.locations, [pip]: value },
  } as UnitAccumulator['armorPipState'];
}

/**
 * Puts the values of a GM correction on the replayed unit's token. A token
 * shows nothing of ammunition, initiative or objectives, and a rescued unit's
 * is removed.
 */
export function applyGmCorrectionToToken(
  event: IGameEvent,
  { accumulators }: { readonly accumulators: Map<string, UnitAccumulator> },
): void {
  const payload = event.payload as IGmCorrectionAppliedPayload;
  if (!('unitId' in payload)) return;
  const acc = accumulators.get(payload.unitId);
  if (!acc) return;
  if (payload.family === 'rescue') {
    accumulators.delete(payload.unitId);
  } else if (payload.family === 'heat') {
    acc.currentHeat = payload.heat;
  } else if (payload.family === 'position-facing') {
    acc.position = payload.position;
    acc.facing = payload.facing;
  } else if (acc.unitType === TokenUnitType.Mech) {
    if (payload.family === 'damage') setCorrectedPip(acc, payload);
    if (payload.family === 'attack')
      // The list is absent where hidden information cut it.
      for (const change of payload.changes ?? []) setCorrectedPip(acc, change);
  } else {
    // Of the other kinds, a token shows only how many troopers are left.
    const changes =
      payload.family === 'damage'
        ? [payload]
        : payload.family === 'attack'
          ? (payload.changes ?? [])
          : [];
    for (const { location, structure } of changes)
      if (location !== undefined) correctTroopers(acc, location, structure);
  }
}
