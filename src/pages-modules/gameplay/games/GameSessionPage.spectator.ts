import { useEffect } from 'react';

import type { SpectatorMode } from '@/stores/useGameplayStore';
import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

interface RecoverSpectatorModeParams<TSession extends IGameplaySessionPort> {
  readonly isSpectatorRoute: boolean;
  readonly interactiveSession: TSession | null;
  readonly isSpectatorMode: boolean;
  readonly setSpectatorMode: (
    interactiveSession: TSession,
    spectatorMode: SpectatorMode,
  ) => void;
}

export function shouldBlockForSpectatorRecovery(
  isSpectatorRoute: boolean,
  interactiveSession: IGameplaySessionPort | null,
  isSpectatorMode: boolean,
): boolean {
  return isSpectatorRoute && Boolean(interactiveSession) && !isSpectatorMode;
}

export function useRecoverSpectatorMode<TSession extends IGameplaySessionPort>({
  isSpectatorRoute,
  interactiveSession,
  isSpectatorMode,
  setSpectatorMode,
}: RecoverSpectatorModeParams<TSession>): void {
  useEffect(() => {
    if (!isSpectatorRoute || !interactiveSession || isSpectatorMode) {
      return;
    }

    setSpectatorMode(interactiveSession, {
      enabled: true,
      playing: true,
      speed: 1,
    });
  }, [interactiveSession, isSpectatorMode, isSpectatorRoute, setSpectatorMode]);
}
