import type {
  IGameUnit,
  IUnitGameState,
  MotiveDamageSeverity,
} from '@/types/gameplay';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { MOTIVE_SYSTEM } from '@/types/gameplay/CampaignCondition';
import { torsoStructureMirror } from '@/types/gameplay/CombatLocationHelpers';
import {
  applyAerospaceCritical,
  type AerospaceCritCategory,
} from '@/utils/gameplay/aerospace/criticalHits';
import { applyDestroyedLocationPhysicalEquipmentState } from '@/utils/gameplay/physicalAttacks/equipmentLifecycle';

import { applyMotiveDamageToState } from '../motiveDamage';
import { withLocationLost } from '../torsoLoss';
import { applyCriticalHitToUnit } from './damageResolution';

/** One carried hit, folded by the owner of the damage it did. */
function applyCarriedHit(
  unit: IUnitGameState,
  hit: CarriedCriticalHit,
): IUnitGameState {
  const { combatState } = unit;
  // An aircraft's destroyed gun or heat sink folds as any unit's does.
  if (
    combatState?.kind === 'aero' &&
    hit.componentType !== 'weapon' &&
    hit.componentType !== 'heat_sink'
  )
    return {
      ...unit,
      combatState: {
        kind: 'aero',
        state: applyAerospaceCritical(
          combatState.state,
          hit.effect as AerospaceCritCategory,
        ),
      },
    };
  if (combatState?.kind === 'vehicle' && hit.componentType === MOTIVE_SYSTEM)
    return {
      ...unit,
      combatState: {
        kind: 'vehicle',
        state: {
          ...combatState.state,
          motive: applyMotiveDamageToState(combatState.state.motive, {
            severity: hit.effect as MotiveDamageSeverity,
            mpPenalty: hit.mpPenalty ?? 0,
          }),
        },
      },
    };
  return applyCriticalHitToUnit(unit, { ...hit, unitId: unit.id });
}

/** A crew hit stuns the crew for that battle only. */
function withCrewAwake(unit: IUnitGameState): IUnitGameState {
  const { combatState } = unit;
  if (
    combatState?.kind !== 'vehicle' ||
    combatState.state.motive.crewStunnedPhases === 0
  )
    return unit;
  const { state } = combatState;
  return {
    ...unit,
    combatState: {
      kind: 'vehicle',
      state: { ...state, motive: { ...state.motive, crewStunnedPhases: 0 } },
    },
  };
}

/**
 * The unit with the locations it had lost and the critical hits it had taken
 * before this battle. Each hit folds the way it did when it landed, so a
 * damaged engine, gyro, weapon, motive system or avionics starts the battle as
 * it ended the last one.
 */
export function applyCarriedDamage(
  unit: IUnitGameState,
  condition: IGameUnit['campaignCondition'],
  wholeTorsoLoss: true | undefined,
): IUnitGameState {
  const carried = condition?.destroyedLocations ?? [];
  const hits = condition?.criticalHits ?? [];
  // The campaign names each torso once, by its front.
  const torsos = wholeTorsoLoss ? carried.filter(torsoStructureMirror) : [];
  const { destroyedLocations: lost, ...held } = torsos.reduce<
    ReturnType<typeof withLocationLost>
  >((sofar, torso) => withLocationLost(sofar, torso, wholeTorsoLoss), {
    armor: unit.armor,
    structure: unit.structure,
    destroyedLocations: carried.filter((place) => !torsos.includes(place)),
  });
  if (!lost.length && !hits.length) return unit;
  const vehicle = unit.combatState?.kind === 'vehicle' && unit.combatState;
  const without = applyDestroyedLocationPhysicalEquipmentState(
    {
      ...unit,
      ...held,
      destroyedLocations: [...lost],
      ...(vehicle && {
        combatState: {
          kind: 'vehicle' as const,
          state: {
            ...vehicle.state,
            destroyedLocations:
              lost as (typeof vehicle.state)['destroyedLocations'],
          },
        },
      }),
    },
    lost,
  );
  return withCrewAwake(hits.reduce(applyCarriedHit, without));
}
