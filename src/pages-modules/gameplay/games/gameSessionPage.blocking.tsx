import React from 'react';

import type { useGameplayStore } from '@/stores/useGameplayStore';

import { SpectatorView } from '@/components/gameplay/SpectatorView';
import { shouldBlockForSpectatorRecovery } from '@/pages-modules/gameplay/games/GameSessionPage.spectator';
import {
  GameError,
  GameLoading,
} from '@/pages-modules/gameplay/games/GameSessionPage.states';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import {
  completedInteractiveElement,
  completedSessionElement,
} from './gameSessionPage.helpers';

type GameplayBindings = ReturnType<typeof useGameplayStore.getState>;

interface IGameSessionBlockingSurfaceProps {
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly handleRetry: () => void;
  readonly session: GameplayBindings['session'];
  readonly interactivePhase: GameplayBindings['interactivePhase'];
  readonly interactiveSession: GameplayBindings['interactiveSession'];
  readonly spectatorMode: GameplayBindings['spectatorMode'];
  readonly unitWeapons: GameplayBindings['unitWeapons'];
  readonly isSpectatorRoute: boolean;
  readonly campaignId?: string;
  readonly missionId?: string;
}

export function renderGameSessionBlockingSurface({
  campaignId,
  error,
  handleRetry,
  interactivePhase,
  interactiveSession,
  isSpectatorRoute,
  isLoading,
  missionId,
  session,
  spectatorMode,
  unitWeapons,
}: IGameSessionBlockingSurfaceProps): React.ReactElement | null {
  if (isLoading) return <GameLoading />;
  if (error) return <GameError message={error} onRetry={handleRetry} />;
  if (!session) return <GameLoading />;
  if (
    shouldBlockForSpectatorRecovery(
      isSpectatorRoute,
      interactiveSession,
      Boolean(spectatorMode?.enabled),
    )
  ) {
    return <GameLoading />;
  }

  // A watched battle keeps its board when it ends; the results lie over it.
  if (spectatorMode?.enabled && interactiveSession)
    return <SpectatorView unitWeapons={unitWeapons} />;

  // The finished sandbox battle stays on its board: a result page would lead
  // to a replay and a Games list that do not have it.
  if (session.id === SANDBOX_BATTLE_ID) return null;

  const completedSession = completedSessionElement(
    session,
    campaignId,
    missionId,
  );
  if (completedSession) return completedSession;

  const completedInteractive = completedInteractiveElement(
    session,
    interactivePhase,
    interactiveSession,
    spectatorMode,
    campaignId,
    missionId,
  );
  return completedInteractive;
}
