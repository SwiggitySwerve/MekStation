/**
 * PhaseChangeAnnouncer — a short on-map card when the phase or round changes.
 *
 * The turn rail recolours on a phase change, but the board itself said
 * nothing, so a change made by the AI or by "End Phase" was easy to miss.
 * The card reads phase/round/initiative from the session view-model only.
 * It never blocks input (pointer-events none) and, under reduced motion,
 * appears and disappears without a fade.
 */

import React, { useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { GamePhase, GameSide } from '@/types/gameplay';

import { getPhaseDisplayName } from './EventLogDisplay.helpers';
import { getPhaseBgClass } from './TacticalTurnRail/TacticalTurnRail';

export const PHASE_ANNOUNCE_DWELL_MS = 1600;
export const PHASE_ANNOUNCE_FADE_MS = 300;

export interface PhaseChangeAnnouncerProps {
  readonly phase: GamePhase;
  readonly turn: number;
  readonly firstMover?: GameSide;
  readonly playerSide: GameSide;
}

type AnnouncementStage = 'shown' | 'fading';

export function PhaseChangeAnnouncer({
  phase,
  turn,
  firstMover,
  playerSide,
}: PhaseChangeAnnouncerProps): React.ReactElement {
  const reducedMotion = usePrefersReducedMotion();
  const key = `${turn}:${phase}`;
  const lastKeyRef = useRef(key);
  const reducedMotionRef = useRef(reducedMotion);
  const [stage, setStage] = useState<AnnouncementStage | null>(null);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    // The phase the screen opened on is not news; only changes are announced.
    if (lastKeyRef.current === key) return undefined;
    lastKeyRef.current = key;
    setStage('shown');
    const fade = setTimeout(() => setStage('fading'), PHASE_ANNOUNCE_DWELL_MS);
    const hide = setTimeout(
      () => setStage(null),
      PHASE_ANNOUNCE_DWELL_MS +
        (reducedMotionRef.current ? 0 : PHASE_ANNOUNCE_FADE_MS),
    );
    return () => {
      clearTimeout(fade);
      clearTimeout(hide);
    };
  }, [key]);

  const initiativeLine =
    phase === GamePhase.Movement && firstMover !== undefined
      ? `${firstMover === playerSide ? 'Allied' : 'Opposing'} force moves first`
      : null;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center"
      role="status"
      aria-live="polite"
      data-testid="phase-change-announcer-region"
    >
      {stage !== null && (
        <div
          className={`${getPhaseBgClass(phase)} flex flex-col items-center rounded-lg px-5 py-2 text-center text-white shadow-lg ring-1 ring-white/30 ${
            reducedMotion ? '' : 'transition-opacity duration-300'
          } ${stage === 'fading' ? 'opacity-0' : 'opacity-100'}`}
          data-testid="phase-change-announcer"
          data-phase={phase}
          data-turn={turn}
          data-stage={stage}
        >
          <span className="text-xs font-semibold opacity-80">Round {turn}</span>
          <span className="text-lg leading-tight font-bold">
            {getPhaseDisplayName(phase)}
          </span>
          {initiativeLine && (
            <span className="text-xs opacity-90">{initiativeLine}</span>
          )}
        </div>
      )}
    </div>
  );
}
