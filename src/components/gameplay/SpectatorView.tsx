/**
 * Spectator View Component
 * AI-vs-AI battle viewer with playback controls.
 * Both sides are controlled by BotPlayer; the user watches with play/pause/speed/step controls.
 */

import Head from 'next/head';
import Link from 'next/link';
import { useMemo } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { LoadingState } from '@/components/ui/LoadingState';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import { BattleSidesProvider } from './battleSidesContext';
import { HexMapDisplay } from './HexMapDisplay/HexMapDisplay';
import {
  buildSpectatorTokens,
  buildUnitInfoLookup,
  terrainForInteractiveSession,
} from './SpectatorView.logic';
import {
  PlaybackControls,
  UnitRoster,
  ResultsOverlay,
} from './SpectatorViewPanels';
import { ShellSlot, TacticalCommandShell } from './TacticalCommandShell';
import { shownBattleGoal } from './turnSequence/shownBattleGoal';
import { useSpectatorPlayback } from './useSpectatorPlayback';

export function SpectatorView(): React.ReactElement {
  // Per-field selectors (useGameplaySelector POC): each subscription
  // re-renders only when its own field reference changes, instead of
  // on every gameplay-store mutation. `useGameplayStore.setState`
  // remains the static-method imperative escape hatch for the
  // spectator's manual session-sync below.
  const session = useGameplaySelector((s) => s.session);
  const interactiveSession = useGameplaySelector((s) => s.interactiveSession);
  const spectatorMode = useGameplaySelector((s) => s.spectatorMode);

  const {
    playing,
    speed,
    gameOver,
    handleTogglePlay,
    handleStepForward,
    handleSetSpeed,
  } = useSpectatorPlayback({
    interactiveSession,
    initialPlaying: spectatorMode?.playing ?? true,
    initialSpeed: spectatorMode?.speed ?? 1,
  });

  // Build tokens from session
  const unitInfoLookup = useMemo(() => {
    return buildUnitInfoLookup(session);
  }, [session]);

  const tokens = useMemo(() => {
    return buildSpectatorTokens(session, unitInfoLookup);
  }, [session, unitInfoLookup]);

  const hexTerrain = useMemo(() => {
    return terrainForInteractiveSession(interactiveSession);
  }, [interactiveSession]);

  if (!session || !interactiveSession) {
    return <LoadingState fullPage message="Preparing spectator mode..." />;
  }

  const goal = shownBattleGoal(
    session.currentState,
    session.config.turnLimit,
    null,
  );
  return (
    <>
      <Head>
        <title>Spectator Mode - MekStation</title>
      </Head>

      {/* Wave 7.1 PR-C: Spectator mode renders through the same shell
          contract as combat/replay/gm, just with a `shellMode='spectator'`
          flag that filters mode-restricted slot owners (per spec
          `Shell Mode Ownership`). Note that no action-dock slot owner
          is registered here — spectator gets no private commands by
          construction. PlaybackControls
          remain because they are public (observer-controlled) not
          private (combat-actor-controlled). */}
      <BattleSidesProvider units={session.units}>
        <TacticalCommandShell
          viewerPlayerId={session.id}
          shellMode="spectator"
          sessionId={session.id}
        >
          <div
            className="bg-surface-deep relative flex h-screen flex-col"
            data-testid="spectator-view"
          >
            {/* Header bar — top-band slot. */}
            <ShellSlot id="top-band" ownerId="SpectatorHeader">
              <div className="border-border-theme bg-surface-base/90 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 backdrop-blur-sm">
                <div className="flex items-center gap-3">
                  <Link
                    href="/gameplay/games"
                    className="text-text-theme-secondary transition-colors hover:text-white"
                    aria-label="Back to games"
                  >
                    <AppIcon name="arrow-left" />
                  </Link>
                  <div>
                    <h1 className="text-sm font-semibold text-white">
                      AI vs AI — Spectator Mode
                    </h1>
                  </div>
                </div>

                <PlaybackControls
                  playing={playing}
                  speed={speed}
                  turn={session.currentState.turn}
                  phase={session.currentState.phase}
                  gameOver={gameOver}
                  onTogglePlay={handleTogglePlay}
                  onSetSpeed={handleSetSpeed}
                  onStepForward={handleStepForward}
                />

                <div
                  className="text-text-theme-secondary flex min-w-32 flex-col text-xs md:text-right"
                  title={goal.detail}
                >
                  <span data-testid="battle-goal">{goal.label}</span>
                  {goal.standing && (
                    <span
                      className="font-semibold text-white"
                      data-testid="battle-standing"
                    >
                      {goal.standing}
                    </span>
                  )}
                </div>
              </div>
            </ShellSlot>

            {/* Main content: map + sidebar */}
            <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
              {/* Map area — map-center slot. */}
              <ShellSlot id="map-center" ownerId="SpectatorHexMap">
                <div className="relative flex-1" data-testid="spectator-map">
                  <HexMapDisplay
                    radius={session.config.mapRadius}
                    tokens={tokens}
                    hexTerrain={hexTerrain}
                    objectives={session.currentState.objectives}
                    mission={session.currentState.mission}
                    spectator
                    optionalRules={session.config.optionalRules}
                    environmentalConditions={
                      session.config.environmentalConditions
                    }
                    selectedHex={null}
                    showCoordinates={false}
                  />

                  {/* Results overlay */}
                  {gameOver && (
                    <ResultsOverlay
                      interactiveSession={interactiveSession}
                      sessionId={session.id}
                    />
                  )}
                </div>
              </ShellSlot>

              {/* Side panel — right-tray slot. */}
              <ShellSlot id="right-tray" ownerId="SpectatorUnitRoster">
                <div className="border-border-theme bg-surface-base/50 max-h-40 overflow-y-auto border-t md:max-h-none md:w-60 md:border-t-0 md:border-l">
                  <UnitRoster session={session} />
                </div>
              </ShellSlot>
            </div>
          </div>
        </TacticalCommandShell>
      </BattleSidesProvider>
    </>
  );
}
