/**
 * Why a shot or a piloting check came out other than its weapon or its pilot
 * says. Read from the recording with the rules' own functions, so an older
 * battle tells it too. A unit whose quirks the viewer does not know gives none.
 */
import type {
  IAttackResolvedPayload,
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
  IPSRResolvedPayload,
  IUnitDestroyedPayload,
} from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';
import { clusterRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { isTerrainPSR } from '@/utils/gameplay/pilotingSkillRolls/psrTrigger';
import { UNIT_QUIRK_IDS, QUIRK_CATALOG } from '@/utils/gameplay/quirkModifiers';
import { pilotingQuirkPSRModifiers } from '@/utils/gameplay/quirkModifiers/pilotingQuirks';
import { isLowProfileGlancingBlow } from '@/utils/gameplay/quirkModifiers/targetingQuirks';

/** The units the battle's opening names; none when it is not among the events. */
export const recordedUnits = (
  events: readonly IGameEvent[],
): readonly IGameUnit[] => {
  const opening = events.find((e) => e.type === GameEventType.GameCreated);
  return (opening?.payload as IGameCreatedPayload | undefined)?.units ?? [];
};

/** Whether the unit was destroyed in this turn before the event at `index`. */
function destroyedBefore(
  events: readonly IGameEvent[],
  index: number,
  unitId: string,
): boolean {
  for (let i = index - 1; events[i]?.turn === events[index].turn; i--)
    if (
      events[i].type === GameEventType.UnitDestroyed &&
      (events[i].payload as IUnitDestroyedPayload).unitId === unitId
    )
      return true;
  return false;
}

/**
 * Why a hit did less: it glanced off a Low Profile unit, or the target was
 * already destroyed, after which only the first group of a rack still strikes.
 */
export function shotReasons(
  events: readonly IGameEvent[],
  index: number,
  weapon: string | undefined,
): readonly string[] {
  const { attackerId, targetId, weaponId, roll, toHitNumber, hit } = events[
    index
  ].payload as IAttackResolvedPayload;
  if (!hit || !attackerId) return [];
  const target = recordedUnits(events).find(({ id }) => id === targetId);
  return [
    ...(isLowProfileGlancingBlow(target?.unitQuirks, roll, toHitNumber)
      ? [QUIRK_CATALOG[UNIT_QUIRK_IDS.LOW_PROFILE].name]
      : []),
    ...(weapon &&
    clusterRackSize(weaponId, weapon) !== undefined &&
    destroyedBefore(events, index, targetId)
      ? ['already destroyed']
      : []),
  ];
}

/** The quirks in the target number of a piloting check: "Stable -1". */
export function checkReasons(
  events: readonly IGameEvent[],
  check: IPSRResolvedPayload,
): readonly string[] {
  const unit = recordedUnits(events).find(({ id }) => id === check.unitId);
  const { reasonCode } = check;
  if (
    !unit?.unitQuirks?.length ||
    // Control rolls have quirks of their own.
    reasonCode === PSRTrigger.OutOfControl ||
    // A check with a fixed target, like a booster's, takes no quirks.
    check.targetNumber !== unit.piloting + check.modifiers
  )
    return [];
  // A trip is recorded by its text alone.
  const trigger = reasonCode ?? (check.reason === 'Tripped' ? 'trip' : '');
  return pilotingQuirkPSRModifiers(
    unit.unitQuirks,
    isTerrainPSR({ reasonCode, triggerSource: trigger }),
    trigger,
    unit.piloting,
    unit.abilities,
    { hasDNICockpitMod: unit.hasDNICockpitMod },
  ).map(({ name, value }) => `${name} ${value > 0 ? '+' : ''}${value}`);
}
