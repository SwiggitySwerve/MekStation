/** @spec openspec/specs/tactical-map-interface/spec.md */
import React from 'react';

import type { useGameplayStore } from '@/stores/useGameplayStore';

import { shouldBlockForSpectatorRecovery } from '@/components/gameplay/pages/gameSession/GameSessionPage.spectator';
import {
  GameError,
  GameLoading,
} from '@/components/gameplay/pages/GameSessionPage.states';
import { SpectatorView } from '@/components/gameplay/SpectatorView';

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
  if (completedInteractive) return completedInteractive;

  return spectatorMode?.enabled && interactiveSession ? (
    <SpectatorView />
  ) : null;
}
