/** The map of a battle that arrives as a view of what one side knows. */
import type { ReplayHexMapState } from '@/hooks/replay/useHexMapStateFromEvents';
import type { IGameSession } from '@/types/gameplay';

import { buildGameplayTokens } from '@/lib/battle-session/gameplayTokens';
import { GameSide } from '@/types/gameplay';
import { boardOfBattle, recordOfSize } from '@/utils/gameplay/boardShape';
import { initialSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import { buildViewerVisibility } from '@/utils/gameplay/viewerVisibility';

/** Null for a battle that arrives as events: its map is folded from them. */
export function knownBoard(
  session: IGameSession | null,
  viewer: GameSide | null,
): ReplayHexMapState | null {
  if (!session?.currentState.fogView) return null;
  return {
    tokens: buildGameplayTokens({
      ...buildViewerVisibility(session, null, viewer ?? GameSide.Player),
      currentState: session.currentState,
      session,
      selectedUnitId: null,
      validTargetIds: [],
      activeTargetId: null,
    }),
    hexTerrain: initialSessionTerrain(session) ?? [],
    ...recordOfSize(boardOfBattle(session.config)),
  };
}
