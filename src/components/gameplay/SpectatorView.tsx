import Head from 'next/head';
import Link from 'next/link';
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { LoadingState } from '@/components/ui/LoadingState';
import { SANDBOX_ROUTE } from '@/lib/sandbox/sandboxSetup';
import { keptSpeed, rememberSpeed } from '@/lib/sandbox/useSandboxResets';
import { useGameplaySelector } from '@/stores/useGameplayStore';
import { GameStatus } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import type { GameplayLayoutProps } from './GameplayLayout.types';

import {
  BattlePlayback,
  SpectatorControls,
} from './compactBattle/BattlePlayback';
import { BattleWindow } from './compactBattle/BattleWindow';
import { ComputerDamageContext } from './DamageFloater';
import { GameplayLayout } from './GameplayLayout';
import { useSpectatorPlayback } from './useSpectatorPlayback';

const observe = () => {};
const speeds = [1, 2, 4] as const;

/** Reserve the transport on the map like the other battle controls. Both sides are driven by
 * stepSpectatorTurn and only the camera and record sheets take player input. */
export function SpectatorView({
  unitWeapons,
}: Required<Pick<GameplayLayoutProps, 'unitWeapons'>>): React.ReactElement {
  const session = useGameplaySelector((s) => s.session);
  const interactiveSession = useGameplaySelector((s) => s.interactiveSession);
  const mode = useGameplaySelector((s) => s.spectatorMode);
  const maxArmor = useGameplaySelector((s) => s.maxArmor);
  const maxStructure = useGameplaySelector((s) => s.maxStructure);
  const heatSinks = useGameplaySelector((s) => s.heatSinks);
  const pilotNames = useGameplaySelector((s) => s.pilotNames);
  const unitSpas = useGameplaySelector((s) => s.unitSpas);
  const completed = session?.currentState.status === GameStatus.Completed;
  const {
    playing,
    speed,
    gameOver,
    handleTogglePlay,
    handleSetSpeed,
    handleStepForward,
  } = useSpectatorPlayback({
    interactiveSession: completed ? null : interactiveSession,
    initialPlaying: mode?.playing ?? true,
    // A sandbox battle that started again keeps the speed it was watched at.
    initialSpeed:
      (session?.id === SANDBOX_BATTLE_ID ? keptSpeed() : undefined) ??
      mode?.speed ??
      1,
  });
  if (!session || !interactiveSession)
    return <LoadingState fullPage message="Preparing spectator mode..." />;
  const finished = gameOver || completed;
  // The sandbox battle has no recording and is not listed in Games.
  const sandbox = session.id === SANDBOX_BATTLE_ID;
  const back = sandbox ? 'Back to Sandbox' : 'Back to Games';
  const controls = (
    <BattleWindow
      at="playback"
      data-testid="spectator-controls"
      role="group"
      aria-label="AI vs AI playback"
      data-map-fit-inset=""
      className="absolute bottom-[max(4px,env(safe-area-inset-bottom))] left-1/2 z-30 flex w-fit -translate-x-1/2 items-center gap-2 whitespace-nowrap"
    >
      <Link
        href={sandbox ? SANDBOX_ROUTE : '/gameplay/games'}
        title={back}
        aria-label={back}
        data-testid="spectator-back-btn"
        className="grid size-11 place-items-center"
      >
        <AppIcon name="arrow-left" />
      </Link>
      <span className="text-sm font-semibold">AI vs AI</span>
      {finished ? (
        !sandbox && (
          <Link
            className="grid size-11 place-items-center"
            href={'/gameplay/games/' + session.id + '/replay'}
            aria-label="Watch Replay"
            title="Watch Replay"
            data-testid="spectator-replay-btn"
          >
            <AppIcon name="replay" />
          </Link>
        )
      ) : (
        <BattlePlayback
          playing={playing}
          toggle={{
            label: playing ? 'Pause' : 'Play',
            run: handleTogglePlay,
            id: 'spectator-play-pause',
          }}
          next={{
            label: 'Step Forward',
            disabled: playing,
            run: handleStepForward,
            id: 'spectator-step',
          }}
        >
          <select
            aria-label="Playback Speed"
            title="Playback Speed"
            value={speed}
            className="min-h-11 min-w-16 bg-transparent pr-6 pl-2 tabular-nums"
            onChange={(event) => {
              const value = speeds.find(
                (s) => String(s) === event.currentTarget.value,
              );
              if (!value) return;
              if (sandbox) rememberSpeed(value);
              handleSetSpeed(value);
            }}
          >
            {speeds.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </BattlePlayback>
      )}
    </BattleWindow>
  );
  return (
    <main className="flex h-dvh min-h-0 flex-col" data-testid="spectator-view">
      <Head>
        <title>Spectator Mode - MekStation</title>
      </Head>
      <div className="min-h-0 min-w-0 flex-1" data-testid="spectator-map">
        <SpectatorControls.Provider value={controls}>
          <ComputerDamageContext.Provider value>
            <GameplayLayout
              session={session}
              interactiveSession={interactiveSession}
              unitWeapons={unitWeapons}
              maxArmor={maxArmor}
              maxStructure={maxStructure}
              heatSinks={heatSinks}
              pilotNames={pilotNames}
              unitSpas={unitSpas}
              shellMode="spectator"
              isPlayerTurn={false}
              selectedUnitId={null}
              onUnitSelect={observe}
              onAction={observe}
            />
          </ComputerDamageContext.Provider>
        </SpectatorControls.Provider>
      </div>
    </main>
  );
}
