/**
 * A breached location keeps its armor and structure but everything mounted
 * there stops working, as if each slot had taken a critical (MegaMek 48fcb2f64
 * TWGameManager.java:23843-23860). One that `held` only cost a point of Edge.
 */
import type {
  IGameState,
  ILocationBreachedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import type { ICriticalSlotEntry } from '../criticalHitResolution/types';

import { applyCriticalHitToUnit } from './damageResolution';
import { DEFAULT_COMPONENT_DAMAGE } from './initialization';

const letters = (location: string) =>
  location.toLowerCase().replace(/[^a-z]/g, '');

export function applyLocationBreached(
  state: IGameState,
  { unitId, location, held, edgePointsRemaining }: ILocationBreachedPayload,
): IGameState {
  const before = state.units[unitId];
  if (!before) return state;
  const stored =
    edgePointsRemaining === undefined
      ? before
      : { ...before, edgePointsRemaining };
  if (held) return { ...state, units: { ...state.units, [unitId]: stored } };
  const damage = stored.componentDamage ?? DEFAULT_COMPONENT_DAMAGE;
  const unit: IUnitGameState = {
    ...stored,
    componentDamage: {
      ...damage,
      breachedLocations: [
        ...new Set([...(damage.breachedLocations ?? []), location]),
      ],
    },
  };
  return {
    ...state,
    units: {
      ...state.units,
      // What a hole does to a vehicle is told by the events that follow.
      [unitId]: unit.combatState ? unit : withSlotsBreached(unit, location),
    },
  };
}

function withSlotsBreached(
  unit: IUnitGameState,
  location: string,
): IUnitGameState {
  const slots: readonly ICriticalSlotEntry[] =
    unit.criticalSlotManifest?.[location] ?? [];
  const broken = slots.reduce(
    (current, slot) =>
      slot.destroyed || slot.missing || slot.breached
        ? current
        : applyCriticalHitToUnit(current, {
            unitId: unit.id,
            location,
            slotIndex: slot.slotIndex,
            componentType: slot.componentType,
            componentName: slot.componentName,
            weaponId: slot.weaponId,
            effect: 'breached',
            destroyed: true,
            breached: true,
          }),
    unit,
  );
  const damage = broken.componentDamage!;
  const before = unit.componentDamage!;
  // A heat sink or jump jet of several slots is lost once, not once a slot.
  const mounts = (type: string, size: (name: string) => number) => {
    const all = slots.filter((slot) => slot.componentType === type);
    if (!all[0]) return 0;
    const lost = all.filter((slot) => slot.destroyed).length;
    return Math.max(
      0,
      Math.ceil(all.length / size(all[0].componentName)) - lost,
    );
  };
  const sinks = mounts('heat_sink', (name) =>
    unit.heatSinkType !== 'double' ? 1 : /^cl|clan/i.test(name) ? 2 : 3,
  );
  const jets = mounts('jump_jet', (name) => (/improved/i.test(name) ? 2 : 1));

  return {
    ...broken,
    componentDamage: {
      ...damage,
      weaponsDestroyed: [...new Set(damage.weaponsDestroyed)],
      heatSinksDestroyed: before.heatSinksDestroyed + sinks,
      jumpJetsDestroyed: before.jumpJetsDestroyed + jets,
    },
    ...(broken.ammoState
      ? {
          ammoState: Object.fromEntries(
            Object.entries(broken.ammoState).map(([id, bin]) => [
              id,
              letters(bin.location) === letters(location)
                ? { ...bin, remainingRounds: 0 }
                : bin,
            ]),
          ),
        }
      : {}),
  };
}
