/** The spotters of this turn's indirect fire, for the badges on the board and in the inspector. */
import {
  createContext,
  useContext,
  useMemo,
  type ReactElement,
  type ReactNode,
} from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

/** One spotter and the unit it spots for. */
interface IElectedSpotter {
  readonly spotterId: string;
  readonly attackerId: string;
}

const NO_SPOTTERS: readonly IElectedSpotter[] = [];
const ElectedSpotters = createContext(NO_SPOTTERS);

export function ElectedSpottersProvider({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement {
  // Rebuild from surviving current-turn events: undo and session replacement
  // can shorten or replace history, so a forward-only cursor is insufficient.
  const session = useGameplayStore((s) => s.session);
  const electedSpotters = useMemo(() => {
    let spotters: IElectedSpotter[] = [];
    for (const evt of session?.events ?? []) {
      if (evt.turn !== session?.currentState?.turn) continue;
      if (evt.type === GameEventType.IndirectFireSpotterSelected) {
        // No `spotterId` means this viewer may not know the spotter: there
        // is no unit to badge.
        const p = evt.payload as Partial<IElectedSpotter> &
          Pick<IElectedSpotter, 'attackerId'>;
        const exists = spotters.some(
          (s) => s.spotterId === p.spotterId && s.attackerId === p.attackerId,
        );
        if (p.spotterId && !exists) {
          spotters.push({
            spotterId: p.spotterId,
            attackerId: p.attackerId,
          });
        }
      } else if (evt.type === GameEventType.IndirectFireSpotterLost) {
        const p = evt.payload as Partial<IElectedSpotter> &
          Pick<IElectedSpotter, 'attackerId'>;
        // An unnamed lost spotter drops every pair of that attacker.
        spotters = spotters.filter(
          (s) =>
            s.attackerId !== p.attackerId ||
            (p.spotterId !== undefined && s.spotterId !== p.spotterId),
        );
      }
    }
    return spotters;
  }, [session]);

  return (
    <ElectedSpotters.Provider value={electedSpotters}>
      {children}
    </ElectedSpotters.Provider>
  );
}

/** The list above; empty outside the provider, as in a token shown on its own. */
export function useElectedSpotters(): readonly IElectedSpotter[] {
  return useContext(ElectedSpotters);
}
