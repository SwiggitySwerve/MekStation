/**
 * PhaseChangeAnnouncer — a short on-map line when a phase the player acts in
 * begins.
 *
 * The turn rail recolours on a phase change, but the board itself said
 * nothing, so a change made by the AI or by "End Phase" was easy to miss.
 * Only the phases with a player decision are announced (Initiative, Heat and
 * End advance on their own); the new round rides on its Movement line. The
 * line reads phase/round/initiative from the session view-model only, sits
 * in one compact row at the top edge so it covers as little board as it can,
 * never blocks input (pointer-events none) and, under reduced motion, appears
 * and disappears without a fade.
 */

import React, { useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { GamePhase, GameSide } from '@/types/gameplay';

import { useBattleSides } from './battleSidesContext';
import { getPhaseDisplayName } from './EventLogDisplay.helpers';
import { relativeSideName } from './sideLook';
import { getPhaseBgClass } from './TacticalTurnRail/TacticalTurnRail';

export const PHASE_ANNOUNCE_DWELL_MS = 1600;
export const PHASE_ANNOUNCE_FADE_MS = 300;

/** Phases where the player makes a decision; the others advance on their own. */
const ANNOUNCED_PHASES: ReadonlySet<GamePhase> = new Set([
  GamePhase.Movement,
  GamePhase.WeaponAttack,
  GamePhase.PhysicalAttack,
]);

export interface PhaseChangeAnnouncerProps {
  readonly phase: GamePhase;
  readonly turn: number;
  readonly firstMover?: GameSide;
  /** Null for a watcher, who reads the sides by name. */
  readonly playerSide: GameSide | null;
}

type AnnouncementStage = 'shown' | 'fading';

export function PhaseChangeAnnouncer({
  phase,
  turn,
  firstMover,
  playerSide,
}: PhaseChangeAnnouncerProps): React.ReactElement {
  const reducedMotion = usePrefersReducedMotion();
  const sides = useBattleSides();
  // Unannounced phases keep the last key, so the next decision phase is news.
  const key = ANNOUNCED_PHASES.has(phase) ? `${turn}:${phase}` : null;
  const lastKeyRef = useRef(key);
  const reducedMotionRef = useRef(reducedMotion);
  const [stage, setStage] = useState<AnnouncementStage | null>(null);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    // The phase the screen opened on is not news; only changes are announced.
    if (key === null) {
      // An automatic phase: any card still up belongs to a phase that is over.
      setStage(null);
      return undefined;
    }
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
      ? `${relativeSideName(firstMover, playerSide, sides, 'Allied', 'Opposing')} force moves first`
      : null;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-1.5 z-20 flex justify-center"
      role="status"
      aria-live="polite"
      data-testid="phase-change-announcer-region"
    >
      {stage !== null && (
        <div
          className={`${getPhaseBgClass(phase)} flex items-center gap-2 rounded-full px-3 py-0.5 text-center text-xs leading-5 text-white shadow ring-1 ring-white/30 ${
            reducedMotion ? '' : 'transition-opacity duration-300'
          } ${stage === 'fading' ? 'opacity-0' : 'opacity-90'}`}
          data-testid="phase-change-announcer"
          data-phase={phase}
          data-turn={turn}
          data-stage={stage}
        >
          <span className="font-semibold opacity-80">Round {turn}</span>
          <span className="font-semibold">{getPhaseDisplayName(phase)}</span>
          {initiativeLine && <span>{initiativeLine}</span>}
        </div>
      )}
    </div>
  );
}
