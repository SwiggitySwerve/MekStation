/**
 * What the player has done by hand to the sandbox battle and the battle itself
 * does not record: the places whose unit was taken away, and a hex being chosen
 * for a unit that is to come back.
 */
import { create } from 'zustand';

import type { IHexCoordinate } from '@/types/gameplay';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

/** A unit waiting for the next tap on the map. */
export interface ISandboxPlacing {
  readonly unitId: string;
  readonly name: string;
  /** Where it may stand. */
  readonly hexes: readonly IHexCoordinate[];
  readonly place: (hex: IHexCoordinate) => void;
  readonly cancel: () => void;
}

export const useSandboxPlacing = create<{
  readonly placing: ISandboxPlacing | null;
  /** Ids of the places the player took the unit from. */
  readonly removed: ReadonlySet<string>;
  readonly setPlacing: (placing: ISandboxPlacing | null) => void;
  readonly setRemoved: (slot: string, away: boolean) => void;
}>((set) => ({
  placing: null,
  removed: new Set(),
  setPlacing: (placing) => set({ placing }),
  setRemoved: (slot, away) =>
    set(({ removed }) => {
      const next = new Set(removed);
      if (away) next.add(slot);
      else next.delete(slot);
      return { removed: next };
    }),
}));

/** The hex being chosen, for the map of the battle with this id. */
export const useSandboxPlacingIn = (
  battleId: string | undefined,
): ISandboxPlacing | undefined =>
  useSandboxPlacing(({ placing }) =>
    battleId === SANDBOX_BATTLE_ID ? placing : null,
  ) ?? undefined;

// A new battle starts with nothing done to it. Any change of the battle ends
// a choice of a hex, which was worked out for the battle as it was.
useGameplayStore.subscribe((now, before) => {
  if (now.isLoading && !before.isLoading)
    useSandboxPlacing.setState({ placing: null, removed: new Set() });
  else if (
    now.session !== before.session &&
    useSandboxPlacing.getState().placing
  )
    useSandboxPlacing.setState({ placing: null });
});
