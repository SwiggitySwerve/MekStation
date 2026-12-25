import type {
  IGameEvent,
  IGameState,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
  IVehicleCombatState,
} from '@/types/gameplay';

import { torsoStructureMirror } from '@/types/gameplay/CombatLocationHelpers';

import { isArcArmorKey } from '../aerospace/state';
import { DEFAULT_COMPONENT_DAMAGE } from '../componentDamage';
import { applyFacingChanged } from './actionLocking';
import { applyDamageApplied, applyHeatChange } from './damageResolution';
import { applyObjectiveProgress } from './objectiveReducer';
import { applyInitiativeOrderSet } from './phaseManagement';
import { applySmallUnitDamageToCombatState } from './smallUnitCombatStateUpdates';
import { applyAmmoConsumed } from './statusReplay';
import { markSwitchedGear } from './switchedEquipmentState';
import { applyUnitRetreated } from './unitExitState';
import { updateUnitState } from './unitStatePatch';

/**
 * The unit with one location's armor and structure set, and nothing else
 * changed. A lost limb is back, but what a critical hit destroyed in it stays
 * destroyed. The kinds that keep the values on their combat state too get them
 * there as well.
 */
function withLocation(
  unit: IUnitGameState,
  location: string,
  armor: number,
  structure: number,
): IUnitGameState {
  const values = (held: IUnitGameState['structure']) => {
    const mirror = torsoStructureMirror(location);
    return {
      ...held,
      [isArcArmorKey(location) ? 'si' : location]: structure,
      ...(mirror ? { [mirror]: structure } : {}),
    };
  };
  const next = {
    ...unit,
    armor: { ...unit.armor, [location]: armor },
    structure: values(unit.structure),
    destroyedLocations: unit.destroyedLocations.filter(
      (lost) => lost !== location,
    ),
  };
  const { combatState } = unit;
  if (combatState?.kind === 'aero') {
    const { state } = combatState;
    const armorByArc = { ...state.armorByArc, [location]: armor };
    return {
      ...next,
      combatState: {
        kind: 'aero',
        state: { ...state, armorByArc, currentSI: structure },
      },
    };
  }
  if (combatState?.kind !== 'vehicle')
    return {
      ...next,
      combatState: applySmallUnitDamageToCombatState(combatState, {
        unitId: unit.id,
        location,
        damage: 0,
        armorRemaining: armor,
        structureRemaining: structure,
        locationDestroyed: false,
      }),
    };
  const vehicle = combatState.state;
  return {
    ...next,
    combatState: {
      kind: 'vehicle',
      state: {
        ...vehicle,
        armor: {
          ...vehicle.armor,
          [location]: armor,
        } as IVehicleCombatState['armor'],
        structure: values(
          vehicle.structure as IUnitGameState['structure'],
        ) as IVehicleCombatState['structure'],
      },
    },
  };
}

/** No structure left: the location is lost as any damage would take it. */
function applyLocationValues(
  state: IGameState,
  unitId: string,
  {
    location,
    armor,
    structure,
  }: Pick<
    Extract<IGmCorrectionAppliedPayload, { family: 'damage' }>,
    'location' | 'armor' | 'structure'
  >,
): IGameState {
  return structure === 0
    ? applyDamageApplied(state, {
        unitId,
        location,
        damage: 0,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      })
    : updateUnitState(state, unitId, (unit) =>
        withLocation(unit, location, armor, structure),
      );
}

/**
 * The unit after one critical hit was taken back. A PPC or damper that works
 * again would explode again. The values are absent where hidden information
 * cut them.
 */
export function withEquipment<Unit extends IUnitGameState>(
  unit: Unit,
  {
    componentDamage,
    gear,
    slots = [],
    droppedRoll,
  }: Pick<
    Extract<IGmCorrectionAppliedPayload, { family: 'equipment' }>,
    'componentDamage' | 'gear' | 'slots' | 'droppedRoll'
  >,
): Unit {
  const works = (location: string, slotIndex: number): boolean =>
    slots.some(
      (slot) => slot.location === location && slot.slotIndex === slotIndex,
    );
  const next = {
    ...unit,
    ...gear,
    componentDamage: {
      ...(unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE),
      ...componentDamage,
    },
    ...(droppedRoll !== undefined && {
      pendingPSRs: unit.pendingPSRs?.filter((_, at) => at !== droppedRoll),
    }),
    ...(unit.criticalSlotManifest && {
      criticalSlotManifest: Object.fromEntries(
        Object.entries(unit.criticalSlotManifest).map(([location, entries]) => [
          location,
          entries.map((entry) =>
            works(location, entry.slotIndex)
              ? { ...entry, destroyed: false }
              : entry,
          ),
        ]),
      ),
    }),
  };
  return { ...next, ...markSwitchedGear(next) };
}

/**
 * Sets the values a GM correction names. A unit that changes hex leaves
 * hull-down, as it does when it moves. A rescued unit leaves the battle by
 * the retreat exit.
 */
export function applyGmCorrectionApplied(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  const payload = event.payload as IGmCorrectionAppliedPayload;

  if (payload.family === 'initiative')
    return applyInitiativeOrderSet(state, payload);
  if (payload.family === 'objective')
    return applyObjectiveProgress(state, payload);
  if (payload.family === 'rescue') return applyUnitRetreated(state, payload);
  // The bin keeps everything else it holds, a dump order included.
  if (payload.family === 'ammo')
    return applyAmmoConsumed(state, {
      unitId: payload.unitId,
      binId: payload.binId,
      roundsRemaining: payload.remainingRounds,
    });

  const unit = state.units[payload.unitId];
  if (!unit) return state;

  if (payload.family === 'damage')
    return applyLocationValues(state, payload.unitId, payload);
  // The list is absent where hidden information cut it.
  if (payload.family === 'attack')
    return (payload.changes ?? []).reduce(
      (held, change) => applyLocationValues(held, payload.unitId, change),
      state,
    );

  if (payload.family === 'equipment')
    return updateUnitState(state, payload.unitId, (held) =>
      withEquipment(held, payload),
    );

  if (payload.family === 'heat') {
    return applyHeatChange(state, {
      unitId: payload.unitId,
      amount: payload.heat - unit.heat,
      source: 'external',
      newTotal: payload.heat,
    });
  }

  const { q, r } = payload.position;
  const sameHex = unit.position.q === q && unit.position.r === r;
  const placed = {
    ...state,
    units: {
      ...state.units,
      [payload.unitId]: {
        ...unit,
        position: payload.position,
        ...(sameHex
          ? {}
          : { hullDown: false, hullDownEnteredBackwards: false }),
      },
    },
  };
  return applyFacingChanged(placed, {
    unitId: payload.unitId,
    facing: payload.facing,
    secondaryFacing: payload.secondaryFacing,
  });
}
