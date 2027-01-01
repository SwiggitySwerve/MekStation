/** The launch of a contract battle on the generated map of its site. */
import type { launchCoopMission } from '@/lib/campaign/coop/launchCoopMission';
import type { IContractBattle } from '@/types/campaign/ContractBattle';

import { toast } from '@/components/shared/Toast';
import {
  type IMadeMissionMap,
  onItsSite,
} from '@/lib/campaign/encounter/missionBoard';

/** Shows a note about the map until the player dismisses it, on any page. */
export function sayAboutTheMap(note: string | undefined): void {
  if (note) toast({ message: note, variant: 'warning', duration: 0 });
}

/**
 * `launch` with the encounter on the map of the battle's site. The map is made
 * at the first call only, so every retry sends the same one. `map` is the one
 * the player was shown.
 */
export function launchOnItsSite(
  launch: typeof launchCoopMission,
  battle: IContractBattle,
  units: number,
  needs: { readonly hidden: boolean; readonly map?: IMadeMissionMap },
): typeof launchCoopMission {
  let made: ReturnType<typeof placed> | undefined;
  const placed = async (encounter: Parameters<typeof launch>[0]) => {
    const { mapConfig, note } = await onItsSite(
      encounter.mapConfig,
      battle,
      units,
      needs,
    );
    return { encounter: { ...encounter, mapConfig }, note };
  };
  return async (base, ...rest) => {
    made ??= placed(base).catch((error) => {
      made = undefined;
      throw error;
    });
    const { encounter, note } = await made;
    const result = await launch(encounter, ...rest);
    if (result.ok) sayAboutTheMap(note);
    return result;
  };
}
