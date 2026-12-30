/** Announce decision phases to screen readers. Only the first mover adds
 * information beyond the round bar, so only that line needs map space. */

import React, { useEffect, useRef, useState } from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { GamePhase, GameSide } from '@/types/gameplay';

import { useBattleSides } from './battleSidesContext';
import { useBattleSurface } from './compactBattle/BattleSurface';
import { BattleMessage } from './compactBattle/BattleWindow';
import { getPhaseDisplayName } from './EventLogDisplay.helpers';
import { relativeSideName } from './sideLook';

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
  const panel = useBattleSurface()?.panel;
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

  const attributes = {
    'data-testid': 'phase-change-announcer',
    'data-phase': phase,
    'data-turn': turn,
    'data-stage': stage,
  };
  const description = (
    <>
      Round {turn} · {getPhaseDisplayName(phase)}
    </>
  );
  return (
    <div
      role="status"
      className="pointer-events-none"
      data-testid="phase-change-announcer-region"
    >
      {stage !== null &&
        (initiativeLine && !panel ? (
          <BattleMessage
            priority="waiting"
            className={`pointer-events-none text-center text-xs ${
              reducedMotion ? '' : 'transition-opacity duration-300'
            } ${stage === 'fading' ? 'opacity-0' : 'opacity-90'}`}
            {...attributes}
          >
            <span>
              <span className="sr-only">{description} · </span>
              {initiativeLine}
            </span>
          </BattleMessage>
        ) : (
          <span className="sr-only" {...attributes}>
            {description}
            {initiativeLine && <> · {initiativeLine}</>}
          </span>
        ))}
    </div>
  );
}
