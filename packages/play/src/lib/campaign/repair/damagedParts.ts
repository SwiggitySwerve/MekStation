/**
 * The damaged parts of a unit's record: one entry, and so one repair order,
 * for each part, whatever hits it took. Rules: repair/RULES.md.
 */
import type {
  IDestroyedComponent,
  IUnitCombatState,
  IUnitMaxState,
  IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { MOTIVE_SYSTEM } from '@/types/gameplay/CampaignCondition';

import { hitOn, isBroken, isHitOn } from '../maintenance/maintenanceDamage';
import { partsMountedIn } from '../maxState/splitWeapons';
import { blownOffLimbs } from './blownOffLimb';
import { ammoBinPlace } from './partDisplayName';

/**
 * Systems a unit has one of, wherever they are hit. A vehicle's crew
 * positions count as well.
 */
const WHOLE_UNIT_PARTS: ReadonlySet<string> = new Set([
  'avionics',
  'cockpit',
  'commander',
  'controlSurfaces',
  'copilot',
  'driver',
  'engine',
  'fcs',
  'gyro',
  'life_support',
  MOTIVE_SYSTEM,
  'sensor',
]);

/** Hits with the same key damage the same part, so one repair covers them. */
function damagedPart(hit: CarriedCriticalHit): string {
  if (hit.weaponId) return `weapon ${hit.weaponId}`;
  if (WHOLE_UNIT_PARTS.has(hit.componentType)) return hit.componentType;
  return `${hit.location} ${hit.slotIndex} ${hit.componentName}`;
}

/** The recorded parts plus this battle's hits, one entry for each part. */
export function withNewHits(
  components: readonly IDestroyedComponent[],
  hits: readonly CarriedCriticalHit[],
  matchId: string,
): IDestroyedComponent[] {
  const next = [...components];
  for (const hit of hits) {
    const part = damagedPart(hit);
    const index = next.findIndex(
      ({ hits: taken }) => taken?.[0] && damagedPart(taken[0]) === part,
    );
    const held = next[index];
    if (!held)
      next.push({
        location: hit.location,
        slot: hit.slotIndex,
        componentType: hit.componentType,
        name: hit.componentName,
        destroyedAt: matchId,
        hits: [hit],
      });
    else next[index] = { ...held, hits: [...(held.hits ?? []), hit] };
  }
  return next;
}

/**
 * The record's parts without the entries of this battle that ask for nothing in
 * the locations it cost the unit. Blowing a limb off hits every slot in it: a
 * heat sink three times, and structure as well. There each mounted part is
 * listed once. Systems of the whole unit stay, as does all from before.
 */
function listedOnce(
  components: readonly IDestroyedComponent[],
  lost: readonly string[],
  mounted: readonly IUnitMountedPart[] | undefined,
  matchId: string,
): readonly IDestroyedComponent[] {
  if (!mounted) return components;
  const listed = new Set<IUnitMountedPart>();
  return components.filter(({ hits, destroyedAt }) => {
    const [hit] = hits ?? [];
    if (!hit || WHOLE_UNIT_PARTS.has(hit.componentType)) return true;
    const part = mounted.find((one) => isHitOn(one, hit));
    const again = !part || listed.has(part);
    if (part) listed.add(part);
    return destroyedAt !== matchId || !lost.includes(hit.location) || !again;
  });
}

/**
 * The record with everything mounted in the locations a battle took out of
 * use, and their ammunition gone. MegaMek 48fcb2f64a1b marks all of it
 * destroyed, or missing with a limb that was blown off (MULParser.java:3454-
 * 3512), and MekHQ e7adc2c6f asks for a new part either way
 * (EquipmentPart.java:459-491, HeatSink.java:85-103, JumpJet.java:127-145,
 * MekActuator.java:203-217, AmmoBin.java:612-625). A limb that was found keeps
 * what it held (`blownOffLimb.ts`). A part already on the list
 * is not added again. `mountedParts` holds what can be broken, so structure
 * such as Endo Steel is never listed. A weapon split over two locations goes
 * with either of them.
 */
export function withPartsLostIn(
  state: IUnitCombatState,
  newlyLost: readonly string[],
  limits: IUnitMaxState | undefined,
  matchId: string,
): IUnitCombatState {
  const found = blownOffLimbs(state);
  const lost = newlyLost.filter((place) => !found.includes(place));
  if (lost.length === 0) return state;
  // A vehicle's hit does its work by the effect a battle gives it.
  const effect =
    limits && VehicleLocation.FRONT in limits.maxStructurePerLocation
      ? 'weapon_destroyed'
      : 'Location lost';
  const hits = (limits ? partsMountedIn(limits, lost) : [])
    .filter((part) => !isBroken(state, part))
    .map((part) => hitOn(part, effect));
  const places = new Set(lost.map((place) => place.toLowerCase()));
  return {
    ...state,
    destroyedComponents: withNewHits(
      listedOnce(
        state.destroyedComponents,
        lost,
        limits?.mountedParts,
        matchId,
      ),
      hits,
      matchId,
    ),
    ammoRemaining: Object.fromEntries(
      Object.entries(state.ammoRemaining).map(([bin, rounds]) => [
        bin,
        places.has(ammoBinPlace(bin) ?? '') ? 0 : rounds,
      ]),
    ),
  };
}
