import Link from 'next/link';
import React from 'react';

import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { Button } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { GamePhase, GameSide, IGameSession } from '@/types/gameplay';
import { ALL_GAME_SIDES, battleSides } from '@/utils/gameplay/battleSides';

import { useBattleSides } from './battleSidesContext';
import { EXTRA_SIDE_LOOKS, isExtraSide, sideName } from './sideLook';

export function speedToInterval(speed: 1 | 2 | 4): number {
  return 1200 / speed;
}

interface PlaybackControlsProps {
  playing: boolean;
  speed: 1 | 2 | 4;
  turn: number;
  phase: GamePhase;
  gameOver: boolean;
  onTogglePlay: () => void;
  onSetSpeed: (speed: 1 | 2 | 4) => void;
  onStepForward: () => void;
}

export function PlaybackControls({
  playing,
  speed,
  turn,
  phase,
  gameOver,
  onTogglePlay,
  onSetSpeed,
  onStepForward,
}: PlaybackControlsProps): React.ReactElement {
  const speeds: (1 | 2 | 4)[] = [1, 2, 4];

  return (
    <div
      className="border-edge-box bg-surface-base/90 rounded-control flex items-center gap-4 border px-4 py-3 shadow-lg backdrop-blur-sm"
      data-testid="spectator-controls"
    >
      <div className="border-edge-box mr-2 border-r pr-4">
        <div className="text-text-theme-muted text-xs font-normal tracking-wider uppercase">
          Turn {turn}
        </div>
        <div className="text-sm font-semibold text-cyan-400 capitalize">
          {phase.replace('_', ' ')}
        </div>
      </div>

      <button
        onClick={onTogglePlay}
        disabled={gameOver}
        className="flex h-10 w-10 items-center justify-center rounded-full bg-cyan-600 text-white transition-colors hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-40"
        data-testid="spectator-play-pause"
        aria-label={playing ? 'Pause' : 'Play'}
      >
        {playing ? (
          <AppIcon name="pause" size="control" />
        ) : (
          <AppIcon name="play" size="control" />
        )}
      </button>

      <button
        onClick={onStepForward}
        disabled={playing || gameOver}
        className="border-edge-box text-text-theme-secondary hover:border-edge-box rounded-control flex h-8 w-8 items-center justify-center border transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        data-testid="spectator-step"
        aria-label="Step Forward"
      >
        <AppIcon name="skip-forward" size="inline" />
      </button>

      <div className="border-edge-box rounded-control flex items-center gap-1 border p-0.5">
        {speeds.map((s) => (
          <button
            key={s}
            onClick={() => onSetSpeed(s)}
            className={`rounded-tag px-2 py-1 text-xs font-semibold transition-colors ${
              speed === s
                ? 'bg-cyan-600 text-white'
                : 'text-text-theme-secondary hover:text-white'
            }`}
            data-testid={`spectator-speed-${s}`}
          >
            {s}×
          </button>
        ))}
      </div>

      {gameOver && (
        <span className="ml-2 text-sm font-semibold text-amber-400">
          Battle Complete
        </span>
      )}
    </div>
  );
}

export function UnitRoster({
  session,
}: {
  session: IGameSession;
}): React.ReactElement {
  const sides = battleSides(session.units);
  return (
    <div className="flex flex-col gap-3 p-3" data-testid="spectator-roster">
      {sides.map((side) => (
        <SideRoster key={side} session={session} side={side} sides={sides} />
      ))}
    </div>
  );
}

function SideRoster({
  session: { units, currentState },
  side,
  sides,
}: {
  session: IGameSession;
  side: GameSide;
  sides: readonly GameSide[];
}): React.ReactElement {
  return (
    <div>
      <h3
        className={`mb-2 text-xs font-semibold tracking-wider uppercase ${rosterHeadingClass(side)}`}
      >
        {sideName(side, sides)} Force
      </h3>
      <div className="space-y-1">
        {units
          .filter((unit) => unit.side === side)
          .map((unit) => {
            const due = currentState.reinforcements?.[unit.id];
            const now = currentState.units[unit.id];
            return (
              <div
                key={unit.id}
                className={`rounded-tag flex items-center justify-between px-2 py-2 text-xs ${
                  currentState.units[unit.id]?.destroyed
                    ? 'text-text-theme-muted bg-red-900/30 line-through'
                    : 'bg-surface-base text-text-theme-primary'
                }`}
              >
                <span>{unit.name}</span>
                <span className="text-text-theme-muted">
                  {due
                    ? `Arrives Turn ${due.turn}`
                    : `${now?.gunnery ?? unit.gunnery}/${now?.piloting ?? unit.piloting}`}
                </span>
              </div>
            );
          })}
      </div>
    </div>
  );
}

function rosterHeadingClass(side: GameSide): string {
  if (isExtraSide(side)) return EXTRA_SIDE_LOOKS[side].textClass;
  return side === GameSide.Player ? 'text-cyan-400' : 'text-red-400';
}

export function ResultsOverlay({
  interactiveSession,
  sessionId,
}: {
  interactiveSession: IGameplaySessionPort;
  sessionId: string;
}): React.ReactElement {
  const sides = useBattleSides();
  const result = interactiveSession.getResult();
  const winner =
    ALL_GAME_SIDES.find((side) => `${side}` === result?.winner) ?? null;

  const winnerText = winner ? `${sideName(winner, sides)} Victory` : 'Draw';

  const winnerColor = !winner
    ? 'text-amber-400'
    : isExtraSide(winner)
      ? EXTRA_SIDE_LOOKS[winner].textClass
      : winner === GameSide.Player
        ? 'text-emerald-400'
        : 'text-red-400';

  return (
    <div
      className="bg-surface-deep/80 absolute inset-0 z-20 flex items-center justify-center backdrop-blur-sm"
      data-testid="spectator-results"
    >
      <div className="border-edge-box bg-surface-base rounded-box max-w-md border p-8 text-center shadow-2xl">
        <div className={`text-page mb-3 font-semibold ${winnerColor}`}>
          {winnerText}
        </div>
        <p className="text-text-theme-secondary mb-6 capitalize">
          {(result?.reason ?? 'unknown').replace(/_/g, ' ')}
        </p>
        <div className="flex items-center justify-center gap-3">
          <Link href={`/gameplay/games/${sessionId}/replay`}>
            <Button variant="primary" data-testid="spectator-replay-btn">
              Watch Replay
            </Button>
          </Link>
          <Link href="/gameplay/games">
            <Button variant="secondary" data-testid="spectator-back-btn">
              Back to Games
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
